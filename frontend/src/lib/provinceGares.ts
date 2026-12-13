/**
 * Choix de la gare / coopérative de départ d'un colis PROVINCE.
 *
 * Règle : un colis province est rattaché à UNE SEULE gare ou coopérative.
 *  - l'adresse cite une gare ou une coopérative  -> elle est choisie directement ;
 *  - l'adresse cite une ville desservie           -> toutes les gares / coopératives qui la
 *    desservent sont proposées ; s'il n'y en a qu'une, elle est choisie d'office ;
 *  - rien de reconnu                              -> « gare à préciser ».
 *
 * Module sans dépendance (testé par tests/provinceGares.test.mjs).
 */

export type GareReferentiel = {
  nom: string;
  type: string; // "gare" | "cooperative" (les autres types sont ignorés)
  villes?: string[];
};

export type GareCandidate = { nom: string; type: "gare" | "cooperative"; ville?: string };

export type ChoixGare = {
  /** Gare / coopérative retenue (une seule), ou null si un choix reste à faire */
  choisie: string | null;
  /** Gares / coopératives proposées (toutes celles qui desservent la ville reconnue) */
  candidates: GareCandidate[];
  /** Comment le choix a été obtenu */
  source: "NOM" | "VILLE_UNIQUE" | "VILLE_MULTIPLE" | "AUCUNE";
};

export function normaliser(texte: string): string {
  return (texte || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const contientMot = (texte: string, mot: string) => mot.length > 0 && ` ${texte} `.includes(` ${mot} `);

/** "Gare Routière Andohatapenaka (Maki)" -> ["gare routiere andohatapenaka maki", "andohatapenaka", "maki"] */
function nomsReconnus(nom: string): string[] {
  const complet = normaliser(nom);
  const court = normaliser(nom.replace(/^gare\s+(routi[eè]re\s+|fret\s+)?/i, "").replace(/\(.*?\)/g, " "));
  const alias = Array.from(nom.matchAll(/\(([^)]+)\)/g)).map((m) => normaliser(m[1]));
  return Array.from(new Set([complet, court, ...alias])).filter((n) => n.length >= 3);
}

/** "Tamatave (Toamasina)" -> ["tamatave toamasina", "tamatave", "toamasina"] */
function variantesVille(ville: string): string[] {
  return Array.from(new Set([ville, ...ville.split(/[()\/]/)].map((v) => normaliser(v)))).filter((v) => v.length >= 4);
}

export function choisirGare(adresse: string, referentiel: GareReferentiel[]): ChoixGare {
  const texte = normaliser(adresse);
  const gares = referentiel.filter((g) => g.type === "gare" || g.type === "cooperative");
  if (!texte) return { choisie: null, candidates: [], source: "AUCUNE" };

  // 1. Une gare ou une coopérative est citée : la plus précise (nom le plus long) l'emporte.
  //    Ex. « Soatrans Coopérative Ambodivona » prime sur « Gare Ambodivona ».
  const citees = gares
    .map((g) => ({ g, n: nomsReconnus(g.nom).filter((n) => contientMot(texte, n)).sort((a, b) => b.length - a.length)[0] }))
    .filter((x) => x.n)
    .sort((a, b) => b.n!.length - a.n!.length || (a.g.type === "cooperative" ? -1 : 1));
  if (citees.length > 0) {
    const g = citees[0].g;
    return { choisie: g.nom, candidates: [{ nom: g.nom, type: g.type as GareCandidate["type"] }], source: "NOM" };
  }

  // 2. Une ville desservie est citée : toutes les gares / coopératives qui la desservent.
  const candidates: GareCandidate[] = [];
  for (const g of gares) {
    const ville = (g.villes || []).find((v) => variantesVille(v).some((vv) => contientMot(texte, vv)));
    if (ville) candidates.push({ nom: g.nom, type: g.type as GareCandidate["type"], ville });
  }
  // Gares d'abord, puis coopératives, ordre alphabétique
  candidates.sort((a, b) => (a.type === b.type ? a.nom.localeCompare(b.nom, "fr") : a.type === "gare" ? -1 : 1));
  if (candidates.length === 1) return { choisie: candidates[0].nom, candidates, source: "VILLE_UNIQUE" };
  if (candidates.length > 1) return { choisie: null, candidates, source: "VILLE_MULTIPLE" };
  return { choisie: null, candidates: [], source: "AUCUNE" };
}

/**
 * Gare de la barre de filtres (page Province) à laquelle appartient un colis, d'après la gare /
 * coopérative ENREGISTRÉE sur le colis. Un seul résultat possible ; null = « à attribuer ».
 * `filtres` : id court de chaque gare (ex. "Ambodivona") ; `rattachements` : coopérative -> id de gare.
 */
export function gareDuColis(
  gareEnregistree: string | null | undefined,
  filtres: { id: string }[],
  rattachements: Record<string, string> = {}
): string | null {
  const nom = normaliser(gareEnregistree || "");
  if (!nom) return null;
  for (const [coop, gare] of Object.entries(rattachements)) {
    if (normaliser(coop) === nom) return gare;
  }
  const trouvees = filtres
    .filter((f) => f.id !== "ALL" && contientMot(nom, normaliser(f.id)))
    .sort((a, b) => b.id.length - a.id.length);
  return trouvees[0]?.id ?? null;
}
