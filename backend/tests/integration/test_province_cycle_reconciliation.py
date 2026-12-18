"""Cycle d'un colis province : création, assignation, livraison + encaissement, refus,
clôture de tournée et rapprochement caisse (base SQLite de test, jamais la production).

Règle vérifiée : à la création, un colis PROVINCE n'a pas de COD (marchandise = 0) ;
le livreur n'encaisse donc rien au quai pour ce colis, et le rapprochement doit être exact à 0.
"""

from datetime import date
from backend.app.infrastructure.database.connection import SessionLocal
from backend.app.infrastructure.database.setup_single_test_tour import seed_single_tour_test
from backend.app.infrastructure.persistence.models import ParcelORM, TourORM, CourierDebtORM
from backend.app.application.use_cases.parcel_use_cases import ParcelUseCases
from backend.app.application.use_cases.tour_use_cases import TourUseCases
from backend.app.application.dtos.parcel_dtos import CreateParcelDTO, UpdateParcelStatusDTO
from backend.app.application.dtos.other_dtos import CloseTourDTO


def _db_propre():
    seed_single_tour_test()
    return SessionLocal()


def _creer_province(db, frais, adresse):
    dto = ParcelUseCases(db).create_parcel(CreateParcelDTO(
        recipient_name="Client test",
        recipient_phone="0341234567",
        delivery_address=adresse,
        flux_type="PROVINCE",
        merchandise_amount=50000,  # ignoré : la règle province force la marchandise à 0
        delivery_fee=frais,
        axis="AXE_PROVINCE",
    ))
    return dto.id


def test_province_livre_encaisse_et_rapprochement_exact():
    db = _db_propre()
    try:
        p1 = _creer_province(db, 5000, "Antsirabe")
        p2 = _creer_province(db, 4000, "Fianarantsoa")
        p3 = _creer_province(db, 3000, "Toamasina")
        for pid in (p1, p2, p3):
            assert db.query(ParcelORM).get(pid).montant_marchandise == 0

        tours = TourUseCases(db)
        tour = tours.create_or_assign_tour(courier_id=1, tour_date=date.today().isoformat(),
                                           parcel_ids=[p1, p2, p3], user_role="SUPER_ADMIN")
        colis = ParcelUseCases(db)
        colis.update_status(p1, UpdateParcelStatusDTO(status="LIVRE_ENCAISSE", payment_method="ESPECES"))
        colis.update_status(p2, UpdateParcelStatusDTO(status="LIVRE_ENCAISSE", payment_method="ESPECES"))
        colis.update_status(p3, UpdateParcelStatusDTO(status="ANNULE_RETOUR", incident_reason="Destinataire absent"))
        db.expire_all()

        assert tours.get_tour_detail(tour.id).theoretical_total == 0
        tours.close_tour(tour.id, CloseTourDTO(cash_and_mobile_remitted=0))
        db.expire_all()
        t = db.query(TourORM).filter(TourORM.id == tour.id).first()
        assert t.statut == "CLOTURE"
        assert db.query(CourierDebtORM).filter(CourierDebtORM.tournee_id == tour.id).count() == 0
    finally:
        db.close()


def test_province_gare_choisie_a_l_import_est_enregistree():
    """Import : la gare / coopérative choisie (une seule) est enregistrée sur le colis ; sans choix -> vide."""
    db = _db_propre()
    try:
        uc = ParcelUseCases(db)
        avec = uc.create_parcel(CreateParcelDTO(
            recipient_name="Client test", recipient_phone="0341234567",
            delivery_address="Soalians, Antsirabe", flux_type="PROVINCE", axis="AXE_PROVINCE",
            partner_name="  Soatrans Coopérative Ambodivona ",
        ))
        sans = uc.create_parcel(CreateParcelDTO(
            recipient_name="Client test", recipient_phone="0341234567",
            delivery_address="Antsirabe", flux_type="PROVINCE", axis="AXE_PROVINCE",
        ))
        db.expire_all()
        assert avec.partner_name == "Soatrans Coopérative Ambodivona"
        assert db.query(ParcelORM).get(avec.id).nom_partenaire == "Soatrans Coopérative Ambodivona"
        assert db.query(ParcelORM).get(sans.id).nom_partenaire is None
    finally:
        db.close()


def test_province_livre_frais_dus_par_l_expediteur_dans_le_reversement():
    """Colis PROVINCE livré (frais non prépayés) : ses frais sont dus par l'expéditeur et doivent
    figurer dans le reversement en attente, comme le bordereau du front les compte déjà."""
    from backend.app.application.use_cases.payout_use_cases import PayoutUseCases
    from backend.app.infrastructure.persistence.models import VendorORM

    db = _db_propre()
    try:
        vendeur = db.query(VendorORM).first()
        pid = _creer_province(db, 3000, "Antsirabe")
        colis = db.query(ParcelORM).get(pid)
        colis.vendeur_id = vendeur.id
        colis.statut = "LIVRE"
        colis.frais_prepayes_vendeur = False
        colis.statut_reversement = "NON_REVERSE"
        db.commit()

        attente = PayoutUseCases(db).get_pending_payouts(vendor_id=vendeur.id)
        lignes = {p.id: p for v in attente for p in v.eligible_parcels}
        assert pid in lignes, "colis province livré absent du reversement"
        assert lignes[pid].fee_to_recover == 3000
        assert lignes[pid].merchandise_to_reverse == 0
    finally:
        db.close()
