"""Script to clean database for testing:
- Removes all old couriers and related test records (tournées, dettes, évaluations, encaissements, reversements).
- Resets all parcels to 'EN_DEPOT' status without any courier or tour assigned.
- Resets sequence counters.
- Seeds 10 base couriers (1 for each of the 10 operational axes).
"""

from datetime import datetime, timezone
from sqlalchemy import text
from backend.app.infrastructure.database.connection import SessionLocal, engine
from backend.app.infrastructure.persistence.models import (
    CourierORM,
    TourORM,
    ParcelORM,
    ParcelStatusHistoryORM,
    CashCollectionORM,
    CourierDebtORM,
    DebtRepaymentORM,
    PerformanceEvaluationORM,
    VendorPayoutORM,
)

BASE_COURIERS = [
    {"id": 1, "nom": "ANDOMOTO", "telephone": "0343375637", "type_vehicule": "Scooter 110cc", "caution_garantie": 0.0, "capacite_max_colis": 30, "assigned_axis": None},
    {"id": 2, "nom": "ELIEMOTO", "telephone": "0346807864", "type_vehicule": "Scooter 110cc", "caution_garantie": 0.0, "capacite_max_colis": 30, "assigned_axis": None},
    {"id": 3, "nom": "JUVENCEMOTO", "telephone": "0388597465", "type_vehicule": "Scooter 110cc", "caution_garantie": 0.0, "capacite_max_colis": 30, "assigned_axis": None},
    {"id": 4, "nom": "ANDRYVELO", "telephone": "0344076355", "type_vehicule": "Vélo Cargo", "caution_garantie": 0.0, "capacite_max_colis": 20, "assigned_axis": None},
    {"id": 5, "nom": "TOKYVELO", "telephone": "0388432845", "type_vehicule": "Vélo Cargo", "caution_garantie": 0.0, "capacite_max_colis": 20, "assigned_axis": None},
    {"id": 6, "nom": "JULIENVELO", "telephone": "0388240514", "type_vehicule": "Vélo Cargo", "caution_garantie": 0.0, "capacite_max_colis": 20, "assigned_axis": None},
    {"id": 7, "nom": "SAFIDY 2,0VELO", "telephone": "0345122346", "type_vehicule": "Vélo Cargo", "caution_garantie": 0.0, "capacite_max_colis": 20, "assigned_axis": None},
    {"id": 8, "nom": "ELOIVELO", "telephone": "0349385277", "type_vehicule": "Vélo Cargo", "caution_garantie": 0.0, "capacite_max_colis": 20, "assigned_axis": None},
    {"id": 9, "nom": "JEAN PAVELO", "telephone": "0385578475", "type_vehicule": "Vélo Cargo", "caution_garantie": 0.0, "capacite_max_colis": 20, "assigned_axis": None},
    {"id": 10, "nom": "ALEXVELO", "telephone": "0389407368", "type_vehicule": "Vélo Cargo", "caution_garantie": 0.0, "capacite_max_colis": 20, "assigned_axis": None},
    {"id": 11, "nom": "SAFIDYMOTO", "telephone": "0349790943", "type_vehicule": "Scooter 110cc", "caution_garantie": 0.0, "capacite_max_colis": 30, "assigned_axis": None},
    {"id": 12, "nom": "FITAHIANTSOAVELO", "telephone": "0387171829", "type_vehicule": "Vélo Cargo", "caution_garantie": 0.0, "capacite_max_colis": 20, "assigned_axis": None},
    {"id": 13, "nom": "ZIDA", "telephone": "0386083182", "type_vehicule": "Vélo Cargo", "caution_garantie": 0.0, "capacite_max_colis": 20, "assigned_axis": None},
    {"id": 14, "nom": "ROLLAND", "telephone": "0389368078", "type_vehicule": "Vélo Cargo", "caution_garantie": 0.0, "capacite_max_colis": 20, "assigned_axis": None},
    {"id": 15, "nom": "AINA", "telephone": "0332919675", "type_vehicule": "Vélo Cargo", "caution_garantie": 0.0, "capacite_max_colis": 20, "assigned_axis": None},
    {"id": 16, "nom": "ELIE 2,0", "telephone": "0350519087", "type_vehicule": "Vélo Cargo", "caution_garantie": 0.0, "capacite_max_colis": 20, "assigned_axis": None},
]


def clean_and_seed():
    db = SessionLocal()
    try:
        print("=== 1. Nettoyage des tables dépendantes des livreurs et des tournées ===")
        # 1.1 Supprimer les remboursements de dettes
        deleted_remb = db.query(DebtRepaymentORM).delete()
        print(f"Remboursements de dettes supprimés : {deleted_remb}")

        # 1.2 Supprimer les dettes de livreurs
        deleted_dettes = db.query(CourierDebtORM).delete()
        print(f"Dettes livreurs supprimées : {deleted_dettes}")

        # 1.3 Supprimer les évaluations de performance
        deleted_evals = db.query(PerformanceEvaluationORM).delete()
        print(f"Évaluations de performance supprimées : {deleted_evals}")

        # 1.4 Supprimer les encaissements
        deleted_cash = db.query(CashCollectionORM).delete()
        print(f"Encaissements supprimés : {deleted_cash}")

        # 1.5 Supprimer l'historique de statut des colis
        deleted_hist = db.query(ParcelStatusHistoryORM).delete()
        print(f"Historique de statuts colis supprimé : {deleted_hist}")

        # 1.6 Réinitialiser les colis à l'état EN_DEPOT (sans livreur, sans tournée, sans reversement)
        updated_colis = db.query(ParcelORM).update({
            ParcelORM.livreur_id: None,
            ParcelORM.tournee_id: None,
            ParcelORM.statut: "EN_DEPOT",
            ParcelORM.reversement_id: None,
            ParcelORM.statut_reversement: "NON_REVERSE",
            ParcelORM.date_report: None,
            ParcelORM.motif_incident: None,
            ParcelORM.mode_paiement: None,
        })
        print(f"Colis réinitialisés en statut EN_DEPOT : {updated_colis}")

        # 1.7 Supprimer les reversements vendeurs
        deleted_rev = db.query(VendorPayoutORM).delete()
        print(f"Reversements vendeurs supprimés : {deleted_rev}")

        # 1.8 Supprimer toutes les tournées
        deleted_tournees = db.query(TourORM).delete()
        print(f"Tournées supprimées : {deleted_tournees}")

        # 1.9 Supprimer tous les livreurs existants
        deleted_livreurs = db.query(CourierORM).delete()
        print(f"Anciens livreurs supprimés : {deleted_livreurs}")

        db.commit()

        print("\n=== 2. Réinitialisation des séquences PostgreSQL ===")
        with engine.connect() as conn:
            conn.execute(text("ALTER SEQUENCE livreurs_id_seq RESTART WITH 1;"))
            conn.execute(text("ALTER SEQUENCE tournees_id_seq RESTART WITH 1;"))
            conn.execute(text("ALTER SEQUENCE dettes_livreurs_id_seq RESTART WITH 1;"))
            conn.execute(text("ALTER SEQUENCE evaluations_performance_id_seq RESTART WITH 1;"))
            conn.execute(text("ALTER SEQUENCE reversements_vendeurs_id_seq RESTART WITH 1;"))
            conn.execute(text("ALTER SEQUENCE encaissements_id_seq RESTART WITH 1;"))
            conn.execute(text("ALTER SEQUENCE colis_statut_historique_id_seq RESTART WITH 1;"))
            conn.commit()
        print("Séquences réinitialisées à 1.")

        print(f"\n=== 3. Création des {len(BASE_COURIERS)} livreurs de production (sans axe par défaut) ===")
        new_couriers = []
        for c in BASE_COURIERS:
            courier = CourierORM(
                id=c["id"],
                nom=c["nom"],
                telephone=c["telephone"],
                type_vehicule=c["type_vehicule"],
                caution_garantie=c["caution_garantie"],
                capacite_max_colis=c["capacite_max_colis"],
                assigned_axis=c["assigned_axis"],
                actif=1,
                created_at=datetime.now(timezone.utc),
                updated_at=datetime.now(timezone.utc),
            )
            new_couriers.append(courier)

        db.add_all(new_couriers)
        db.commit()

        with engine.connect() as conn:
            conn.execute(text("SELECT setval('livreurs_id_seq', (SELECT COALESCE(MAX(id), 1) FROM livreurs), true);"))
            conn.commit()

        print(f"Création réussie de {len(new_couriers)} livreurs de production.")
        for c in db.query(CourierORM).order_by(CourierORM.id).all():
            print(f"  [ID {c.id}] {c.nom} - Tél: {c.telephone} - Véhicule: {c.type_vehicule} - Axe: {c.assigned_axis} - Capacité: {c.capacite_max_colis}")

        print("\n=== 4. Vérification finale ===")
        total_couriers = db.query(CourierORM).count()
        total_parcels = db.query(ParcelORM).count()
        total_tours = db.query(TourORM).count()
        total_debts = db.query(CourierDebtORM).count()
        print(f"Total livreurs actifs : {total_couriers}")
        print(f"Total colis prêts au dépôt : {total_parcels}")
        print(f"Total tournées : {total_tours}")
        print(f"Total dettes : {total_debts}")

    except Exception as e:
        db.rollback()
        print(f"Erreur lors du nettoyage : {e}")
        raise e
    finally:
        db.close()


if __name__ == "__main__":
    clean_and_seed()
