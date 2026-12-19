"""Règle unique de classement du flux d'un colis (determiner_flux / Parcel.reclasser_flux)."""

import pytest

from backend.app.domain.exceptions import BusinessRuleViolationException
from backend.app.domain.models.parcel import FluxType, Parcel, axe_est_province, determiner_flux
from backend.app.domain.models.vendor import SenderType
from backend.app.domain.value_objects.axis import LogisticAxis
from backend.app.domain.value_objects.money import Money
from backend.app.domain.value_objects.phone_number import PhoneNumber


def _colis(flux=FluxType.COD, marchandise=10000, sender=SenderType.CYBERMARCHAND, axe="AXE_CENTRE_1"):
    return Parcel(
        tracking_number="BDR-TEST",
        reception_date="2026-12-19",
        vendor_id=1,
        recipient_name="Client",
        recipient_phone=PhoneNumber("0341234567"),
        delivery_address="Analakely",
        axis=LogisticAxis(axe),
        flux_type=flux,
        merchandise_amount=Money(marchandise),
        delivery_fee=Money(3000),
        sender_type=sender,
    )


@pytest.mark.parametrize(
    "province, sender, marchandise, attendu",
    [
        (True, SenderType.ENTREPRISE, 50000, FluxType.PROVINCE),   # province prime sur tout
        (True, SenderType.CYBERMARCHAND, 0, FluxType.PROVINCE),
        (False, SenderType.ENTREPRISE, 0, FluxType.ENTREPRISE),    # entreprise prime sur SIMPLE
        (False, SenderType.ENTREPRISE, 50000, FluxType.ENTREPRISE),
        (False, SenderType.CYBERMARCHAND, 0, FluxType.SIMPLE),
        (False, SenderType.PARTICULIER, 0, FluxType.SIMPLE),
        (False, SenderType.CYBERMARCHAND, 1, FluxType.COD),
        (False, SenderType.PARTICULIER, 25000, FluxType.COD),
    ],
)
def test_determiner_flux_ordre_de_priorite(province, sender, marchandise, attendu):
    assert determiner_flux(province=province, sender_type=sender, merchandise_amount=marchandise) == attendu


def test_axe_province_reconnu_par_son_code():
    assert axe_est_province(LogisticAxis("AXE_PROVINCE"))
    assert axe_est_province("AXE_PROV_NORD")
    assert not axe_est_province(LogisticAxis("AXE_CENTRE_1"))
    assert not axe_est_province(None)


def test_flux_entreprise_refuse_pour_un_expediteur_non_entreprise():
    with pytest.raises(BusinessRuleViolationException):
        _colis(flux=FluxType.ENTREPRISE, sender=SenderType.CYBERMARCHAND)


def test_reclasser_cod_sans_marchandise_devient_simple():
    colis = _colis(flux=FluxType.COD, marchandise=0)
    note = colis.reclasser_flux()
    assert colis.flux_type == FluxType.SIMPLE
    assert note == "Flux : COD ➔ SIMPLE (classement automatique)"


def test_reclasser_sans_changement_ne_produit_pas_de_note():
    colis = _colis(flux=FluxType.COD, marchandise=10000)
    assert colis.reclasser_flux() is None
    assert colis.flux_type == FluxType.COD


def test_reclasser_conserve_la_province_par_defaut():
    """Les axes de gare n'ont pas « PROV » dans leur code : un colis province le reste."""
    colis = _colis(flux=FluxType.PROVINCE, marchandise=0, axe="AXE_ITAOSY")
    assert colis.reclasser_flux() is None
    assert colis.flux_type == FluxType.PROVINCE


def test_paiement_anticipe_total_garde_un_colis_province_en_province():
    colis = _colis(flux=FluxType.PROVINCE, marchandise=0, axe="AXE_ITAOSY")
    colis.mark_as_prepaid("ALL")
    assert colis.flux_type == FluxType.PROVINCE


def test_marchandise_payee_d_avance_passe_en_simple():
    colis = _colis(flux=FluxType.COD, marchandise=20000)
    colis.mark_as_prepaid("MERCHANDISE_ONLY")
    assert colis.flux_type == FluxType.SIMPLE


def test_paiement_anticipe_entreprise_reste_entreprise():
    colis = _colis(flux=FluxType.ENTREPRISE, marchandise=20000, sender=SenderType.ENTREPRISE)
    colis.mark_as_prepaid("ALL")
    assert colis.flux_type == FluxType.ENTREPRISE
