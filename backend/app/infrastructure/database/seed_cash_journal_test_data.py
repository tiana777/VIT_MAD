"""Seed persistent test parcels for the head-office cash journal."""

from datetime import date, datetime, timedelta, timezone

from sqlalchemy.orm import Session

from backend.app.infrastructure.database.connection import SessionLocal
from backend.app.infrastructure.persistence.models import (
    ParcelORM,
    ParcelStatusHistoryORM,
    UserORM,
    VendorORM,
)


TEST_PARCELS = [
    {
        "tracking_number": "TEST-SIEGE-0504",
        "vendor_name": "Mada Boutique",
        "recipient_name": "Ravo Ando",
        "recipient_phone": "0344455667",
        "delivery_address": "Analakely",
        "designation": "Commande réglée au siège par virement",
        "merchandise_amount": 25000.0,
        "delivery_fee": 3000.0,
        "payment_method": "VIREMENT",
    },
    {
        "tracking_number": "TEST-SIEGE-0505",
        "vendor_name": "Tanà Shop",
        "recipient_name": "Lova Miora",
        "recipient_phone": "0322233445",
        "delivery_address": "Isoraka",
        "designation": "Commande réglée au siège par MVola",
        "merchandise_amount": 15000.0,
        "delivery_fee": 4000.0,
        "payment_method": "MVOLA",
    },
]


def seed_cash_journal_test_parcels(db: Session) -> int:
    """Create or refresh test parcels without duplicating them."""
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    today = date.today().isoformat()
    admin = db.query(UserORM).filter(UserORM.username == "admin").first()
    seeded_count = 0

    for spec in TEST_PARCELS:
        vendor = (
            db.query(VendorORM)
            .filter(VendorORM.nom == spec["vendor_name"])
            .first()
        )
        if vendor is None:
            vendor = VendorORM(
                nom=spec["vendor_name"],
                type_expediteur="CYBERMARCHAND",
                actif=1,
            )
            db.add(vendor)
            db.flush()

        parcel_data = {
            "date_reception": today,
            "vendeur_id": vendor.id,
            "expediteur_type": vendor.type_expediteur,
            "expediteur_nom": vendor.nom,
            "expediteur_tel": vendor.telephone,
            "expediteur_adresse": vendor.adresse,
            "client_nom": spec["recipient_name"],
            "client_tel": spec["recipient_phone"],
            "designation": spec["designation"],
            "lieu_detail": spec["delivery_address"],
            "axe": "AXE_CENTRE_1",
            "type_flux": "COD",
            "montant_marchandise": spec["merchandise_amount"],
            "frais_livraison": spec["delivery_fee"],
            "frais_partenaire": 0.0,
            "statut": "CLOTURE_CAISSE",
            "mode_paiement": spec["payment_method"],
            "encaissement_lieu": "SIEGE",
            "observation": "Donnée de test pour l'historique des encaissements au siège.",
            "receptionniste_id": admin.id if admin else None,
            "receptionniste_nom": admin.nom_complet if admin else "Données de test",
            "tournee_id": None,
            "livreur_id": None,
            "partenaire_id": None,
            "actif": 1,
            "updated_at": now,
        }

        parcel = (
            db.query(ParcelORM)
            .filter(ParcelORM.numero_bordereau == spec["tracking_number"])
            .first()
        )
        if parcel is None:
            parcel = ParcelORM(
                numero_bordereau=spec["tracking_number"],
                created_at=now,
                **parcel_data,
            )
            db.add(parcel)
            seeded_count += 1
        else:
            for field, value in parcel_data.items():
                setattr(parcel, field, value)
        db.flush()

        has_closed_history = (
            db.query(ParcelStatusHistoryORM)
            .filter(
                ParcelStatusHistoryORM.colis_id == parcel.id,
                ParcelStatusHistoryORM.statut_nouveau == "CLOTURE_CAISSE",
            )
            .first()
        )
        if not has_closed_history:
            db.add_all(
                [
                    ParcelStatusHistoryORM(
                        colis_id=parcel.id,
                        utilisateur_id=admin.id if admin else None,
                        agent_nom=admin.nom_complet if admin else "Seed de test",
                        agent_role=admin.role if admin else "SYSTEME",
                        statut_precedent=None,
                        statut_nouveau="EN_DEPOT",
                        motif="Création du colis de test du journal siège.",
                        horodatage=now - timedelta(minutes=5),
                    ),
                    ParcelStatusHistoryORM(
                        colis_id=parcel.id,
                        utilisateur_id=admin.id if admin else None,
                        agent_nom=admin.nom_complet if admin else "Seed de test",
                        agent_role=admin.role if admin else "SYSTEME",
                        statut_precedent="EN_DEPOT",
                        statut_nouveau="CLOTURE_CAISSE",
                        motif="Encaissement de test enregistré au siège.",
                        horodatage=now,
                    ),
                ]
            )

    return seeded_count


def seed_cash_journal_test_data() -> None:
    db = SessionLocal()
    try:
        seeded_count = seed_cash_journal_test_parcels(db)
        db.commit()
        print(
            f"Journal siège prêt : 2 colis de test, "
            f"{seeded_count} nouvellement créés, total 47 000 Ar."
        )
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


if __name__ == "__main__":
    seed_cash_journal_test_data()
