"""Contrôle de rôle sur GraphQL (mêmes règles que les routes REST, CDC §3.4).

- Test statique : chaque résolveur Query/Mutation appelle _require_role.
- Test unitaire : le helper accepte / refuse selon le rôle.
- Test HTTP : un profil non autorisé reçoit l'erreur « Accès refusé » (aucune base requise,
  le contrôle se fait avant tout accès aux données).
"""

import ast
import pathlib
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from backend.app.infrastructure.security.auth import get_current_user
from backend.app.interfaces.graphql import schema as gql
from backend.app.main import app

client = TestClient(app, raise_server_exceptions=False)


def _as_role(role: str):
    fake = SimpleNamespace(id=999, username=f"test-{role.lower()}", role=role, actif=1, assigned_flux=None)
    app.dependency_overrides[get_current_user] = lambda: fake


@pytest.fixture(autouse=True)
def _clear_overrides():
    yield
    app.dependency_overrides.clear()


def test_chaque_resolveur_controle_son_role():
    """Aucun résolveur Query/Mutation ne doit pouvoir être ajouté sans contrôle de rôle."""
    source = pathlib.Path(gql.__file__).read_text(encoding="utf-8")
    tree = ast.parse(source)
    checked, missing = [], []
    for cls in tree.body:
        if isinstance(cls, ast.ClassDef) and cls.name in ("Query", "Mutation"):
            for fn in cls.body:
                if isinstance(fn, ast.FunctionDef):
                    body = ast.unparse(fn)
                    (checked if "_require_role(info" in body else missing).append(f"{cls.name}.{fn.name}")
    assert not missing, f"Résolveurs sans contrôle de rôle : {missing}"
    assert len(checked) == 15


def _info(role):
    user = SimpleNamespace(role=role) if role else None
    return SimpleNamespace(context={"user": user} if user else {})


def test_helper_accepte_un_role_autorise():
    gql._require_role(_info("SUPERVISEUR"), "tournees.cloturer")


@pytest.mark.parametrize("role", ["RECEPTIONNISTE", "LIVREUR"])
def test_helper_refuse_un_role_non_autorise(role):
    with pytest.raises(PermissionError, match="Accès refusé"):
        gql._require_role(_info(role), "tournees.cloturer")


def test_helper_refuse_sans_utilisateur():
    with pytest.raises(PermissionError):
        gql._require_role(_info(None), "colis.voir")


@pytest.mark.parametrize("query", [
    "{ axes { code } }",
    "{ vendors { id } }",
    "{ couriers { id } }",
    "{ disputes { id } }",
])
def test_requete_refusee_pour_livreur(query):
    _as_role("LIVREUR")
    res = client.post("/graphql", json={"query": query})
    assert res.status_code == 200
    errors = res.json().get("errors") or []
    assert any("Accès refusé" in e.get("message", "") for e in errors), res.text[:300]


@pytest.mark.parametrize("query", [
    "{ axes { code } }",
    "{ couriers { id } }",
])
def test_requete_autorisee_pour_superviseur(query):
    _as_role("SUPERVISEUR")
    res = client.post("/graphql", json={"query": query})
    errors = res.json().get("errors") or []
    assert not any("Accès refusé" in e.get("message", "") for e in errors), res.text[:300]
