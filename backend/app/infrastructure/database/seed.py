"""Database initialization and master data seeding according to CDC sections 3, 5, 6 & 12."""

from sqlalchemy import text
from backend.app.infrastructure.database.connection import Base, engine, SessionLocal
from backend.app.infrastructure.persistence.models import (
    AxisORM,
    CourierORM,
    PartnerORM,
    UserORM,
    VendorORM,
    VendorPayoutORM,
    ZoneORM,
)
# Même fonction que l'API (PBKDF2 salé) : une seule implémentation de hachage
from backend.app.infrastructure.security.auth import hash_password


def seed_master_data():
    """Initializes schema and populates master reference data."""
    print("Creating all tables in PostgreSQL...")
    Base.metadata.create_all(bind=engine)
    try:
        with engine.connect() as conn:
            conn.execute(text("ALTER TABLE colis DROP CONSTRAINT IF EXISTS colis_statut_check;"))
            conn.execute(text("""
                ALTER TABLE colis ADD CONSTRAINT colis_statut_check 
                CHECK (statut IN ('EN_DEPOT', 'ASSIGNE', 'EN_COURS', 'SOUS_TRAITE', 'LIVRE', 'ENCAISSE', 'LIVRE_ENCAISSE', 'REPORTE', 'ANNULE_RETOUR', 'ANNULE', 'RETOUR_BOUTIQUE', 'CLOTURE_CAISSE'));
            """))
            conn.execute(text("ALTER TABLE colis DROP CONSTRAINT IF EXISTS colis_mode_paiement_check;"))
            conn.execute(text("""
                ALTER TABLE colis ADD CONSTRAINT colis_mode_paiement_check 
                CHECK (mode_paiement IS NULL OR mode_paiement IN ('ESPECES', 'MVOLA', 'AIRTEL', 'ORANGE_MONEY', 'VIREMENT'));
            """))
            conn.execute(text("ALTER TABLE axes ADD COLUMN IF NOT EXISTS type_axe VARCHAR(30) DEFAULT 'URBAIN';"))
            conn.execute(text("UPDATE axes SET type_axe = 'PROVINCE' WHERE code LIKE '%PROVINCE%' AND (type_axe IS NULL OR type_axe != 'PROVINCE');"))
            conn.execute(text("ALTER TABLE colis ADD COLUMN IF NOT EXISTS reversement_id INTEGER REFERENCES reversements_vendeurs(id);"))
            conn.execute(text("ALTER TABLE colis ADD COLUMN IF NOT EXISTS statut_reversement VARCHAR(30) DEFAULT 'NON_REVERSE';"))
            conn.execute(text("ALTER TABLE utilisateurs ADD COLUMN IF NOT EXISTS assigned_flux VARCHAR(30);"))
            conn.execute(text("ALTER TABLE utilisateurs DROP CONSTRAINT IF EXISTS utilisateurs_role_check;"))
            conn.execute(text("""
                ALTER TABLE utilisateurs ADD CONSTRAINT utilisateurs_role_check 
                CHECK (role IN ('RECEPTIONNISTE', 'SUPERVISEUR', 'SUPER_ADMIN', 'LIVREUR'));
            """))
            conn.execute(text("ALTER TABLE colis ADD COLUMN IF NOT EXISTS receptionniste_id INTEGER REFERENCES utilisateurs(id);"))
            conn.execute(text("ALTER TABLE colis ADD COLUMN IF NOT EXISTS receptionniste_nom VARCHAR(100);"))
            # Priorité 7 : dépenses d'exploitation séparées des litiges
            conn.execute(text("ALTER TABLE tournees ADD COLUMN IF NOT EXISTS total_depenses DOUBLE PRECISION DEFAULT 0 NOT NULL;"))
            conn.execute(text("ALTER TABLE tournees ADD COLUMN IF NOT EXISTS motif_depenses VARCHAR(255);"))
            # Priorité 6 : frais de livraison prépayés au vendeur
            conn.execute(text("ALTER TABLE colis ADD COLUMN IF NOT EXISTS frais_prepayes_vendeur BOOLEAN DEFAULT FALSE NOT NULL;"))
            # Détails versement au quai (espèces, moyen mobile, référence)
            conn.execute(text("ALTER TABLE tournees ADD COLUMN IF NOT EXISTS montant_especes_remis DOUBLE PRECISION DEFAULT 0 NOT NULL;"))
            conn.execute(text("ALTER TABLE tournees ADD COLUMN IF NOT EXISTS montant_mobile_remis DOUBLE PRECISION DEFAULT 0 NOT NULL;"))
            conn.execute(text("ALTER TABLE tournees ADD COLUMN IF NOT EXISTS moyen_mobile VARCHAR(40);"))
            conn.execute(text("ALTER TABLE tournees ADD COLUMN IF NOT EXISTS reference_mobile VARCHAR(120);"))
            conn.commit()
    except Exception as e:
        print(f"Notice during constraint update: {e}")
    print("Tables created.")

    session = SessionLocal()
    try:
        # 1. Seed Exact Users: 1 Super Admin, 1 Directeur, 4 Agents
        exact_users = [
            UserORM(
                username="admin",
                email="admin@tmsexpress.mg",
                role="SUPER_ADMIN",
                nom_complet="Super Administrateur",
                mot_de_passe_hash=hash_password("admin123"),
                actif=1,
            ),
            UserORM(
                username="directeur",
                email="directeur@tmsexpress.mg",
                role="SUPER_ADMIN",
                nom_complet="Directeur des Opérations",
                mot_de_passe_hash=hash_password("directeur123"),
                actif=1,
            ),
            UserORM(
                username="agent1",
                email="agent1@tmsexpress.mg",
                role="RECEPTIONNISTE",
                nom_complet="Aina Razafy",
                mot_de_passe_hash=hash_password("agent123"),
                actif=1,
            ),
            UserORM(
                username="agent2",
                email="agent2@tmsexpress.mg",
                role="RECEPTIONNISTE",
                nom_complet="Faly Rabe",
                mot_de_passe_hash=hash_password("agent123"),
                actif=1,
            ),
            UserORM(
                username="agent3",
                email="agent3@tmsexpress.mg",
                role="RECEPTIONNISTE",
                nom_complet="Hery Andrianina",
                mot_de_passe_hash=hash_password("agent123"),
                actif=1,
            ),
            UserORM(
                username="agent4",
                email="agent4@tmsexpress.mg",
                role="RECEPTIONNISTE",
                nom_complet="Voahirana Rasoanaivo",
                mot_de_passe_hash=hash_password("agent123"),
                actif=1,
            ),
        ]
        for u in exact_users:
            existing = session.query(UserORM).filter(UserORM.username == u.username).first()
            if not existing:
                session.add(u)
            else:
                existing.nom_complet = u.nom_complet
                existing.role = u.role
                existing.email = u.email
                existing.mot_de_passe_hash = u.mot_de_passe_hash
                existing.actif = 1
        session.commit()
        print("6 Exact Users seeded (1 Super Admin, 1 Directeur, 4 Agents).")

        # 2. Seed the 9 Real Logistic Axes & Zones from Excel
        from backend.app.infrastructure.database.seed_real_urban_axes import apply_real_axes_migration
        apply_real_axes_migration()
        print("Real operational axes and zones seeded.")

        # 2b. Mots-clés de détection d'axe et de tarif (données dans la base, pas dans le code)
        from backend.app.infrastructure.database.seed_mots_cles import seed_mots_cles_detection
        print(f"Mots-clés de détection ajoutés : {seed_mots_cles_detection(session)}")

        # 3. Seed Partners (Gares & Cooperatives)
        if not session.query(PartnerORM).first():
            print("Seeding partner stations and cooperatives...")
            partners = [
                # Stations (Gares)
                PartnerORM(
                    nom="Gare Routière Ambodivona",
                    contact="034 00 111 22",
                    type="GARE",
                    gare_rattachement="Ambodivona",
                    actif=1,
                ),
                PartnerORM(
                    nom="Gare Routière Andohatapenaka (Maki)",
                    contact="033 00 333 44",
                    type="GARE",
                    gare_rattachement="Andohatapenaka",
                    actif=1,
                ),
                # Cooperatives
                PartnerORM(
                    nom="Cotisse Transport",
                    contact="032 11 025 00",
                    type="COOPERATIVE",
                    gare_rattachement="Ambodivona",
                    actif=1,
                ),
                PartnerORM(
                    nom="Besady Plus",
                    contact="033 15 444 77",
                    type="COOPERATIVE",
                    gare_rattachement="Andohatapenaka",
                    actif=1,
                ),
                PartnerORM(
                    nom="Trans Texpress",
                    contact="034 88 999 00",
                    type="COOPERATIVE",
                    gare_rattachement="Ambodivona",
                    actif=1,
                ),
            ]
            session.add_all(partners)
            session.commit()
            print("Partners seeded.")

        # 4. Flotte réelle des 16 livreurs de production (sans axe par défaut)
        print("Synchronisation de la flotte des 16 vrais livreurs de production...")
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
        for c_data in production_couriers:
            courier = session.query(CourierORM).filter(CourierORM.id == c_data["id"]).first()
            if not courier:
                courier = CourierORM(
                    id=c_data["id"],
                    nom=c_data["nom"],
                    telephone=c_data["telephone"],
                    type_vehicule=c_data["type_vehicule"],
                    caution_garantie=c_data["caution_garantie"],
                    capacite_max_colis=c_data["capacite_max_colis"],
                    assigned_axis=c_data["assigned_axis"],
                    actif=1,
                )
                session.add(courier)
            else:
                courier.nom = c_data["nom"]
                courier.telephone = c_data["telephone"]
                courier.type_vehicule = c_data["type_vehicule"]
                courier.caution_garantie = c_data["caution_garantie"]
                courier.capacite_max_colis = c_data["capacite_max_colis"]
                courier.assigned_axis = c_data["assigned_axis"]
                courier.actif = 1
        session.commit()

        # Supprimer tout faux compte livreur de test ou id obsolète
        session.query(CourierORM).filter(
            (CourierORM.id > 16) | CourierORM.nom.ilike("%test%") | CourierORM.nom.ilike("%integration%")
        ).delete(synchronize_session=False)
        session.commit()

        # Les livreurs n'ont aucun compte web dans la table utilisateurs
        session.execute(text("DELETE FROM utilisateurs WHERE role = 'LIVREUR' OR username LIKE 'livreur%';"))
        session.commit()

        try:
            session.execute(text("SELECT setval('livreurs_id_seq', (SELECT COALESCE(MAX(id), 1) FROM livreurs), true);"))
            session.commit()
        except Exception:
            pass
        print(f"{len(production_couriers)} vrais livreurs de production synchronisés dans la table 'livreurs'.")

        # 5. Seed initial Expéditeurs / Donneurs d'Ordre (Cybermarchands réels)
        real_expediteurs = [
            {"nom": "Maestro MDG", "telephone": "325074467", "adresse": "Faravohitra akaiky EKAR"},
            {"nom": "GOLDENRAMA", "telephone": "349056592", "adresse": "TSARALALANA"},
            {"nom": "Niaina Tascha", "telephone": "347493868", "adresse": "ambohimangakely ikianja"},
            {"nom": "Truc Mada All", "telephone": "343971236", "adresse": "Sabotsy Namehana (ateriny au bureau)"},
            {"nom": "Manuella Rab", "telephone": "345475327", "adresse": "Ankadifotsy eo @ Popety"},
            {"nom": "SA Acessoires", "telephone": None, "adresse": "CITIC behoririka"},
            {"nom": "Mialy Landry", "telephone": "349302800", "adresse": "Ankadifotsy"},
            {"nom": "Ando lalaina", "telephone": "345961095", "adresse": "Ambondrona antaninandro"},
            {"nom": "JEJO BOUTIQUE", "telephone": "343120271", "adresse": "Ambondrona en face FJKM"},
            {"nom": "Jenn Jma", "telephone": "343809691", "adresse": "Behoririka"},
            {"nom": "Jany Rasamoely", "telephone": "342520692", "adresse": "Andravoahangy"},
            {"nom": "Aicha Tania", "telephone": "346265165", "adresse": "Ankadindramamy na Ankatso"},
            {"nom": "Carène Miangola", "telephone": "340627608", "adresse": "Ambondrona"},
            {"nom": "Faby Fabīola", "telephone": "381097557/ 0347680091", "adresse": "Rasalama de midina 40m otran'ny hoe ho any besarety dia misy oe laptop city dia rehefa eo miantso"},
            {"nom": "Saÿa Rah/shopping by SA", "telephone": "381894447", "adresse": "ateriny au bureau"},
            {"nom": "mme veromanitra", "telephone": "341276732", "adresse": "itaosy cité"},
            {"nom": "amyna elysa", "telephone": "343224276", "adresse": "ateriny au bureau"},
            {"nom": "mme gaelle", "telephone": "385153731", "adresse": None},
            {"nom": "Miray Andriambelo", "telephone": "348246949", "adresse": "Andravoahangy Ambony Ampitany MDG Manjantiana"},
            {"nom": "Mme Tiavina Stéphanie Tiavina Tsimanantsahala", "telephone": "345664722", "adresse": "soavina gendarme"},
            {"nom": "fara nomena", "telephone": "343244895", "adresse": None},
            {"nom": "meva women", "telephone": "038 45 936 17", "adresse": None},
            {"nom": "Aura Madagascar", "telephone": "326548978", "adresse": "andrefan'ambohjanahary"},
            {"nom": "Liantsoa Iharifitia", "telephone": "327958276", "adresse": None},
            {"nom": "Christiana Fenosoa", "telephone": "034 74 794 84", "adresse": "mandrimena andoharanofotsy"},
            {"nom": "Sarah Rak (Mvola:Mitia)", "telephone": "327015535", "adresse": "Andravoahangy ambony"},
            {"nom": "Mika Andriamiadana", "telephone": "341191701", "adresse": "ateriny au bureau"},
            {"nom": "Globe", "telephone": "page fb (Trh Commercial)", "adresse": "globe Behoririka"},
            {"nom": "mme Maholy (whatsapp)", "telephone": "343961717", "adresse": "ateriny au bureau"},
            {"nom": "zokin'i madama", "telephone": "0349486020/037 31 805 19", "adresse": "soavimbahoaka"},
            {"nom": "O divers Madagascar", "telephone": None, "adresse": "ateriny au bureau"},
            {"nom": "Manyola Yve", "telephone": "325422748", "adresse": "ambolokandrina"},
            {"nom": "Annah andria", "telephone": "Whatsapp (0383624156)", "adresse": "ateriny au bureau"},
            {"nom": "Mme Hajasoa", "telephone": "325969389", "adresse": "ateriny au bureau"},
            {"nom": "Nenee MG/ chezciara", "telephone": "389823504", "adresse": None},
            {"nom": "tamby vaniala", "telephone": "342329700", "adresse": "SOCOTEC ankadivato"},
            {"nom": "Mme hanitra", "telephone": "321108368", "adresse": "antaninandro jovena"},
            {"nom": "mr feno", "telephone": "346977709", "adresse": None},
            {"nom": "Gildas batomanantsoa", "telephone": "347216801", "adresse": "mamory ivato"},
            {"nom": "RMR shania", "telephone": "323162654", "adresse": "mahazoarivo"},
            {"nom": "Ravaka ravelomananan", "telephone": "349454107", "adresse": "ambatoroka ambany"},
            {"nom": "DREAM SHOP", "telephone": "343066993", "adresse": None},
            {"nom": "Mr Henriot", "telephone": "341991637", "adresse": "ateriny au bureau"},
            {"nom": "VICTORIA", "telephone": "345831688", "adresse": None},
            {"nom": "NIAINA NATACHA", "telephone": "388547696", "adresse": "anosibe eo am akoho"},
            {"nom": "MAMI SOA", "telephone": "330278769", "adresse": "ankatso ei am 119"},
            {"nom": "SEI AI", "telephone": "034 36 466 77", "adresse": "ambatolampy antehiroka arret bus 114"},
            {"nom": "MME ANNAH", "telephone": "346692958", "adresse": None},
            {"nom": "MR TOVO (fille ou garcon)", "telephone": "348475300", "adresse": None},
            {"nom": "MME MIANGALY", "telephone": "345080892", "adresse": None},
            {"nom": "MR JONATHAN", "telephone": "347863261", "adresse": None},
            {"nom": "MME CHRISTINE", "telephone": "+261 38 93 948 00/0388287690", "adresse": "TSIMBAZAZA BNI"},
            {"nom": "O'DIVERS", "telephone": "344184104", "adresse": None},
            {"nom": "SI SHOES", "telephone": "34 80 107 78", "adresse": None},
            {"nom": "MME AINA", "telephone": "343570260", "adresse": "ANKADIFOTSY"},
            {"nom": "mi ra shop", "telephone": "349298770", "adresse": "aterina am bureau"},
            {"nom": "MME DINA SOA", "telephone": "345548887", "adresse": None},
            {"nom": "Andry MC Animateur Chanteur", "telephone": "384689540", "adresse": "Ankazomanga Banque Smmec"},
            {"nom": "VOAHARY RANAIVOSON", "telephone": "381843239", "adresse": "ILAFY"},
            {"nom": "nounoucha", "telephone": "344083742", "adresse": None},
            {"nom": "ady gasy", "telephone": "385707975", "adresse": None},
            {"nom": "RIK IRIAH", "telephone": "330425139", "adresse": None},
            {"nom": "cynthia/top vente/1001 article", "telephone": "348457214", "adresse": None},
            {"nom": "mme maelle", "telephone": "340616616", "adresse": "anosizato"},
            {"nom": "Ando lalaina (2)", "telephone": "034 59 610 95", "adresse": None},
            {"nom": "ny felana", "telephone": "344141449", "adresse": None},
            {"nom": "mme faniry", "telephone": "347912656", "adresse": "whatsapp"},
            {"nom": "MME DINA", "telephone": "345548887", "adresse": None},
            {"nom": "MR TIAVINA", "telephone": "381654492", "adresse": None},
            {"nom": "MR LANDRY", "telephone": "349302800", "adresse": "ANKADIFOTSY/WHATSAPP"},
            {"nom": "KOLOINA/JEJO BOUTIQUE AMBONDRONA", "telephone": "386098023", "adresse": None},
            {"nom": "harilanto", "telephone": "388322359", "adresse": None},
            {"nom": "MR mandresy/speedy shop", "telephone": "340017884", "adresse": None},
            {"nom": "mr mamihasina", "telephone": "340978070", "adresse": None},
            {"nom": "mme lala/mihaja soamananjara", "telephone": "344055783", "adresse": None},
            {"nom": "mme marinah/glamour", "telephone": "0329490348/0346996926", "adresse": None},
            {"nom": "tohy cedric/shopeverse", "telephone": "345567641", "adresse": None},
            {"nom": "lalaina hlt", "telephone": "034 27 280 90", "adresse": "ampanotokana"},
            {"nom": "tinasoa mode", "telephone": "345048981", "adresse": None},
            {"nom": "mme cynthia", "telephone": "389748465", "adresse": None},
            {"nom": "mr olivier", "telephone": "0349036883/0341590845", "adresse": "andranomena arret bus 154"},
            {"nom": "mme kiady", "telephone": "346989205", "adresse": None},
            {"nom": "Cindy Axelle", "telephone": "034 73 165 32", "adresse": "N'essentielle - Immeuble Colis express Ambohibao près station total ato amin'ny 1er étage"},
            {"nom": "Tiricia Sing", "telephone": "034.12.529.57", "adresse": "ankadindratombo"},
            {"nom": "mme Ialy", "telephone": "0334114264/0329588377", "adresse": None},
            {"nom": "ONY /Petites pépites", "telephone": "0348290403/038 81 984 15", "adresse": None},
            {"nom": "Be coquette", "telephone": "340769827", "adresse": None},
            {"nom": "Annah safidisoa/andel,mg", "telephone": "340869897", "adresse": None},
            {"nom": "aliah hari's", "telephone": "388167849", "adresse": None},
            {"nom": "meilin raza", "telephone": "342686322", "adresse": None},
            {"nom": "Véro Yasumi Inuzuka", "telephone": "034 08 951 67", "adresse": None},
            {"nom": "mme hanitriniaina", "telephone": "340374302", "adresse": None},
            {"nom": "IALY RABELISA", "telephone": "334114264", "adresse": None},
            {"nom": "VALERIE", "telephone": "345980263", "adresse": "ANALAMAHITSY"},
            {"nom": "hanitriniala", "telephone": "389105999", "adresse": None},
            {"nom": "farah ran", "telephone": "387511175", "adresse": None},
            {"nom": "mme sandra", "telephone": "342188951", "adresse": None},
            {"nom": "mme karen", "telephone": "0383570268/0337537552", "adresse": None},
            {"nom": "BOUTIQUE WANNA", "telephone": "034 76 122 33/038 06 336 17", "adresse": None},
            {"nom": "Mr loic", "telephone": "0338741483/+261 33 02 178 72", "adresse": "antsirabe"},
            {"nom": "SAL'OHY", "telephone": "344548839", "adresse": None},
            {"nom": "MAMITIANA RAN", "telephone": "341894218", "adresse": None},
        ]
        existing_vendors = {v.nom: v for v in session.query(VendorORM).all()}
        added_vendors = 0
        for item in real_expediteurs:
            if item["nom"] not in existing_vendors:
                session.add(VendorORM(
                    nom=item["nom"],
                    type_expediteur="CYBERMARCHAND",
                    telephone=item["telephone"],
                    adresse=item["adresse"],
                    modalite_paiement="COMPTANT",
                    actif=1,
                ))
                added_vendors += 1
        if added_vendors:
            session.commit()
        print(f"{added_vendors} nouveaux expéditeurs (cybermarchands) ajoutés dans la table 'vendeurs'.")

        print("Master reference data seeded successfully.")
    finally:
        session.close()


if __name__ == "__main__":
    seed_master_data()
