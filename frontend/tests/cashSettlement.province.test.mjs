// Tests unitaires : dû du livreur pour un colis PROVINCE déposé en gare (SOUS_TRAITE)
// Lancer : npm run test:unit
//
// Règle métier : un colis province n'a pas de COD (total_to_collect = 0) ; ses frais sont
// récupérés chez l'expéditeur. Le livreur ne doit donc rien remettre au quai pour ce colis
// (le backend calcule theoretical_total de la même façon). Bug corrigé : le bilan de décharge
// exigeait les frais au livreur et annonçait un faux déficit de caisse.

import { test } from "node:test";
import assert from "node:assert/strict";
import { getCourierDueAmount, getRecordedParcelCollections } from "../src/lib/cashSettlement.ts";

const province = {
  merchandise_amount: 0,
  delivery_fee: 6000,
  total_to_collect: 0,
  status: "SOUS_TRAITE",
  encaissement_lieu: "LIVREUR",
};

test("province sous-traité : rien n'est dû par le livreur", () => {
  assert.equal(getCourierDueAmount(province), 0);
  assert.equal(getRecordedParcelCollections(province).courier, 0);
});

test("COD urbain livré : le dû reste marchandise + frais", () => {
  const cod = { merchandise_amount: 85000, delivery_fee: 4000, total_to_collect: 89000, status: "LIVRE_ENCAISSE", encaissement_lieu: "LIVREUR" };
  assert.equal(getCourierDueAmount(cod), 89000);
});

test("montant encaissé enregistré : il fait foi (vente partielle)", () => {
  const partiel = { merchandise_amount: 100000, delivery_fee: 4000, total_to_collect: 104000, status: "LIVRE_ENCAISSE", encaissement_lieu: "LIVREUR", montant_encaisse_livreur: 104000 };
  assert.equal(getCourierDueAmount(partiel), 104000);
});

test("affichage caisse : un colis province n'affiche aucun frais encaissé par le livreur", async () => {
  const { calculateActualCollectionSplit } = await import("../src/lib/cashSettlement.ts");
  const s = calculateActualCollectionSplit(province);
  assert.equal(s.courierFee, 0);
  assert.equal(s.courierMerchandise, 0);
  const cod = calculateActualCollectionSplit({ merchandise_amount: 85000, delivery_fee: 4000, total_to_collect: 89000, status: "LIVRE_ENCAISSE", encaissement_lieu: "LIVREUR" });
  assert.equal(cod.courierFee, 4000);
});
