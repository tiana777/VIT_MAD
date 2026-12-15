"""Sauvegardes de la base depuis l'interface (réservé au sysadmin).

Lister, créer, télécharger et supprimer les fichiers .dump du dossier « sauvegardes ».
La restauration n'est PAS exposée ici : elle écrase la base et reste une opération manuelle
(TMS.bat / pg_restore), pour éviter qu'un clic efface la production.
"""

import glob
import os
import re
import shutil
import subprocess
from datetime import datetime
from pathlib import Path
from typing import List

from sqlalchemy.engine import Engine, make_url

RACINE = Path(__file__).resolve().parents[4]  # F:\TMS'B
SAUVEGARDES = RACINE / "sauvegardes"
_NOM_VALIDE = re.compile(r"^[A-Za-z0-9_\-]+\.dump$")


def _outil_postgres(nom: str) -> str:
    """pg_dump / pg_restore : dans le PATH, sinon la version la plus récente installée."""
    trouve = shutil.which(nom)
    if trouve:
        return trouve
    candidats = glob.glob(rf"C:\Program Files\PostgreSQL\*\bin\{nom}.exe")
    candidats.sort(key=lambda c: int(Path(c).parents[1].name) if Path(c).parents[1].name.isdigit() else 0)
    if not candidats:
        raise RuntimeError(f"'{nom}' introuvable (outils PostgreSQL absents).")
    return candidats[-1]


def _fichier_sur(nom: str) -> Path:
    """Chemin sûr d'une sauvegarde : refuse tout nom qui sortirait du dossier."""
    if not _NOM_VALIDE.match(nom or ""):
        raise ValueError("Nom de sauvegarde invalide.")
    chemin = (SAUVEGARDES / nom).resolve()
    if chemin.parent != SAUVEGARDES.resolve() or not chemin.is_file():
        raise FileNotFoundError(nom)
    return chemin


def lister() -> List[dict]:
    SAUVEGARDES.mkdir(parents=True, exist_ok=True)
    fichiers = sorted(SAUVEGARDES.glob("*.dump"), key=lambda p: p.stat().st_mtime, reverse=True)
    return [
        {
            "nom": f.name,
            "taille_ko": f.stat().st_size // 1024,
            "cree_le": datetime.fromtimestamp(f.stat().st_mtime).strftime("%d/%m/%Y %H:%M:%S"),
        }
        for f in fichiers
    ]


def creer(engine: Engine, motif: str = "manuelle") -> dict:
    """Sauvegarde complète (format custom), puis contrôle de lisibilité par pg_restore --list."""
    url = make_url(engine.url.render_as_string(hide_password=False))
    SAUVEGARDES.mkdir(parents=True, exist_ok=True)
    motif_propre = re.sub(r"[^a-z0-9_]", "_", (motif or "manuelle").lower())[:30] or "manuelle"
    fichier = SAUVEGARDES / f"{url.database}_{motif_propre}_{datetime.now():%Y-%m-%d_%H%M%S}.dump"
    env = os.environ.copy()
    env["PGPASSWORD"] = url.password or ""
    cmd = [_outil_postgres("pg_dump"), "-Fc", "-h", url.host or "localhost", "-p", str(url.port or 5432),
           "-U", url.username or "postgres", "-d", url.database, "-f", str(fichier)]
    res = subprocess.run(cmd, env=env, capture_output=True, text=True)
    if res.returncode != 0 or not fichier.exists() or fichier.stat().st_size == 0:
        fichier.unlink(missing_ok=True)
        raise RuntimeError(f"Sauvegarde échouée : {res.stderr.strip()[:300]}")
    controle = subprocess.run([_outil_postgres("pg_restore"), "--list", str(fichier)],
                              capture_output=True, text=True)
    if controle.returncode != 0 or "TABLE DATA" not in controle.stdout:
        fichier.unlink(missing_ok=True)
        raise RuntimeError("La sauvegarde créée est illisible : supprimée.")
    return {"nom": fichier.name, "taille_ko": fichier.stat().st_size // 1024}


def chemin_pour_telechargement(nom: str) -> Path:
    return _fichier_sur(nom)


def supprimer(nom: str) -> None:
    _fichier_sur(nom).unlink()
