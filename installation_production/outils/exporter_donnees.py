"""Exporte les données de référence (lecture seule) vers installation_production/donnees/*.json.

Usage (depuis la racine du projet) :
    backend\\.venv\\Scripts\\python.exe installation_production\\outils\\exporter_donnees.py

Ce qui est exporté : axes, zones, destinations, livreurs, partenaires, expéditeurs,
paramètres entreprise / système, comptes du personnel.
Ce qui N'EST PAS exporté : colis, tournées, encaissements, dettes, et les mots de passe
(hashes). Les comptes reçoivent de nouveaux mots de passe à l'installation.
"""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from sqlalchemy import text  # noqa: E402
from backend.app.infrastructure.database.connection import engine  # noqa: E402

OUT = ROOT / "installation_production" / "donnees"

# table -> (fichier, colonnes exclues)
TABLES = {
    "axes": ("axes.json", {"created_at", "updated_at"}),
    "zones": ("zones.json", {"created_at", "updated_at"}),
    "lignes_destinations": ("lignes_destinations.json", set()),
    "mots_cles_detection": ("mots_cles_detection.json", set()),
    "livreurs": ("livreurs.json", {"created_at", "updated_at"}),
    "partenaires": ("partenaires.json", set()),
    "vendeurs": ("vendeurs.json", {"created_at", "updated_at"}),
    "parametres_entreprise": ("parametres_entreprise.json", {"updated_at"}),
    "parametres_systeme": ("parametres_systeme.json", {"updated_at"}),
    # Ne jamais exporter mot_de_passe_hash
    "utilisateurs": ("utilisateurs.json", {"mot_de_passe_hash", "created_at"}),
}


def _jsonable(value):
    return value.isoformat() if hasattr(value, "isoformat") else value


def exporter() -> dict:
    OUT.mkdir(parents=True, exist_ok=True)
    bilan = {}
    with engine.connect() as conn:
        for table, (fichier, exclues) in TABLES.items():
            cols = [
                r[0]
                for r in conn.execute(
                    text(
                        "SELECT column_name FROM information_schema.columns "
                        "WHERE table_schema='public' AND table_name=:t ORDER BY ordinal_position"
                    ),
                    {"t": table},
                )
            ]
            cols = [c for c in cols if c not in exclues]
            col_sql = ", ".join(f'"{c}"' for c in cols)
            rows = conn.execute(text(f'SELECT {col_sql} FROM "{table}" ORDER BY id')).mappings().all()
            data = [{k: _jsonable(v) for k, v in dict(r).items()} for r in rows]
            (OUT / fichier).write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
            bilan[table] = len(data)
    return bilan


if __name__ == "__main__":
    for table, n in exporter().items():
        print(f"{table:24} {n:>5} ligne(s)")
    print(f"\nFichiers écrits dans : {OUT}")
