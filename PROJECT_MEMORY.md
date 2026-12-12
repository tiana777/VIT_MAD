# TMS EXPRESS 5.0 — Mémoire projet

> Fichier de référence pour reprendre le projet rapidement. Rédigé à partir d'une lecture du code (domaine, machine d'état, auth, routes, persistance, cahier des charges). Les tests n'ont **pas** été relancés pour rédiger ce document.
> Complète sans les remplacer : `README.md` (installation), `cdc.md` (cahier des charges), `PLAN_v5.1.0.md` (amendements A1–A7), `.history-memo/` (journal).
> Date de rédaction : 2026-12-10. Branche : `main`.

---

## 1. Résumé en une phrase

Système de gestion du **dernier kilomètre urbain** (Tana, deux-roues) et des **expéditions régionales en Province** (sous-traitance aux coopératives en gare routière), avec encaissement **COD** (paiement à la livraison), suivi des livreurs, caisse, dettes et reversements aux vendeurs (« cybermarchands »).

Entreprise par défaut dans le code : **VIT MAD** (surchargeable par `.env` / base). Devise : **Ariary (MGA)**, entiers sans décimales. Fuseau : **Indian/Antananarivo (GMT+3)**.

---

## 2. Stack et lancement

| Couche | Technologies |
|---|---|
| Backend | Python (README : 3.10+, CDC : 3.12+), FastAPI, Strawberry GraphQL, SQLAlchemy 2.x, psycopg 3, Pydantic v2, Pytest |
| Frontend | Next.js 14 (App Router), React 18, TypeScript, Tailwind 3, lucide-react, xlsx, Cypress 14 |
| Base | PostgreSQL 14+ (base `tms_express_db`) |

**Lancement Windows** : `start.bat` (backend uvicorn port 8000 via `backend\.venv\Scripts\python.exe`, frontend `npm run start` port 3000 après `npm run build`). `stop.bat` libère 8000/3000. `status.bat` pour l'état.

**Commande backend manuelle** (depuis la racine) :
```
set PYTHONPATH=.
backend\.venv\Scripts\python.exe -m uvicorn backend.app.main:app --host 0.0.0.0 --port 8000
```
Les imports sont de la forme `backend.app...` : **lancer depuis la racine du projet** avec `PYTHONPATH=.`.

**Production** : `ecosystem.config.js` (PM2) et `setup_server.py` (installation complète, build Next, config Nginx via `nginx.conf.example`). `install.bat` / `install.sh` pour l'installation locale.

**Variables d'environnement** (`backend/.env`, chargé automatiquement par `core/config.py`) : `DATABASE_URL`, `SECRET_KEY`, `ENVIRONMENT`, `PROJECT_NAME`, `COMPANY_NAME`, `COMPANY_NIF`, `COMPANY_STAT`, `COMPANY_RCS`, `COMPANY_CIF`, `COMPANY_ADDRESS`, `COMPANY_PHONE`, `COMPANY_EMAIL`, `COMPANY_WEBSITE`, `TIMEZONE`, `CURRENCY`, `GEMINI_API_KEY`, `GEMINI_MODEL` (défaut `gemini-1.5-flash`).
Frontend : `NEXT_PUBLIC_API_URL` (défaut `http://localhost:8000/api/v1`, sinon déduit du hostname).

**Endpoints** : REST préfixe `/api/v1` ; GraphQL `/graphql` ; Swagger `/docs` ; `/health`.

---

## 3. Arborescence utile

```
backend/
  app/
    main.py                      # FastAPI, CORS, montage des routers + GraphQL
    core/config.py               # Settings (lit .env, défauts en dur — voir §10)
    domain/                      # RÈGLES MÉTIER PURES (pas de SQLAlchemy)
      models/   parcel.py, tour.py, courier.py, vendor.py, dispute.py
      state_machine/parcel_fsm.py   # statuts, transitions autorisées, données requises
      value_objects/  money.py, axis.py, phone_number.py
      services/ axis_detector.py (axe/tarif depuis l'adresse), scorecard_engine.py
      repositories/interfaces.py   # interfaces abstraites (IParcelRepository…)
      exceptions.py
    application/
      dtos/           # Pydantic : parcel_dtos, other_dtos, payout_dtos, auth_dtos
      use_cases/      # parcel_use_cases (1060 l.), tour_use_cases (731 l.), payout_use_cases
    infrastructure/
      persistence/models.py        # ORM SQLAlchemy (19 tables)
      persistence/repositories.py  # implémentations Postgres des repositories
      database/connection.py       # engine, SessionLocal, get_db, création/recréation de la base
      database/*.py                # seeds / migrations ponctuelles / nettoyage (nombreux, ad hoc)
      security/auth.py             # hash SHA-256, JWT HS256 maison, get_current_user, require_roles
    interfaces/
      rest/   auth, parcel, tour, courier, dispute, master_data, payout, ai_vision (*_router.py)
      graphql/schema.py            # Query + Mutation Strawberry
  tests/        unit/ (≈10 fichiers), integration/ (2), test_all_scenarios_e2e.py
  migration_v5.1.0.sql             # migration SQL manuelle (idempotente)
  tms.db                           # base SQLite résiduelle, suivie par Git (non utilisée par la config PostgreSQL)

frontend/src/
  app/   ai-settings, cash, couriers, crm, dispatch (+ province), disputes, import,
         inbound, login, referentiel, scorecards, tracking, page.tsx (accueil)
  components/  AppShell, Sidebar, HeaderUserRole, StatusBadge, AxisBadge, OperatorBadge,
               ParcelHistoryModal, WhatsAppModal, RoadmapA4Landscape (feuille de route A4)
  lib/         api.ts (client HTTP, 1574 l.), axis.ts, cashSettlement.ts, phone.ts, date.ts
  context/CompanyContext.tsx, types/index.ts
  cypress/e2e/   ~19 specs métier (dispatch, inbound, import, cash, couriers, disputes, tracking…)

cdc.md              # Cahier des charges v5.0 (référence fonctionnelle, 100 Ko)
PLAN_v5.1.0.md      # Plan d'implémentation des amendements A1–A7
README.md           # Guide d'installation (en français)
```

**Pièges de structure** : `.kilo/worktrees/exuberant-vulcanodon/` est une **copie complète** du projet avec son propre `.git` (ne pas la modifier par erreur). Deux environnements Python : `venv/` (racine) et `backend/.venv/` (utilisé par `start.bat`). Beaucoup de scripts ponctuels à la racine (`check_gare.py`, `read_page.py`, `test_axis.py`, `commit_msg*.txt`, `update_gare.py`…).

---

## 4. Domaine métier

### 4.1 Vocabulaire
- **BDR** : bordereau / numéro de suivi d'un colis (`tracking_number`, généré séquentiellement par `generate_next_bdr`).
- **COD** (*Cash On Delivery*) : le livreur encaisse la marchandise (+ frais) chez le client.
- **Hub Central / Tsiazotafo** : entrepôt central à Tana (statut `EN_DEPOT` = « En Dépôt (Hub Tsiazotafo) »).
- **Axe** : corridor logistique radial depuis le hub (ex. `AXE_ITAOSY`), détermine la tournée.
- **Gare / Navette** : gares routières (Ambodivona à l'Est, Fasan'ny Karana au Sud, Andohatapenaka au Nord/Ouest) où les colis Province sont déposés chez une **coopérative** de transport.
- **Récépissé** : preuve officielle de dépôt coopérative (`partner_reference`).
- **Décharge** : bilan de caisse d'une tournée (livreur urbain, ou navette gare).
- **Reversement** : paiement net d'un vendeur (`reversements_vendeurs`, module Payouts).
- **Dette livreur** (`dettes_livreurs`) : déficit de caisse ou sinistre imputé, remboursable par échéancier ou annulé en force majeure (dépôt de PV).
- **Cybermarchand / Particulier / Entreprise** : les trois types d'expéditeurs (`SenderType`, table `vendeurs`).

### 4.2 Flux (`FluxType`)
`COD` (marchandise + livraison), `SIMPLE` (port payé, marchandise = 0), `RETOUR` (SAV), `PROVINCE` (fret via coopérative), `ENTREPRISE` (B2B, facturation périodique).
Invariant : un `SIMPLE` doit avoir une marchandise à 0.

### 4.3 Machine d'état du colis (`domain/state_machine/parcel_fsm.py`)
Statuts : `EN_DEPOT`, `ASSIGNE`, `EN_COURS`, `SOUS_TRAITE`, `LIVRE`, `ENCAISSE`, `LIVRE_ENCAISSE`, `REPORTE`, `ANNULE_RETOUR`, `RETOUR_BOUTIQUE`, `CLOTURE_CAISSE`.

Transitions principales :
- `EN_DEPOT` → `ASSIGNE` | `SOUS_TRAITE`
- `ASSIGNE` → `EN_COURS` | `SOUS_TRAITE` | `EN_DEPOT` | `ASSIGNE` (réassignation)
- `EN_COURS` → `LIVRE` | `ENCAISSE` | `LIVRE_ENCAISSE` | `REPORTE` | `ANNULE_RETOUR` | `ASSIGNE` | `SOUS_TRAITE`
- `SOUS_TRAITE` → `LIVRE` | `ENCAISSE` | `LIVRE_ENCAISSE` | `ANNULE_RETOUR` | `REPORTE` | `EN_DEPOT` | `CLOTURE_CAISSE`
- `LIVRE` → `ENCAISSE` | `LIVRE_ENCAISSE` | `CLOTURE_CAISSE`
- `ENCAISSE` / `LIVRE_ENCAISSE` → `CLOTURE_CAISSE`
- `REPORTE` → `EN_DEPOT` | `ASSIGNE`
- `ANNULE_RETOUR` → `RETOUR_BOUTIQUE` | `EN_DEPOT`
- `RETOUR_BOUTIQUE`, `CLOTURE_CAISSE` : terminaux.

Données obligatoires par transition :
- `ASSIGNE` : `courier_id`.
- `SOUS_TRAITE` : nom de coopérative, numéro de récépissé, frais de fret ≥ 0.
- `ENCAISSE` / `LIVRE_ENCAISSE` (depuis EN_COURS ou LIVRE) : mode de paiement.
- `REPORTE` : date `YYYY-MM-DD` + motif.
- `ANNULE_RETOUR` : motif.

### 4.4 Règles COD (`domain/models/parcel.py`)
- `total_to_collect` = marchandise + frais de livraison, sauf si `frais_prepayes_vendeur` (alors marchandise seule).
- `encaissement_lieu` : `LIVREUR` (défaut), `SIEGE` (rien dû par le livreur), `DIRECT_VENDEUR` avec `repartition_vendeur` = `COD_SEUL` | `FRAIS_SEUL` | `TOUT_VENDEUR`.
- `courier_due_amount` = ce que le livreur doit remettre au quai (via `collection_split`, sauf si `montant_encaisse_livreur` est renseigné).
- **Paiement anticipé** (`mark_as_prepaid`) : `ALL` (neutralise tout, frais à 0), `ALL_TO_VENDOR` (payé au cybermarchand, frais restent dus par le vendeur), `MERCHANDISE_ONLY`, `DELIVERY_FEE_ONLY` / `FRAIS_VENDEUR`. Chaque cas est tracé dans `observation`.
- Modification de frais de livraison : **uniquement en `EN_COURS`**. Adresse modifiable en `EN_DEPOT`, `ASSIGNE`, `EN_COURS`, `REPORTE`. Statuts terminaux = aucune modification.
- Axe modifiable manuellement uniquement en `EN_DEPOT` ou `ASSIGNE`.

### 4.5 Modes de paiement
`ESPECES`, `MVOLA`, `AIRTEL`, `ORANGE_MONEY`, `VIREMENT`.

### 4.6 Axes et tarifs
- Axes urbains (9 « réels ») : `AXE_CENTRE_1`, `AXE_CENTRE_2`, `AXE_ITAOSY`, `AXE_AMPITATAFIKA`, `AXE_AMBOHIMANGAKELY`, `AXE_SABOTSY_NAMEHANA`, `AXE_IVATO`, `AXE_IAVOLOHA`, `AXE_ALASORA`.
- Axes legacy : `AXE_CENTRE`, `AXE_RN1`, `AXE_RN2`, `AXE_RN3`, `AXE_RN4`, `AXE_RN7`, `AXE_SUD_EST`.
- Province : `AXE_PROVINCE`.
- Détection automatique depuis l'adresse (`AxisAutoDetector.detect`, `detect_fee`) : suggestion **non bloquante**, l'utilisateur peut forcer l'axe (CDC §5.2).
- **Grille tarifaire** (CDC §5.3) : 3 000 Ar (6 arrondissements de la CUA), 4 000 Ar (1ère couronne : Avaradrano, Atsimondrano, Ambohidratrimo, Ambohimangakely), 5 000 Ar (grande couronne, dont Ivato). Si `delivery_fee` non fourni, il est auto-détecté.
- Gares : `GARE_ROUTIERE_TO_AXIS` dans `axis_detector.py` (mapping gare → axe).

### 4.7 Tournées et caisse
- Tournée (`Tour`) : statuts `ASSIGNE` → `EN_COURS` → `CLOTURE`. Un livreur a un `max_parcels` ≤ **30** (règle dure dans l'entité `Courier`).
- **Décharge urbaine** (`Tour.compute_cash_discrepancy`) : `Écart = (Espèces + Mobile remis + Dépenses justifiées) − Total théorique`. Total théorique = somme des `courier_due_amount` des colis LIVRE / ENCAISSE / LIVRE_ENCAISSE / CLOTURE_CAISSE / SOUS_TRAITE.
- Si écart < 0 à la clôture (`close_tour`) : **dette automatique** créée dans `dettes_livreurs` (raison « Déficit de caisse … »). Les dépenses d'exploitation (carburant, fret) doivent avoir un motif.
- Décharge navette gare (CDC §13.2) : avance de caisse − (reliquat + frais de fret justifiés par récépissé) ; tout non justifié = dette du chauffeur.
- Clôture comptable `CLOTURE_CAISSE` : Super Admin uniquement (`bulk-close-cash`).

### 4.8 Litiges / dettes (`domain/models/dispute.py`)
Types d'incident, statuts de dette, remboursement (`record_repayment`), **plafond légal de retenue** sur salaire (`calculate_max_legal_deduction`), annulation en **force majeure** avec référence de PV.

### 4.9 Reversement vendeur (`payout_use_cases.py`)
Solde net vendeur = marchandises livrées − frais de livraison convenus (tous colis traités) + indemnisations sinistres (CDC §13.3). Endpoints `GET /payouts/pending` puis `POST /payouts`.

### 4.10 Scorecard livreur
`ScorecardEngine` : 5 KPI, score global mensuel, paliers de prime (CDC §10). Endpoints `/couriers/{id}/scorecard` et `/couriers/scorecards/leaderboard`.

### 4.11 Province (sous-traitance)
Flux : réception au hub → `EN_DEPOT` / `AXE_PROVINCE` → dispatch navette → dépôt à la coopérative (récépissé + immatriculation taxi-brousse + contact chauffeur + frais de fret) → `SOUS_TRAITE` → COD payé à la mise en voiture (MVola/Orange/Airtel) → retrait destinataire au guichet → `LIVRE_ENCAISSE`. Délai de garde 7 jours, puis retour → `ANNULE_RETOUR`.

---

## 5. Rôles et accès

| Rôle | Accès principal |
|---|---|
| `RECEPTIONNISTE` | Création de colis (inbound), déclaration de constat, suppression de ses colis **uniquement si EN_DEPOT** |
| `SUPERVISEUR` | Dispatch, feuilles de route, pointage, KPI, scorecards, litiges (constat), lecture du référentiel |
| `SUPER_ADMIN` | Tout : encaissements, clôture de caisse, reversements, référentiel, gestion utilisateurs, suppression |
| `LIVREUR` | Consultation de sa tournée. **Ne peut pas se connecter à l'interface web** (`auth_router.py` renvoie 403 au login) |

Matrice RBAC complète : CDC §3.4. Contrôle côté API : `require_roles([...])` sur la plupart des routes (voir §10 : **contournable**).

---

## 6. API

### 6.1 REST (préfixe `/api/v1`)
- **auth** : `POST /login`, `GET /me`, `GET|POST /users`, `PATCH /users/{id}`, `PATCH /users/{id}/toggle-status`, `DELETE /users/{id}` (SUPER_ADMIN).
- **parcels** : `POST ""`, `POST /batch`, `GET ""` (filtres), `GET /{id}`, `GET /{id}/history`, `PATCH /{id}/status`, `PATCH /{id}/axis`, `PATCH /{id}/contact`, `POST /{id}/reassign`, `POST /{id}/prepaid`, `POST /bulk-close-cash`, `DELETE /{id}`, `POST /bulk-delete`.
- **tours** : `POST ""`, `GET ""`, `GET /{id}`, `POST /{id}/start`, `POST /{id}/unassign/{parcel_id}`, `POST /{id}/close`.
- **couriers** : `GET|POST ""`, `PATCH /{id}`, `PATCH /{id}/toggle-status`, `DELETE /{id}`, `PATCH /{id}/capacity`, `PATCH /{id}/axis`, `GET /{id}/scorecard`, `GET /scorecards/leaderboard`.
- **disputes** : `GET|POST ""`, `POST /{id}/repay`, `POST /{id}/force-majeure`.
- **master-data** : axes (CRUD + `POST/DELETE /axes/{id}/zones`), zones (CRUD), partners (CRUD), vendors (GET/POST/PATCH), `GET|PATCH /company-settings`.
- **payouts** : `GET /pending`, `GET /pending/{vendor_id}`, `POST ""`, `GET ""`, `GET /{id}`.
- **ai-vision** : `GET|POST /ai-config`, `GET /ai-consumption`, `POST /recognize-ai` (upload image), `POST /recognize-ai-json`. OCR de bordereaux via **Gemini**, consommation loguée (`ai_consumption_logs`).

### 6.2 GraphQL (`/graphql`)
Query : `parcels`, `parcel`, `couriers`, `tour`, `tours`, `disputes`, `scorecard`, `axes`, `vendors`.
Mutation : `create_parcel`, `update_parcel_status`, `override_parcel_axis`, `assign_tour`, `close_tour`, `repay_debt`.
**Aucune vérification d'authentification dans `schema.py`** (voir §10).

---

## 7. Persistance

Base PostgreSQL. Tables ORM (`infrastructure/persistence/models.py`) :
`utilisateurs`, `livreurs`, `vendeurs`, `axes`, `zones`, `lignes_destinations`, `partenaires`, `tournees`, `colis`, `colis_statut_historique`, `encaissements`, `dettes_livreurs`, `remboursements_dettes`, `evaluations_performance`, `reversements_vendeurs`, `parametres_entreprise`, `parametres_systeme`, `audit_log`, `ai_consumption_logs`.

- Le schéma **n'est pas créé au démarrage de l'API** : il l'est par `Base.metadata.create_all` dans `seed.py` et `clean_for_production.py` (appelé par `setup_server.py`). Les évolutions passent par des scripts `migrate_*.py` et `migration_v5.1.0.sql` (manuel).
- `connection.py` : crée la base si absente, et peut la **recréer** (DROP DATABASE, ou DROP SCHEMA public CASCADE en repli).
- Données de référence : `parametres_entreprise` (identité légale), `parametres_systeme` (ex. clé Gemini persistée), `axes` / `zones` / `lignes_destinations` (référentiel dynamique).
- Repositories Postgres : `PostgresParcelRepository`, `PostgresCourierRepository`, `PostgresTourRepository`, `PostgresDisputeRepository`, `PostgresVendorRepository`.

---

## 8. Frontend : fonctionnement

- Client HTTP unique : `frontend/src/lib/api.ts`. Il envoie `Authorization: Bearer` (si token en `localStorage.tms_token`) **et** les en-têtes `X-User-Role` (défaut `SUPERVISEUR`), `X-User-Id`, `X-Username` depuis `localStorage`.
- Login : `/login` → stocke token, rôle, id, username. 401 → purge du token.
- Pages les plus grosses (à découper si on y touche) : `tracking` (3955 l.), `cash` (3683), `referentiel` (3040), `inbound` (2748), `dispatch` (2145), `import` (1844), `crm` (1360), `couriers` (1302).
- Logique de caisse côté client : `lib/cashSettlement.ts`. Logique d'axe côté client : `lib/axis.ts` (535 l., doublon partiel avec le backend).
- Statuts colorés : `ParcelStatus.color_theme` côté backend, `StatusBadge.tsx` côté front.

---

## 9. Tests et qualité

- **Pytest** : 14 fichiers (`backend/tests/`). `conftest.py` minimal. Un fichier `backend/.pytest_cache/v/cache/lastfailed` liste plusieurs tests en échec lors du **dernier run** (date inconnue, non vérifié). À relancer avant toute affirmation sur l'état des tests.
- README annonce « 81 tests » : **non vérifié**.
- **Cypress** : 21 fichiers suivis (`frontend/cypress/e2e/*.cy.ts`), dont `dispatch`, `inbound`, `import`, `cash`, `couriers`, `disputes`, `tracking`, `scorecards`, `tarification`, `users_management`.
- Aucun linter ni CI détecté dans le dépôt.

---

## 10. Sécurité : PROBLÈMES CRITIQUES (à traiter en priorité)

> **Mise à jour (11e passe) — gares dynamiques** : les listes de gares codées en dur dans `dispatch/page.tsx` et `dispatch/province/page.tsx` sont remplacées par les zones `type=gare` du référentiel (`frontend/src/lib/gares.ts` : filtres, mots-clés, options d'axe). Les coopératives du même axe enrichissent les mots-clés (Cotisse, Trans Texpress → Ambodivona). Le référentiel (onglet « Gares Routières & Coopératives ») gère l'ajout : une gare sans axe n'est plus rattachée silencieusement à `AXE_CENTRE_2`. Correctif : 7 lectures d'api.ts (axes, vendeurs, partenaires, zones, tournées, paramètres) n'envoyaient pas le jeton depuis le passage en JWT obligatoire. **Constat** : `zones` (gares + 5 coopératives) et `partenaires` (4 coopératives) ne concordent pas (Soatrans : Ambodivona vs Fasan'ny Karana) ; à trancher. `AXE_*` de la liste en dur « Ankadimbahoaka » n'existe pas en base. TypeScript : 0 erreur. Test : mots-clés vérifiés sur les données réelles.
> **Mise à jour (10e passe)** : anciens `install.bat`, `install.sh`, `setup_server.py` supprimés (remplacés par `installation_production/installer.bat`) ; messages de `start.bat` et `seed.bat` mis à jour. `pytest` déplacé dans `backend/requirements-dev.txt`. Suite : 225 réussis. Décisions en attente : rôle `DIRECTEUR` (voir §2 du dernier compte rendu) ; changement de mot de passe obligatoire à la première connexion (non implémenté).
> **Mise à jour (9e passe) — installation propre production** : nouveau dossier `installation_production/` : `installer.bat` / `installer.py` (prérequis, venv, `backend/.env` avec SECRET_KEY conservée, base neuve, données, frontend), `outils/charger_donnees.py` (schéma via modèles, données JSON, comptes avec mots de passe générés), `outils/exporter_donnees.py` (lecture seule, sans hash), `donnees/*.json` (9 axes, 242 zones, 27 destinations, 16 livreurs, 4 partenaires, 102 expéditeurs, 11 comptes, paramètres), `README.md`. Une base non vide n'est jamais effacée sans `--reinitialiser` + retape du nom. **Vérifié** sur copie propre (sans .venv/.env/.git) : installation complète OK, backend démarré (health, login admin, CORS LAN), frontend compilé. Problème rencontré : `npm ci` coupé par le registre (ECONNRESET) → retry ajouté. Le journal de la base de test a été supprimé. **À traiter** : `install.bat`/`setup_server.py` racine = ancien installeur (efface les données, mots de passe fixes) ; comptes sans changement de mot de passe forcé ; `DIRECTEUR` absent du schéma de nettoyage mais présent dans les modèles.
> **Mise à jour (8e passe)** : `backend/.env` et `backend/tms.db` sortis de l'index Git (`git rm --cached`) et ajoutés au `.gitignore`. Fichiers conservés sur le disque ; l'application démarre toujours. **Non fait (décision à toi)** : régénérer les secrets (SECRET_KEY, mot de passe PostgreSQL) puisqu'ils figurent dans l'historique Git. `run_migration.py` référence encore `tms.db`.
> **Mise à jour (7e passe)** : mots de passe. `auth.py` utilise PBKDF2-HMAC-SHA256 (600 000 itérations, sel aléatoire 16 octets, format `pbkdf2_sha256$iter$sel$hash`, stdlib, sans nouvelle dépendance). Les anciens hachages SHA-256 restent acceptés et sont recalculés au premier login réussi (`needs_rehash` dans `auth_router.py`). `seed.py` importe désormais la même fonction. Un hachage prend ~0,4 s. Tests : `backend/tests/unit/test_password_hashing.py`. Suite : 225 réussis.
> **Mise à jour (6e passe)** : CORS corrigé. `main.py` n'autorise plus `*` ni les identifiants (`allow_credentials=False` : l'auth passe par `Authorization`, aucun cookie). Origines lues depuis `CORS_ORIGINS` (défaut `localhost:3000`, `127.0.0.1:3000`) ; un `*` fait échouer le démarrage. **À faire** : ajouter l'origine LAN du frontend (ex. `http://192.168.221.241:3000` si applicable) dans `backend/.env` → `CORS_ORIGINS=...`. Suite : 219 réussis.
> **Mise à jour (5e passe)** : secrets en dur retirés du code. `config.py` et `connection.py` n'ont plus de valeur de repli pour `SECRET_KEY` ni `DATABASE_URL` ; l'application refuse de démarrer si la clé fait moins de 32 caractères ou si l'URL manque. `setup_server.py` ne teste plus de mots de passe PostgreSQL par défaut. Les tests utilisent une clé jetable générée à chaque exécution. Suite : 219 réussis.
> **Reste ouvert (décision)** : les comptes de démonstration ont des mots de passe connus (`admin/admin123`, `agent1…4/agent123`, dans `seed.py`, `setup_exact_users.py`, `clean_for_production.py` et la documentation). `clean_for_production` crée le compte `admin` avec `admin123` en production. Il faut choisir de nouveaux mots de passe et les communiquer hors du code.
> **Mise à jour (4e passe)** : les 3 anciens échecs sont corrigés. Causes : (a) `conftest.py` crée désormais le schéma et les données de référence une fois par session ; (b) le scénario e2e réinitialise la tournée #1 avant chaque test ; (c) la lecture des téléphones vendeurs tolère une valeur invalide (`_legacy_phone` → None). Suite : **219 réussis, 0 échec**.
> **Donnée à corriger (non faite)** : la plupart des téléphones vendeurs du seed n'ont pas le `0` initial (ex. `343971236`) ou sont du texte libre. Ils sont lus comme « sans téléphone ». Il faudra une mise à jour en base (et dans `seed.py`) : `UPDATE vendeurs SET telephone = '0' || telephone WHERE telephone ~ '^3[0-9]{8}$';` à valider avant d'exécuter sur la base de production.
> **Mise à jour (3e passe)** : GraphQL — les 15 résolveurs Query/Mutation appliquent les mêmes rôles que les routes REST (`_require_role`, rôle lu dans le JWT via le contexte fourni par `main.py`). Tests : `backend/tests/unit/test_graphql_role_guards.py`.
> **Mise à jour (2e passe)** : contrôle des rôles appliqué à toutes les routes REST (CDC §3.4) ; 9 routes du référentiel (`/master/*`) qui n'avaient **aucune** authentification sont désormais protégées ; réversements (`/payouts/*`) réservés à SUPER_ADMIN ; tests : `backend/tests/unit/test_role_guards.py`. Le CRM affiche une erreur à l'historique des réversements pour les non-admin.
> **Constat non corrigé (décision à prendre)** : `setup_server.py` recrée la base par défaut (commit `8f54116`, voulu). Mais `clean_for_production.py` **supprime colis, tournées, livreurs, vendeurs, encaissements et litiges à chaque installation**, même avec `--no-recreate-db`, et supprime les utilisateurs absents d'une liste blanche (ligne ~324).

> **État (après correctif, non commité)** : points 1, 2 et 3 **CORRIGÉS**. Authentification JWT obligatoire partout (REST, GraphQL, routes IA) ; plus de fallback sur les en-têtes `X-User-*` ni sur l'utilisateur `superviseur`. Route IA `/manifests/ai-config` et `/ai-consumption` réservées à `SUPER_ADMIN`, `/recognize-ai*` à RECEPTIONNISTE / SUPERVISEUR / SUPER_ADMIN. Tests : `backend/tests/unit/test_auth_enforcement.py` (20 tests, sans base). Points 4 à 9 **restent ouverts**.

1. **Authentification contournable** (`backend/app/infrastructure/security/auth.py`, `get_current_user`) :
   - Sans token valide, la fonction tente les en-têtes `X-User-Id`, `X-Username`, puis **`X-User-Role`**, puis **retombe sur l'utilisateur `superviseur`** (ou le premier `SUPER_ADMIN`). Résultat : **n'importe quel appelant sans token est traité comme superviseur/admin**.
   - `require_roles` repose donc sur une identité non vérifiée. Le client web envoie lui-même `X-User-Role` (défaut `SUPERVISEUR`) : le contrôle de rôle est purement cosmétique.
   - Correctif attendu : supprimer les fallbacks par en-tête et par défaut, exiger un JWT valide (401 sinon).
2. **GraphQL sans auth** : `schema.py` n'interroge aucun utilisateur. Les mutations (`close_tour`, `repay_debt`, `update_parcel_status`…) sont accessibles anonymement.
3. **Routes IA sans auth** : `ai_vision_router.py` n'a **aucun** `Depends` d'authentification. `POST /ai-config` permet d'**écrire la clé Gemini** (persistée en base) sans être connecté, et `POST /recognize-ai` consomme le quota/la facture. Risque de vol de clé et de coût.
4. **Hash de mot de passe** : SHA-256 simple, sans sel ni KDF (`bcrypt`/`argon2`/`pbkdf2` recommandés).
5. **JWT maison** : HS256 implémenté à la main ; si `SECRET_KEY` est absent, la clé est celle en dur du code.
6. **Secrets en dur** : `config.py` → `SECRET_KEY = "super-secret-tms-express-key-2026"` et `DATABASE_URL = postgresql+psycopg://postgres:root@localhost:5432/tms_express_db` par défaut ; `connection.py` contient la même URL en dur.
7. **CORS** : `allow_origins=["http://localhost:3000", "http://127.0.0.1:3000", "*"]` avec `allow_credentials=True` (`main.py`). Le `*` est à retirer.
8. **Fichiers sensibles versionnés** : `backend/.env` et `backend/tms.db` sont suivis par Git. `backend/.env` est **modifié non commité** (SECRET_KEY, COMPANY_NAME, COMPANY_ADDRESS).
   - Si le dépôt a été partagé : régénérer `SECRET_KEY`, changer le mot de passe PostgreSQL, purger l'historique si nécessaire.
9. **Destruction de données par défaut** : `setup_server.py` déclare `--recreate-db` avec `default=True`. **Lancer l'installeur sans options recrée la base à neuf (perte de toutes les données)**. Il faut `--no-recreate-db` pour conserver. `clean_for_production.py` et `connection.recreate_database` font des DROP.
10. Suppression de colis : contrôle de rôle côté service (`delete_parcel`), donc soumis au point 1.

---

## 11. Incohérences et dette technique

- **Nom d'entreprise** : défaut code = « VIT MAD » / `contact@ariabox.mg` ; README et `setup_server` parlent de « TMS EXPRESS ». Vérifier la valeur voulue.
- **Versions Python** : README 3.10+, CDC 3.12+. `requirements.txt` épinglé avec des versions très récentes (FastAPI 0.162, SQLAlchemy 2.1.8, Pydantic 2.14…) : à vérifier qu'elles s'installent réellement.
- **Doublons** : logique d'axe en Python (`axis_detector.py`) et en TypeScript (`lib/axis.ts`). `backend/tms.db` (SQLite) inutilisé par la config PostgreSQL.
- **Plusieurs jeux de seed / reset** : `seed.py`, `reset_and_seed_real_data.py` (1239 l.), `reseed_all_test_parcels.py`, `setup_4_real_couriers_and_parcels.py`, `setup_exact_users.py`… Risque de confusion ; le seed « production » récent est `reset_and_seed_couriers.py` (16 livreurs).
- **Gros fichiers** : `test_api_and_graphql.py` (1657 l.), `parcel_use_cases.py` (1060 l.), pages frontend > 1300 l.
- Plan v5.1.0 (`PLAN_v5.1.0.md`) : amendements A1–A7 (date de réception modifiable, colonne `designation` à l'import, choix d'axe explicite à l'import, création inline d'expéditeur, pointage, frais de retour livreur, dispatch). **Vérifier ce qui est implémenté** avant d'affirmer qu'un amendement est fait.
- Copie `.kilo/worktrees/exuberant-vulcanodon/` : divergente, à archiver ou supprimer.
- Scripts ponctuels à la racine à ranger ou supprimer.

---

## 12. Git et état courant

- Branche `main`. Derniers commits (récents → anciens) : `88a251d` (nom/adresse entreprise), `b3ab8f3` (.env), `194b361` (CRUD zones, axes/gares dynamiques, mots-clés destinations en base), `69161b6` (seed cybermarchands, autocomplete expéditeurs, date de livraison à l'import), `edbfb05` (16 livreurs de prod), `ccf9263` (téléphones VARCHAR(60)), `9826f6a` / `8f54116` (install propre), `23b4f46` (date planifiée réception).
- **Modifications non commitées** au moment de la lecture : `backend/.env` uniquement.
- À ne pas commiter : `.kilo/`, `venv/`, `backend/.venv/`, `frontend/node_modules/`, `__pycache__/`, `.pytest_cache/`. `PROJECT_MEMORY.md` est à décider (commit ou `.gitignore`).

---

## 13. Glossaire rapide (code ↔ métier)

| Code | Sens |
|---|---|
| `EN_DEPOT` | Au hub, non assigné |
| `ASSIGNE` | Dans une tournée (livreur choisi) |
| `EN_COURS` | Parti en livraison |
| `SOUS_TRAITE` | Confié à une coopérative (Province) |
| `LIVRE` / `ENCAISSE` / `LIVRE_ENCAISSE` | Livré / cash encaissé / les deux |
| `REPORTE` | Reporté à une date |
| `ANNULE_RETOUR` | Refusé ou annulé, retour en cours |
| `RETOUR_BOUTIQUE` | Rendu au cybermarchand |
| `CLOTURE_CAISSE` | Comptabilisé à la clôture de caisse |
| `courier_due_amount` | Montant que le livreur doit remettre |
| `total_to_collect` | Montant à encaisser chez le client |
| `frais_prepayes_vendeur` | Frais de port déjà payés par le vendeur |
| `encaissement_lieu` | Lieu du paiement : LIVREUR / SIEGE / DIRECT_VENDEUR |
| `remittance_status` | Statut de reversement du colis (`NON_REVERSE` par défaut) |
| `dernier_agent_*`, `receptionniste_*` | Traçabilité de l'agent ayant agi |

---

## 14. Prochaines étapes suggérées

1. ~~Sécuriser l'auth (§10.1 à 10.3)~~ **Fait** (non commité). Reste à faire : vérifier les rôles par route (beaucoup de routes n'ont qu'un `get_current_user`, donc tout utilisateur connecté y accède) et le frontend, qui envoie encore les en-têtes `X-User-*` (ignorés désormais, mais Cypress `reassignment_spec` les asserte).
2. Retirer les secrets par défaut du code, sortir `.env` et `tms.db` de Git, régénérer les secrets.
3. Corriger le défaut `--recreate-db` de `setup_server.py`.
4. Relancer `pytest` et Cypress pour établir l'état réel, puis corriger les `lastfailed`.
5. Vérifier l'état des amendements A1–A7 du PLAN.
6. Ranger les scripts ponctuels et la copie `.kilo/worktrees`.
