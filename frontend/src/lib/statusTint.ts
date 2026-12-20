import type { CSSProperties } from "react";

/**
 * Couleur d'une ligne de colis selon son statut : fond très clair + liseré à gauche.
 * Même palette que les cartes du Suivi et que les pastilles de `StatusBadge`.
 */
export const TEINTES_STATUT: Record<string, { fond: string; accent: string }> = {
  EN_DEPOT: { fond: "#fffbeb", accent: "#f59e0b" },
  ASSIGNE: { fond: "#eef2ff", accent: "#6366f1" },
  EN_COURS: { fond: "#f0f9ff", accent: "#0ea5e9" },
  SOUS_TRAITE: { fond: "#faf5ff", accent: "#a855f7" },
  LIVRE: { fond: "#ecfeff", accent: "#06b6d4" },
  ENCAISSE: { fond: "#f0fdfa", accent: "#14b8a6" },
  LIVRE_ENCAISSE: { fond: "#ecfdf5", accent: "#10b981" },
  CLOTURE_CAISSE: { fond: "#d1fae5", accent: "#047857" },
  REPORTE: { fond: "#fff7ed", accent: "#f97316" },
  ANNULE_RETOUR: { fond: "#fff1f2", accent: "#f43f5e" },
  ANNULE: { fond: "#f4f4f5", accent: "#71717a" },
  RETOUR_EXPEDITEUR: { fond: "#f4f4f5", accent: "#71717a" },
  RETOUR_BOUTIQUE: { fond: "#f1f5f9", accent: "#64748b" },
};

export function teinteStatut(status?: string | null) {
  return TEINTES_STATUT[(status || "").toUpperCase()] || { fond: "#ffffff", accent: "#94a3b8" };
}

/** Style en ligne à poser sur un `<tr>` (le fond remplace l'éventuelle zébrure). */
export function styleLigneStatut(status?: string | null, fondForce?: string): CSSProperties {
  const t = teinteStatut(status);
  return { backgroundColor: fondForce || t.fond, boxShadow: `inset 6px 0 0 ${t.accent}` };
}
