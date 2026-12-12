# Requête : récupérer toutes les expediteurs (table `vendeurs`)

## Objectif
Exécuter une requête SQL (ou via l'API) pour lister toutes les expediteurs (vendeurs, `actif=1`).

## Contexte
- Table : `vendeurs` (définition ORM : `backend/app/infrastructure/persistence/models.py:58`, classe `VendorORM`).
- Colonnes pertinentes : `id`, `nom`, `type_expediteur` (`CYBERMARCHAND` | `PARTICULIER` | `ENTREPRISE`), `telephone`, `adresse`, `email`, `contact_responsable`, `nif_stat`, `modalite_paiement`, `actif`.
- La DB cible est PostgreSQL : `backend/.env` → `postgresql+psycopg://postgres:postgres@localhost:5432/tms_express_db`.
- L'API exposée par le backend fait déjà la même chose : `GET /api/v1/master/vendors` (filtre `actif=1`, `backend/app/interfaces/rest/master_data_router.py:387-406`).
- Si la DB n'a pas été seedée, le résultat sera vide (les expediteurs viennent des seed scripts : `seed.py`, `migrate_expediteurs.py`, `reset_and_seed_real_data.py`).

## Étapes (exécution demandée : `psql` ; à faire par un agent exécutant des commandes)
1. Requête SQL directe (depuis la racine du repo, avec `psql`) :
   `psql "postgresql://postgres:postgres@localhost:5432/tms_express_db" -c "SELECT id, nom, type_expediteur, telephone, adresse, contact_responsable, nif_stat, modalite_paiement FROM vendeurs WHERE actif = 1 ORDER BY nom;"`
2. Alternative via l'API (backend uvicorn sur le port 8000) :
   `curl -s http://localhost:8000/api/v1/master/vendors`
3. Alternative via le code existant : `python -c "from backend.app.infrastructure.database.connection import SessionLocal; ..."` (boucle `db.query(VendorORM).all()` en filtrant `actif=1`).

## Attendu (si la DB a été seedée)
- Mod'Tanà Boutique — CYBERMARCHAND
- Cabinet Juridique & Audit Tanà — ENTREPRISE
- Rasoamalala Hanta (Envoi Personnel) — PARTICULIER
- TsenaTech Madagascar — CYBERMARCHAND (source : `reset_and_seed_real_data.py:297-303`)
- Beauté Naturelle Malagasy — CYBERMARCHAND (source : `reset_and_seed_real_data.py:304-311`)
- Laboratoire Médical Analakely — ENTREPRISE (source : `reset_and_seed_real_data.py:321-327`)

## Risques / validation
- Si `psql` n'est pas installé : utiliser l'API (`curl`) après avoir démarré le backend (`python -m uvicorn backend.app.main:app --port 8000`).
- Résultat vide attendu si les seeds n'ont pas été exécutés.
- Ceci session n'a pas la capacité d'exécution (commandes shell bloquées) : le lancement doit être fait par un agent exécutant des commandes.
