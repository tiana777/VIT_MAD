import { LogisticAxis } from "../types";

// -----------------------------------------------------------------------------
// Fallback statique : les 10 gares de la base de production (zones type = "gare").
// Au chargement, syncMasterZones() enregistre les gares réelles de la base et
// remplace ces valeurs ; cette table ne sert qu'avant la synchronisation.
// -----------------------------------------------------------------------------
export const GARE_ROUTIERE_TO_AXIS: Record<string, LogisticAxis> = {};

export const GARE_KEYWORDS: Record<string, string[]> = {};

// Province destination keywords (cities served via gares routières from Tana)
const PROVINCE_DESTINATION_KEYWORDS: string[] = [];

export function isProvinceDestination(address: string): boolean {
  if (!address) return false;
  const lower = address.toLowerCase();
  const norm = normalizeText(address);
  return PROVINCE_DESTINATION_KEYWORDS.some(
    (k) => lower.includes(k) || norm.includes(normalizeText(k))
  );
}

// Les destinations régionales sont mappées vers leur gare de départ (ex. Toamasina → Gare Ambodivona → Centre Ville 2).

export interface DynamicGare {
  name: string;
  axis: LogisticAxis;
  type: "gare" | "cooperative" | "quartier";
  fee: number;
  destinations?: string;
  villes?: string[];
}

export const DYNAMIC_GARES: DynamicGare[] = [];

export function registerDynamicGare(gare: DynamicGare) {
  const norm = normalizeText(gare.name);
  const existingIndex = DYNAMIC_GARES.findIndex((g) => normalizeText(g.name) === norm);
  if (existingIndex >= 0) {
    DYNAMIC_GARES[existingIndex] = gare;
  } else {
    DYNAMIC_GARES.push(gare);
  }
  // Register to custom zones
  registerCustomZone(gare.name, gare.axis, gare.fee);
  // Add to GARE_KEYWORDS for this axis
  if (!GARE_KEYWORDS[gare.axis]) {
    GARE_KEYWORDS[gare.axis] = [];
  }
  const lower = gare.name.toLowerCase();
  if (!GARE_KEYWORDS[gare.axis].includes(lower)) {
    GARE_KEYWORDS[gare.axis].unshift(lower);
  }
  if (gare.destinations) {
    gare.destinations.split(/[,;\/]+/).forEach((dest) => {
      const cleanDest = dest.trim().toLowerCase();
      if (cleanDest.length >= 3 && !GARE_KEYWORDS[gare.axis].includes(cleanDest)) {
        GARE_KEYWORDS[gare.axis].unshift(cleanDest);
      }
    });
  }
}

export function syncMasterZones(
  zones: Array<{ nom: string; type?: string; axe_code?: string; tarif_livraison?: number; destinations?: string; villes?: string[] }>
) {
  if (!Array.isArray(zones)) return;
  for (const z of zones) {
    if (!z.nom || !z.axe_code) continue;
    registerDynamicGare({
      name: z.nom,
      axis: z.axe_code as LogisticAxis,
      type: (z.type as any) || "quartier",
      fee: z.tarif_livraison || 3000,
      destinations: z.destinations,
      villes: z.villes,
    });
  }
}

// Gare ou coopérative détectée dans l'adresse : par son nom (ex. "Gare Ambodivona") ou par une ville desservie.
export function trouverGareOuVille(address: string): { name: string; axis: LogisticAxis; ville?: string } | null {
  if (!address) return null;
  const norm = normalizeText(address);
  for (const dg of DYNAMIC_GARES) {
    if (dg.type !== "gare" && dg.type !== "cooperative") continue;
    const nomNorm = normalizeText(dg.name);
    if (nomNorm.length >= 3 && norm.includes(nomNorm)) {
      return { name: dg.name, axis: dg.axis };
    }
  }
  return trouverGareProvince(address);
}

// Gare ou coopérative de Tana qui dessert la ville de province saisie (ex. "Ambositra").
// Retourne le nom de la gare, son axe de Tana et la ville reconnue.
export function trouverGareProvince(address: string): { name: string; axis: LogisticAxis; ville: string } | null {
  if (!address) return null;
  const norm = normalizeText(address);
  for (const dg of DYNAMIC_GARES) {
    for (const ligne of dg.villes || []) {
      // "Tamatave (Toamasina)" -> ["Tamatave (Toamasina)", "Tamatave", "Toamasina"]
      const variantes = [ligne, ...ligne.split(/[()\/]/)].map((v) => normalizeText(v.trim())).filter((v) => v.length >= 4);
      if (variantes.some((v) => norm.includes(v))) {
        return { name: dg.name, axis: dg.axis, ville: ligne };
      }
    }
  }
  return null;
}

export function getAxisForGareClient(gareOrAxis: string): LogisticAxis | null {
  if (!gareOrAxis) return null;
  const clean = gareOrAxis.trim();
  const realAxes: LogisticAxis[] = [
    "AXE_CENTRE_1", "AXE_CENTRE_2", "AXE_ITAOSY", "AXE_AMPITATAFIKA",
    "AXE_AMBOHIMANGAKELY", "AXE_SABOTSY_NAMEHANA", "AXE_IVATO", "AXE_IAVOLOHA", "AXE_ALASORA"
  ];
  if (realAxes.includes(clean as LogisticAxis)) return clean as LogisticAxis;
  const norm = normalizeText(clean);
  // Check in dynamically registered gares
  for (const dg of DYNAMIC_GARES) {
    if (normalizeText(dg.name) === norm || normalizeText(dg.name).includes(norm)) {
      return dg.axis;
    }
  }
  for (const [gare, axis] of Object.entries(GARE_ROUTIERE_TO_AXIS)) {
    if (normalizeText(gare) === norm || normalizeText(gare).includes(norm)) {
      return axis;
    }
  }
  return null;
}

// Grille Tarifaire Officielle du CDC (Section 5.3)
export const FEE_5000_KEYWORDS: string[] = [];

export const FEE_4000_KEYWORDS: string[] = [];

export const FEE_3000_SPECIFIC_OVERRIDES: string[] = [];

export const URBAN_KEYWORDS: Record<string, string[]> = {};

function normalizeText(text: string): string {
  if (!text) return "";
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

export interface CustomZone {
  name: string;
  axis: LogisticAxis;
  fee: number;
}

export const CUSTOM_ZONES: CustomZone[] = [];

export function registerCustomZone(name: string, axis: LogisticAxis, fee: number) {
  const trimmed = name.trim();
  if (!trimmed) return;
  const existingIndex = CUSTOM_ZONES.findIndex(
    (z) => normalizeText(z.name) === normalizeText(trimmed)
  );
  if (existingIndex >= 0) {
    CUSTOM_ZONES[existingIndex] = { name: trimmed, axis, fee };
  } else {
    CUSTOM_ZONES.unshift({ name: trimmed, axis, fee });
  }

  // Push to urban keywords for instant auto-detection
  if (URBAN_KEYWORDS[axis]) {
    const lower = trimmed.toLowerCase();
    if (!URBAN_KEYWORDS[axis].includes(lower)) {
      URBAN_KEYWORDS[axis].unshift(lower);
    }
  }

  // Push to fee keywords
  const lowerName = trimmed.toLowerCase();
  if (fee === 5000 && !FEE_5000_KEYWORDS.includes(lowerName)) {
    FEE_5000_KEYWORDS.unshift(lowerName);
  } else if (fee === 4000 && !FEE_4000_KEYWORDS.includes(lowerName)) {
    FEE_4000_KEYWORDS.unshift(lowerName);
  } else if (fee === 3000 && !FEE_3000_SPECIFIC_OVERRIDES.includes(lowerName)) {
    FEE_3000_SPECIFIC_OVERRIDES.unshift(lowerName);
  }
}

// Plusieurs zones du référentiel peuvent être citées dans la même adresse
// (ex. « Ambodivoara Ambohimangakely » : quartier 5 000 Ar dans la commune 4 000 Ar).
// On retient la zone nommée en premier dans l'adresse (la plus précise) ; à position égale, la plus longue.
function trouverZonePersonnalisee(address: string): CustomZone | null {
  const norm = normalizeText(address);
  let meilleure: CustomZone | null = null;
  let meilleurePosition = Infinity;
  let meilleureLongueur = 0;
  for (const cz of CUSTOM_ZONES) {
    const nom = normalizeText(cz.name);
    if (!nom) continue;
    const position = norm.indexOf(nom);
    if (position < 0) continue;
    if (
      position < meilleurePosition ||
      (position === meilleurePosition && nom.length > meilleureLongueur)
    ) {
      meilleure = cz;
      meilleurePosition = position;
      meilleureLongueur = nom.length;
    }
  }
  return meilleure;
}

export function detectFeeClient(address: string): number {
  if (!address) return 3000;
  const norm = normalizeText(address);

  // 0. Custom registered zones priority (zone la plus précise citée dans l'adresse)
  const zonePerso = trouverZonePersonnalisee(address);
  if (zonePerso) {
    return zonePerso.fee;
  }

  // 1. Spécifique 3 000 Ar (ex: Ambatobe Ambany vs Ambatobe Ambony, Anosizato Est vs Ouest)
  for (const kw of FEE_3000_SPECIFIC_OVERRIDES) {
    if (norm.includes(normalizeText(kw))) return 3000;
  }

  // 2. Bypass Alasora (4 000 Ar) prioritaire sur Bypass générique (5 000 Ar)
  if (norm.includes("bypassalasora") || norm.includes("alasora")) {
    if (
      norm.includes("alatsinainy") ||
      norm.includes("mahatsinjo") ||
      norm.includes("ambohitanety")
    ) {
      return 5000;
    }
    return 4000;
  }

  // 3. Grille 5 000 Ar
  for (const kw of FEE_5000_KEYWORDS) {
    if (norm.includes(normalizeText(kw))) return 5000;
  }

  // 4. Grille 4 000 Ar
  for (const kw of FEE_4000_KEYWORDS) {
    if (norm.includes(normalizeText(kw))) return 4000;
  }

  // 5. Défaut Intra-Urbain (CUA 1er au 6ème Arrondissement)
  return 3000;
}

export function detectAxisClient(address: string): {
  axis: LogisticAxis;
  isFallback: boolean;
  fee: number;
} {
  const fee = detectFeeClient(address);
  if (!address) return { axis: "AXE_CENTRE_1", isFallback: true, fee };
  const lower = address.toLowerCase();
  const norm = normalizeText(address);

  // 0. Custom registered zones priority (même règle que detectFeeClient)
  const zonePerso = trouverZonePersonnalisee(address);
  if (zonePerso) {
    return { axis: zonePerso.axis, isFallback: false, fee: zonePerso.fee };
  }

  // 1. Gares Routières & destinations provinciales (mapped to the 9 real urban axes)
  for (const [axisKey, keywords] of Object.entries(GARE_KEYWORDS)) {
    if (keywords.some((k) => lower.includes(k) || norm.includes(normalizeText(k)))) {
      return { axis: axisKey as LogisticAxis, isFallback: false, fee };
    }
  }

  // Real Urban Axes in Priority Order
  const realAxes: LogisticAxis[] = [
    "AXE_IVATO",
    "AXE_SABOTSY_NAMEHANA",
    "AXE_AMBOHIMANGAKELY",
    "AXE_ALASORA",
    "AXE_IAVOLOHA",
    "AXE_AMPITATAFIKA",
    "AXE_ITAOSY",
    "AXE_CENTRE_2",
    "AXE_CENTRE_1",
  ];

  for (const axis of realAxes) {
    const keywords = URBAN_KEYWORDS[axis] || [];
    for (const kw of keywords) {
      if (lower.includes(kw) || norm.includes(normalizeText(kw))) {
        return { axis, isFallback: false, fee };
      }
    }
  }

  // 3. Fallback -> Centre 1
  return { axis: "AXE_CENTRE_1", isFallback: true, fee };
}

export const AXIS_METADATA: Record<string, { label: string; badgeColor: string }> = {
  // 9 Real Urban Axes
  AXE_CENTRE_1: {
    label: "Centre Ville 1 (Analakely / Tsaralalana)",
    badgeColor: "bg-amber-100 text-amber-800 border-amber-300",
  },
  AXE_CENTRE_2: {
    label: "Centre Ville 2 (Antanimena / Ankorondrano)",
    badgeColor: "bg-orange-100 text-orange-800 border-orange-300",
  },
  AXE_ITAOSY: {
    label: "Axe Itaosy (67Ha / Itaosy / Bemasoandro)",
    badgeColor: "bg-blue-100 text-blue-800 border-blue-300",
  },
  AXE_AMPITATAFIKA: {
    label: "Axe Ampitatafika (Ampefiloha / Anosibe / Fenoarivo)",
    badgeColor: "bg-sky-100 text-sky-800 border-sky-300",
  },
  AXE_AMBOHIMANGAKELY: {
    label: "Axe Ambohimangakely (Besarety / Nanisana / RN2)",
    badgeColor: "bg-emerald-100 text-emerald-800 border-emerald-300",
  },
  AXE_SABOTSY_NAMEHANA: {
    label: "Axe Sabotsy Namehana (Ankadikely / Ilafy / RN3)",
    badgeColor: "bg-teal-100 text-teal-800 border-teal-300",
  },
  AXE_IVATO: {
    label: "Axe Ivato (Andraharo / Galaxy / RN4 Aéroport)",
    badgeColor: "bg-indigo-100 text-indigo-800 border-indigo-300",
  },
  AXE_IAVOLOHA: {
    label: "Axe Iavoloha (Tanjombato / Andoharanofotsy / RN7)",
    badgeColor: "bg-rose-100 text-rose-800 border-rose-300",
  },
  AXE_ALASORA: {
    label: "Axe Alasora (Ambanidia / Mandroseza / By-pass)",
    badgeColor: "bg-pink-100 text-pink-800 border-pink-300",
  },

  // Provinces & Gares
  AXE_PROVINCE: {
    label: "Provinces & Gares Routières",
    badgeColor: "bg-purple-100 text-purple-800 border-purple-300",
  },
  AXE_PROVINCE_AMBODIVONA: {
    label: "Gare Ambodivona (RN2 Est)",
    badgeColor: "bg-purple-100 text-purple-800 border-purple-300",
  },
  AXE_PROVINCE_ANDOHATAPENAKA: {
    label: "Gare Andohatapenaka Maki (RN4 Ouest)",
    badgeColor: "bg-fuchsia-100 text-fuchsia-800 border-fuchsia-300",
  },

  // Compatibility aliases for legacy data
  AXE_CENTRE: {
    label: "Centre-Ville (Tsiazotafo)",
    badgeColor: "bg-amber-100 text-amber-800 border-amber-300",
  },
  AXE_RN1: {
    label: "RN1 Ouest (Itaosy / Ampitatafika)",
    badgeColor: "bg-blue-100 text-blue-800 border-blue-300",
  },
  AXE_RN2: {
    label: "RN2 Est (Ambohimangakely)",
    badgeColor: "bg-emerald-100 text-emerald-800 border-emerald-300",
  },
  AXE_RN3: {
    label: "RN3 Nord (Sabotsy Namehana)",
    badgeColor: "bg-teal-100 text-teal-800 border-teal-300",
  },
  AXE_RN4: {
    label: "RN4 / Digue (Ivato Aéroport)",
    badgeColor: "bg-indigo-100 text-indigo-800 border-indigo-300",
  },
  AXE_RN7: {
    label: "RN7 Sud (Iavoloha / Tanjombato)",
    badgeColor: "bg-rose-100 text-rose-800 border-rose-300",
  },
  AXE_SUD_EST: {
    label: "Sud-Est (Ankatso / Alasora)",
    badgeColor: "bg-pink-100 text-pink-800 border-pink-300",
  },
};

export interface RegisteredProvinceAxis {
  code: string;
  label: string;
}

export const DYNAMIC_PROVINCE_AXES: RegisteredProvinceAxis[] = [];

export function registerProvinceAxisClient(code: string, label: string) {
  const normCode = code.trim().toUpperCase();
  if (!normCode) return;
  const existing = DYNAMIC_PROVINCE_AXES.find((a) => a.code === normCode);
  if (!existing) {
    DYNAMIC_PROVINCE_AXES.push({ code: normCode, label: label.trim() || normCode });
  }
}

export function getAxisMetadata(axis?: string | null): { label: string; badgeColor: string } {
  if (!axis) return { label: "Non défini", badgeColor: "bg-slate-100 text-slate-700 border-slate-200" };
  const normalized = axis.trim().toUpperCase();
  if (AXIS_METADATA[normalized]) {
    return AXIS_METADATA[normalized];
  }
  const dynamicProv = DYNAMIC_PROVINCE_AXES.find((a) => a.code === normalized);
  if (dynamicProv) {
    return {
      label: dynamicProv.label,
      badgeColor: "bg-purple-100 text-purple-800 border-purple-300",
    };
  }
  if (normalized.includes("PROV")) {
    const rawName = normalized
      .replace("AXE_PROVINCE_", "")
      .replace("AXE_", "")
      .replace(/_/g, " ");
    return {
      label: `Axe Province ${rawName.charAt(0).toUpperCase() + rawName.slice(1).toLowerCase()}`,
      badgeColor: "bg-purple-100 text-purple-800 border-purple-300",
    };
  }
  return {
    label: normalized.replace("AXE_", "Axe ").replace(/_/g, " "),
    badgeColor: "bg-slate-100 text-slate-700 border-slate-200",
  };
}

// -----------------------------------------------------------------------------
// Configuration de détection chargée depuis la base (GET /master/detection-config).
// Les listes ci-dessus sont vides au départ et remplies par appliquerConfigDetection.
// -----------------------------------------------------------------------------
export interface ConfigDetection {
  gare: { axe_code: string | null; mot: string }[];
  urbain: { axe_code: string | null; mot: string }[];
  tarif_5000: string[];
  tarif_4000: string[];
  tarif_3000: string[];
  province: string[];
  gares: { nom: string; axe_code: string | null }[];
}

/** « Gare Routière Andohatapenaka (Maki) » -> ["Andohatapenaka", "Maki", nom complet] */
function nomsGare(nom: string): string[] {
  const sansPrefixe = nom.replace(/^gare\s+(routi[eè]re\s+|fret\s+)?/i, "").trim();
  const base = sansPrefixe.replace(/\(.*?\)/g, " ").replace(/\s+/g, " ").trim();
  const alias = Array.from(sansPrefixe.matchAll(/\(([^)]+)\)/g)).map((m) => m[1].trim());
  return [base, ...alias, nom].filter((n) => n.length > 0);
}

export function appliquerConfigDetection(cfg: ConfigDetection): void {
  // Gares -> axe (utilisé par getAxisForGareClient)
  for (const cle of Object.keys(GARE_ROUTIERE_TO_AXIS)) delete GARE_ROUTIERE_TO_AXIS[cle];
  for (const g of cfg.gares) {
    if (!g.axe_code) continue;
    for (const nom of nomsGare(g.nom)) GARE_ROUTIERE_TO_AXIS[nom] = g.axe_code as LogisticAxis;
  }

  // Mots-clés par axe, dans l'ordre de la base
  for (const cle of Object.keys(GARE_KEYWORDS)) delete GARE_KEYWORDS[cle];
  for (const r of cfg.gare) {
    if (!r.axe_code) continue;
    if (!GARE_KEYWORDS[r.axe_code]) GARE_KEYWORDS[r.axe_code] = [];
    GARE_KEYWORDS[r.axe_code].push(r.mot);
  }
  for (const cle of Object.keys(URBAN_KEYWORDS)) delete URBAN_KEYWORDS[cle];
  for (const r of cfg.urbain) {
    if (!r.axe_code) continue;
    if (!URBAN_KEYWORDS[r.axe_code]) URBAN_KEYWORDS[r.axe_code] = [];
    URBAN_KEYWORDS[r.axe_code].push(r.mot);
  }

  // Listes simples
  PROVINCE_DESTINATION_KEYWORDS.splice(0, PROVINCE_DESTINATION_KEYWORDS.length, ...cfg.province);
  FEE_5000_KEYWORDS.splice(0, FEE_5000_KEYWORDS.length, ...cfg.tarif_5000);
  FEE_4000_KEYWORDS.splice(0, FEE_4000_KEYWORDS.length, ...cfg.tarif_4000);
  FEE_3000_SPECIFIC_OVERRIDES.splice(0, FEE_3000_SPECIFIC_OVERRIDES.length, ...cfg.tarif_3000);
}
