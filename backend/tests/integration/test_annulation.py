"""Statut ANNULE : colis remis au quai, affiché pour information, jamais compté.

- la tournée ne réclame rien au livreur pour un colis annulé ;
- le reversement expéditeur ne le reverse pas et ne réclame pas ses frais ;
- l'historique garde son COD et ses frais pour le rapprochement ;
- le colis reste rattaché à sa tournée (relevé) mais ne peut plus changer de statut.
"""

import uuid

from fastapi.testclient import TestClient

from backend.app.main import app

client = TestClient(app)


def _headers():
    res = client.post("/api/v1/auth/login", json={"username": "admin", "password": "admin123"})
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _colis(headers, merchandise=40000, fee=5000):
    res = client.post(
        "/api/v1/parcels",
        json={
            "tracking_number": f"ANN-{uuid.uuid4().hex[:10]}",
            "reception_date": "2026-11-10",
            "vendor_id": 1,
            "recipient_name": "Client Annulation",
            "recipient_phone": "0341122334",
            "delivery_address": "Analakely",
            "axis": "AXE_CENTRE",
            "flux_type": "COD",
            "merchandise_amount": merchandise,
            "delivery_fee": fee,
        },
        headers=headers,
    )
    assert res.status_code == 201, res.text
    return res.json()["id"]


def _date_unique():
    n = uuid.uuid4().int
    return f"{2040 + n % 50:04d}-{n % 12 + 1:02d}-{n % 28 + 1:02d}"


def test_colis_annule_en_tournee_n_est_compte_nulle_part():
    headers = _headers()
    livre_id = _colis(headers, 20000, 3000)
    annule_id = _colis(headers, 40000, 5000)

    tour = client.post(
        "/api/v1/tours",
        json={"courier_id": 2, "tour_date": _date_unique(), "parcel_ids": [livre_id, annule_id]},
        headers=headers,
    )
    assert tour.status_code == 201, tour.text
    tour_id = tour.json()["id"]
    assert client.post(f"/api/v1/tours/{tour_id}/start", headers=headers).status_code == 200

    ok = client.patch(
        f"/api/v1/parcels/{livre_id}/status",
        json={"status": "ENCAISSE", "payment_method": "ESPECES"},
        headers=headers,
    )
    assert ok.status_code == 200, ok.text

    # Motif obligatoire
    sans_motif = client.patch(f"/api/v1/parcels/{annule_id}/status", json={"status": "ANNULE"}, headers=headers)
    assert sans_motif.status_code == 400

    res = client.patch(
        f"/api/v1/parcels/{annule_id}/status",
        json={"status": "ANNULE", "incident_reason": "Commande annulée par l'expéditeur"},
        headers=headers,
    )
    assert res.status_code == 200, res.text
    annule = res.json()
    assert annule["status"] == "ANNULE"
    # Montants conservés pour l'affichage, rien d'encaissé
    assert annule["merchandise_amount"] == 40000
    assert annule["delivery_fee"] == 5000
    assert (annule.get("montant_encaisse_livreur") or 0) == 0
    # Toujours rattaché à sa tournée : il figure sur le relevé
    assert annule["tour_id"] == tour_id

    # Historique : COD et frais notés pour le rapprochement
    historique = client.get(f"/api/v1/parcels/{annule_id}/history", headers=headers).json()
    ligne = next(h for h in historique if h.get("statut_nouveau") == "ANNULE")
    assert "40000 Ar" in ligne["details"] and "5000 Ar" in ligne["details"]
    assert "non comptés" in ligne["details"]

    # Statut final : aucune remise en circulation (le retour au dépôt, réservé au SUPER_ADMIN,
    # est vérifié dans test_seul_l_admin_remet_au_depot_un_colis_annule)
    for cible in ("ASSIGNE", "RETOUR_BOUTIQUE", "LIVRE"):
        r = client.patch(
            f"/api/v1/parcels/{annule_id}/status",
            json={"status": cible, "courier_id": 2},
            headers=headers,
        )
        assert r.status_code == 400, (cible, r.text)

    # Relevé de tournée : le colis annulé est listé mais le dû au quai ne compte que le colis encaissé
    detail = client.get(f"/api/v1/tours/{tour_id}", headers=headers).json()
    assert annule_id in [p["id"] for p in detail["parcels"]]
    close = client.post(
        f"/api/v1/tours/{tour_id}/close",
        json={"cash_and_mobile_remitted": 23000},
        headers=headers,
    )
    assert close.status_code == 200, close.text
    assert close.json()["theoretical_total"] == 23000
    assert close.json()["discrepancy"] == 0

    # La clôture de tournée ne touche pas au colis annulé
    apres = client.get(f"/api/v1/parcels/{annule_id}", headers=headers).json()
    assert apres["status"] == "ANNULE"

    # Reversement : ni reversé, ni frais réclamés
    pending = client.get("/api/v1/payouts/pending?vendor_id=1", headers=headers).json()
    ids = [p["id"] for v in pending for p in v.get("eligible_parcels", [])]
    assert annule_id not in ids


def test_colis_au_depot_peut_etre_annule():
    headers = _headers()
    colis_id = _colis(headers)
    res = client.patch(
        f"/api/v1/parcels/{colis_id}/status",
        json={"status": "ANNULE", "incident_reason": "Doublon"},
        headers=headers,
    )
    assert res.status_code == 200, res.text
    assert res.json()["status"] == "ANNULE"
    assert res.json()["tour_id"] is None


def test_colis_livre_ne_peut_pas_etre_annule():
    headers = _headers()
    colis_id = _colis(headers)
    tour = client.post(
        "/api/v1/tours",
        json={"courier_id": 2, "tour_date": _date_unique(), "parcel_ids": [colis_id]},
        headers=headers,
    ).json()
    client.post(f"/api/v1/tours/{tour['id']}/start", headers=headers)
    assert client.patch(f"/api/v1/parcels/{colis_id}/status", json={"status": "LIVRE"}, headers=headers).status_code == 200
    res = client.patch(
        f"/api/v1/parcels/{colis_id}/status",
        json={"status": "ANNULE", "incident_reason": "Trop tard"},
        headers=headers,
    )
    assert res.status_code == 400


def test_refus_garde_cod_et_frais_dans_l_historique():
    headers = _headers()
    colis_id = _colis(headers, 30000, 4000)
    tour = client.post(
        "/api/v1/tours",
        json={"courier_id": 2, "tour_date": _date_unique(), "parcel_ids": [colis_id]},
        headers=headers,
    ).json()
    client.post(f"/api/v1/tours/{tour['id']}/start", headers=headers)
    res = client.patch(
        f"/api/v1/parcels/{colis_id}/status",
        json={"status": "ANNULE_RETOUR", "incident_reason": "Client absent | Frais à réclamer chez l'expéditeur : 4 000 Ar"},
        headers=headers,
    )
    assert res.status_code == 200, res.text
    historique = client.get(f"/api/v1/parcels/{colis_id}/history", headers=headers).json()
    ligne = next(h for h in historique if h.get("statut_nouveau") == "ANNULE_RETOUR")
    assert "30000 Ar" in ligne["details"] and "4000 Ar" in ligne["details"]
    # Le refus garde sa règle : ses frais restent réclamés à l'expéditeur
    assert "non comptés" not in ligne["details"]


def _compte_role(headers_admin, role):
    nom = f"t{uuid.uuid4().hex[:8]}"
    res = client.post(
        "/api/v1/auth/users",
        json={"username": nom, "email": f"{nom}@test.mg", "nom_complet": f"Test {role}",
              "password": "motdepasse-test", "role": role},
        headers=headers_admin,
    )
    assert res.status_code == 201, res.text
    login = client.post("/api/v1/auth/login", json={"username": nom, "password": "motdepasse-test"})
    assert login.status_code == 200
    return {"Authorization": f"Bearer {login.json()['access_token']}"}


def test_colis_annule_peut_etre_retourne_a_l_expediteur():
    headers = _headers()
    colis_id = _colis(headers, 40000, 5000)
    tour = client.post(
        "/api/v1/tours",
        json={"courier_id": 2, "tour_date": _date_unique(), "parcel_ids": [colis_id]},
        headers=headers,
    ).json()
    client.post(f"/api/v1/tours/{tour['id']}/start", headers=headers)
    annule = client.patch(
        f"/api/v1/parcels/{colis_id}/status",
        json={"status": "ANNULE", "incident_reason": "Commande annulée"},
        headers=headers,
    )
    assert annule.status_code == 200, annule.text

    retour = client.patch(
        f"/api/v1/parcels/{colis_id}/status",
        json={"status": "RETOUR_EXPEDITEUR"},
        headers=headers,
    )
    assert retour.status_code == 200, retour.text
    data = retour.json()
    assert data["status"] == "RETOUR_EXPEDITEUR"
    # Toujours financièrement neutre, comme ANNULE
    assert data["montant_encaisse_livreur"] in (0, None, 0.0)
    assert data["montant_encaisse_vendeur"] in (0, None, 0.0)

    # Aucune autre suite que le retour au dépôt par l'admin
    suite = client.patch(f"/api/v1/parcels/{colis_id}/status", json={"status": "LIVRE"}, headers=headers)
    assert suite.status_code == 400


def test_seul_l_admin_remet_au_depot_un_colis_annule():
    """Décision du 18/12/2026 : un colis annulé peut revenir au dépôt, mais seulement par l'admin."""
    admin = _headers()
    for role in ("SUPERVISEUR", "RECEPTIONNISTE"):
        colis_id = _colis(admin, 40000, 5000)
        res = client.patch(f"/api/v1/parcels/{colis_id}/status",
                           json={"status": "ANNULE", "incident_reason": "Commande annulée"}, headers=admin)
        assert res.status_code == 200, res.text
        autre = _compte_role(admin, role)
        refus = client.patch(f"/api/v1/parcels/{colis_id}/status", json={"status": "EN_DEPOT"}, headers=autre)
        assert refus.status_code in (400, 403), (role, refus.text)
        assert client.get(f"/api/v1/parcels/{colis_id}", headers=admin).json()["status"] == "ANNULE"
    ok = client.patch(f"/api/v1/parcels/{colis_id}/status", json={"status": "EN_DEPOT"}, headers=admin)
    assert ok.status_code == 200, ok.text
    assert ok.json()["status"] == "EN_DEPOT"


def test_refus_ne_peut_pas_devenir_retour_expediteur():
    headers = _headers()
    colis_id = _colis(headers, 30000, 4000)
    tour = client.post(
        "/api/v1/tours",
        json={"courier_id": 2, "tour_date": _date_unique(), "parcel_ids": [colis_id]},
        headers=headers,
    ).json()
    client.post(f"/api/v1/tours/{tour['id']}/start", headers=headers)
    client.patch(
        f"/api/v1/parcels/{colis_id}/status",
        json={"status": "ANNULE_RETOUR", "incident_reason": "Refusé"},
        headers=headers,
    )
    res = client.patch(f"/api/v1/parcels/{colis_id}/status", json={"status": "RETOUR_EXPEDITEUR"}, headers=headers)
    assert res.status_code == 400


def test_refus_peut_etre_retourne_boutique_et_reste_facture():
    headers = _headers()
    colis_id = _colis(headers, 30000, 4000)
    tour = client.post(
        "/api/v1/tours",
        json={"courier_id": 2, "tour_date": _date_unique(), "parcel_ids": [colis_id]},
        headers=headers,
    ).json()
    client.post(f"/api/v1/tours/{tour['id']}/start", headers=headers)
    client.patch(
        f"/api/v1/parcels/{colis_id}/status",
        json={"status": "ANNULE_RETOUR", "incident_reason": "Refusé | Frais à réclamer chez l'expéditeur : 4 000 Ar"},
        headers=headers,
    )
    res = client.patch(f"/api/v1/parcels/{colis_id}/status", json={"status": "RETOUR_BOUTIQUE"}, headers=headers)
    assert res.status_code == 200, res.text
    assert res.json()["status"] == "RETOUR_BOUTIQUE"
    # Statut terminal
    suite = client.patch(f"/api/v1/parcels/{colis_id}/status", json={"status": "EN_DEPOT"}, headers=headers)
    assert suite.status_code == 400


def test_retour_expediteur_et_retour_boutique_suivent_leur_propre_permission():
    admin = _headers()
    colis_id = _colis(admin, 20000, 3000)
    tour = client.post(
        "/api/v1/tours",
        json={"courier_id": 2, "tour_date": _date_unique(), "parcel_ids": [colis_id]},
        headers=admin,
    ).json()
    client.post(f"/api/v1/tours/{tour['id']}/start", headers=admin)
    client.patch(
        f"/api/v1/parcels/{colis_id}/status",
        json={"status": "ANNULE", "incident_reason": "Commande annulée"},
        headers=admin,
    )

    # Un Réceptionniste n'a pas colis.retour_expediteur par défaut : refusé
    recep = _compte_role(admin, "RECEPTIONNISTE")
    refuse = client.patch(f"/api/v1/parcels/{colis_id}/status", json={"status": "RETOUR_EXPEDITEUR"}, headers=recep)
    assert refuse.status_code == 403

    # Un Superviseur l'a par défaut : autorisé
    superviseur = _compte_role(admin, "SUPERVISEUR")
    ok = client.patch(f"/api/v1/parcels/{colis_id}/status", json={"status": "RETOUR_EXPEDITEUR"}, headers=superviseur)
    assert ok.status_code == 200, ok.text
