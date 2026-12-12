"""Crée la base de production (si besoin), son schéma, et charge les données de départ.

Appelé par installer.py avec la variable d'environnement DATABASE_URL (et non lancé à la main).

- Crée la base si elle n'existe pas.
- Si la base existe et contient déjà des tables : refuse, sauf --reinitialiser
  (la base est alors supprimée puis recréée : l'installeur demande de retaper son nom).
- Charge les données de donnees/*.json (axes, zones, livreurs, partenaires, expéditeurs,
  paramètres, comptes du personnel).
- Crée chaque compte du personnel avec un mot de passe généré aléatoirement, écrit une
  seule fois dans le fichier d'identifiants (à conserver puis à supprimer).
"""

import argparse
import json
import os
import secrets
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from sqlalchemy import create_engine, text  # noqa: E402
from sqlalchemy.engine import make_url  # noqa: E402

DONNEES = ROOT / "installation_production" / "donnees"

# Ordre de chargement : les tables référencées avant les tables qui les référencent
ORDRE = [
    "parametres_entreprise",
    "parametres_systeme",
    "axes",
    "zones",
    "lignes_destinations",
    "mots_cles_detection",
    "livreurs",
    "partenaires",
    "vendeurs",
    "utilisateurs",
]


def _creer_ou_reinitialiser_base(database_url: str, reinitialiser: bool) -> None:
    url = make_url(database_url)
    nom_base = url.database
    maintenance = create_engine(url.set(database="postgres"), isolation_level="AUTOCOMMIT")
    with maintenance.connect() as conn:
        existe = conn.execute(text("SELECT 1 FROM pg_database WHERE datname = :n"), {"n": nom_base}).scalar()
        if existe:
            cible = create_engine(database_url)
            with cible.connect() as c2:
                nb_tables = c2.execute(text(
                    "SELECT count(*) FROM information_schema.tables WHERE table_schema='public'"
                )).scalar()
            cible.dispose()
            if nb_tables and not reinitialiser:
                raise SystemExit(
                    f"ERREUR : la base '{nom_base}' existe déjà et contient {nb_tables} table(s). "
                    "Aucune donnée n'a été touchée. Choisissez un autre nom de base, "
                    "ou relancez avec --reinitialiser pour la recréer (toutes ses données seront perdues)."
                )
            if nb_tables:
                conn.execute(text(
                    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity "
                    "WHERE datname = :n AND pid <> pg_backend_pid()"
                ), {"n": nom_base})
                conn.execute(text(f'DROP DATABASE "{nom_base}"'))
                print(f"   ✓ Ancienne base '{nom_base}' supprimée (réinitialisation confirmée).")
                existe = None
        if not existe:
            conn.execute(text(f'CREATE DATABASE "{nom_base}" ENCODING \'UTF8\''))
            print(f"   ✓ Base '{nom_base}' créée.")
    maintenance.dispose()


def charger(database_url: str, identifiants: Path, reinitialiser: bool) -> dict:
    from backend.app.infrastructure.database.connection import Base
    from backend.app.infrastructure.persistence import models  # noqa: F401  (enregistre toutes les tables)
    from backend.app.infrastructure.security.auth import hash_password

    _creer_ou_reinitialiser_base(database_url, reinitialiser)

    engine = create_engine(database_url, pool_pre_ping=True)
    Base.metadata.create_all(bind=engine)
    print("   ✓ Schéma créé à partir des modèles.")

    comptes = []  # (username, role, mot_de_passe) — écrit une seule fois dans le fichier d'identifiants
    compteurs = {}
    with engine.begin() as conn:
        for nom in ORDRE:
            lignes = json.loads((DONNEES / f"{nom}.json").read_text(encoding="utf-8"))
            if nom == "zones":
                # Zones parentes avant zones filles (quartier_parent_id)
                lignes.sort(key=lambda r: (r.get("quartier_parent_id") is not None, r["id"]))
            if nom == "utilisateurs":
                for r in lignes:
                    mot_de_passe = secrets.token_urlsafe(12)
                    r["mot_de_passe_hash"] = hash_password(mot_de_passe)
                    comptes.append((r["username"], r["role"], mot_de_passe))
            if lignes:
                conn.execute(Base.metadata.tables[nom].insert(), lignes)
            compteurs[nom] = len(lignes)

            # Réaligne la séquence d'identifiants sur les ids insérés
            if lignes and "id" in lignes[0]:
                conn.execute(text(
                    f"SELECT setval(pg_get_serial_sequence('\"{nom}\"', 'id'), "
                    f"(SELECT MAX(id) FROM \"{nom}\"))"
                ))

    # Vérification : chaque table contient exactement les lignes livrées
    with engine.connect() as conn:
        for nom, attendu in compteurs.items():
            reel = conn.execute(text(f'SELECT count(*) FROM "{nom}"')).scalar()
            if reel != attendu:
                raise SystemExit(f"ERREUR : table '{nom}' : {reel} ligne(s) au lieu de {attendu}.")
    engine.dispose()

    identifiants.parent.mkdir(parents=True, exist_ok=True)
    lignes_txt = [
        "IDENTIFIANTS INITIAUX TMS EXPRESS (à conserver en lieu sûr, puis supprimer ce fichier)",
        "=" * 80,
    ] + [f"{u:<16} {r:<16} {p}" for u, r, p in comptes]
    identifiants.write_text("\n".join(lignes_txt) + "\n", encoding="utf-8")
    return compteurs


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--identifiants", required=True, type=Path)
    parser.add_argument("--reinitialiser", action="store_true")
    args = parser.parse_args()

    url = os.environ.get("DATABASE_URL", "")
    if not url:
        raise SystemExit("DATABASE_URL absent de l'environnement.")
    bilan = charger(url, args.identifiants, args.reinitialiser)
    for nom in ORDRE:
        print(f"   • {nom:24} {bilan[nom]:>5} ligne(s)")
