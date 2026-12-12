"""Migration : mémo de pointage et mise en attente sur les colis.

- note_pointage : texte libre « pour mémoire » saisi au pointage terrain.
- en_attente    : indicateur (0/1) indépendant du statut du colis.

Usage : set PYTHONPATH=. && python -m backend.app.infrastructure.database.migrate_note_pointage
"""

from sqlalchemy import text

from backend.app.infrastructure.database.connection import engine


def run_migration():
    with engine.connect() as conn:
        conn.execute(text("ALTER TABLE colis ADD COLUMN IF NOT EXISTS note_pointage TEXT;"))
        conn.execute(text("ALTER TABLE colis ADD COLUMN IF NOT EXISTS en_attente INTEGER DEFAULT 0 NOT NULL;"))
        conn.commit()
    print("Migration réussie : colonnes note_pointage et en_attente ajoutées à colis.")


if __name__ == "__main__":
    run_migration()
