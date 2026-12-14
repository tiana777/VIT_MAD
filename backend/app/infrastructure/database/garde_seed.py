"""Garde-fou lancé par seed.bat AVANT toute injection de données de test.

Les scripts de seed suppriment des colis, tournées, encaissements, expéditeurs, livreurs ou comptes.
Ils ne doivent jamais tourner sur une base de production.

- Nom de base contenant « prod » : refus définitif (code 2), rien n'est touché.
- Base contenant déjà des colis : il faut retaper le nom exact de la base (sinon code 2).
- Base vide ou absente : autorisé.
"""

import sys

from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from backend.app.core.config import settings


def main() -> int:
    for flux in (sys.stdout, sys.stderr):
        try:
            flux.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass

    url = make_url(settings.DATABASE_URL)
    nom = url.database or ""
    print(f"   Base ciblée : {nom}")

    if "prod" in nom.lower():
        print(f"\n[REFUS] '{nom}' est une base de PRODUCTION : seed.bat ne s'exécute jamais dessus.")
        print("        Aucune donnée n'a été touchée. Pour une mise à jour : installation_production\\installer.bat")
        return 2

    try:
        engine = create_engine(url)
        with engine.connect() as conn:
            existe = conn.execute(text(
                "SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='colis'"
            )).first()
            nb_colis = conn.execute(text("SELECT count(*) FROM colis")).scalar() if existe else 0
        engine.dispose()
    except Exception:
        nb_colis = 0  # base absente : rien à protéger

    if nb_colis:
        print(f"\n[ATTENTION] La base '{nom}' contient {nb_colis} colis : ils peuvent être SUPPRIMÉS.")
        saisie = input(f"   Pour continuer, retapez exactement le nom de la base ({nom}) : ").strip()
        if saisie != nom:
            print("[REFUS] Confirmation incorrecte : aucune donnée n'a été touchée.")
            return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
