"""Vente partielle au pointage (écran Pointage Terrain, modal « Encaisser ») — base SQLite de test.

Le front enchaîne deux appels :
  1. PATCH /parcels/{id}/contact  {merchandise_amount, observation}
  2. PATCH /parcels/{id}/status   {status, payment_method, encaissement_lieu, montant_encaisse_*}
On rejoue ces deux appels pour chaque statut de départ où le bouton « Encaisser » est proposé.
"""

from datetime import date

import pytest

from backend.app.infrastructure.database.connection import SessionLocal
from backend.app.infrastructure.database.setup_single_test_tour import seed_single_tour_test
from backend.app.infrastructure.persistence.models import ParcelORM
from backend.app.application.use_cases.parcel_use_cases import ParcelUseCases
from backend.app.application.use_cases.tour_use_cases import TourUseCases
from backend.app.application.dtos.parcel_dtos import CreateParcelDTO, UpdateParcelStatusDTO

COD_INITIAL = 150000
FRAIS = 5000
PARTIEL = 100000


def _db():
    seed_single_tour_test()
    return SessionLocal()


def _colis_assigne(db, flux="COD", axis="AXE_CENTRE_1"):
    dto = ParcelUseCases(db).create_parcel(CreateParcelDTO(
        recipient_name="Client partiel",
        recipient_phone="0341234567",
        delivery_address="Analakely, Antananarivo",
        flux_type=flux,
        merchandise_amount=COD_INITIAL,
        delivery_fee=FRAIS,
        axis=axis,
    ))
    TourUseCases(db).create_or_assign_tour(
        courier_id=1, tour_date=date.today().isoformat(), parcel_ids=[dto.id], user_role="SUPER_ADMIN"
    )
    return dto.id


def _vente_partielle(db, pid, statut_cible, lieu="LIVREUR", methode="ESPECES", ref=None):
    uc = ParcelUseCases(db)
    uc.update_parcel_contact(
        parcel_id=pid,
        merchandise_amount=PARTIEL,
        observation=f"Vente partielle ({PARTIEL} Ar) - Reste retourné : 1 paire",
        vente_partielle=True,
    )
    return uc.update_status(pid, UpdateParcelStatusDTO(
        status=statut_cible,
        payment_method=methode,
        partner_reference=ref,
        encaissement_lieu=lieu,
        montant_encaisse_livreur=PARTIEL + FRAIS if lieu == "LIVREUR" else 0,
        montant_encaisse_vendeur=0,
    ))


def _verifier(db, pid, statut):
    db.expire_all()
    p = db.query(ParcelORM).get(pid)
    assert p.statut == statut
    assert p.montant_marchandise == PARTIEL
    assert "Vente partielle" in (p.observation or "")
    # Le COD prévu est conservé et le reste (en Ar) est à rendre à l'expéditeur.
    assert p.montant_marchandise_initial == COD_INITIAL
    assert p.montant_a_retourner == COD_INITIAL - PARTIEL
    assert p.retour_marchandise_confirme is False
    return p


@pytest.mark.parametrize("depart", ["ASSIGNE", "EN_COURS"])
def test_vente_partielle_depuis_statut_actionnable(depart):
    db = _db()
    try:
        pid = _colis_assigne(db)
        if depart == "EN_COURS":
            ParcelUseCases(db).update_status(pid, UpdateParcelStatusDTO(status="EN_COURS"))
        _vente_partielle(db, pid, "LIVRE_ENCAISSE")
        _verifier(db, pid, "LIVRE_ENCAISSE")
    finally:
        db.close()


def _reporter(db, pid):
    uc = ParcelUseCases(db)
    uc.update_status(pid, UpdateParcelStatusDTO(status="EN_COURS"))
    uc.update_status(pid, UpdateParcelStatusDTO(
        status="REPORTE", reschedule_date=date.today().isoformat(), incident_reason="Client absent"
    ))


def test_colis_reporte_ne_peut_pas_etre_encaisse_directement():
    """FSM : REPORTE -> LIVRE_ENCAISSE interdit (il faut réassigner). Le front masque donc « Encaisser »."""
    from backend.app.domain.exceptions import InvalidStateTransitionException
    db = _db()
    try:
        pid = _colis_assigne(db)
        _reporter(db, pid)
        with pytest.raises(InvalidStateTransitionException):
            _vente_partielle(db, pid, "LIVRE_ENCAISSE")
    finally:
        db.close()


def test_colis_reporte_puis_reassigne_vente_partielle_ok():
    db = _db()
    try:
        pid = _colis_assigne(db)
        _reporter(db, pid)
        ParcelUseCases(db).reassign_parcel(pid, 1, tour_date=date.today().isoformat())
        _vente_partielle(db, pid, "LIVRE_ENCAISSE")
        _verifier(db, pid, "LIVRE_ENCAISSE")
    finally:
        db.close()


def test_vente_partielle_colis_sous_traite():
    db = _db()
    try:
        pid = _colis_assigne(db)
        ParcelUseCases(db).update_status(pid, UpdateParcelStatusDTO(
            status="SOUS_TRAITE", partner_name="Cotisse", partner_reference="REC-1", partner_fee=0
        ))
        _vente_partielle(db, pid, "ENCAISSE")
        _verifier(db, pid, "ENCAISSE")
    finally:
        db.close()


def test_colis_livre_autres_champs_restent_verrouilles():
    from backend.app.domain.exceptions import BusinessRuleViolationException
    db = _db()
    try:
        pid = _colis_assigne(db)
        ParcelUseCases(db).update_status(pid, UpdateParcelStatusDTO(status="LIVRE"))
        with pytest.raises(BusinessRuleViolationException):
            ParcelUseCases(db).update_parcel_contact(parcel_id=pid, delivery_address="Ivato")
    finally:
        db.close()


def test_vente_partielle_apres_livre():
    db = _db()
    try:
        pid = _colis_assigne(db)
        ParcelUseCases(db).update_status(pid, UpdateParcelStatusDTO(status="LIVRE"))
        _vente_partielle(db, pid, "ENCAISSE")
        _verifier(db, pid, "ENCAISSE")
    finally:
        db.close()


def test_vente_partielle_encaissement_au_quai_mobile_money():
    db = _db()
    try:
        pid = _colis_assigne(db)
        _vente_partielle(db, pid, "LIVRE_ENCAISSE", lieu="SIEGE", methode="MVOLA", ref="MV-123")
        _verifier(db, pid, "LIVRE_ENCAISSE")
    finally:
        db.close()


def test_vente_partielle_montant_superieur_au_cod_refuse():
    from backend.app.domain.exceptions import BusinessRuleViolationException
    db = _db()
    try:
        pid = _colis_assigne(db)
        with pytest.raises(BusinessRuleViolationException):
            ParcelUseCases(db).update_parcel_contact(
                parcel_id=pid, merchandise_amount=COD_INITIAL + 1, observation="x", vente_partielle=True
            )
    finally:
        db.close()


def test_vente_partielle_deux_corrections_repartent_du_cod_initial():
    db = _db()
    try:
        pid = _colis_assigne(db)
        uc = ParcelUseCases(db)
        uc.update_parcel_contact(parcel_id=pid, merchandise_amount=100000, observation="a", vente_partielle=True)
        dto = uc.update_parcel_contact(parcel_id=pid, merchandise_amount=120000, observation="b", vente_partielle=True)
        assert dto.montant_marchandise_initial == COD_INITIAL
        assert dto.montant_a_retourner == COD_INITIAL - 120000
    finally:
        db.close()


def test_correction_simple_du_montant_ne_cree_pas_de_retour():
    """Sans vente_partielle, corriger le COD à la baisse reste une simple correction."""
    db = _db()
    try:
        pid = _colis_assigne(db)
        dto = ParcelUseCases(db).update_parcel_contact(parcel_id=pid, merchandise_amount=100000)
        assert dto.montant_a_retourner == 0
        assert dto.montant_marchandise_initial is None
    finally:
        db.close()


def test_confirmation_du_retour_et_reversement_inchange():
    from backend.app.application.use_cases.payout_use_cases import PayoutUseCases
    from backend.app.domain.exceptions import BusinessRuleViolationException
    db = _db()
    try:
        pid = _colis_assigne(db)
        _vente_partielle(db, pid, "LIVRE_ENCAISSE")
        # L'argent reversé reste calculé sur le montant vendu, comme avant.
        orm = db.query(ParcelORM).get(pid)
        assert PayoutUseCases._parcel_breakdown(orm)["merchandise_to_reverse"] == PARTIEL

        uc = ParcelUseCases(db)
        dto = uc.confirm_return_amount(pid)
        assert dto.retour_marchandise_confirme is True
        assert dto.montant_a_retourner == COD_INITIAL - PARTIEL
        with pytest.raises(BusinessRuleViolationException):
            uc.confirm_return_amount(pid)
    finally:
        db.close()


def test_remise_a_l_expediteur_apres_le_retour_au_bureau():
    from backend.app.domain.exceptions import BusinessRuleViolationException
    db = _db()
    try:
        pid = _colis_assigne(db)
        _vente_partielle(db, pid, "LIVRE_ENCAISSE")
        uc = ParcelUseCases(db)
        with pytest.raises(BusinessRuleViolationException):
            uc.hand_back_to_sender(pid)
        uc.confirm_return_amount(pid)
        dto = uc.hand_back_to_sender(pid, user_nom="Rakoto")
        assert dto.marchandise_rendue_at and dto.marchandise_rendue_par == "Rakoto"
        with pytest.raises(BusinessRuleViolationException):
            uc.hand_back_to_sender(pid)
    finally:
        db.close()


def test_confirmation_refusee_sans_marchandise_a_retourner():
    from backend.app.domain.exceptions import BusinessRuleViolationException
    db = _db()
    try:
        pid = _colis_assigne(db)
        with pytest.raises(BusinessRuleViolationException):
            ParcelUseCases(db).confirm_return_amount(pid)
    finally:
        db.close()


def test_reversement_en_attente_affiche_la_marchandise_a_retourner():
    from backend.app.application.use_cases.payout_use_cases import PayoutUseCases
    db = _db()
    try:
        pid = _colis_assigne(db)
        _vente_partielle(db, pid, "LIVRE_ENCAISSE")
        vendor_id = db.query(ParcelORM).get(pid).vendeur_id

        def _resume():
            resumes = PayoutUseCases(db).get_pending_payouts(vendor_id=vendor_id)
            return next(r for r in resumes if any(c.id == pid for c in r.eligible_parcels))

        r = _resume()
        ligne = next(c for c in r.eligible_parcels if c.id == pid)
        assert ligne.montant_a_retourner == COD_INITIAL - PARTIEL
        assert ligne.retour_marchandise_confirme is False
        assert r.total_marchandise_a_retourner >= COD_INITIAL - PARTIEL
        # L'argent reste calculé sur le vendu uniquement.
        assert ligne.merchandise_to_reverse == PARTIEL

        avant = r.total_marchandise_a_retourner
        ParcelUseCases(db).confirm_return_amount(pid)
        db.expire_all()
        # Revenue au bureau mais pas encore rendue : toujours due à l'expéditeur.
        assert _resume().total_marchandise_a_retourner == avant
        ParcelUseCases(db).hand_back_to_sender(pid)
        db.expire_all()
        r2 = _resume()
        assert r2.total_marchandise_a_retourner == avant - (COD_INITIAL - PARTIEL)
        assert r2.total_marchandise_a_reverser == r.total_marchandise_a_reverser
    finally:
        db.close()
