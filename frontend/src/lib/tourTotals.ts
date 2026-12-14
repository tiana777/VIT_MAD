/**
 * Montants que le livreur doit récupérer chez le client (feuille de route, WhatsApp, écran dispatch).
 * Mêmes règles que le backend (Parcel.total_to_collect / collection_split) :
 *  - frais prépayés par l'expéditeur ou colis province : le client ne paie pas les frais ;
 *  - encaissement au siège : le livreur n'encaisse rien.
 *
 * À ne pas confondre avec Tour.theoretical_total : montant DÉJÀ dû au quai (colis livrés seulement),
 * utilisé par la caisse pour la décharge du soir.
 */
interface ColisMontants {
  merchandise_amount?: number | null;
  delivery_fee?: number | null;
  frais_prepayes_vendeur?: boolean | null;
  flux_type?: string | null;
  encaissement_lieu?: string | null;
}

export function fraisPayesParClient(p: ColisMontants): number {
  if (p.frais_prepayes_vendeur || p.flux_type === "PROVINCE") return 0;
  return Number(p.delivery_fee || 0);
}

export function marchandiseARecouvrer(p: ColisMontants): number {
  return p.encaissement_lieu === "SIEGE" ? 0 : Number(p.merchandise_amount || 0);
}

export function fraisARecouvrer(p: ColisMontants): number {
  return p.encaissement_lieu === "SIEGE" ? 0 : fraisPayesParClient(p);
}

export function montantARecouvrer(p: ColisMontants): number {
  return marchandiseARecouvrer(p) + fraisARecouvrer(p);
}

export function totalARecouvrer(parcels: ColisMontants[] | null | undefined): number {
  return (parcels || []).reduce((sum, p) => sum + montantARecouvrer(p), 0);
}
