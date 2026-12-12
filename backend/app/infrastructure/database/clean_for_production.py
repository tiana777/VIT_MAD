"""Script d'initialisation et de nettoyage de la base de données pour la PRODUCTION.

Configuration demandée :
- 0 Colis au départ (vierge)
- 0 Tournées au départ (vierge)
- 0 Dettes, litiges, encaissements ou reversements
- 0 Expéditeurs / Donneurs d'ordre au départ (créés à la volée dès l'arrivée de colis réels ou via CRM)
- 16 livreurs opérationnels de production dans la table 'livreurs' (CourierORM) sans axe par défaut (assigned_axis=None)
- AUCUN compte de connexion livreur dans la table 'utilisateurs' (les livreurs n'ont pas de compte réel sur l'application)
- 7 comptes staff d'exploitation dans la table 'utilisateurs' (Super Admin, Superviseur, Réceptionnistes de quai)
- Préservation du Référentiel Géographique & Partenaires :
  * 9 axes urbains réels et leurs zones / tarifs
  * Gares routières et coopératives partenaires
  * Paramètres de l'entreprise (mentions légales, NIF, STAT)
"""

import sys

from sqlalchemy import text
from backend.app.core.config import settings
from backend.app.infrastructure.database.connection import (
    SessionLocal,
    engine,
    ensure_database_exists,
    recreate_database,
)
from backend.app.infrastructure.persistence.models import (
    Base,
    AxisORM,
    CourierORM,
    PartnerORM,
    UserORM,
    VendorORM,
    ZoneORM,
    LigneDestinationORM,
    ParcelORM,
    TourORM,
    CompanySettingsORM,
    ParametreSystemeORM,
)
from backend.app.infrastructure.security.auth import hash_password
from backend.app.infrastructure.database.seed_real_urban_axes import apply_real_axes_migration


# Certaines consoles Windows utilisent cp1252 et échouent sur les emojis
# présents dans les messages de l'installateur. Les remplacer permet au
# nettoyage de continuer jusqu'à la vraie connexion PostgreSQL.
for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        _stream.reconfigure(errors="replace")


def clean_database_for_production():
    print("=======================================================================")
    print("      🚀 NETTOYAGE STRICT BASE DE DONNÉES PRODUCTION (BLANK SLATE)     ")
    print("=======================================================================\n")

    # 0. S'assurer que la base existe et la recréer à neuf pour éviter tout conflit de schéma
    import os
    should_recreate = os.environ.get("RECREATE_DB", "1").strip().lower() in ("1", "true", "yes", "oui")
    if should_recreate:
        print("0. Réinitialisation complète et propre de la base PostgreSQL...")
        recreated = recreate_database(settings.DATABASE_URL)
        engine.dispose()
        if not recreated:
            ensure_database_exists(settings.DATABASE_URL)
    else:
        ensure_database_exists(settings.DATABASE_URL)

    # 0.B Création de toutes les tables avec le schéma v5.1 complet
    print("0.B Initialisation des tables & modèles de données...")
    Base.metadata.create_all(bind=engine)
    print("   ✓ Schéma des tables PostgreSQL prêt.")

    db = SessionLocal()
    try:
        # 0.C Paramètres système initiaux (A1, A4, A7)
        initial_params = [
            {"code": "max_future_days", "valeur": "30", "description": "Jours max dans le futur pour date_reception (A1)"},
            {"code": "frais_retour_regle", "valeur": "FIXE", "description": "Mode calcul frais retour: FIXE | POURCENTAGE | BAREME_PAR_AXE (A4)"},
            {"code": "frais_retour_montant_fixe", "valeur": "2000", "description": "Montant fixe Ar si règle FIXE (A4)"},
            {"code": "frais_retour_pourcentage", "valeur": "50", "description": "Pourcentage frais_livraison si règle POURCENTAGE (A4)"},
            {
                "code": "frais_retour_bareme_par_axe",
                "valeur": '{"AXE_CENTRE":1500,"AXE_RN1":2000,"AXE_RN2":2500,"AXE_RN3":3000,"AXE_RN4":2500,"AXE_RN7":3000,"AXE_SUD_EST":2500,"AXE_PROVINCE":3000}',
                "description": "Bareme JSON axe->montant si règle BAREME_PAR_AXE (A4)",
            },
            {"code": "frais_retour_sur_report_client", "valeur": "false", "description": "Appliquer frais retour sur REPORTE imputable client (A4)"},
            {"code": "feature_frais_retour_enabled", "valeur": "true", "description": "Feature flag frais de retour (A4)"},
            {"code": "capacite_max_colis_absolue", "valeur": "30", "description": "Plafond absolu anti-surcharge colis par tournée (A7)"},
        ]
        for p in initial_params:
            existing = db.query(ParametreSystemeORM).filter(ParametreSystemeORM.code == p["code"]).first()
            if not existing:
                db.add(ParametreSystemeORM(**p))
        db.commit()

        # ---------------------------------------------------------------------
        # 1. CONSOLIDATION INITIALE DU RÉFÉRENTIEL (AXES & ZONES)
        # ---------------------------------------------------------------------
        print("\n1. Vérification et synchronisation du Référentiel Géographique...")
        apply_real_axes_migration()
        print("   ✓ 9 axes logistiques réels et zones d'Antananarivo prêts.")

        # 1.B Partenaires et coopératives régionales
        initial_partners = [
            {"nom": "Cotisse Transport VIP & Colis", "type": "COOPERATIVE", "gare_rattachement": "Ambodivona", "contact": "032 11 027 10"},
            {"nom": "Soatrans Coopérative", "type": "COOPERATIVE", "gare_rattachement": "Ambodivona", "contact": "034 05 600 00"},
            {"nom": "Besady Plus Transport", "type": "COOPERATIVE", "gare_rattachement": "Andohatapenaka", "contact": "033 15 220 30"},
            {"nom": "Kofmad Transport Est", "type": "COOPERATIVE", "gare_rattachement": "Ambodivona", "contact": "032 55 440 01"},
        ]
        for pd in initial_partners:
            existing = db.query(PartnerORM).filter(PartnerORM.nom == pd["nom"]).first()
            if not existing:
                db.add(PartnerORM(**pd, actif=1))
        db.commit()

        # 1.C Désactivation des anciens axes virtuels province et déverrouillage des livreurs
        db.execute(text("UPDATE livreurs SET assigned_axis = NULL;"))
        db.commit()

        # ---------------------------------------------------------------------
        # 2. PURGE TOTALE DES DONNÉES OPÉRATIONNELLES (COLIS, TOURNÉES, FINANCES)
        # ---------------------------------------------------------------------
        print("\n2. Purge définitive de toutes les données opérationnelles et de test...")

        # Détacher les références
        db.execute(text("UPDATE colis SET reversement_id = NULL, tournee_id = NULL, livreur_id = NULL;"))
        db.commit()

        # Suppression en cascade dans l'ordre des contraintes
        r_remb = db.execute(text("DELETE FROM remboursements_dettes;")).rowcount
        r_dettes = db.execute(text("DELETE FROM dettes_livreurs;")).rowcount
        r_evals = db.execute(text("DELETE FROM evaluations_performance;")).rowcount
        r_enc = db.execute(text("DELETE FROM encaissements;")).rowcount
        r_hist = db.execute(text("DELETE FROM colis_statut_historique;")).rowcount
        r_rev = db.execute(text("DELETE FROM reversements_vendeurs;")).rowcount
        r_colis = db.execute(text("DELETE FROM colis;")).rowcount
        r_tours = db.execute(text("DELETE FROM tournees;")).rowcount
        
        # Purge de la flotte livreurs (aucun livreur au départ selon consigne)
        r_couriers = db.execute(text("DELETE FROM livreurs;")).rowcount
        
        # Purge des expéditeurs / donneurs d'ordre (aucun expéditeur au départ selon consigne)
        r_vendors = db.execute(text("DELETE FROM vendeurs;")).rowcount

        # Purge des coopératives et partenaires de test
        deleted_test_partners = (
            db.query(PartnerORM)
            .filter((PartnerORM.nom.ilike("%test%")) | (PartnerORM.id > 7))
            .delete(synchronize_session=False)
        )
        db.commit()
        try:
            db.execute(text("SELECT setval('partenaires_id_seq', 7, true);"))
            db.commit()
        except Exception:
            pass
        
        print(f"   ✓ Colis supprimés : {r_colis}")
        print(f"   ✓ Tournées supprimées : {r_tours}")
        print(f"   ✓ Flotte livreurs purgée : {r_couriers}")
        print(f"   ✓ Expéditeurs purgés : {r_vendors} (0 expéditeur au départ)")
        print(f"   ✓ Coopératives de test purgées : {deleted_test_partners}")
        print(f"   ✓ Historiques statuts purgés : {r_hist}")
        print(f"   ✓ Encaissements & finances purgés : {r_enc + r_rev + r_dettes + r_remb}")

        # ---------------------------------------------------------------------
        # 3. RÉINITIALISATION DE TOUTES LES SÉQUENCES POSTGRESQL À 1
        # ---------------------------------------------------------------------
        print("\n3. Réinitialisation des compteurs et séquences PostgreSQL à 1...")
        sequences_to_1 = [
            "colis_id_seq",
            "tournees_id_seq",
            "livreurs_id_seq",
            "vendeurs_id_seq",
            "colis_statut_historique_id_seq",
            "dettes_livreurs_id_seq",
            "remboursements_dettes_id_seq",
            "evaluations_performance_id_seq",
            "encaissements_id_seq",
            "reversements_vendeurs_id_seq",
        ]
        for seq in sequences_to_1:
            try:
                db.execute(text(f"ALTER SEQUENCE IF EXISTS {seq} RESTART WITH 1;"))
            except Exception as e:
                print(f"   Notice séquence {seq}: {e}")
        db.commit()
        print("   ✓ Toutes les séquences (colis, tournées, livreurs, expéditeurs) repartent à 1.")

        # ---------------------------------------------------------------------
        # 4. CONFIGURATION DES COMPTES DE CONNEXION DE PRODUCTION (4 COMPTES)
        # ---------------------------------------------------------------------
        print("\n4. Configuration d'un compte de connexion par rôle...")
        
        db.execute(text("ALTER TABLE utilisateurs DROP CONSTRAINT IF EXISTS utilisateurs_role_check;"))
        db.execute(text("""
            ALTER TABLE utilisateurs ADD CONSTRAINT utilisateurs_role_check 
            CHECK (role IN ('RECEPTIONNISTE', 'SUPERVISEUR', 'SUPER_ADMIN', 'LIVREUR'));

            ALTER TABLE colis DROP CONSTRAINT IF EXISTS colis_type_flux_check;
            ALTER TABLE colis ADD CONSTRAINT colis_type_flux_check 
            CHECK (type_flux IN ('COD', 'SIMPLE', 'RETOUR', 'PROVINCE', 'ENTREPRISE'));

            ALTER TABLE colis ADD COLUMN IF NOT EXISTS dernier_agent_id INTEGER REFERENCES utilisateurs(id);
            ALTER TABLE colis ADD COLUMN IF NOT EXISTS dernier_agent_nom VARCHAR(255);
            ALTER TABLE colis ADD COLUMN IF NOT EXISTS derniere_action TEXT;
            ALTER TABLE colis ADD COLUMN IF NOT EXISTS derniere_action_at TIMESTAMP;

            ALTER TABLE colis_statut_historique ADD COLUMN IF NOT EXISTS action VARCHAR(100);
            ALTER TABLE colis_statut_historique ADD COLUMN IF NOT EXISTS agent_nom VARCHAR(255);
            ALTER TABLE colis_statut_historique ADD COLUMN IF NOT EXISTS agent_role VARCHAR(100);
            ALTER TABLE colis_statut_historique ADD COLUMN IF NOT EXISTS details TEXT;

            ALTER TABLE tournees ADD COLUMN IF NOT EXISTS total_depenses DOUBLE PRECISION DEFAULT 0 NOT NULL;
            ALTER TABLE tournees ADD COLUMN IF NOT EXISTS motif_depenses VARCHAR(255);

            ALTER TABLE colis ADD COLUMN IF NOT EXISTS frais_prepayes_vendeur BOOLEAN DEFAULT FALSE NOT NULL;

            ALTER TABLE tournees ADD COLUMN IF NOT EXISTS montant_especes_remis DOUBLE PRECISION DEFAULT 0 NOT NULL;
            ALTER TABLE tournees ADD COLUMN IF NOT EXISTS montant_mobile_remis DOUBLE PRECISION DEFAULT 0 NOT NULL;
            ALTER TABLE tournees ADD COLUMN IF NOT EXISTS moyen_mobile VARCHAR(40);
            ALTER TABLE tournees ADD COLUMN IF NOT EXISTS reference_mobile VARCHAR(120);
        """))
        db.commit()

        production_staff = [
            {
                "username": "admin",
                "email": "admin@tmsexpress.mg",
                "role": "SUPER_ADMIN",
                "nom_complet": "CEO TSIORY",
                "password": "admin123",
            },
            {
                "username": "superviseur",
                "email": "superviseur@tmsexpress.mg",
                "role": "SUPERVISEUR",
                "nom_complet": "SUP TSIORY",
                "password": "superviseur123",
            },
            {
                "username": "agent1",
                "email": "agent1@tmsexpress.mg",
                "role": "RECEPTIONNISTE",
                "nom_complet": "Aina Razafy",
                "password": "agent123",
            },
            {
                "username": "jeanpierre",
                "email": "jyhpeh@gmail.com",
                "role": "RECEPTIONNISTE",
                "nom_complet": "Jean Pierre",
                "password": "jeanpierre123",
            },
            {
                "username": "patrick",
                "email": "jeanpatrick@gmail.com",
                "role": "RECEPTIONNISTE",
                "nom_complet": "Jean Patrick",
                "password": "patrick123",
            },
            {
                "username": "manoela",
                "email": "manoela@gmail.com",
                "role": "SUPER_ADMIN",
                "nom_complet": "Rahariniaina Manoela",
                "password": "manoela123",
            },
            {
                "username": "rivah",
                "email": "rivah@gmail.com",
                "role": "RECEPTIONNISTE",
                "nom_complet": "Rivah",
                "password": "rivah123",
            },
        ]

        production_couriers = [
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

        allowed_usernames = [u["username"] for u in production_staff]

        # Les livreurs n'ont aucun compte de connexion web dans l'application.
        # Seuls les comptes du personnel d'exploitation (Hub) sont créés dans 'utilisateurs'.
        for u_data in production_staff:
            user = db.query(UserORM).filter(UserORM.username == u_data["username"]).first()
            if not user:
                user = UserORM(
                    username=u_data["username"],
                    email=u_data["email"],
                    role=u_data["role"],
                    nom_complet=u_data["nom_complet"],
                    mot_de_passe_hash=hash_password(u_data["password"]),
                    actif=1,
                )
                db.add(user)
            else:
                user.email = u_data["email"]
                user.role = u_data["role"]
                user.nom_complet = u_data["nom_complet"]
                user.mot_de_passe_hash = hash_password(u_data["password"])
                user.actif = 1
        db.commit()

        # Supprimer tout ancien compte livreur ou compte non autorisé dans la table 'utilisateurs'
        del_count = db.query(UserORM).filter(~UserORM.username.in_(allowed_usernames)).delete(synchronize_session=False)
        db.commit()
        print(f"   ✓ {len(production_staff)} comptes staff opérationnels synchronisés.")
        print("   ℹ️ Aucun compte de connexion créé pour les livreurs (les livreurs n'ont pas d'accès direct à l'application).")
        if del_count > 0:
            print(f"   ✓ {del_count} comptes obsolètes / anciens comptes livreurs supprimés de la table utilisateurs.")

        # ---------------------------------------------------------------------
        # 4.B FLOTTE DES LIVREURS OPÉRATIONNELS (TABLE livreurs)
        # ---------------------------------------------------------------------
        print(f"\n4.B Synchronisation de {len(production_couriers)} livreurs de production dans la flotte (sans axe par défaut)...")
        for c_data in production_couriers:
            courier = db.query(CourierORM).filter(CourierORM.id == c_data["id"]).first()
            if not courier:
                courier = CourierORM(
                    id=c_data["id"],
                    nom=c_data["nom"],
                    telephone=c_data["telephone"],
                    type_vehicule=c_data["type_vehicule"],
                    caution_garantie=c_data["caution_garantie"],
                    capacite_max_colis=c_data["capacite_max_colis"],
                    assigned_axis=c_data["assigned_axis"],  # None: sans axe par défaut
                    actif=1,
                )
                db.add(courier)
            else:
                courier.nom = c_data["nom"]
                courier.telephone = c_data["telephone"]
                courier.type_vehicule = c_data["type_vehicule"]
                courier.caution_garantie = c_data["caution_garantie"]
                courier.capacite_max_colis = c_data["capacite_max_colis"]
                courier.assigned_axis = c_data["assigned_axis"]  # None: sans axe par défaut
                courier.actif = 1
        db.commit()
        db.execute(text("SELECT setval('livreurs_id_seq', (SELECT COALESCE(MAX(id), 1) FROM livreurs), true);"))
        db.commit()
        print(f"   ✓ {len(production_couriers)} livreurs de production enregistrés dans la table 'livreurs' (sans axe par défaut).")

        # ---------------------------------------------------------------------
        # 5. CONTRÔLE DES PARAMÈTRES D'ENTREPRISE ET MENTIONS LÉGALES
        # ---------------------------------------------------------------------
        print("\n5. Contrôle des paramètres d'entreprise...")
        cs = db.query(CompanySettingsORM).first()
        if not cs:
            settings_corp = CompanySettingsORM(
                app_name="TMS EXPRESS 5.0",
                company_name="VIT MAD",
                nif="6005585688",
                stat="47110112021004864",
                rcs="RCS Antananarivo 2026",
                cif="0141713 / DGI - N",
                address="Lot II T 70 B Ampandrana Atsinanana, Antananarivo 101",
                phone="+261 34 00 000 00",
                email="contact@ariabox.mg",
                website="www.ariabox.mg",
                currency="MGA",
                footer_text="Merci pour votre confiance. Envois garantis et tracés.",
            )
            db.add(settings_corp)
        else:
            cs.company_name = "VIT MAD"
        db.commit()
        print("   ✓ Paramètres d'entreprise & mentions légales configurés (Entreprise: VIT MAD).")

        # ---------------------------------------------------------------------
        # 6. ÉTAT FINAL ET RAPPORT DE CONTRÔLE
        # ---------------------------------------------------------------------
        colis_count = db.query(ParcelORM).count()
        tour_count = db.query(TourORM).count()
        courier_count = db.query(CourierORM).count()
        vendor_count = db.query(VendorORM).count()
        user_count = db.query(UserORM).count()
        axis_count = db.query(AxisORM).count()
        zone_count = db.query(ZoneORM).count()
        partner_count = db.query(PartnerORM).count()

        print("\n=======================================================================")
        print("          BILAN DE LA BASE DE DONNÉES EN PRODUCTION                    ")
        print("=======================================================================")
        print(f" • Colis en base                 : {colis_count} (Vierge - 0 colis)")
        print(f" • Tournées actives              : {tour_count} (Vierge - 0 tournée)")
        print(f" • Dettes / Litiges              : 0 Ar")
        print(f" • Flotte Livreurs               : {courier_count} livreurs de production (sans axe par défaut)")
        print(f" • Expéditeurs Référencés        : {vendor_count} (Créés à l'ingestion / CRM)")
        print(f" • Comptes de connexion          : {user_count} comptes staff Hub (aucun compte livreur)")
        print(f" • Axes logistiques              : {axis_count} (Urbains & Province)")
        print(f" • Zones & Tarifs référencés     : {zone_count}")
        print(f" • Gares & Partenaires Province  : {partner_count}")
        print("=======================================================================")
        print("  🎉 BASE DE PRODUCTION PRÊTE AVEC AXES, AGENTS ET 16 LIVREURS !       ")
        print("=======================================================================\n")

    except Exception as e:
        db.rollback()
        print(f"[ERREUR] Échec du nettoyage de la base : {e}")
        raise
    finally:
        db.close()


if __name__ == "__main__":
    clean_database_for_production()
    from backend.app.infrastructure.database.seed import seed_master_data
    seed_master_data()
