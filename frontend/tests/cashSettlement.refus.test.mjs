// Tests unitaires : frais de livraison d'un colis REFUSÉ (ANNULE_RETOUR)
// Lancer : npm run test:unit   (Node >= 22.18 / 23.6, exécute directement le TypeScript)
//
// Règle métier :
//  - le destinataire n'a rien payé       -> les frais sont récupérés chez l'expéditeur ;
//  - le destinataire a payé le livreur   -> ces frais ne sont PAS réclamés une 2e fois à l'expéditeur,
//                                           seul le reste éventuel l'est.
// La note de frais est écrite par la fenêtre de refus (tracking/page.tsx) dans le motif du refus
// (incident_reason). Les notes sont construites ici exactement comme le fait cette fenêtre.

import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateVendorPayoutBreakdown } from "../src/lib/cashSettlement.ts";

const FRAIS = 3000;

const colisRefuse = (champs = {}) => ({
  status: "ANNULE_RETOUR",
  merchandise_amount: 50000,
  delivery_fee: FRAIS,
  observation: null,
  incident_reason: null,
  ...champs,
});

// Reproduit la construction de la note par la fenêtre de refus (tracking/page.tsx, submitPointage)
const noteRefus = (motif, option, montantPercu = 0) => {
  let note = "";
  if (option === "FRAIS_ENCAISSES") {
    const reste = Math.max(0, FRAIS - montantPercu);
    note = ` | Retourné — Frais encaissés par le livreur : ${montantPercu.toLocaleString("fr-FR")} Ar`;
    if (reste > 0) note += ` | Frais à réclamer chez l'expéditeur : ${reste.toLocaleString("fr-FR")} Ar`;
  } else if (FRAIS > 0) {
    note = ` | Frais à réclamer chez l'expéditeur : ${FRAIS.toLocaleString("fr-FR")} Ar`;
  }
  return `${motif}${note}`;
};

test("destinataire n'a rien payé : 3 000 Ar récupérés chez l'expéditeur", () => {
  const r = calculateVendorPayoutBreakdown(
    colisRefuse({ incident_reason: noteRefus("Refus client : article non conforme", "NONE") })
  );
  assert.equal(r.feeToRecover, 3000);
  assert.equal(r.netToVendor, -3000);
  assert.equal(r.courierFeeReceived, 0);
  assert.equal(r.merchandiseToReverse, 0);
});

test("livreur a encaissé tous les frais : rien n'est réclamé à l'expéditeur (pas de double paiement)", () => {
  const r = calculateVendorPayoutBreakdown(
    colisRefuse({ incident_reason: noteRefus("Refus client : article non conforme", "FRAIS_ENCAISSES", 3000) })
  );
  assert.equal(r.feeToRecover, 0);
  assert.equal(r.netToVendor, 0);
  assert.equal(r.courierFeeReceived, 3000);
});

test("livreur a encaissé une partie : seul le reste (2 000 Ar) est réclamé à l'expéditeur", () => {
  const r = calculateVendorPayoutBreakdown(
    colisRefuse({ incident_reason: noteRefus("Client a annulé la commande", "FRAIS_ENCAISSES", 1000) })
  );
  assert.equal(r.feeToRecover, 2000);
  assert.equal(r.netToVendor, -2000);
  assert.equal(r.courierFeeReceived, 1000);
});

test("note de frais dans l'observation (anciens colis) : toujours prise en compte", () => {
  const r = calculateVendorPayoutBreakdown(
    colisRefuse({ observation: "Retourné — Frais encaissés par le livreur : 3000 Ar" })
  );
  assert.equal(r.feeToRecover, 0);
  assert.equal(r.courierFeeReceived, 3000);
});

test("frais prépayés par l'expéditeur : rien à récupérer", () => {
  const r = calculateVendorPayoutBreakdown(
    colisRefuse({
      frais_prepayes_vendeur: true,
      incident_reason: noteRefus("Refus client : article non conforme", "NONE"),
    })
  );
  assert.equal(r.feeToRecover, 0);
});

test("colis sans frais de livraison : rien à récupérer", () => {
  const r = calculateVendorPayoutBreakdown(
    colisRefuse({ delivery_fee: 0, incident_reason: "Refus client : article non conforme" })
  );
  assert.equal(r.feeToRecover, 0);
  assert.equal(r.netToVendor, 0);
});

test("frais gardés par la boutique (tout payé au cybermarchand) : retenus au reversement", () => {
  const livre = calculateVendorPayoutBreakdown({
    status: "LIVRE_ENCAISSE",
    merchandise_amount: 0,
    delivery_fee: 4500,
    total_to_collect: 0,
    frais_prepayes_vendeur: true,
    frais_chez_vendeur: true,
  });
  assert.equal(livre.feeToRecover, 4500);
  assert.equal(livre.netToVendor, -4500);

  const refuse = calculateVendorPayoutBreakdown(
    colisRefuse({ frais_prepayes_vendeur: true, frais_chez_vendeur: true, incident_reason: "Refus client" })
  );
  assert.equal(refuse.feeToRecover, FRAIS);
});
