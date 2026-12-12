"""Non-régression sécurité : l'API refuse tout appel sans JWT valide.

Ces tests ne nécessitent aucune base de données : les chemins testés échouent
avant toute requête SQL (401 levée par get_current_user / decode_access_token).
"""

import base64
import json

import pytest
from fastapi.testclient import TestClient

from backend.app.infrastructure.security.auth import create_access_token
from backend.app.main import app

client = TestClient(app, raise_server_exceptions=False)

PROTECTED_REST = [
    "/api/v1/parcels",
    "/api/v1/tours",
    "/api/v1/couriers",
    "/api/v1/disputes",
    "/api/v1/payouts",
    "/api/v1/auth/me",
    "/api/v1/manifests/ai-config",
    "/api/v1/manifests/ai-consumption",
]

LEGACY_HEADERS = [
    {"X-User-Role": "SUPER_ADMIN"},
    {"X-User-Role": "SUPERVISEUR"},
    {"X-User-Id": "1"},
    {"X-Username": "superviseur"},
    {"X-User-Id": "1", "X-Username": "superviseur", "X-User-Role": "SUPER_ADMIN"},
]


def _b64(obj: dict) -> str:
    return base64.urlsafe_b64encode(json.dumps(obj).encode()).rstrip(b"=").decode()


@pytest.mark.parametrize("path", PROTECTED_REST)
def test_rest_refuse_sans_token(path):
    res = client.get(path)
    assert res.status_code == 401


@pytest.mark.parametrize("headers", LEGACY_HEADERS)
def test_en_tetes_x_user_ne_donnent_aucun_acces(headers):
    """Les anciens en-têtes d'identité (fallback supprimé) ne doivent plus authentifier."""
    res = client.get("/api/v1/auth/me", headers=headers)
    assert res.status_code == 401


def test_graphql_refuse_sans_token():
    res = client.post("/graphql", json={"query": "{ axes { code } }"})
    assert res.status_code == 401


def test_graphql_refuse_en_tetes_x_user():
    res = client.post(
        "/graphql",
        json={"query": "{ axes { code } }"},
        headers={"X-User-Role": "SUPER_ADMIN"},
    )
    assert res.status_code == 401


def test_ai_routes_refusent_sans_token():
    res = client.post("/api/v1/manifests/ai-config", json={"api_key": "x"})
    assert res.status_code == 401
    res = client.post("/api/v1/manifests/recognize-ai-json", json={"is_sample": True})
    assert res.status_code == 401


def test_token_falsifie_refuse():
    """Changer le rôle dans le payload sans re-signer doit échouer."""
    token = create_access_token({"sub": 1, "role": "RECEPTIONNISTE"})
    header, _payload, sig = token.split(".")
    forged_payload = _b64({"sub": 1, "role": "SUPER_ADMIN", "exp": 4102444800})
    res = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {header}.{forged_payload}.{sig}"})
    assert res.status_code == 401


def test_token_expire_refuse():
    token = create_access_token({"sub": 1, "role": "SUPER_ADMIN"}, expires_in_seconds=-10)
    res = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == 401


def test_token_mal_forme_refuse():
    res = client.get("/api/v1/auth/me", headers={"Authorization": "Bearer pas-un-jwt"})
    assert res.status_code == 401


def test_sante_reste_publique():
    res = client.get("/health")
    assert res.status_code == 200
