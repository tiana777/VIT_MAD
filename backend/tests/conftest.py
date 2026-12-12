"""Pytest configuration: isolate tests from the live PostgreSQL database using SQLite."""

import os
import tempfile

_test_db_file = os.path.join(tempfile.gettempdir(), "tms_express_pytest.db")
if os.path.exists(_test_db_file):
    try:
        os.remove(_test_db_file)
    except OSError:
        pass

os.environ["DATABASE_URL"] = f"sqlite:///{_test_db_file}"
# Clé jetable générée à chaque exécution : les tests ne dépendent jamais de la vraie clé de production
import secrets as _secrets
os.environ.setdefault("SECRET_KEY", _secrets.token_hex(32))

import pytest


@pytest.fixture(scope="session", autouse=True)
def _test_schema_and_reference_data():
    """Crée le schéma et les données de référence une seule fois par session.

    Ainsi chaque fichier de test fonctionne seul, quel que soit l'ordre d'exécution
    (avant, les tests échouaient avec « no such table » hors de la suite complète).
    seed_master_data est idempotent (contrôle par nom / existence).
    """
    from backend.app.infrastructure.database.connection import Base, engine
    from backend.app.infrastructure.database.seed import seed_master_data
    from backend.app.infrastructure.persistence import models  # noqa: F401  (enregistre les tables)

    Base.metadata.create_all(bind=engine)
    seed_master_data()

    # Registre du détecteur d'axe chargé depuis la base de test (appels sans session)
    from backend.app.domain.services.axis_detector import charger_registre
    from backend.app.infrastructure.database.connection import SessionLocal
    db = SessionLocal()
    try:
        charger_registre(db)
    finally:
        db.close()
    yield
