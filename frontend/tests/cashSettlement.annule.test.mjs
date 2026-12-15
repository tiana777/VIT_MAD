// Tests unitaires : colis ANNULÉ (statut ANNULE), remis au quai.
// Lancer : npm run test:unit
//
// Règle métier : un colis annulé n'entre dans AUCUN calcul (caisse, dû livreur, reversement,
// montant à recouvrer sur la feuille de route). Son COD et ses frais restent affichés pour information.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calculateActualCollectionSplit,
  calculateVendorPayoutBreakdown,
  estAnnule,
  getCourierDueAmount,
  getRecordedParcelCollections,
  getVendorPrepaidAmount,
  montantsPourInfo,
} from "../src/lib/cashSettlement.ts";
import { montantARecouvrer, totalARecouvrer } from "../src/lib/tourTotals.ts";

const colisAnnule = (champs = {}) => ({
  status: "ANNULE",
  merchandise_amount: 40000,
  delivery_fee: 5000,
  total_to_collect: 45000,
  encaissement_lieu: "LIVREUR",
  observation: null,
  incident_reason: "Commande annulée par l'expéditeur",
  montant_encaisse_livreur: 0,
  montant_encaisse_vendeur: 0,
  ...champs,
});

test("un colis annulé n'est ni reversé ni facturé à l'expéditeur", () => {
  const b = calculateVendorPayoutBreakdown(colisAnnule());
  assert.equal(b.merchandiseToReverse, 0);
  assert.equal(b.feeToRecover, 0);
  assert.equal(b.netToVendor, 0);
});

test("un colis annulé n'a rien rapporté en caisse, même sans montant enregistré", () => {
  const p = colisAnnule({ montant_encaisse_livreur: null, montant_encaisse_vendeur: null });
  assert.deepEqual(getRecordedParcelCollections(p), { total: 0, courier: 0, vendor: 0, siege: 0 });
  assert.equal(getCourierDueAmount(p), 0);
  const split = calculateActualCollectionSplit(p);
  assert.equal(split.courierMerchandise + split.courierFee + split.vendorMerchandise + split.vendorFee + split.siegeMerchandise + split.siegeFee, 0);
});

test("un colis annulé payé d'avance à la boutique n'est pas compté non plus", () => {
  const p = colisAnnule({
    observation: "Paiement intégral au cybermarchand MVOLA (COD initial 45000 Ar neutralisé; frais TMS à récupérer)",
  });
  assert.equal(getVendorPrepaidAmount(p), 0);
});

test("feuille de route : rien à recouvrer sur un colis annulé", () => {
  assert.equal(montantARecouvrer(colisAnnule()), 0);
  const enCours = { status: "EN_COURS", merchandise_amount: 20000, delivery_fee: 3000 };
  assert.equal(totalARecouvrer([enCours, colisAnnule()]), 23000);
});

test("les montants restent affichés pour information", () => {
  assert.ok(estAnnule(colisAnnule()));
  assert.ok(!estAnnule({ status: "ANNULE_RETOUR" }));
  const info = montantsPourInfo(colisAnnule());
  assert.match(info, /COD 40\s000 Ar/);
  assert.match(info, /Frais 5\s000 Ar/);
});

test("le refus garde sa règle : frais non perçus réclamés à l'expéditeur", () => {
  const refus = {
    status: "ANNULE_RETOUR",
    merchandise_amount: 40000,
    delivery_fee: 5000,
    incident_reason: "Client absent | Frais à réclamer chez l'expéditeur : 5 000 Ar",
  };
  assert.equal(calculateVendorPayoutBreakdown(refus).feeToRecover, 5000);
});
