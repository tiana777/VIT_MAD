-- Migration v5.1.0 - Amendements A1-A7 (PostgreSQL)
-- Idempotent: peut être exécuté multiple fois

-- 1. Table colis: date_reception (A1) + frais_retour (A4)
ALTER TABLE colis ADD COLUMN IF NOT EXISTS date_reception TEXT 
    NOT NULL DEFAULT (CURRENT_DATE);

ALTER TABLE colis ADD COLUMN IF NOT EXISTS frais_retour REAL 
    DEFAULT 0.0 CHECK(frais_retour >= 0);

-- 2. Backfill date_reception = created_at::date pour données existantes
UPDATE colis SET date_reception = created_at::date 
WHERE date_reception IS NULL OR date_reception = '';

-- 3. Table parametres_systeme (A1, A4, A7)
CREATE TABLE IF NOT EXISTS parametres_systeme (
    id SERIAL PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    valeur TEXT NOT NULL,
    description TEXT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 4. Paramètres par défaut
INSERT INTO parametres_systeme (code, valeur, description) VALUES
('max_future_days', '30', 'Jours max dans le futur pour date_reception (A1)'),
('frais_retour_regle', 'FIXE', 'Mode calcul frais retour: FIXE | POURCENTAGE | BAREME_PAR_AXE (A4)'),
('frais_retour_montant_fixe', '2000', 'Montant fixe Ar si règle FIXE (A4)'),
('frais_retour_pourcentage', '50', 'Pourcentage frais_livraison si règle POURCENTAGE (A4)'),
('frais_retour_bareme_par_axe', '{"AXE_CENTRE":1500,"AXE_RN1":2000,"AXE_RN2":2500,"AXE_RN3":3000,"AXE_RN4":2500,"AXE_RN7":3000,"AXE_SUD_EST":2500,"AXE_PROVINCE":3000}', 'Bareme JSON axe->montant si règle BAREME_PAR_AXE (A4)'),
('frais_retour_sur_report_client', 'false', 'Appliquer frais retour sur REPORTE imputable client (A4)'),
('feature_frais_retour_enabled', 'true', 'Feature flag frais de retour (A4)'),
('capacite_max_colis_absolue', '30', 'Plafond absolu anti-surcharge colis par tournée (A7)')
ON CONFLICT (code) DO NOTHING;

-- 5. Table audit_log (A1, A6)
CREATE TABLE IF NOT EXISTS audit_log (
    id SERIAL PRIMARY KEY,
    utilisateur_id INTEGER NOT NULL REFERENCES utilisateurs(id),
    action TEXT NOT NULL,
    entite TEXT NOT NULL,
    entite_id INTEGER,
    details TEXT,
    horodatage TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_audit_log_entite ON audit_log(entite, entite_id);
CREATE INDEX IF NOT EXISTS idx_audit_log_user ON audit_log(utilisateur_id);
CREATE INDEX IF NOT EXISTS idx_audit_log_date ON audit_log(horodatage);