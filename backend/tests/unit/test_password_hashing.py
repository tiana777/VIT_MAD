"""Tests du hachage des mots de passe : PBKDF2 salé, compatibilité et migration de l'ancien SHA-256."""

import hashlib

from fastapi.testclient import TestClient

from backend.app.infrastructure.security.auth import (
    hash_password,
    needs_rehash,
    verify_password,
)


def _legacy(password: str) -> str:
    return hashlib.sha256(password.encode("utf-8")).hexdigest()


def test_new_hash_uses_pbkdf2_format_and_is_salted():
    h1 = hash_password("secret-123")
    h2 = hash_password("secret-123")
    assert h1.startswith("pbkdf2_sha256$600000$")
    assert len(h1.split("$")) == 4
    assert h1 != h2  # sel aléatoire : deux hachages du même mot de passe diffèrent
    assert "secret-123" not in h1


def test_verify_accepts_correct_and_rejects_wrong_password():
    h = hash_password("secret-123")
    assert verify_password("secret-123", h) is True
    assert verify_password("secret-124", h) is False
    assert verify_password("", h) is False


def test_verify_accepts_legacy_sha256_hash():
    assert verify_password("admin123", _legacy("admin123")) is True
    assert verify_password("autre", _legacy("admin123")) is False


def test_malformed_or_empty_stored_hash_is_rejected():
    assert verify_password("x", "") is False
    assert verify_password("x", "pbkdf2_sha256$abc$zz$zz") is False
    assert verify_password("x", "md5$1$aa$bb") is False


def test_needs_rehash_flags_legacy_and_weak_iterations_only():
    assert needs_rehash(_legacy("x")) is True
    assert needs_rehash(hash_password("x")) is False
    assert needs_rehash("pbkdf2_sha256$1000$" + "ab" * 16 + "$" + "cd" * 32) is True


def test_login_migrates_legacy_hash_to_pbkdf2():
    from backend.app.infrastructure.database.connection import SessionLocal
    from backend.app.infrastructure.persistence.models import UserORM
    from backend.app.main import app

    db = SessionLocal()
    try:
        user = UserORM(
            username="legacy_migration_test",
            email="legacy_migration_test@example.test",
            role="RECEPTIONNISTE",
            nom_complet="Test Migration",
            mot_de_passe_hash=_legacy("mot-de-passe-test"),
            actif=1,
        )
        db.add(user)
        db.commit()
        user_id = user.id

        client = TestClient(app)
        res = client.post(
            "/api/v1/auth/login",
            json={"username": "legacy_migration_test", "password": "mot-de-passe-test"},
        )
        assert res.status_code == 200, res.text

        db.expire_all()
        migrated = db.query(UserORM).filter(UserORM.id == user_id).first().mot_de_passe_hash
        assert migrated.startswith("pbkdf2_sha256$")
        assert verify_password("mot-de-passe-test", migrated)

        # Le nouveau hachage fonctionne pour une seconde connexion
        res2 = client.post(
            "/api/v1/auth/login",
            json={"username": "legacy_migration_test", "password": "mot-de-passe-test"},
        )
        assert res2.status_code == 200
    finally:
        db.query(UserORM).filter(UserORM.username == "legacy_migration_test").delete()
        db.commit()
        db.close()
