import type { FluxType, SenderType } from "../types";

/**
 * Même règle que determiner_flux (backend/app/domain/models/parcel.py) : le serveur
 * recalcule toujours le flux, cet affichage n'en est que l'aperçu.
 * Priorité : PROVINCE > ENTREPRISE > SIMPLE (0 Ar de marchandise) > COD.
 */
export function determinerFlux(params: {
  province: boolean;
  senderType: SenderType;
  merchandiseAmount: number;
}): FluxType {
  if (params.province) return "PROVINCE";
  if (params.senderType === "ENTREPRISE") return "ENTREPRISE";
  if ((Number(params.merchandiseAmount) || 0) <= 0) return "SIMPLE";
  return "COD";
}

export const LIBELLES_FLUX: Record<FluxType, string> = {
  COD: "💵 COD (Contre-Remboursement)",
  SIMPLE: "📄 Course Simple (Port Payé)",
  PROVINCE: "🚐 Fret Province (Gares Routières)",
  ENTREPRISE: "🏢 Entreprise (Facturation périodique)",
};
