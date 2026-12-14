// Tests unitaires : « Facture / Bordereau de Reversement Financier » (CRM expéditeur)
// Lancer : npm run test:unit
//
// Règle métier : quand l'expéditeur a encaissé lui-même le COD ET les frais de livraison,
// les frais TMS doivent apparaître dans « Frais à récupérer auprès de l'expéditeur ».

import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateVendorPayoutBreakdown } from "../src/lib/cashSettlement.ts";

const colisLivre = (champs = {}) => ({
  status: "LIVRE_ENCAISSE",
  merchandise_amount: 50000,
  delivery_fee: 3000,
  observation: null,
  incident_reason: null,
  ...champs,
});

test("COD + frais encaissés directement par l'expéditeur (TOUT_VENDEUR) : frais à récupérer, rien à reverser", () => {
  const r = calculateVendorPayoutBreakdown(
    colisLivre({ encaissement_lieu: "DIRECT_VENDEUR", repartition_vendeur: "TOUT_VENDEUR" })
  );
  assert.equal(r.feeToRecover, 3000);
  assert.equal(r.merchandiseToReverse, 0);
  assert.equal(r.netToVendor, -3000);
  assert.equal(r.vendorMerchandiseReceived, 50000);
  assert.equal(r.vendorFeeReceived, 3000);
});

test("frais seuls encaissés par l'expéditeur (FRAIS_SEUL) : COD reversé, frais à récupérer", () => {
  const r = calculateVendorPayoutBreakdown(
    colisLivre({ encaissement_lieu: "DIRECT_VENDEUR", repartition_vendeur: "FRAIS_SEUL" })
  );
  assert.equal(r.merchandiseToReverse, 50000);
  assert.equal(r.feeToRecover, 3000);
  assert.equal(r.netToVendor, 47000);
});

test("COD seul encaissé par l'expéditeur, frais payés au livreur (COD_SEUL) : rien à récupérer", () => {
  const r = calculateVendorPayoutBreakdown(
    colisLivre({ encaissement_lieu: "DIRECT_VENDEUR", repartition_vendeur: "COD_SEUL" })
  );
  assert.equal(r.feeToRecover, 0);
  assert.equal(r.merchandiseToReverse, 0);
  assert.equal(r.netToVendor, 0);
});

test("tout encaissé par le livreur (client a payé COD + frais) : COD reversé en entier, frais non déduits", () => {
  // Décision métier du 13/12/2026 : les frais payés par le client ne sont pas facturés une 2e fois à l'expéditeur
  const r = calculateVendorPayoutBreakdown(colisLivre({ encaissement_lieu: "LIVREUR", total_to_collect: 53000 }));
  assert.equal(r.merchandiseToReverse, 50000);
  assert.equal(r.feeToRecover, 0);
  assert.equal(r.netToVendor, 50000);
});

test("encaissé au quai (SIEGE) : frais déjà perçus, rien à récupérer", () => {
  const r = calculateVendorPayoutBreakdown(colisLivre({ encaissement_lieu: "SIEGE", total_to_collect: 53000 }));
  assert.equal(r.feeToRecover, 0);
  assert.equal(r.netToVendor, 50000);
});

test("PROVINCE déposé en gare : aucun COD, frais à récupérer chez l'expéditeur", () => {
  const r = calculateVendorPayoutBreakdown(
    colisLivre({ status: "SOUS_TRAITE", merchandise_amount: 0, delivery_fee: 6000, total_to_collect: 0, encaissement_lieu: "LIVREUR" })
  );
  assert.equal(r.merchandiseToReverse, 0);
  assert.equal(r.feeToRecover, 6000);
  assert.equal(r.netToVendor, -6000);
});

test("PROVINCE : le fret payé en gare n'entre pas dans le reversement, seuls les frais TMS sont récupérés", () => {
  const r = calculateVendorPayoutBreakdown(
    colisLivre({ status: "CLOTURE_CAISSE", merchandise_amount: 0, delivery_fee: 6000, total_to_collect: 0, encaissement_lieu: "LIVREUR", partner_fee: 8000 })
  );
  assert.equal(r.feeToRecover, 6000);
  assert.equal(r.netToVendor, -6000);
});

test("paiements directs à la boutique : total et part COD relus dans la note du « Déjà réglé »", async () => {
  const { getVendorPrepaidAmount, getVendorPrepaidCodAmount } = await import("../src/lib/cashSettlement.ts");
  const tout = {
    observation:
      "Paiement intégral au cybermarchand MVOLA - Réf: R9 (COD initial 74000 Ar neutralisé; frais TMS à récupérer au donneur d'ordre 4000 Ar; 0 Ar à encaisser par le livreur)",
  };
  assert.equal(getVendorPrepaidAmount(tout), 74000);
  assert.equal(getVendorPrepaidCodAmount(tout), 70000);

  const marchandise = { observation: "Marchandise payée d'avance MVOLA - Réf: R11 (35000 Ar). Frais de port restants: 4000 Ar" };
  assert.equal(getVendorPrepaidAmount(marchandise), 35000);
  assert.equal(getVendorPrepaidCodAmount(marchandise), 35000);

  assert.equal(getVendorPrepaidAmount({ observation: "Paiement anticipé intégral MVOLA (COD initial 50000 Ar neutralisé)" }), 0);
});
