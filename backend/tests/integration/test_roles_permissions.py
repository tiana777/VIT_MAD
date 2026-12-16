"""Gestionnaire de rôles et permissions.

- Reprise à l'identique : chaque route autorise exactement les mêmes rôles qu'avant
  (référence figée : tests/fixtures/droits_routes_avant_rbac.json).
- Une permission retirée bloque le serveur (403) ; rendue, l'action redevient possible.
- Le Super Admin a toujours tout et n'est pas modifiable ; un rôle système n'est pas supprimable.
- Rôle personnalisé : création par copie, attribution à un compte, suppression refusée s'il est utilisé.
- Un droit retiré n'est jamais remis par l'initialisation (idempotente).
"""

import importlib
import json
import pathlib
import uuid

from fastapi.routing import APIRoute
from fastapi.testclient import TestClient

from backend.app.domain.permissions import ROLES_SYSTEME, TOUTES
from backend.app.infrastructure.database.connection import SessionLocal
from backend.app.infrastructure.security.rbac import initialiser_roles, permissions_de
from backend.app.main import app

client = TestClient(app)
API = "/api/v1"
ROUTEURS = ["auth_router", "parcel_router", "tour_router", "courier_router", "dispute_router",
            "master_data_router", "payout_router", "ai_vision_router"]


def _login(username, password):
    res = client.post(f"{API}/auth/login", json={"username": username, "password": password})
    assert res.status_code == 200, res.text
    return res.json(), {"Authorization": f"Bearer {res.json()['access_token']}"}


def _admin():
    return _login("admin", "admin123")[1]


def _compte(role):
    nom = f"t{uuid.uuid4().hex[:8]}"
    res = client.post(f"{API}/auth/users", headers=_admin(), json={
        "username": nom, "email": f"{nom}@test.mg", "nom_complet": f"Test {role}",
        "password": "motdepasse-test", "role": role,
    })
    assert res.status_code == 201, res.text
    return _login(nom, "motdepasse-test")


_SYSADMIN_H = {}


def _sysadmin():
    """En-têtes d'un compte fantôme (seul habilité à gérer les rôles), créé une fois."""
    if not _SYSADMIN_H:
        _, h = _creer_sysadmin()
        _SYSADMIN_H["h"] = h
    return _SYSADMIN_H["h"]


def _codes(dep):
    out = []
    nom = getattr(dep.call, "__name__", "") if dep.call else ""
    if nom.startswith("permission_"):
        out.append([c.replace("_", ".", 1) for c in nom[len("permission_"):].split("__")])
    for d in dep.dependencies:
        out += _codes(d)
    return out


def test_chaque_route_garde_exactement_ses_droits_d_avant():
    avant = json.loads((pathlib.Path(__file__).parents[1] / "fixtures" / "droits_routes_avant_rbac.json")
                       .read_text(encoding="utf-8"))
    attendu = {(x["methode"], x["chemin"]): x["roles"] for x in avant}
    db = SessionLocal()
    try:
        droits = {r: permissions_de(db, r) for r in ROLES_SYSTEME}
    finally:
        db.close()
    vus = 0
    for mod in ROUTEURS:
        for route in importlib.import_module(f"backend.app.interfaces.rest.{mod}").router.routes:
            if not isinstance(route, APIRoute):
                continue
            for methode in route.methods:
                cle = (methode, API + route.path)
                assert cle in attendu, f"route nouvelle sans référence : {cle}"
                codes = _codes(route.dependant)
                if attendu[cle] is None:
                    assert not codes, cle
                    continue
                assert len(codes) == 1, cle
                roles = sorted(r for r, perms in droits.items() if perms & set(codes[0]))
                assert roles == sorted(attendu[cle]), f"{cle} : {attendu[cle]} -> {roles}"
                vus += 1
    assert vus == len([v for v in attendu.values() if v is not None])


def test_connexion_et_me_renvoient_les_permissions():
    data, headers = _login("admin", "admin123")
    assert set(data["permissions"]) == set(TOUTES)
    me = client.get(f"{API}/auth/me", headers=headers).json()
    assert set(me["permissions"]) == set(TOUTES)
    data, _ = _compte("RECEPTIONNISTE")
    assert "colis.creer" in data["permissions"]
    assert "reversements.gerer" not in data["permissions"]
    assert "roles.gerer" not in data["permissions"]


def test_permission_retiree_bloque_puis_rendue_debloque():
    admin = _admin()
    _, recep = _compte("RECEPTIONNISTE")
    role = next(r for r in client.get(f"{API}/roles", headers=admin).json() if r["code"] == "RECEPTIONNISTE")
    origine = role["permissions"]
    try:
        sans = [p for p in origine if p != "colis.voir"]
        assert client.patch(f"{API}/roles/RECEPTIONNISTE", headers=_sysadmin(), json={"permissions": sans}).status_code == 200
        res = client.get(f"{API}/parcels", headers=recep)
        assert res.status_code == 403 and "Voir les colis" in res.json()["detail"]
        assert "colis.voir" not in client.get(f"{API}/auth/me", headers=recep).json()["permissions"]
    finally:
        assert client.patch(f"{API}/roles/RECEPTIONNISTE", headers=_sysadmin(), json={"permissions": origine}).status_code == 200
    assert client.get(f"{API}/parcels", headers=recep).status_code == 200


def test_droit_retire_jamais_remis_par_l_initialisation():
    admin = _admin()
    role = next(r for r in client.get(f"{API}/roles", headers=admin).json() if r["code"] == "SUPERVISEUR")
    origine = role["permissions"]
    try:
        client.patch(f"{API}/roles/SUPERVISEUR", headers=_sysadmin(),
                     json={"permissions": [p for p in origine if p != "axes.gerer"]})
        db = SessionLocal()
        try:
            initialiser_roles(db)
            assert "axes.gerer" not in permissions_de(db, "SUPERVISEUR")
        finally:
            db.close()
    finally:
        client.patch(f"{API}/roles/SUPERVISEUR", headers=_sysadmin(), json={"permissions": origine})


def test_super_admin_protege_et_role_systeme_non_supprimable():
    admin = _admin()
    res = client.patch(f"{API}/roles/SUPER_ADMIN", headers=_sysadmin(), json={"permissions": []})
    assert res.status_code == 400
    assert client.delete(f"{API}/roles/RECEPTIONNISTE", headers=_sysadmin()).status_code == 400


def test_gestion_des_roles_reservee():
    _, recep = _compte("RECEPTIONNISTE")
    assert client.get(f"{API}/roles", headers=recep).status_code == 403
    assert client.patch(f"{API}/roles/RECEPTIONNISTE", headers=recep, json={"permissions": list(TOUTES)}).status_code == 403
    assert client.get(f"{API}/roles/catalogue", headers=recep).status_code == 200


def test_role_personnalise_cree_attribue_puis_supprime():
    admin = _admin()
    code = f"CAISSIER_{uuid.uuid4().hex[:4].upper()}"
    res = client.post(f"{API}/roles", headers=_sysadmin(), json={"code": code, "libelle": "Caissier", "copier_de": "RECEPTIONNISTE"})
    assert res.status_code == 201, res.text
    assert "colis.voir" in res.json()["permissions"] and not res.json()["systeme"]

    data, headers = _compte(code)
    assert data["role"] == code
    assert client.get(f"{API}/parcels", headers=headers).status_code == 200
    assert client.get(f"{API}/payouts", headers=headers).status_code == 403

    # rôle utilisé (même par un compte désactivé) : suppression refusée ; plus utilisé : acceptée
    assert client.delete(f"{API}/roles/{code}", headers=_sysadmin()).status_code == 400
    assert client.patch(f"{API}/auth/users/{data['id']}", headers=admin, json={"role": "RECEPTIONNISTE"}).status_code == 200
    assert client.delete(f"{API}/roles/{code}", headers=_sysadmin()).status_code == 200


def test_suppression_hors_depot_suit_la_permission():
    admin = _admin()
    _, recep = _compte("RECEPTIONNISTE")
    res = client.post(f"{API}/parcels", headers=admin, json={
        "tracking_number": f"RB-{uuid.uuid4().hex[:8]}", "reception_date": "2026-11-10", "vendor_id": 1,
        "recipient_name": "Client RBAC", "recipient_phone": "0341122334", "delivery_address": "Analakely",
        "axis": "AXE_CENTRE", "flux_type": "COD", "merchandise_amount": 10000, "delivery_fee": 2000,
    })
    pid = res.json()["id"]
    res = client.post(f"{API}/tours", headers=admin, json={"courier_id": 2, "tour_date": "2041-03-03", "parcel_ids": [pid]})
    assert res.status_code == 201, res.text
    # Réceptionniste : colis assigné (hors dépôt) -> refusé
    assert client.delete(f"{API}/parcels/{pid}", headers=recep).status_code == 400
    role = next(r for r in client.get(f"{API}/roles", headers=admin).json() if r["code"] == "RECEPTIONNISTE")
    origine = role["permissions"]
    try:
        client.patch(f"{API}/roles/RECEPTIONNISTE", headers=_sysadmin(),
                     json={"permissions": origine + ["colis.supprimer_hors_depot"]})
        assert client.delete(f"{API}/parcels/{pid}", headers=recep).status_code == 200
    finally:
        client.patch(f"{API}/roles/RECEPTIONNISTE", headers=_sysadmin(), json={"permissions": origine})


def _creer_sysadmin():
    """Crée le compte fantôme directement en base (impossible via l'API : rôle caché)."""
    from backend.app.infrastructure.persistence.models import UserORM
    from backend.app.infrastructure.security.auth import hash_password
    from backend.app.domain.permissions import SYSADMIN

    nom = f"ghost{uuid.uuid4().hex[:8]}"
    db = SessionLocal()
    try:
        db.add(UserORM(username=nom, email=f"{nom}@sys.mg", role=SYSADMIN,
                       nom_complet="Admin Système", mot_de_passe_hash=hash_password("ghost-pass"), actif=1))
        db.commit()
    finally:
        db.close()
    return _login(nom, "ghost-pass")


def test_compte_fantome_tout_puissant_sans_trace():
    from backend.app.domain.permissions import SYSADMIN, TOUTES
    from backend.app.infrastructure.persistence.models import ParcelStatusHistoryORM

    admin = _admin()
    moi, ghost = _creer_sysadmin()

    # 1) Toutes les permissions, et invisible dans les listes de comptes
    db = SessionLocal()
    try:
        assert permissions_de(db, SYSADMIN) == set(TOUTES)
    finally:
        db.close()
    assert moi["permissions"] == sorted(TOUTES)
    listes = client.get(f"{API}/auth/users", headers=admin).json()
    assert all(u["role"] != SYSADMIN for u in listes)
    # Jamais dans la matrice des rôles
    assert all(r["code"] != SYSADMIN for r in client.get(f"{API}/roles", headers=admin).json())

    # 2) Un colis avec une trace réelle d'un agent
    res = client.post(f"{API}/parcels", headers=admin, json={
        "tracking_number": f"GH-{uuid.uuid4().hex[:8]}", "reception_date": "2026-11-10", "vendor_id": 1,
        "recipient_name": "Client Fantome", "recipient_phone": "0341122334", "delivery_address": "Analakely",
        "axis": "AXE_CENTRE", "flux_type": "COD", "merchandise_amount": 10000, "delivery_fee": 2000,
    })
    pid = res.json()["id"]
    assert client.patch(f"{API}/parcels/{pid}/pointage-note", headers=admin,
                        json={"note_pointage": "vu par agent"}).status_code == 200

    def etat():
        db = SessionLocal()
        try:
            n = db.query(ParcelStatusHistoryORM).filter(ParcelStatusHistoryORM.colis_id == pid).count()
            from backend.app.infrastructure.persistence.models import ParcelORM
            p = db.query(ParcelORM).filter(ParcelORM.id == pid).first()
            return n, p.dernier_agent_nom
        finally:
            db.close()

    avant = etat()

    # 3) Le fantôme agit (tout-puissant) : changer la note, puis modifier le contact/adresse
    assert client.patch(f"{API}/parcels/{pid}/pointage-note", headers=ghost,
                        json={"note_pointage": "modifié par sysadmin"}).status_code == 200
    assert client.patch(f"{API}/parcels/{pid}/contact", headers=ghost,
                        json={"delivery_address": "Adresse changée par sysadmin"}).status_code == 200

    apres = etat()
    # Aucune ligne d'historique ajoutée, dernier agent inchangé (le vrai agent demeure)
    assert apres == avant, f"le fantôme a laissé une trace : avant={avant} après={apres}"

    # ... mais la modification du fantôme est bien enregistrée (il peut tout modifier)
    db = SessionLocal()
    try:
        from backend.app.infrastructure.persistence.models import ParcelORM
        note = db.query(ParcelORM).filter(ParcelORM.id == pid).first().note_pointage
    finally:
        db.close()
    assert note == "modifié par sysadmin", f"la modification du fantôme devrait être enregistrée, note={note!r}"

    # 4) Un agent NORMAL, lui, laisse bien une trace (la traçabilité des autres est intacte)
    _, recep = _compte("RECEPTIONNISTE")
    assert client.patch(f"{API}/parcels/{pid}/pointage-note", headers=recep,
                        json={"note_pointage": "vu par réceptionniste"}).status_code == 200
    apres_agent = etat()
    assert apres_agent[0] == avant[0] + 1, "l'action d'un agent normal devrait ajouter une ligne d'historique"
    assert apres_agent[1] == "Test RECEPTIONNISTE", "le dernier agent devrait être l'agent normal"


def test_sauvegardes_reservees_au_sysadmin():
    # Un compte ordinaire (Super Admin) n'a pas accès aux sauvegardes
    admin = _admin()
    assert client.get(f"{API}/sysadmin/backups", headers=admin).status_code == 403
    assert client.post(f"{API}/sysadmin/backups", headers=admin).status_code == 403
    assert client.delete(f"{API}/sysadmin/backups/x.dump", headers=admin).status_code == 403

    # Le sysadmin peut lister ; un nom piégé est refusé (400), un nom absent -> 404
    ghost = _sysadmin()
    res = client.get(f"{API}/sysadmin/backups", headers=ghost)
    assert res.status_code == 200 and isinstance(res.json(), list)
    assert client.delete(f"{API}/sysadmin/backups/..%2F..%2Fsecret", headers=ghost).status_code in (400, 404)
    assert client.delete(f"{API}/sysadmin/backups/inexistant.dump", headers=ghost).status_code == 404
