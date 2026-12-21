"""Colis province : photo des coordonnées du chauffeur et trace de son envoi à l'expéditeur.

Objectif métier : ne plus oublier d'envoyer les coordonnées du chauffeur à l'expéditeur.
"""

import pytest

from backend.app.application.dtos.parcel_dtos import CreateParcelDTO
from backend.app.application.use_cases.parcel_use_cases import ParcelUseCases
from backend.app.domain.exceptions import BusinessRuleViolationException
from backend.app.infrastructure.database.connection import SessionLocal
from backend.app.infrastructure.database.setup_single_test_tour import seed_single_tour_test
from backend.app.infrastructure.persistence.models import ParcelORM

PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="


def _colis(db, province=True):
    pid = ParcelUseCases(db).create_parcel(CreateParcelDTO(
        recipient_name="Client province",
        recipient_phone="0341234567",
        delivery_address="Antsirabe",
        flux_type="COD",
        merchandise_amount=0,
        delivery_fee=3000,
        axis="AXE_CENTRE_1",
    )).id
    if province:
        orm = db.query(ParcelORM).get(pid)
        orm.type_flux = "PROVINCE"
        db.commit()
    return pid


def _db():
    seed_single_tour_test()
    return SessionLocal()


def test_photo_refusee_sur_colis_non_province():
    db = _db()
    try:
        pid = _colis(db, province=False)
        with pytest.raises(BusinessRuleViolationException):
            ParcelUseCases(db).save_driver_photo(pid, PNG)
    finally:
        db.close()


@pytest.mark.parametrize("image", ["pas une image", "data:text/html;base64,AAAA", "data:image/png;base64,@@@@"])
def test_photo_invalide_refusee(image):
    db = _db()
    try:
        pid = _colis(db)
        with pytest.raises(BusinessRuleViolationException):
            ParcelUseCases(db).save_driver_photo(pid, image)
    finally:
        db.close()


def test_photo_puis_envoi_a_l_expediteur_sont_traces():
    db = _db()
    try:
        pid = _colis(db)
        uc = ParcelUseCases(db)

        dto = uc.save_driver_photo(pid, PNG, user_nom="Agent Test")
        assert dto.photo_chauffeur_prise is True
        assert dto.chauffeur_envoye_at is None
        assert uc.get_driver_photo(pid) == PNG

        dto = uc.mark_driver_sent(pid, user_nom="Agent Test")
        assert dto.chauffeur_envoye_at
        assert dto.chauffeur_envoye_par == "Agent Test"
        with pytest.raises(BusinessRuleViolationException):
            uc.mark_driver_sent(pid, user_nom="Agent Test")
    finally:
        db.close()


def test_nouvelle_photo_remet_l_envoi_a_zero():
    db = _db()
    try:
        pid = _colis(db)
        uc = ParcelUseCases(db)
        uc.save_driver_photo(pid, PNG)
        uc.mark_driver_sent(pid, user_nom="Agent")
        dto = uc.save_driver_photo(pid, PNG)
        assert dto.chauffeur_envoye_at is None
        assert dto.chauffeur_envoye_par is None
    finally:
        db.close()


def test_envoi_refuse_sans_rien_a_envoyer():
    db = _db()
    try:
        pid = _colis(db)
        with pytest.raises(BusinessRuleViolationException):
            ParcelUseCases(db).mark_driver_sent(pid)
    finally:
        db.close()


def test_photo_absente_renvoie_none():
    db = _db()
    try:
        pid = _colis(db)
        assert ParcelUseCases(db).get_driver_photo(pid) is None
    finally:
        db.close()
