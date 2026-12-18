export interface CashCollectionParcel {
  merchandise_amount: number;
  delivery_fee: number;
  total_to_collect: number;
  status: string;
  encaissement_lieu?: string | null;
  frais_prepayes_vendeur?: boolean;
  /** Frais gardés par la boutique (client qui a tout payé au cybermarchand) : retenus au reversement. */
  frais_chez_vendeur?: boolean;
  repartition_vendeur?: string | null;
  montant_encaisse_livreur?: number | null;
  montant_encaisse_vendeur?: number | null;
  observation?: string | null;
  incident_reason?: string | null;
}

export interface ParcelCollectionSplit {
  courierMerchandise: number;
  courierFee: number;
  vendorMerchandise: number;
  vendorFee: number;
  siegeMerchandise: number;
  siegeFee: number;
}

export interface RecordedParcelCollections {
  total: number;
  courier: number;
  vendor: number;
  siege: number;
}

export interface VendorPayoutBreakdown {
  merchandiseToReverse: number;
  feeToRecover: number;
  netToVendor: number;
  vendorMerchandiseReceived: number;
  vendorFeeReceived: number;
  courierMerchandiseReceived: number;
  courierFeeReceived: number;
  siegeMerchandiseReceived: number;
  siegeFeeReceived: number;
}

const collectedStatuses = new Set([
  "ENCAISSE",
  "LIVRE_ENCAISSE",
  "CLOTURE_CAISSE",
  "SOUS_TRAITE",
]);

export function calculateParcelCollectionSplit(
  parcel: CashCollectionParcel,
  merchandiseAmount = parcel.merchandise_amount,
): ParcelCollectionSplit {
  const fee = parcel.frais_prepayes_vendeur ? 0 : parcel.delivery_fee || 0;
  const split: ParcelCollectionSplit = {
    courierMerchandise: 0,
    courierFee: 0,
    vendorMerchandise: 0,
    vendorFee: 0,
    siegeMerchandise: 0,
    siegeFee: 0,
  };
  const location = parcel.encaissement_lieu || "LIVREUR";

  if (location === "SIEGE") {
    split.siegeMerchandise = merchandiseAmount;
    split.siegeFee = fee;
  } else if (location === "DIRECT_VENDEUR") {
    const distribution = parcel.repartition_vendeur || "COD_SEUL";
    if (distribution === "COD_SEUL") {
      split.vendorMerchandise = merchandiseAmount;
      split.courierFee = fee;
    } else if (distribution === "FRAIS_SEUL") {
      split.courierMerchandise = merchandiseAmount;
      split.vendorFee = fee;
    } else if (distribution === "TOUT_VENDEUR") {
      split.vendorMerchandise = merchandiseAmount;
      split.vendorFee = fee;
    } else {
      throw new Error(`Répartition d'encaissement vendeur inconnue : ${distribution}`);
    }
  } else if (location === "LIVREUR") {
    split.courierMerchandise = merchandiseAmount;
    split.courierFee = fee;
  } else {
    throw new Error(`Lieu d'encaissement inconnu : ${location}`);
  }

  return split;
}

/**
 * Plafonne une part théorique au montant réellement à percevoir sur le colis.
 * Ex. colis PROVINCE : total_to_collect = 0 (frais récupérés chez l'expéditeur), alors que
 * delivery_fee > 0 ; sans plafond, ces frais étaient exigés à tort du livreur (aligné sur le backend).
 */
function plafonnerAuTotal(parcel: CashCollectionParcel, montant: number): number {
  const total = parcel.total_to_collect;
  if (typeof total !== "number" || Number.isNaN(total)) return montant;
  return Math.min(montant, Math.max(0, total));
}

/**
 * Ventilation pour l'affichage « réellement encaissé » : les frais ne dépassent jamais ce que le
 * client a payé (total_to_collect). Un colis PROVINCE (total 0) n'affiche donc aucun frais encaissé :
 * ses frais (et le fret gare) sont récupérés chez l'expéditeur.
 */
export function calculateActualCollectionSplit(parcel: CashCollectionParcel): ParcelCollectionSplit {
  if (estAnnule(parcel)) {
    // Annulé : aucune répartition, ni prévue ni encaissée
    return {
      courierMerchandise: 0, courierFee: 0, vendorMerchandise: 0, vendorFee: 0, siegeMerchandise: 0, siegeFee: 0,
    } as ParcelCollectionSplit;
  }
  const split = calculateParcelCollectionSplit(parcel);
  const total = parcel.total_to_collect;
  if (typeof total !== "number" || Number.isNaN(total)) return split;
  let restant = Math.max(0, total - split.courierMerchandise - split.vendorMerchandise - split.siegeMerchandise);
  const prendre = (montant: number) => {
    const pris = Math.min(montant, restant);
    restant -= pris;
    return pris;
  };
  return {
    ...split,
    courierFee: prendre(split.courierFee),
    siegeFee: prendre(split.siegeFee),
    vendorFee: prendre(split.vendorFee),
  };
}

export function getCourierDueAmount(parcel: CashCollectionParcel): number {
  if (estAnnule(parcel)) return 0;
  if ((parcel.encaissement_lieu || "LIVREUR") === "SIEGE") return 0;
  if (parcel.montant_encaisse_livreur != null) return parcel.montant_encaisse_livreur;

  const split = calculateParcelCollectionSplit(parcel);
  return plafonnerAuTotal(parcel, split.courierMerchandise + split.courierFee);
}

/**
 * Colis annulé (statut ANNULE), y compris une fois clos vers l'expéditeur (RETOUR_EXPEDITEUR) :
 * remis au quai puis retourné, n'entre dans AUCUN calcul (caisse, tournée, reversement). Son COD
 * et ses frais restent affichés pour information, pour le rapprochement.
 */
export function estAnnule(parcel: { status?: string | null }): boolean {
  return parcel.status === "ANNULE" || parcel.status === "RETOUR_EXPEDITEUR";
}

/** Refus client (le colis revient au quai) : frais non perçus réclamés à l'expéditeur. */
export function estRefuse(parcel: { status?: string | null }): boolean {
  return parcel.status === "ANNULE_RETOUR" || parcel.status === "RETOUR_BOUTIQUE";
}

/** Libellé « pour information » d'un colis annulé ou refusé : COD et frais d'origine. */
export function montantsPourInfo(parcel: { merchandise_amount?: number | null; delivery_fee?: number | null }): string {
  const ar = (n?: number | null) => `${Math.round(Number(n) || 0).toLocaleString("fr-FR")} Ar`;
  return `COD ${ar(parcel.merchandise_amount)} • Frais ${ar(parcel.delivery_fee)}`;
}

export function getRecordedParcelCollections(
  parcel: CashCollectionParcel,
): RecordedParcelCollections {
  // Annulé : rien n'a été encaissé, quel que soit ce qui a pu être noté avant
  if (estAnnule(parcel)) return { total: 0, courier: 0, vendor: 0, siege: 0 };
  const location = parcel.encaissement_lieu || "LIVREUR";
  const confirmed = collectedStatuses.has(parcel.status);
  const hasRecordedSplit =
    parcel.montant_encaisse_livreur != null || parcel.montant_encaisse_vendeur != null;

  if (location === "SIEGE" && confirmed) {
    return {
      total: parcel.total_to_collect || 0,
      courier: 0,
      vendor: 0,
      siege: parcel.total_to_collect || 0,
    };
  }

  if (hasRecordedSplit) {
    const courier = parcel.montant_encaisse_livreur || 0;
    const vendor = parcel.montant_encaisse_vendeur || 0;
    return { total: courier + vendor, courier, vendor, siege: 0 };
  }

  if (!confirmed) return { total: 0, courier: 0, vendor: 0, siege: 0 };

  const split = calculateParcelCollectionSplit(parcel);
  const courier = plafonnerAuTotal(parcel, split.courierMerchandise + split.courierFee);
  const vendor = split.vendorMerchandise + split.vendorFee;
  const siege = split.siegeMerchandise + split.siegeFee;
  return { total: courier + vendor + siege, courier, vendor, siege };
}

export function getVendorCodCollectedAmount(parcel: CashCollectionParcel): number {
  const vendorCollected = getRecordedParcelCollections(parcel).vendor;
  if (vendorCollected <= 0 || parcel.repartition_vendeur === "FRAIS_SEUL") return 0;

  const merchandise = Math.max(0, parcel.merchandise_amount || 0);
  const fee = parcel.frais_prepayes_vendeur ? 0 : Math.max(0, parcel.delivery_fee || 0);
  const vendorMerchandiseCollected =
    parcel.repartition_vendeur === "TOUT_VENDEUR"
      ? vendorCollected - fee
      : vendorCollected;

  return Math.min(merchandise, Math.max(0, vendorMerchandiseCollected));
}

function lireMontant(brut: string): number {
  const amount = Number(brut.replace(/[\s  ]/g, "").replace(",", "."));
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error("Montant prépayé au cybermarchand invalide dans l'observation du colis.");
  }
  return amount;
}

/** Montants payés par le client directement à la boutique, relus dans la note du « Déjà réglé ». */
function reglementsDirectsBoutique(parcel: CashCollectionParcel): { total: number; cod: number } {
  // Colis annulé : aucun règlement compté, même payé d'avance à la boutique
  if (estAnnule(parcel)) return { total: 0, cod: 0 };
  const obs = parcel.observation || "";
  // « Tout payé au cybermarchand » : COD initial (marchandise + frais) entièrement chez la boutique
  const tout = obs.match(/Paiement intégral au cybermarchand[^|]*?\(COD initial ([\d\s  ,.]+) Ar neutralisé/i);
  if (tout) {
    const total = lireMontant(tout[1]);
    const frais = obs.match(/frais TMS à récupérer au donneur d'ordre ([\d\s  ,.]+) Ar/i);
    return { total, cod: Math.max(0, total - (frais ? lireMontant(frais[1]) : 0)) };
  }
  // « Marchandise seule réglée » : le client a payé la marchandise à la boutique, les frais restent au livreur
  const marchandise = obs.match(/Marchandise payée d'avance[^|(]*\(([\d\s  ,.]+) Ar\)/i);
  if (marchandise) {
    const cod = lireMontant(marchandise[1]);
    return { total: cod, cod };
  }
  return { total: 0, cod: 0 };
}

/** Total payé par le client directement à la boutique (marchandise, et frais s'il a tout réglé). */
export function getVendorPrepaidAmount(parcel: CashCollectionParcel): number {
  return reglementsDirectsBoutique(parcel).total;
}

/** Part marchandise (COD) payée par le client directement à la boutique, hors frais de livraison. */
export function getVendorPrepaidCodAmount(parcel: CashCollectionParcel): number {
  return reglementsDirectsBoutique(parcel).cod;
}

/**
 * Reconciliation expéditeur :
 * - le COD reçu directement par l'expéditeur n'est pas reversé une seconde fois ;
 * - un fee reçu par l'expéditeur est récupéré sur son règlement ;
 * - un fee encaissé par le livreur ou le quai est facturé à l'expéditeur lors
 *   du reversement (il a été payé opérationnellement, mais reste une charge
 *   de livraison du donneur d'ordre) ;
 * - le COD seul remis directement à l'expéditeur ne génère pas de récupération
 *   de frais dans ce relevé, car les frais sont séparés côté livreur/quai.
 */
export function calculateVendorPayoutBreakdown(
  parcel: CashCollectionParcel,
  merchandiseAmount = parcel.merchandise_amount,
): VendorPayoutBreakdown {
  if (estAnnule(parcel)) {
    // Annulé : ni reversé, ni frais réclamés (affiché pour information seulement)
    return {
      merchandiseToReverse: 0,
      feeToRecover: 0,
      netToVendor: 0,
      vendorMerchandiseReceived: 0,
      vendorFeeReceived: 0,
      courierMerchandiseReceived: 0,
      courierFeeReceived: 0,
      siegeMerchandiseReceived: 0,
      siegeFeeReceived: 0,
    };
  }
  const isCanceledReturn = parcel.status === "ANNULE_RETOUR";
  if (isCanceledReturn) {
    // La note de frais du refus est enregistrée dans le motif (incident_reason) ; l'observation est lue aussi
    const obs = `${parcel.incident_reason || ""} | ${parcel.observation || ""}`;
    const collectedFeeMatch = obs.match(/Frais encaissés par le livreur\s*[:=]\s*([\d\s,.]+)\s*Ar/i);
    const collectedFee = collectedFeeMatch ? Number(collectedFeeMatch[1].replace(/\s/g, "").replace(",", ".")) : 0;
    
    const hasFeeToClaim = obs.includes("Frais à réclamer chez l'expéditeur") || (!collectedFee && (parcel.delivery_fee || 0) > 0);
    const prepayesATms = parcel.frais_prepayes_vendeur && !parcel.frais_chez_vendeur;
    const totalFee = prepayesATms ? 0 : Math.max(0, parcel.delivery_fee || 0);
    const feeToRecover = hasFeeToClaim ? Math.max(0, totalFee - collectedFee) : 0;

    return {
      merchandiseToReverse: 0,
      feeToRecover,
      netToVendor: feeToRecover > 0 ? -feeToRecover : 0, // évite « -0 Ar » à l'affichage
      vendorMerchandiseReceived: 0,
      vendorFeeReceived: collectedFee,
      courierMerchandiseReceived: 0,
      courierFeeReceived: collectedFee,
      siegeMerchandiseReceived: 0,
      siegeFeeReceived: 0,
    };
  }

  const split = calculateParcelCollectionSplit(parcel, merchandiseAmount);
  // Frais réellement perçus par TMS (livreur ou quai) : jamais plus que ce que le client a payé.
  // Ex. PROVINCE : total_to_collect = 0, aucun frais perçu -> frais à récupérer chez l'expéditeur.
  const tmsFeeTheorique = split.courierFee + split.siegeFee;
  const total = parcel.total_to_collect;
  const tmsFeeRecu =
    typeof total === "number" && !Number.isNaN(total)
      ? Math.min(tmsFeeTheorique, Math.max(0, total - split.courierMerchandise - split.siegeMerchandise))
      : tmsFeeTheorique;
  // Décision métier (13/12/2026) : les frais déjà payés par le client à TMS ne sont PAS déduits
  // du reversement ; seuls les frais non perçus sont récupérés chez l'expéditeur.
  // Le fret payé en gare (province) n'entre pas dans le reversement (décision du 13/12/2026)
  // Frais prépayés à TMS : rien à retenir. Frais gardés par la boutique : retenus sur son reversement.
  const feeToRecover = parcel.frais_prepayes_vendeur && !parcel.frais_chez_vendeur
    ? 0
    : Math.max(0, (parcel.delivery_fee || 0) - tmsFeeRecu);
  const merchandiseToReverse = Math.max(0, merchandiseAmount - split.vendorMerchandise);

  return {
    merchandiseToReverse,
    feeToRecover,
    netToVendor: merchandiseToReverse - feeToRecover,
    vendorMerchandiseReceived: split.vendorMerchandise,
    vendorFeeReceived: split.vendorFee,
    courierMerchandiseReceived: split.courierMerchandise,
    // Frais réellement perçus (plafonnés : un colis province n'a rien rapporté au livreur)
    courierFeeReceived: Math.min(split.courierFee, tmsFeeRecu),
    siegeMerchandiseReceived: split.siegeMerchandise,
    siegeFeeReceived: tmsFeeRecu - Math.min(split.courierFee, tmsFeeRecu),
  };
}

/**
 * Argent attendu / recouvré sur une liste de colis : règle UNIQUE du tableau de bord et du
 * pointage (les deux écrans affichaient des montants différents pour la même journée).
 * - Annulé / retourné à l'expéditeur : ni attendu ni perçu (pour information seulement).
 * - Refus : le client ne doit plus que les frais réellement perçus par le livreur.
 * - Encaissé / clôturé : tout le montant à recouvrer est perçu.
 */
export function calculerArgentColis(parcels: CashCollectionParcel[]): { attendu: number; recouvre: number } {
  let attendu = 0;
  let recouvre = 0;
  for (const p of parcels) {
    if (p.status === "ANNULE" || p.status === "RETOUR_EXPEDITEUR") continue;
    if (p.status === "ANNULE_RETOUR" || p.status === "RETOUR_BOUTIQUE") {
      const percu = getRecordedParcelCollections(p).total;
      attendu += percu;
      recouvre += percu;
      continue;
    }
    attendu += p.total_to_collect || 0;
    if (p.status === "ENCAISSE" || p.status === "LIVRE_ENCAISSE" || p.status === "CLOTURE_CAISSE") {
      recouvre += p.total_to_collect || 0;
    }
  }
  return { attendu, recouvre };
}
