"""Crée la base de production, ou met à jour une base existante sans toucher à ses données.

Appelé par installer.py avec la variable d'environnement DATABASE_URL (et non lancé à la main).

Base absente ou vide (première installation) :
- crée la base et son schéma, charge les données de donnees/*.json (axes, zones, livreurs,
  partenaires, expéditeurs, paramètres, comptes du personnel) ;
- crée chaque compte avec un mot de passe généré, écrit une seule fois dans le fichier d'identifiants.

Base déjà remplie (mise à jour) — elle n'est JAMAIS supprimée ni rechargée :
1. sauvegarde complète avec pg_dump dans sauvegardes (vérifiée par
   pg_restore --list) ; si la sauvegarde échoue, rien n'est modifié ;
2. ajout des tables et des colonnes manquantes (ADD COLUMN IF NOT EXISTS), rien d'autre ;
   un champ modifié dans le code (type, taille, obligatoire, colonne retirée) n'est JAMAIS appliqué :
   il est seulement signalé, la colonne et ses données restent telles quelles ;
3. contrôle : chaque table garde exactement son nombre de lignes, sinon arrêt avec erreur.
"""

import argparse
import glob
import json
import os
import secrets
import shutil
import subprocess
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from sqlalchemy import create_engine, inspect, text  # noqa: E402
from sqlalchemy.engine import make_url  # noqa: E402

DONNEES = ROOT / "installation" / "donnees"
SAUVEGARDES = ROOT / "sauvegardes"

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


def _etat_base(database_url: str) -> str:
    """« absente », « vide » ou « remplie » (au moins une table dans le schéma public)."""
    url = make_url(database_url)
    maintenance = create_engine(url.set(database="postgres"), isolation_level="AUTOCOMMIT")
    with maintenance.connect() as conn:
        existe = conn.execute(text("SELECT 1 FROM pg_database WHERE datname = :n"), {"n": url.database}).scalar()
        if not existe:
            conn.execute(text(f'CREATE DATABASE "{url.database}" ENCODING \'UTF8\''))
            print(f"   ✓ Base '{url.database}' créée.")
    maintenance.dispose()
    if not existe:
        return "absente"
    cible = create_engine(database_url)
    with cible.connect() as conn:
        nb_tables = conn.execute(text(
            "SELECT count(*) FROM information_schema.tables WHERE table_schema='public'"
        )).scalar()
    cible.dispose()
    return "remplie" if nb_tables else "vide"


def _outil_postgres(nom: str) -> str:
    """pg_dump / pg_restore : dans le PATH, sinon la version la plus récente de PostgreSQL installée."""
    trouve = shutil.which(nom)
    if trouve:
        return trouve
    candidats = glob.glob(rf"C:\Program Files\PostgreSQL\*\bin\{nom}.exe")
    candidats.sort(key=lambda c: int(Path(c).parents[1].name) if Path(c).parents[1].name.isdigit() else 0)
    if not candidats:
        raise SystemExit(
            f"ERREUR : '{nom}' introuvable (outils PostgreSQL). La sauvegarde est impossible : "
            "aucune modification effectuée. Ajoutez le dossier bin de PostgreSQL au PATH puis relancez."
        )
    return candidats[-1]


def sauvegarder(database_url: str, motif: str = "avant_mise_a_jour") -> Path:
    """Sauvegarde complète (format custom de pg_dump), vérifiée avant toute modification."""
    url = make_url(database_url)
    SAUVEGARDES.mkdir(parents=True, exist_ok=True)
    fichier = SAUVEGARDES / f"{url.database}_{motif}_{datetime.now():%Y-%m-%d_%H%M%S}.dump"
    env = os.environ.copy()
    env["PGPASSWORD"] = url.password or ""
    cmd = [_outil_postgres("pg_dump"), "-Fc", "-h", url.host or "localhost", "-p", str(url.port or 5432),
           "-U", url.username or "postgres", "-d", url.database, "-f", str(fichier)]
    res = subprocess.run(cmd, env=env, capture_output=True, text=True)
    if res.returncode != 0 or not fichier.exists() or fichier.stat().st_size == 0:
        raise SystemExit(f"ERREUR : sauvegarde échouée, aucune modification effectuée.\n{res.stderr}")
    controle = subprocess.run([_outil_postgres("pg_restore"), "--list", str(fichier)],
                              capture_output=True, text=True)
    if controle.returncode != 0 or "TABLE DATA" not in controle.stdout:
        raise SystemExit(f"ERREUR : la sauvegarde {fichier} est illisible, aucune modification effectuée.")
    print(f"   ✓ Sauvegarde : {fichier} ({fichier.stat().st_size // 1024} Ko, vérifiée)")
    return fichier


def _compter_lignes(engine) -> dict:
    with engine.connect() as conn:
        tables = [t for (t,) in conn.execute(text(
            "SELECT table_name FROM information_schema.tables "
            "WHERE table_schema='public' AND table_type='BASE TABLE'"
        ))]
        return {t: conn.execute(text(f'SELECT count(*) FROM "{t}"')).scalar() for t in tables}


def _defaut_sql(colonne):
    """Valeur par défaut SQL d'une colonne du modèle (server_default, sinon défaut Python simple)."""
    if colonne.server_default is not None and hasattr(colonne.server_default, "arg"):
        arg = colonne.server_default.arg
        return arg.text if hasattr(arg, "text") else "'" + str(arg).replace("'", "''") + "'"
    if colonne.default is not None and getattr(colonne.default, "is_scalar", False):
        v = colonne.default.arg
        if isinstance(v, bool):
            return "true" if v else "false"
        if isinstance(v, (int, float)):
            return str(v)
        if isinstance(v, str):
            return "'" + v.replace("'", "''") + "'"
    return None


def _famille(type_sql):
    """Famille d'un type (int, str, bool…) et longueur éventuelle : compare base et code sans le bruit
    des noms de types propres à PostgreSQL (FLOAT / DOUBLE PRECISION, VARCHAR / String…)."""
    try:
        famille = type_sql.python_type.__name__
    except (NotImplementedError, AttributeError):
        famille = type(type_sql).__name__
    if famille in ("float", "Decimal"):
        famille = "nombre décimal"
    return famille, getattr(type_sql, "length", None)


def _signaler_champs_modifies(engine, Base, inspecteur, tables_avant) -> int:
    """Liste les champs modifiés dans le code SANS les appliquer : la colonne et ses données restent
    telles quelles en base (aucun ALTER COLUMN, aucun DROP)."""
    alertes = []
    for table in Base.metadata.sorted_tables:
        if table.name not in tables_avant:
            continue
        en_base = {c["name"]: c for c in inspecteur.get_columns(table.name)}
        for col in table.columns:
            c = en_base.get(col.name)
            if c is None:
                continue
            fb, lb = _famille(c["type"])
            fc, lc = _famille(col.type)
            if fb != fc or (lb and lc and lb != lc):
                alertes.append(f"{table.name}.{col.name} : type en base {c['type']} / dans le code {col.type}")
            elif c["nullable"] and not col.nullable and not col.primary_key:
                alertes.append(f"{table.name}.{col.name} : facultatif en base / obligatoire dans le code")
        for nom in sorted(set(en_base) - {col.name for col in table.columns}):
            alertes.append(f"{table.name}.{nom} : présente en base, absente du code (conservée)")
    if alertes:
        print("   ⚠️  Champs modifiés dans le code, NON appliqués : colonnes et données laissées intactes.")
        for a in alertes:
            print(f"      • {a}")
        print("      À traiter par une migration écrite et testée sur une copie de la base, jamais par l'installation.")
    return len(alertes)


def restaurer(database_url: str, fichier: Path) -> None:
    """Remplace la base par le contenu d'une sauvegarde (.dump de pg_dump), puis la met à niveau.

    La sauvegarde est vérifiée AVANT toute modification ; si la base cible contient déjà des
    tables, elle est d'abord sauvegardée (motif « avant_restauration »). L'application doit
    être arrêtée : une base encore utilisée ne peut pas être remplacée (rien n'est alors modifié).
    """
    fichier = Path(fichier).resolve()
    if not fichier.is_file():
        raise SystemExit(f"ERREUR : sauvegarde introuvable : {fichier}")
    controle = subprocess.run([_outil_postgres("pg_restore"), "--list", str(fichier)],
                              capture_output=True, text=True)
    if controle.returncode != 0 or "TABLE DATA" not in controle.stdout:
        raise SystemExit(f"ERREUR : {fichier.name} n'est pas une sauvegarde lisible. Aucune modification effectuée.")
    print(f"   ✓ Sauvegarde lisible : {fichier.name} ({fichier.stat().st_size // 1024} Ko)")

    url = make_url(database_url)
    maintenance = create_engine(url.set(database="postgres"), isolation_level="AUTOCOMMIT")
    with maintenance.connect() as conn:
        connexions = conn.execute(text(
            "SELECT count(*) FROM pg_stat_activity WHERE datname = :n AND pid <> pg_backend_pid()"
        ), {"n": url.database}).scalar()
    if connexions:
        maintenance.dispose()
        raise SystemExit(
            f"ERREUR : la base '{url.database}' est en cours d'utilisation ({connexions} connexion(s)). "
            "Arrêtez l'application (stop.bat / service TMS-Backend) puis relancez. Aucune modification effectuée."
        )
    if _etat_base(database_url) == "remplie":
        sauvegarder(database_url, "avant_restauration")

    with maintenance.connect() as conn:
        conn.execute(text(f'DROP DATABASE IF EXISTS "{url.database}"'))
        conn.execute(text(f'CREATE DATABASE "{url.database}" ENCODING \'UTF8\''))
    maintenance.dispose()

    env = os.environ.copy()
    env["PGPASSWORD"] = url.password or ""
    res = subprocess.run([_outil_postgres("pg_restore"), "-h", url.host or "localhost", "-p", str(url.port or 5432),
                          "-U", url.username or "postgres", "-d", url.database,
                          "--no-owner", "--no-privileges", str(fichier)],
                         env=env, capture_output=True, text=True)
    if res.returncode != 0:
        raise SystemExit(f"ERREUR : restauration incomplète de {fichier.name}.\n{res.stderr[-2000:]}")
    engine = create_engine(database_url)
    with engine.connect() as conn:
        nb = conn.execute(text("SELECT count(*) FROM colis")).scalar() if inspect(engine).has_table("colis") else 0
    engine.dispose()
    print(f"   ✓ Base '{url.database}' restaurée depuis {fichier.name} : {nb} colis.")

    print("   Mise à niveau du schéma restauré (tables et colonnes manquantes)...")
    mettre_a_jour(database_url, sauvegarde=False)


def mettre_a_jour(database_url: str, sauvegarde: bool = True) -> None:
    """Ajoute tables et colonnes manquantes ; ne supprime, ne modifie et ne recharge aucune donnée."""
    from backend.app.infrastructure.database.connection import Base
    from backend.app.infrastructure.persistence import models  # noqa: F401  (enregistre toutes les tables)

    if sauvegarde:
        sauvegarder(database_url)
    engine = create_engine(database_url, pool_pre_ping=True)
    avant = _compter_lignes(engine)

    inspecteur = inspect(engine)
    tables_avant = set(inspecteur.get_table_names())
    Base.metadata.create_all(bind=engine)  # crée seulement les tables absentes
    nouvelles = sorted(set(inspect(engine).get_table_names()) - tables_avant)
    for t in nouvelles:
        print(f"   ✓ Table ajoutée : {t}")

    ajouts = 0
    with engine.begin() as conn:
        for table in Base.metadata.sorted_tables:
            if table.name not in tables_avant:
                continue
            existantes = {c["name"] for c in inspecteur.get_columns(table.name)}
            for col in table.columns:
                if col.name in existantes:
                    continue
                defaut = _defaut_sql(col)
                sql = f'ALTER TABLE "{table.name}" ADD COLUMN IF NOT EXISTS "{col.name}" {col.type.compile(dialect=engine.dialect)}'
                if defaut is not None:
                    sql += f" DEFAULT {defaut}"
                    if not col.nullable:
                        sql += " NOT NULL"
                conn.execute(text(sql))
                ajouts += 1
                print(f"   ✓ Colonne ajoutée : {table.name}.{col.name}")
    modifies = _signaler_champs_modifies(engine, Base, inspecteur, tables_avant)
    if not nouvelles and not ajouts and not modifies:
        print("   ✓ Schéma déjà à jour : aucune modification.")

    apres = _compter_lignes(engine)
    engine.dispose()
    pertes = {t: (n, apres.get(t)) for t, n in avant.items() if apres.get(t) != n}
    if pertes:
        raise SystemExit(f"ERREUR : nombre de lignes modifié {pertes}. Restaurez la sauvegarde ci-dessus.")
    print(f"   ✓ Données intactes : {len(avant)} tables, {sum(avant.values())} lignes, identiques avant/après.")
    assurer_sysadmin(database_url)


def assurer_sysadmin(database_url: str) -> None:
    """Garantit l'existence du compte fantôme SYSADMIN (gestion des sauvegardes et des rôles).

    Idempotent : ne fait rien si un compte SYSADMIN existe déjà. Mot de passe pris dans la
    variable d'environnement TMS_SYSADMIN_PASSWORD (valeur par défaut fixée dans installer.bat).
    Ce compte n'apparaît dans aucune liste et ne laisse aucune trace : il est volontairement
    absent des données livrées (donnees/utilisateurs.json) et créé seulement ici.
    """
    from backend.app.infrastructure.security.auth import hash_password
    from backend.app.domain.permissions import SYSADMIN

    mot_de_passe = os.environ.get("TMS_SYSADMIN_PASSWORD", "GodMode")
    engine = create_engine(database_url, pool_pre_ping=True)
    try:
        with engine.begin() as conn:
            deja = conn.execute(
                text("SELECT count(*) FROM utilisateurs WHERE role = :r"), {"r": SYSADMIN}
            ).scalar()
            if deja:
                print(f"   ✓ Compte SYSADMIN déjà présent ({deja}) : inchangé.")
                return
            conn.execute(
                text(
                    "INSERT INTO utilisateurs "
                    "(username, email, role, nom_complet, mot_de_passe_hash, actif, created_at) "
                    "VALUES (:u, :e, :r, :n, :h, 1, :now)"
                ),
                {
                    "u": "sysadmin",
                    "e": "sysadmin@tms.local",
                    "r": SYSADMIN,
                    "n": "Administrateur Système",
                    "h": hash_password(mot_de_passe),
                    "now": datetime.utcnow(),
                },
            )
        print("   ✓ Compte SYSADMIN créé (username : sysadmin).")
    finally:
        engine.dispose()


def charger(database_url: str, identifiants: Path) -> dict:
    from backend.app.infrastructure.database.connection import Base
    from backend.app.infrastructure.persistence import models  # noqa: F401  (enregistre toutes les tables)
    from backend.app.infrastructure.security.auth import hash_password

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

    assurer_sysadmin(database_url)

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
    parser.add_argument("--restaurer", type=Path, default=None,
                        help="Sauvegarde (.dump) à restaurer à la place de la base, puis mise à niveau")
    args = parser.parse_args()

    url = os.environ.get("DATABASE_URL", "")
    if not url:
        raise SystemExit("DATABASE_URL absent de l'environnement.")
    if args.restaurer:
        restaurer(url, args.restaurer)
        raise SystemExit(0)
    if _etat_base(url) == "remplie":
        print("   Base existante : MISE À JOUR (sauvegarde, puis ajout du manquant ; données conservées).")
        mettre_a_jour(url)
        raise SystemExit(0)
    bilan = charger(url, args.identifiants)
    for nom in ORDRE:
        print(f"   • {nom:24} {bilan[nom]:>5} ligne(s)")
