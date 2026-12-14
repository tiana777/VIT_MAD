"""Contrôle d'accès par rôle (CDC §3.4) sur les routes REST.

get_current_user est remplacé par un utilisateur factice : aucune base n'est nécessaire.
On vérifie uniquement que le rôle est accepté ou refusé (403). Un code différent de 403
(ex. 500 parce que la base de test est vide) signifie que la garde a laissé passer l'appel.
"""

from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from backend.app.infrastructure.security.auth import get_current_user
from backend.app.main import app

client = TestClient(app, raise_server_exceptions=False)


def _as_role(role: str):
    fake = SimpleNamespace(id=999, username=f"test-{role.lower()}", role=role, actif=1, assigned_flux=None)
    app.dependency_overrides[get_current_user] = lambda: fake


@pytest.fixture(autouse=True)
def _clear_overrides():
    yield
    app.dependency_overrides.clear()


# (méthode, chemin, corps) -> rôles autorisés
RULES = [
    ("GET", "/api/v1/payouts", None, {"SUPER_ADMIN"}),
    ("GET", "/api/v1/payouts/pending", None, {"SUPER_ADMIN"}),
    ("PATCH", "/api/v1/couriers/1/axis", {"assigned_axis": "AXE_ITAOSY"}, {"SUPERVISEUR", "SUPER_ADMIN"}),
    ("GET", "/api/v1/couriers/scorecards/leaderboard?period=2026-11", None, {"SUPERVISEUR", "SUPER_ADMIN"}),
    ("GET", "/api/v1/couriers", None, {"RECEPTIONNISTE", "SUPERVISEUR", "SUPER_ADMIN"}),
    ("GET", "/api/v1/parcels", None, {"RECEPTIONNISTE", "SUPERVISEUR", "SUPER_ADMIN"}),
    ("GET", "/api/v1/tours", None, {"RECEPTIONNISTE", "SUPERVISEUR", "SUPER_ADMIN"}),
    ("GET", "/api/v1/disputes", None, {"RECEPTIONNISTE", "SUPERVISEUR", "SUPER_ADMIN"}),
    ("GET", "/api/v1/master/vendors", None, {"RECEPTIONNISTE", "SUPERVISEUR", "SUPER_ADMIN"}),
    ("GET", "/api/v1/master/axes", None, {"RECEPTIONNISTE", "SUPERVISEUR", "SUPER_ADMIN"}),
    ("GET", "/api/v1/master/partners", None, {"RECEPTIONNISTE", "SUPERVISEUR", "SUPER_ADMIN"}),
    ("GET", "/api/v1/manifests/ai-config", None, {"SUPER_ADMIN"}),
    ("GET", "/api/v1/manifests/ai-consumption", None, {"SUPER_ADMIN"}),
    ("POST", "/api/v1/manifests/recognize-ai-json", {"is_sample": True}, {"RECEPTIONNISTE", "SUPERVISEUR", "SUPER_ADMIN"}),
    # Filtre « Agent Quai » (Dispatch, Pointage) : l'agent liste le personnel de réception (admin compris),
    # mais ni la liste complète ni les livreurs
    ("GET", "/api/v1/auth/users?role=RECEPTIONNISTE", None, {"RECEPTIONNISTE", "SUPERVISEUR", "SUPER_ADMIN"}),
    ("GET", "/api/v1/auth/users?role=RECEPTIONNISTE,SUPERVISEUR,SUPER_ADMIN", None, {"RECEPTIONNISTE", "SUPERVISEUR", "SUPER_ADMIN"}),
    ("GET", "/api/v1/auth/users?role=SUPER_ADMIN", None, {"RECEPTIONNISTE", "SUPERVISEUR", "SUPER_ADMIN"}),
    ("GET", "/api/v1/auth/users", None, {"SUPERVISEUR", "SUPER_ADMIN"}),
    ("GET", "/api/v1/auth/users?role=LIVREUR", None, {"SUPERVISEUR", "SUPER_ADMIN"}),
    ("GET", "/api/v1/auth/users?role=RECEPTIONNISTE,LIVREUR", None, {"SUPERVISEUR", "SUPER_ADMIN"}),
]

ROLES = ["RECEPTIONNISTE", "SUPERVISEUR", "SUPER_ADMIN", "LIVREUR"]


@pytest.mark.parametrize("method,path,body,allowed", RULES)
@pytest.mark.parametrize("role", ROLES)
def test_garde_de_role(method, path, body, allowed, role):
    _as_role(role)
    res = client.request(method, path, json=body)
    if role in allowed:
        assert res.status_code != 403, f"{role} devrait être autorisé sur {method} {path}"
    else:
        assert res.status_code == 403, f"{role} ne devrait pas accéder à {method} {path} (obtenu {res.status_code})"
