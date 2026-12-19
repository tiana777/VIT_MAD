"""Classement automatique du flux à la création d'un colis (saisie et import), base SQLite de test.

Le flux envoyé par l'écran ou le fichier n'est qu'une indication : le serveur applique
determiner_flux (PROVINCE > ENTREPRISE > SIMPLE > COD) et la fiche expéditeur fait foi.
"""

import pytest

from backend.app.application.dtos.parcel_dtos import CreateParcelDTO
from backend.app.application.use_cases.parcel_use_cases import ParcelUseCases
from backend.app.domain.exceptions import BusinessRuleViolationException
from backend.app.infrastructure.database.connection import SessionLocal
from backend.app.infrastructure.database.setup_single_test_tour import seed_single_tour_test
from backend.app.infrastructure.persistence.models import VendorORM


@pytest.fixture
def db():
    seed_single_tour_test()
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()


def _creer(db, **champs):
    base = dict(
        recipient_name="Client test",
        recipient_phone="0341234567",
        delivery_address="Analakely",
        axis="AXE_CENTRE_1",
        delivery_fee=3000,
    )
    base.update(champs)
    return ParcelUseCases(db).create_parcel(CreateParcelDTO(**base))


def test_marchandise_nulle_classee_simple_meme_si_cod_indique(db):
    colis = _creer(db, flux_type="COD", merchandise_amount=0)
    assert colis.flux_type == "SIMPLE"


def test_marchandise_positive_classee_cod_meme_si_simple_indique(db):
    colis = _creer(db, flux_type="SIMPLE", merchandise_amount=15000)
    assert colis.flux_type == "COD"


def test_import_sans_flux_classe_selon_la_marchandise(db):
    assert _creer(db, flux_type="", merchandise_amount=0).flux_type == "SIMPLE"
    assert _creer(db, flux_type="", merchandise_amount=8000).flux_type == "COD"


def test_fiche_expediteur_entreprise_fait_foi(db):
    vendeur = VendorORM(nom="Société Test SA", type_expediteur="ENTREPRISE", actif=1)
    db.add(vendeur)
    db.commit()
    # L'import n'envoie pas de catégorie (CYBERMARCHAND par défaut) : la fiche l'emporte.
    colis = _creer(db, vendor_id=vendeur.id, sender_type="CYBERMARCHAND", merchandise_amount=20000)
    assert colis.flux_type == "ENTREPRISE"


def test_nouvel_expediteur_entreprise_cree_et_classe(db):
    colis = _creer(db, sender_name="Grand Compte Nouveau", sender_type="ENTREPRISE", merchandise_amount=0)
    assert colis.flux_type == "ENTREPRISE"


def test_province_prime_sur_entreprise(db):
    colis = _creer(
        db, sender_name="Grand Compte Province", sender_type="ENTREPRISE",
        flux_type="PROVINCE", axis="AXE_PROVINCE", delivery_address="Antsirabe",
    )
    assert colis.flux_type == "PROVINCE"


def test_flux_inconnu_refuse(db):
    with pytest.raises(BusinessRuleViolationException, match="Type de flux inconnu"):
        _creer(db, flux_type="RETOUR", merchandise_amount=0)


def test_marchandise_negative_refusee(db):
    with pytest.raises(BusinessRuleViolationException, match="négatif"):
        _creer(db, merchandise_amount=-500)


def test_axe_province_avec_cod_refuse_au_lieu_d_effacer_le_montant(db):
    with pytest.raises(BusinessRuleViolationException, match="un colis province n'a pas de COD"):
        _creer(db, flux_type="COD", axis="AXE_PROVINCE", merchandise_amount=40000)
