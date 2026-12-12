# Lancement du test inbound : `cypress/e2e/inbound_spec.cy.ts`

## Objectif
Exécuter la spec Cypress dédiée au module Inbound (`frontend/cypress/e2e/inbound_spec.cy.ts`) en mode headless, avec le serveur web Next.js (port 3000) et l'API backend (port 8000) disponibles.

## Contexte
- Spec cible : `frontend/cypress/e2e/inbound_spec.cy.ts` (3 tests) :
  1. Écran Inbound, détection des opérateurs (TELMA/ORANGE) et auto-détection des axes (Itaosy, Province), saisie multi-colis, soumission du lot (batch POST `/api/v1/parcels/batch` est intercepté par la spec).
  2. Prévisualisation d'un fichier CSV d'import (`/import`).
  3. Paliers de frais de livraison automatiques : 3 000 / 4 000 / 5 000 Ar selon les zones.
- Config Cypress : `frontend/cypress.config.ts` (baseUrl `http://localhost:3000`, supportFile `cypress/support/e2e.ts`, viewport 1280x800, video off).
- `frontend/package.json` : scripts `dev` (next dev), `cy:run` (`cypress run --headless`). Dépendances Cypress ^14, TypeScript ^5.7. `node_modules` absent dans le workspace.
- La page Inbound (`frontend/src/app/inbound/page.tsx`) appelle l'API backend (`http://localhost:8000/api/v1`) via `frontend/src/lib/api.ts` pour vendors, axes, partenaires, zones maîtres et utilisateur courant. Sans backend, des fallbacks existent pour les vendors/partenaires, mais pas pour les axes (les badges d'axe attendus par le test exigent les axes réels) ; le backend (uvicorn sur le port 8000, PostgreSQL via `backend/.env` DATABASE_URL) est donc requis pour un test vert.

## Étapes
1. Installer les dépendances frontend : `npm install` dans `frontend/` (Node.js + npm requis).
2. Démarrer le backend : depuis la racine du repo, `python -m uvicorn backend.app.main:app --host 0.0.0.0 --port 8000` (PostgreSQL requis ; voir `backend/.env`).
3. Démarrer le frontend : dans `frontend/`, `npm run dev` (Next.js, http://localhost:3000).
4. Lancer la spec ciblée, depuis `frontend/` :
   `npx cypress run --spec "cypress/e2e/inbound_spec.cy.ts"`
   (équivalent : `npm run cy:run -- --spec "cypress/e2e/inbound_spec.cy.ts"`).
5. Attendre le résultat : les 3 tests doivent passer ("3 passing"). La spec contient des pauses de 3 s par étape (rythme lent volontaire), la durée totale est d'environ 40 s.

## Contraintes / risques
- Ce session n'a pas la capacité d'exécution (les commandes shell sont bloquées par les permissions) : le lancement doit être fait par un agent capable d'exécuter des commandes.
- `node_modules` absent : `npm install` dans `frontend/` est obligatoire avant Cypress.
- Backend absent ou DB non démarrée : le test échouera sur la détection des axes (données manquantes).
- La spec utilise `cy.intercept` pour `POST **/api/v1/parcels/batch` (pas de vrai backend pour ce POST).

## Validation
- Sortie Cypress : `3 passing`, 0 failing.
- Vérifier que les pages `/inbound` et `/import` se chargent (baseUrl 3000).
