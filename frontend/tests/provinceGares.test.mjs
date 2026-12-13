// Tests unitaires : choix de la gare / coopérative d'un colis PROVINCE à l'import
// Lancer : npm run test:unit
//
// Règle : un colis province = UNE SEULE gare ou coopérative.
//  - gare ou coopérative citée dans l'adresse  -> choisie directement
//  - ville desservie par plusieurs              -> toutes proposées, aucune choisie d'office
//  - ville desservie par une seule              -> choisie d'office
//  - rien de reconnu                            -> « à préciser »
import { test } from "node:test";
import assert from "node:assert/strict";
import { choisirGare, gareDuColis } from "../src/lib/provinceGares.ts";

// Extrait du référentiel réel (zones gare / coopérative + lignes_destinations)
const REF = [
  { nom: "Gare Routière Ambodivona", type: "gare", villes: ["Tamatave (Toamasina)", "Moramanga", "Brickaville", "Antsirabe"] },
  { nom: "Cotisse Transport Ambodivona", type: "cooperative", villes: ["Tamatave", "Majunga", "Fianarantsoa"] },
  { nom: "Trans Texpress Ambodivona", type: "cooperative", villes: ["Tamatave"] },
  { nom: "Soatrans Coopérative Ambodivona", type: "cooperative", villes: ["Antsirabe"] },
  { nom: "Gare Routière Andohatapenaka (Maki)", type: "gare", villes: ["Majunga (Mahajanga)", "Antsiranana (Diégo-Suarez)", "Nosy Be / Ambanja", "Port-Bergé", "Antsirabe"] },
  { nom: "Besady Plus Andohatapenaka", type: "cooperative", villes: ["Majunga"] },
  { nom: "Gare Routière Anosizato", type: "gare", villes: ["Imerintsiatosika", "Tsiroanomandidy"] },
  { nom: "Gare Routière Andranobevava", type: "gare", villes: ["Anjozorobe"] },
  { nom: "Gare Routière Behoririka", type: "gare", villes: [] },
  { nom: "Analakely", type: "quartier", villes: ["Antsirabe"] }, // type quartier : ignoré
];
const noms = (r) => r.candidates.map((c) => c.nom);

test("Antsirabe (3 transporteurs) : les 3 sont proposés, aucun choisi d'office", () => {
  const r = choisirGare("Soalians, Antsirabe", REF);
  assert.equal(r.source, "VILLE_MULTIPLE");
  assert.equal(r.choisie, null);
  assert.deepEqual(noms(r), [
    "Gare Routière Ambodivona",
    "Gare Routière Andohatapenaka (Maki)",
    "Soatrans Coopérative Ambodivona",
  ]);
});

test("Tamatave (3 transporteurs) : gares d'abord, puis coopératives", () => {
  const r = choisirGare("Tamatave, Bd Joffre", REF);
  assert.equal(r.choisie, null);
  assert.deepEqual(noms(r), [
    "Gare Routière Ambodivona",
    "Cotisse Transport Ambodivona",
    "Trans Texpress Ambodivona",
  ]);
});

test("Majunga : toutes les gares et coopératives qui la desservent", () => {
  const r = choisirGare("Majunga", REF);
  assert.equal(r.source, "VILLE_MULTIPLE");
  assert.deepEqual(noms(r), [
    "Gare Routière Andohatapenaka (Maki)",
    "Besady Plus Andohatapenaka",
    "Cotisse Transport Ambodivona",
  ]);
});

test("Ville desservie par une seule gare (Anjozorobe) : choisie d'office", () => {
  const r = choisirGare("Anjozorobe centre", REF);
  assert.equal(r.source, "VILLE_UNIQUE");
  assert.equal(r.choisie, "Gare Routière Andranobevava");
});

test("Coopérative citée : choisie directement, même si la ville a plusieurs transporteurs", () => {
  const r = choisirGare("Antsirabe via Soatrans Coopérative Ambodivona", REF);
  assert.equal(r.source, "NOM");
  assert.equal(r.choisie, "Soatrans Coopérative Ambodivona");
  assert.equal(r.candidates.length, 1);
});

test("Gare citée par son nom court ou son alias : choisie directement", () => {
  assert.equal(choisirGare("Gare Ambodivona, Tamatave", REF).choisie, "Gare Routière Ambodivona");
  assert.equal(choisirGare("à déposer à Maki", REF).choisie, "Gare Routière Andohatapenaka (Maki)");
});

test("Accents et majuscules ignorés (DIEGO-SUAREZ)", () => {
  assert.equal(choisirGare("DIEGO-SUAREZ", REF).choisie, "Gare Routière Andohatapenaka (Maki)");
});

test("Rien de reconnu : gare à préciser", () => {
  const r = choisirGare("Lot II J 45 Ivandry", REF);
  assert.equal(r.source, "AUCUNE");
  assert.equal(r.choisie, null);
  assert.equal(r.candidates.length, 0);
});

test("Pas de faux positif sur un mot partiel (« Moramangaka » ≠ Moramanga)", () => {
  assert.equal(choisirGare("Moramangaka", REF).source, "AUCUNE");
});

// Page Province : un colis est compté dans UNE seule gare, celle enregistrée sur le colis
const FILTRES = [{ id: "ALL" }, { id: "Ambodivona" }, { id: "Andohatapenaka" }, { id: "Anosizato" }];

test("Page Province : gare enregistrée -> une seule gare", () => {
  assert.equal(gareDuColis("Gare Routière Andohatapenaka (Maki)", FILTRES), "Andohatapenaka");
  assert.equal(gareDuColis("Soatrans Coopérative Ambodivona", FILTRES), "Ambodivona");
});

test("Page Province : coopérative rattachée via le référentiel partenaires", () => {
  assert.equal(gareDuColis("Besady Plus Transport", FILTRES, { "Besady Plus Transport": "Andohatapenaka" }), "Andohatapenaka");
});

test("Page Province : aucune gare enregistrée -> à attribuer (null)", () => {
  assert.equal(gareDuColis(null, FILTRES), null);
  assert.equal(gareDuColis("", FILTRES), null);
  assert.equal(gareDuColis("Gare inconnue", FILTRES), null);
});
