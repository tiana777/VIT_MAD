"""Crée les comptes de test Cypress (un par rôle) dans la base de test.

Sécurité :
  - refuse de tourner si le nom de la base ne finit pas par _test ;
  - les mots de passe ne sont jamais écrits dans le dépôt : ils viennent des variables
    CYPRESS_PWD_SUPER_ADMIN, CYPRESS_PWD_SUPERVISEUR, CYPRESS_PWD_RECEPTIONNISTE,
    générées par le lanceur de tests à chaque exécution.

Usage (depuis la racine du projet) :
  DATABASE_URL=... SECRET_KEY=... CYPRESS_PWD_SUPER_ADMIN=... python frontend/cypress/scripts/preparer_comptes_test.py
"""
import os
import sys
from pathlib import Path

RACINE = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(RACINE))

from sqlalchemy import create_engine, text  # noqa: E402
from sqlalchemy.engine.url import make_url  # noqa: E402

# (username, rôle, nom complet, variable d'environnement du mot de passe)
COMPTES = [
    ("cypress-admin", "SUPER_ADMIN", "Compte Cypress Super Admin", "CYPRESS_PWD_SUPER_ADMIN"),
    ("cypress-superviseur", "SUPERVISEUR", "Compte Cypress Superviseur", "CYPRESS_PWD_SUPERVISEUR"),
    ("cypress-reception", "RECEPTIONNISTE", "Compte Cypress Réception", "CYPRESS_PWD_RECEPTIONNISTE"),
]


def main() -> None:
    url = os.environ.get("DATABASE_URL", "")
    if not url:
        raise SystemExit("DATABASE_URL est requis.")
    nom_base = make_url(url).database or ""
    if not nom_base.endswith("_test"):
        raise SystemExit(f"Refus : la base '{nom_base}' n'est pas une base de test (_test).")

    from backend.app.infrastructure.security.auth import hash_password

    moteur = create_engine(url)
    with moteur.begin() as cx:
        for username, role, nom, var in COMPTES:
            mot_de_passe = os.environ.get(var, "")
            if not mot_de_passe:
                raise SystemExit(f"Variable {var} absente.")
            cx.execute(
                text(
                    """
                    INSERT INTO utilisateurs
                        (username, email, role, nom_complet, mot_de_passe_hash, actif, created_at)
                    VALUES
                        (:u, :e, :r, :n, :h, 1, now())
                    ON CONFLICT (username) DO UPDATE
                        SET mot_de_passe_hash = EXCLUDED.mot_de_passe_hash,
                            role = EXCLUDED.role, actif = 1
                    """
                ),
                {
                    "u": username,
                    "e": f"{username}@test.local",
                    "r": role,
                    "n": nom,
                    "h": hash_password(mot_de_passe),
                },
            )
            print(f"  compte de test prêt : {username} ({role})")


if __name__ == "__main__":
    main()
