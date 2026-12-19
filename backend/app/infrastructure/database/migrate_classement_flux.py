"""Migration : reclasse le flux des colis existants selon la règle unique determiner_flux.

- Autorise le flux ENTREPRISE dans la contrainte colis_type_flux_check (si absent).
- Colis hors province : ENTREPRISE si la fiche expéditeur est de type Entreprise,
  sinon SIMPLE si la marchandise vaut 0 Ar, sinon COD.
- Les colis PROVINCE ne sont jamais modifiés. Aucun montant n'est modifié : seul le
  libellé du flux change (les calculs d'encaissement ne distinguent que PROVINCE).

Usage (simulation, n'écrit rien) :
    set PYTHONPATH=. && python -m backend.app.infrastructure.database.migrate_classement_flux
Application :
    set PYTHONPATH=. && python -m backend.app.infrastructure.database.migrate_classement_flux --appliquer
"""

import sys

from sqlalchemy import text

from backend.app.infrastructure.database.connection import engine

FLUX_CALCULE = """
    CASE
        WHEN v.type_expediteur = 'ENTREPRISE' THEN 'ENTREPRISE'
        WHEN c.montant_marchandise <= 0 THEN 'SIMPLE'
        ELSE 'COD'
    END
"""

ECARTS = f"""
    SELECT c.id, c.type_flux AS actuel, {FLUX_CALCULE} AS calcule
    FROM colis c
    JOIN vendeurs v ON v.id = c.vendeur_id
    WHERE c.type_flux <> 'PROVINCE'
      AND c.type_flux <> {FLUX_CALCULE}
"""


def run_migration(appliquer: bool) -> None:
    with engine.begin() as conn:
        ecarts = conn.execute(text(ECARTS)).all()
        resume: dict[tuple[str, str], int] = {}
        for _id, actuel, calcule in ecarts:
            resume[(actuel, calcule)] = resume.get((actuel, calcule), 0) + 1
        if not ecarts:
            print("Aucun colis à reclasser : tous les flux respectent la règle.")
        for (actuel, calcule), nombre in sorted(resume.items()):
            print(f"  {actuel:>10} -> {calcule:<10} : {nombre} colis")

        if not appliquer:
            print("Simulation uniquement. Relancer avec --appliquer pour enregistrer.")
            return

        if engine.dialect.name == "postgresql":
            definition = conn.execute(text(
                "SELECT pg_get_constraintdef(oid) FROM pg_constraint "
                "WHERE conname = 'colis_type_flux_check' AND conrelid = 'colis'::regclass"
            )).scalar()
            if definition is not None and "'ENTREPRISE'::" not in definition:
                conn.execute(text("ALTER TABLE colis DROP CONSTRAINT colis_type_flux_check"))
                conn.execute(text(
                    "ALTER TABLE colis ADD CONSTRAINT colis_type_flux_check "
                    "CHECK (type_flux IN ('COD', 'SIMPLE', 'PROVINCE', 'ENTREPRISE', 'RETOUR'))"
                ))

        for colis_id, _actuel, calcule in ecarts:
            conn.execute(
                text("UPDATE colis SET type_flux = :flux WHERE id = :id"),
                {"flux": calcule, "id": colis_id},
            )
        print(f"Migration réussie : {len(ecarts)} colis reclassé(s).")


if __name__ == "__main__":
    run_migration(appliquer="--appliquer" in sys.argv)
