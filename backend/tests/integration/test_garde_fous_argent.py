"""Garde-fous sur l'argent (campagne de tests métier du 18/12/2026), base SQLite de test :
1. pas de reversement d'un colis non livré ou annulé ;
2. une tournée ne se clôture qu'une fois (une seule dette) et n'est jamais rouverte ;
3. pas de clôture tant qu'un colis est encore chez le livreur ;
4. pas de suppression d'un colis encaissé ou reversé ;
5. un colis reversé ne repart plus en circulation.
"""

from datetime import date

import pytest

from backend.app.application.dtos.other_dtos import CloseTourDTO
from backend.app.application.dtos.parcel_dtos import CreateParcelDTO, UpdateParcelStatusDTO
from backend.app.application.dtos.payout_dtos import CreatePayoutDTO
from backend.app.application.use_cases.parcel_use_cases import ParcelUseCases
from backend.app.application.use_cases.payout_use_cases import PayoutUseCases
from backend.app.application.use_cases.tour_use_cases import TourUseCases
from backend.app.domain.exceptions import DomainException
from backend.app.infrastructure.database.connection import SessionLocal
from backend.app.infrastructure.database.setup_single_test_tour import seed_single_tour_test
from backend.app.infrastructure.persistence.models import (
    CourierDebtORM,
    CourierORM,
    ParcelORM,
    TourORM,
    VendorORM,
)

AUJOURDHUI = date.today().isoformat()


@pytest.fixture
def db():
    seed_single_tour_test()
    s = SessionLocal()
    try:
        yield s
    finally:
        s.close()


def _vendeur(db):
    return db.query(VendorORM).first().id


def _livreur(db):
    return db.query(CourierORM).filter(CourierORM.actif == 1).first().id


def _colis(db, vendeur_id):
    return ParcelUseCases(db).create_parcel(CreateParcelDTO(
        vendor_id=vendeur_id, recipient_name="Client QA", recipient_phone="0341234567",
        delivery_address="Analakely", merchandise_amount=20000, delivery_fee=5000,
    )).id


def _en_cours(db, pid, livreur_id):
    tours = TourUseCases(db)
    t = tours.create_or_assign_tour(courier_id=livreur_id, tour_date=AUJOURDHUI, parcel_ids=[pid])
    tours.start_tour(t.id)
    db.expire_all()
    return t.id


def _statut(db, pid, statut, **kw):
    ParcelUseCases(db).update_status(pid, UpdateParcelStatusDTO(status=statut, **kw))
    db.expire_all()


def test_reversement_refuse_un_colis_au_depot_ou_annule(db):
    v = _vendeur(db)
    au_depot = _colis(db, v)
    annule = _colis(db, v)
    _statut(db, annule, "ANNULE", incident_reason="Commande annulée")
    for pid in (au_depot, annule):
        with pytest.raises(DomainException):
            PayoutUseCases(db).create_payout(CreatePayoutDTO(vendor_id=v, parcel_ids=[pid], payment_mode="ESPECES"))
        db.rollback()
        assert db.query(ParcelORM).get(pid).statut_reversement != "REVERSE"


def test_tournee_cloturee_une_seule_fois_et_jamais_rouverte(db):
    v, liv = _vendeur(db), _livreur(db)
    pid = _colis(db, v)
    tid = _en_cours(db, pid, liv)
    _statut(db, pid, "LIVRE_ENCAISSE", payment_method="ESPECES")
    tours = TourUseCases(db)
    tours.close_tour(tid, CloseTourDTO(cash_and_mobile_remitted=20000))  # 5 000 Ar manquants
    db.expire_all()
    with pytest.raises(DomainException):
        tours.close_tour(tid, CloseTourDTO(cash_and_mobile_remitted=20000))
    db.rollback()
    assert db.query(CourierDebtORM).filter(CourierDebtORM.tournee_id == tid).count() == 1

    # Un nouveau colis pour le même livreur le même jour va dans une NOUVELLE tournée
    autre = _colis(db, v)
    t2 = tours.create_or_assign_tour(courier_id=liv, tour_date=AUJOURDHUI, parcel_ids=[autre])
    db.expire_all()
    assert t2.id != tid
    assert db.query(TourORM).get(tid).statut == "CLOTURE"


def test_cloture_refusee_si_un_colis_est_encore_chez_le_livreur(db):
    v, liv = _vendeur(db), _livreur(db)
    pid = _colis(db, v)
    tid = _en_cours(db, pid, liv)
    with pytest.raises(DomainException):
        TourUseCases(db).close_tour(tid, CloseTourDTO(cash_and_mobile_remitted=0))
    db.rollback()
    assert db.query(TourORM).get(tid).statut != "CLOTURE"


def test_suppression_interdite_pour_un_colis_encaisse_ou_reverse(db):
    v, liv = _vendeur(db), _livreur(db)
    encaisse = _colis(db, v)
    _en_cours(db, encaisse, liv)
    _statut(db, encaisse, "LIVRE_ENCAISSE", payment_method="ESPECES")
    uc = ParcelUseCases(db)
    with pytest.raises(DomainException):
        uc.delete_parcel(encaisse, user_role="SUPER_ADMIN", peut_supprimer_hors_depot=True)
    db.rollback()
    with pytest.raises(DomainException):
        uc.delete_parcels([encaisse], user_role="SUPER_ADMIN", peut_supprimer_hors_depot=True)
    db.rollback()
    assert db.query(ParcelORM).get(encaisse) is not None

    # Un colis encore au dépôt reste supprimable
    au_depot = _colis(db, v)
    uc.delete_parcel(au_depot, user_role="SUPER_ADMIN", peut_supprimer_hors_depot=True)


def test_colis_refuse_reverse_ne_repart_plus_en_circulation(db):
    v, liv = _vendeur(db), _livreur(db)
    pid = _colis(db, v)
    _en_cours(db, pid, liv)
    _statut(db, pid, "ANNULE_RETOUR", incident_reason="Refus client")
    # Un colis encaissé dans le même reversement : le net reste positif (20 000 − 5 000)
    encaisse = _colis(db, v)
    _en_cours(db, encaisse, liv)
    _statut(db, encaisse, "LIVRE_ENCAISSE", payment_method="ESPECES")
    PayoutUseCases(db).create_payout(CreatePayoutDTO(vendor_id=v, parcel_ids=[pid, encaisse], payment_mode="ESPECES"))
    db.expire_all()
    assert db.query(ParcelORM).get(pid).statut_reversement == "REVERSE"

    uc = ParcelUseCases(db)
    with pytest.raises(DomainException):
        uc.update_status(pid, UpdateParcelStatusDTO(status="EN_DEPOT"))
    db.rollback()
    with pytest.raises(DomainException):
        uc.return_to_depot(pid, reason="test")
    db.rollback()
    assert db.query(ParcelORM).get(pid).statut == "ANNULE_RETOUR"
    # Son issue finale (retour à la boutique) reste possible
    uc.update_status(pid, UpdateParcelStatusDTO(status="RETOUR_BOUTIQUE"))


def test_montants_d_un_colis_reverse_verrouilles_en_edition_admin(db):
    v, liv = _vendeur(db), _livreur(db)
    pid = _colis(db, v)
    _en_cours(db, pid, liv)
    _statut(db, pid, "LIVRE_ENCAISSE", payment_method="ESPECES")
    PayoutUseCases(db).create_payout(CreatePayoutDTO(vendor_id=v, parcel_ids=[pid], payment_mode="ESPECES"))
    db.expire_all()
    uc = ParcelUseCases(db)
    with pytest.raises(DomainException):
        uc.admin_edit_parcel(pid, merchandise_amount=1)
    db.rollback()
    with pytest.raises(DomainException):
        uc.admin_edit_parcel(pid, delivery_fee=0)
    db.rollback()
    assert db.query(ParcelORM).get(pid).montant_marchandise == 20000
    # Montants renvoyés inchangés + correction du téléphone : accepté
    uc.admin_edit_parcel(pid, merchandise_amount=20000, delivery_fee=5000, recipient_phone="0347654321")


# ---------- Contrôles de saisie ----------

def _dto(v, **kw):
    d = dict(vendor_id=v, recipient_name="Client QA", recipient_phone="0341234567",
             delivery_address="Analakely", merchandise_amount=20000, delivery_fee=5000)
    d.update(kw)
    return CreateParcelDTO(**d)


@pytest.mark.parametrize("champs", [
    {"delivery_fee": -1000},
    {"merchandise_amount": 10**12},
    {"delivery_fee": 10**9},
    {"reschedule_date": "2020-01-01"},
    {"reschedule_date": "2026-02-30"},
])
def test_creation_refuse_les_saisies_aberrantes(db, champs):
    with pytest.raises(DomainException):
        ParcelUseCases(db).create_parcel(_dto(_vendeur(db), **champs))


def test_creation_refuse_un_bordereau_en_doublon(db):
    uc = ParcelUseCases(db)
    uc.create_parcel(_dto(_vendeur(db), tracking_number="QA-DOUBLON"))
    with pytest.raises(DomainException):
        uc.create_parcel(_dto(_vendeur(db), tracking_number="QA-DOUBLON"))


def test_report_refuse_une_date_passee(db):
    v, liv = _vendeur(db), _livreur(db)
    pid = _colis(db, v)
    _en_cours(db, pid, liv)
    with pytest.raises(DomainException):
        _statut(db, pid, "REPORTE", reschedule_date="2020-01-01", incident_reason="Client absent")
    db.rollback()
    _statut(db, pid, "REPORTE", reschedule_date=AUJOURDHUI, incident_reason="Client absent")


def test_reversement_refuse_un_canal_inconnu_ou_une_indemnisation_negative(db):
    v, liv = _vendeur(db), _livreur(db)
    pid = _colis(db, v)
    _en_cours(db, pid, liv)
    _statut(db, pid, "LIVRE_ENCAISSE", payment_method="ESPECES")
    for dto in (CreatePayoutDTO(vendor_id=v, parcel_ids=[pid], payment_mode="BITCOIN"),
                CreatePayoutDTO(vendor_id=v, parcel_ids=[pid], payment_mode="ESPECES", indemnisation_litiges=-1)):
        with pytest.raises(DomainException):
            PayoutUseCases(db).create_payout(dto)
        db.rollback()
