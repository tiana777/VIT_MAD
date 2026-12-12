# PLAN D'IMPLÉMENTATION — CDC TMS EXPRESS v5.1.0
## Amendements A1–A7 (Additifs purs, aucune rupture)

---

## 0. STRATÉGIE GLOBALE

| Phase | Périmètre | Livrable | Estimation |
|:---:|:---|:---|:---:|
| **P0** | **Fondations & Migration BDD** | Script `migration_v5.1.0.sql` idempotent + modèles ORM mis à jour | 1 jour |
| **P1** | **A1 + A3 + A5 + A6** (Écran 01 & 02 — Import/Inbound) | Nouveaux champs, validation, modales, template v1.1 | 3 jours |
| **P2** | **A2** (Écran 05 — Pointage) | Colonne Expéditeur + recherche | 0.5 jour |
| **P3** | **A4** (Écran 04 — Feuille de route + Frais retour) | 3 blocs distincts, paramètre système, formule caisse | 2 jours |
| **P4** | **A7** (Écran 03 — Dispatching) | Bouton Assigner grisé initial + tooltip | 0.5 jour |
| **P5** | **Tests & Intégration** | 23 tests d'acceptation (T-A1-01 → T-A7-05) + non-régression | 2 jours |
| **P6** | **Documentation & Release** | CDC v5.1.0 fusionné, changelog, template v1.1.xls | 0.5 jour |

**Total estimé : ~9.5 jours / 2 semaines**

---

## 1. PHASE P0 — FONDATIONS & MIGRATION BDD

### 1.1 Script de migration `migration_v5.1.0.sql` (idempotent)

```sql
-- 1. Table colis : date_reception + frais_retour
ALTER TABLE colis ADD COLUMN IF NOT EXISTS date_reception TEXT 
    NOT NULL DEFAULT (date('now','localtime'));
ALTER TABLE colis ADD COLUMN IF NOT EXISTS frais_retour REAL 
    DEFAULT 0.0 CHECK(frais_retour >= 0);

-- 2. Backfill date_reception = created_at::date pour données existantes
UPDATE colis SET date_reception = date(created_at) WHERE date_reception IS NULL OR date_reception = '';

-- 3. Table parametres_systeme
CREATE TABLE IF NOT EXISTS parametres_systeme (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE NOT NULL,
    valeur TEXT NOT NULL,
    description TEXT,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 4. Paramètres par défaut
INSERT OR IGNORE INTO parametres_systeme (code, valeur, description) VALUES
('frais_retour_regle', 'FIXE', 'Mode calcul frais retour: FIXE | POURCENTAGE | BAREME_PAR_AXE'),
('frais_retour_montant_fixe', '2000', 'Montant fixe Ar si règle FIXE'),
('frais_retour_pourcentage', '50', 'Pourcentage frais_livraison si règle POURCENTAGE'),
('frais_retour_bareme_par_axe', '{"AXE_CENTRE":1500,"AXE_RN1":2000,"AXE_RN2":2500,"AXE_RN3":3000,"AXE_RN4":2500,"AXE_RN7":3000,"AXE_SUD_EST":2500,"AXE_PROVINCE":3000}', 'Bareme JSON axe->montant si règle BAREME_PAR_AXE'),
('frais_retour_sur_report_client', 'false', 'Appliquer frais retour sur REPORTE imputable client'),
('max_backdate_days', '7', 'Jours max en arrière pour date_reception (A1)'),
('feature_frais_retour_enabled', 'true', 'Feature flag frais de retour (A4)');

-- 5. Table audit_log
CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    utilisateur_id INTEGER NOT NULL REFERENCES utilisateurs(id),
    action TEXT NOT NULL,
    entite TEXT NOT NULL,
    entite_id INTEGER,
    details TEXT,
    horodatage DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_audit_log_entite ON audit_log(entite, entite_id);
CREATE INDEX IF NOT EXISTS idx_audit_log_user ON audit_log(utilisateur_id);
CREATE INDEX IF NOT EXISTS idx_audit_log_date ON audit_log(horodatage);
```

### 1.2 Modèles ORM (SQLAlchemy) à mettre à jour

| Fichier | Changements |
|:---|:---|
| `backend/app/domain/entities/parcel.py` | Ajouter `date_reception: date`, `frais_retour: float` |
| `backend/app/infrastructure/database/models.py` | Colonnes `date_reception`, `frais_retour` sur `ColisORM` ; nouveaux modèles `ParametreSystemeORM`, `AuditLogORM` |
| `backend/app/domain/repositories/parcel_repository.py` | Mapper `date_reception` / `frais_retour` |

### 1.3 Enums / Constantes

```python
# backend/app/domain/enums.py
class FraisRetourRegle(str, Enum):
    FIXE = "FIXE"
    POURCENTAGE = "POURCENTAGE"
    BAREME_PAR_AXE = "BAREME_PAR_AXE"
```

---

## 2. PHASE P1 — ÉCRAN 01 (INBOUND) & ÉCRAN 02 (IMPORT)

### 2.1 Amendement A1 — Date de réception modifiable (Écran 01)

#### Backend
| Composant | Action |
|:---|:---|
| `ParcelCreateDTO` / `ParcelBatchCreateDTO` | Ajouter `date_reception: date` (optionnel, défaut `today()`) |
| `ParcelUseCases.create_parcel` / `create_batch` | Valider : `date_reception <= today` ET `date_reception >= today - max_backdate_days` (lu depuis `parametres_systeme`) |
| `ParcelUseCases.update_parcel` | Autoriser MAJ `date_reception` **seulement** si user.role ∈ {SUPERVISEUR, SUPER_ADMIN} + écrire dans `colis_statut_historique` (motif `"Correction date de réception"`) |
| `ParcelRepository.list_by_date_reception` | Nouvelle méthode pour filtrer tournées par date métier |

#### Frontend (Écran 01 - `frontend/src/app/inbound/page.tsx`)
| Élément | Implémentation |
|:---|:---|
| Champ par colis | `<input type="date" value={date_reception} onChange={...} max={today} min={today_minus_7d} />` |
| Affichage | Format `DD/MM/YYYY` via `formatDateFR()` |
| Validation visuelle | Rouge + tooltip si hors bornes |
| Défaut | `new Date().toISOString().split('T')[0]` (GMT+3) |

### 2.2 Amendement A3 — Colonne `designation` obligatoire dans template import

#### Backend
| Composant | Action |
|:---|:---|
| `ImportService.parse_file` | Vérifier présence colonne `designation` → erreur bloquante si absente |
| `ImportService.validate_row` | Rejeter ligne si `designation` vide → motif `"Désignation manquante"` |
| Template officiel | Générer `template_import_v1.1.xlsx` avec colonnes : `nom, telephone, adresse, cod, fee, designation, axe_code` |

#### Frontend (Écran 02 - `frontend/src/app/import/page.tsx`)
| Élément | Implémentation |
|:---|:---|
| Prévisualisation | Colonne "Désignation" visible, rouge si vide |
| Bouton téléchargement template | Pointe vers `template_import_v1.1.xlsx` |
| Message erreur | `"Colonne « designation » obligatoire absente du fichier"` |

### 2.3 Amendement A5 — Choix explicite `axe_code` à l'import

#### Backend
| Composant | Action |
|:---|:---|
| `ParsedParcelRow` | Ajouter `axe_code?: string`, `isAxisFallback: boolean` |
| `ImportService.detect_axis` | Retourne `{ axis, isFallback: true }` si pas de correspondance exacte |
| `ImportService.validate_rows` | Marquer lignes `isAxisFallback = true` → avertissement UI |

#### Frontend (Écran 02)
| Élément | Implémentation |
|:---|:---|
| Colonne "Axe" en prévisualisation | Badge `⚠ Suggéré` si `isAxisFallback` |
| Checkbox "J'accepte l'axe suggéré" | Par ligne en fallback, requise avant validation |
| Groupe axes dans sélecteur | `🛵 Réseau Urbain` + `🚐 Expéditions Nationales (Province)` |
| Validation finale | Bloquer si lignes fallback non cochées |

### 2.4 Amendement A6 — Création inline expéditeur depuis l'import

#### Backend
| Composant | Action |
|:---|:---|
| `VendorUseCases.create_vendor_from_import(dto)` | Nouveau use case : crée `VENDEURS` + écrit `audit_log` (`CREATE_VENDEUR_VIA_IMPORT`) |
| `VendorUseCases.find_duplicate(phone, name)` | Recherche par téléphone normalisé + fuzzy name → retourne candidat si existant |
| `ImportService.resolve_vendor` | Si inconnu → propose création inline ; si doublon → alerte avec choix |

#### Frontend (Écran 02)
| Élément | Implémentation |
|:---|:---|
| Modale `modal-create-expediteur` | Champs : type (CYBERMARCHAND/PARTICULIER/ENTREPRISE), nom, téléphone, adresse, contact référent |
| Détection doublon | Pré-remplissage + avertissement "Expéditeur similaire trouvé : [X] — Utiliser existant / Créer quand même" |
| Droits | Affiché seulement si user.role ∈ {RECEPTIONNISTE, SUPERVISEUR} |

---

## 3. PHASE P2 — AMENDEMENT A2 (ÉCRAN 05 POINTAGE)

### Backend
| Composant | Action |
|:---|:---|
| `ParcelPointageDTO` / response | Ajouter `expediteur_nom: string` (jointure `VENDEURS.nom` si `colis.expediteur_nom` null) |
| `ParcelUseCases.get_parcels_for_pointage` | Inclure `expediteur_nom` dans SELECT |

### Frontend (`frontend/src/app/pointage/page.tsx` ou équivalent)
| Élément | Implémentation |
|:---|:---|
| Colonne "Expéditeur" | Affichage `parcel.expediteur_nom` (troncature + tooltip) |
| Barre de recherche | Filtre `expediteur_nom` (debounced, case-insensitive) |
| Responsive | Colonne masquée sur mobile < 640px, accessible via drawer |

---

## 4. PHASE P3 — AMENDEMENT A4 (ÉCRAN 04 FEUILLE DE ROUTE + FRAIS RETOUR)

### 4.1 Backend — Logique métier frais de retour

| Composant | Action |
|:---|:---|
| `ParametreSystemeRepository` | CRUD + `get(key)` avec cache |
| `FraisRetourService` (nouveau) | `calculate(parcel: Parcel, regle: FraisRetourRegle, params: dict) -> float` |
| `ParcelUseCases.update_status` | Si transition vers `ANNULE_RETOUR` ou `REPORTE` (imputable livreur) → calculer `frais_retour` et persister |
| `TourneeUseCases.cloture_caisse` | Inclure `SUM(frais_retour)` dans `total_theorique_du` (formule §13.1 étendue) |

#### Algorithme `FraisRetourService.calculate`
```python
def calculate(parcel, regle, params):
    if not params.get('feature_frais_retour_enabled', True):
        return 0.0
    if regle == FraisRetourRegle.FIXE:
        return float(params.get('frais_retour_montant_fixe', 2000))
    if regle == FraisRetourRegle.POURCENTAGE:
        pct = float(params.get('frais_retour_pourcentage', 50)) / 100
        return round(parcel.frais_livraison * pct)
    if regle == FraisRetourRegle.BAREME_PAR_AXE:
        bareme = json.loads(params.get('frais_retour_bareme_par_axe', '{}'))
        return float(bareme.get(parcel.axe, 2000))
    return 0.0
```

#### Condition de déclenchement
- `ANNULE_RETOUR` → **toujours** dû
- `REPORTE` → dû **seulement si** imputable livreur (champ `report_imputable_livreur: bool` à ajouter sur transition) ET `frais_retour_sur_report_client = false`

### 4.2 Frontend — Feuille de route (Écran 04 / `RoadmapA4Landscape.tsx` + ticket 80mm)

| Élément | Implémentation |
|:---|:---|
| 3 blocs distincts par colis | Prix Marchandise \| Frais Livraison \| Frais Retour |
| Total à encaisser | `merchandise + frais_livraison` (sans frais retour si livré) |
| Ligne "Frais de retour" | Affichée seulement si `parcel.frais_retour > 0` |
| Total fin de tournée | `SUM(merchandise + frais_livraison) + SUM(frais_retour sur retours)` |
| Impression 80mm / A4 | Même structure, police monospace, alignement droite |

### 4.3 Admin — Paramétrage (Écran 10 ou nouveau)
| Élément | Implémentation |
|:---|:---|
| Section "Frais de retour" | Select règle (FIXE/POURCENTAGE/BAREME_PAR_AXE) + champs dynamiques |
| Bareme par axe | Table éditable (axe ↔ montant) si règle BAREME |
| Feature flag | Toggle `feature_frais_retour_enabled` |

---

## 5. PHASE P4 — AMENDEMENT A7 (ÉCRAN 03 DISPATCHING)

### Frontend (`frontend/src/app/dispatch/page.tsx`)

| État | Condition | Bouton Assigner |
|:---|:---|:---|
| **Initial** | Aucun livreur sélectionné, aucun colis coché | **Grisé** + tooltip `"Aucun livreur sélectionné"` |
| Livreur sélectionné seul | `courier_id` set, 0 colis cochés | **Grisé** + tooltip `"Aucun colis sélectionné"` |
| Colis cochés seul | 0 livreur, ≥1 colis | **Grisé** + tooltip `"Aucun livreur sélectionné"` |
| **Valide** | Livreurs + ≥1 colis + capacité OK | **Actif** |
| Surcharge | Colis > `capacite_max_colis` (max 30) | **Grisé** + tooltip `"Surcharge : X / 30 colis max"` |

#### Implémentation technique
```tsx
const canAssign = selectedCourierId && 
                  selectedParcelIds.length > 0 && 
                  selectedParcelIds.length <= (selectedCourier?.capacite_max_colis || 30);

const disabledReason = !selectedCourierId ? "Aucun livreur sélectionné"
                    : selectedParcelIds.length === 0 ? "Aucun colis sélectionné"
                    : selectedParcelIds.length > (selectedCourier?.capacite_max_colis || 30) 
                      ? `Surcharge : ${selectedParcelIds.length} / 30 colis max`
                    : null;

<button 
  disabled={!canAssign} 
  title={disabledReason || undefined}
  data-cy="btn-assign"
>
  Assigner
</button>
```

---

## 6. PHASE P5 — STRATÉGIE DE TESTS (23 TESTS D'ACCEPTATION)

### 6.1 Backend (pytest)

| Test ID | Module | Description |
|:---|:---|:---|
| T-A1-01 | `test_parcel_date_reception_valid_today` | Date = J acceptée |
| T-A1-02 | `test_parcel_date_rejection_future` | Date = J+1 rejetée (400) |
| T-A1-03 | `test_parcel_date_rejection_too_old` | Date = J-(N+1) rejetée |
| T-A1-04 | `test_date_reception_modification_rbac` | Réceptionniste = 403, Superviseur/Admin = 200 + audit_log |
| T-A3-01 | `test_import_missing_designation_column` | Rejet complet fichier |
| T-A3-02 | `test_import_empty_designation_row` | Ligne rejetée prévisualisation |
| T-A3-03 | `test_import_valid_designation` | Persistée en base |
| T-A4-01 | `test_roadmap_three_blocks_display` | 3 blocs distincts |
| T-A4-02 | `test_frais_retour_calcul_annule_retour` | FIXE/POURCENTAGE/BAREME |
| T-A4-03 | `test_frais_retour_report_client_zero` | Report client → 0 |
| T-A4-04 | `test_cloture_caisse_includes_frais_retour` | Formule §13.1 étendue |
| T-A5-01 | `test_import_fallback_warning` | Avertissement non silencieux |
| T-A5-02 | `test_import_axe_province_persisted` | AXE_PROVINCE correct |
| T-A5-03 | `test_import_invalid_axe_rejected` | Axe invalide → ligne rejetée |
| T-A6-01 | `test_import_create_vendor_modal` | Création inline fonctionnelle |
| T-A6-02 | `test_import_duplicate_vendor_phone` | Alerte doublon téléphone |
| T-A6-03 | `test_import_vendor_creation_audit_log` | Log CREATE_VENDEUR_VIA_IMPORT |
| T-A7-01 | `test_dispatch_initial_button_disabled` | Bouton grisé à l'ouverture |
| T-A7-02 | `test_dispatch_courier_only_still_disabled` | Livreur seul → grisé |
| T-A7-03 | `test_dispatch_valid_selection_enables` | Livreur + colis → actif |
| T-A7-04 | `test_dispatch_deselect_re_disables` | Désélection → re-grisé |
| T-A7-05 | `test_dispatch_overload_disables` | 31 colis → grisé + tooltip |

### 6.2 Frontend (Cypress)

| Test ID | Fichier | Description |
|:---|:---|:---|
| T-A1-01..04 | `inbound_date_reception_spec.cy.ts` | 4 tests A1 |
| T-A2-01..02 | `pointage_expediteur_spec.cy.ts` | 2 tests A2 |
| T-A3-01..03 | `import_designation_spec.cy.ts` | 3 tests A3 |
| T-A4-01..04 | `roadmap_frais_retour_spec.cy.ts` | 4 tests A4 |
| T-A5-01..03 | `import_axe_explicit_spec.cy.ts` | 3 tests A5 |
| T-A6-01..03 | `import_create_vendor_spec.cy.ts` | 3 tests A6 |
| T-A7-01..05 | `dispatch_assign_button_state_spec.cy.ts` | 5 tests A7 |

### 6.3 Non-régression
- Suite complète existante (121 passed) doit rester verte
- Focus sur : FSM transitions, RBAC, formules caisse, détection axes

---

## 7. PHASE P6 — DOCUMENTATION & RELEASE

### 7.1 Fusion CDC v5.1.0
- Appliquer les amendements A1–A7 dans `cdc.md` (sections 5, 7, 8, 9, 12, 13, 15)
- Versionner : `cdc_v5.1.0.md` + tag git `cdc/v5.1.0`

### 7.2 Template d'import v1.1
- Générer `template_import_v1.1.xlsx` avec colonnes : 
  `nom, telephone, adresse, cod, fee, designation, axe_code`
- Archiver v1.0, documenter rupture (refus fichiers sans `designation`)

### 7.3 Changelog
```markdown
## [5.1.0] - 2026-XX-XX
### Added
- A1: Date de réception modifiable (Écran 01) + validation ±7j + audit
- A2: Colonne Expéditeur sur pointage (Écran 05) + recherche
- A3: Colonne designation obligatoire template import v1.1
- A4: Frais de retour livreur (3 modes) + feuille de route 3 blocs + formule caisse
- A5: Choix explicite axe_code à l'import + fallback warning
- A6: Création inline expéditeur depuis import + détection doublons + audit
- A7: Bouton Assigner grisé initial + tooltip contextuel (Écran 03)
### Changed
- Modèle données: colis.date_reception, colis.frais_retour, parametres_systeme, audit_log
- Template import: v1.1 obligatoire (designation + axe_code)
```

---

## 8. DÉPENDANCES & ORDRE D'IMPLÉMENTATION

```mermaid
flowchart TD
    P0[P0: Migration BDD + Modèles] --> P1[P1: A1+A3+A5+A6 (Inbound/Import)]
    P0 --> P2[P2: A2 (Pointage)]
    P0 --> P3[P3: A4 (Feuille route + Frais retour)]
    P0 --> P4[P4: A7 (Dispatch bouton)]
    P1 --> P5[P5: Tests]
    P2 --> P5
    P3 --> P5
    P4 --> P5
    P5 --> P6[P6: Doc + Release]
```

**Points de synchronisation critiques :**
- `parametres_systeme` (P0) requis pour A1 (max_backdate_days), A4 (frais_retour_*), A7 (capacité max)
- `audit_log` (P0) requis pour A1 (correction date), A6 (création vendor)
- `colis.frais_retour` (P0) requis pour A3 (feuille route), A4 (calcul caisse)

---

## 9. RISQUES & MITIGATIONS

| Risque | Probabilité | Impact | Mitigation |
|:---|:---:|:---:|:---|
| Conflit détection axes (PROVINCE vs URBAIN) | Haute | Moyenne | **Décider avant P1** : garder 9 axes urbains seulement (tests existants) OU activer AXE_PROV_* (casser tests + invariant "no virtual axis") |
| Migration BDD données existantes | Faible | Haute | Script idempotent + backfill `date_reception = created_at::date` + `frais_retour = 0` + test sur copie prod |
| Régression formule caisse (A4) | Moyenne | Haute | Tests T-A4-02/03/04 + comparaison manuelle sur jeu données réel |
| Template import v1.1 breaking change | Faible | Moyenne | Communication amont donneurs d'ordre + période transition 2 semaines |
| RBAC modification date_reception (A1) | Faible | Moyenne | Tests T-A1-04 exhaustifs (4 rôles × 2 actions) |

---

## 10. VALIDATION FINALE (DEFINITION OF DONE)

- [ ] Migration `migration_v5.1.0.sql` exécutée sur staging + prod sans erreur
- [ ] 121 tests existants + 23 nouveaux tests = **144 tests verts**
- [ ] Cypress E2E : scénarios complets Inbound → Import → Dispatch → Feuille route → Pointage → Caisse
- [ ] CDC v5.1.0 fusionné et validé métier
- [ ] Template v1.1.xls distribué aux cybermarchands
- [ ] Feature flag `feature_frais_retour_enabled` = `true` en prod
- [ ] Changelog publié, tag git `v5.1.0` posé

---

*Plan généré le 2026-11-30 — Prêt pour exécution séquentielle P0→P6*