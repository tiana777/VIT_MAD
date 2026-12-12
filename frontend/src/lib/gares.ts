/**
 * Gares routières : construites à partir du référentiel (table zones, type = "gare").
 * Aucune liste de gares n'est codée en dur : une gare ajoutée dans le référentiel
 * apparaît automatiquement dans les filtres et les choix d'axe du dispatch.
 */

export type ZoneGare = {
  id: number;
  nom: string;
  type: string;
  axe_code?: string | null;
  destinations?: string | null;
  tarif_livraison?: number;
  /** Villes desservies par la gare (lignes_destinations), ex. "Tamatave (Toamasina)" */
  villes?: string[];
};

export type GareFilter = {
  /** Nom court, ex. "Ambodivona" (clé de filtrage, utilisée aussi par la page province) */
  id: string;
  label: string;
  short: string;
  /** Mots recherchés dans l'adresse / le libellé d'axe / le nom du partenaire */
  keywords: string[];
  axeCode: string | null;
};

const PREFIXE_GARE = /^gare\s+(routi[eè]re\s+|fret\s+)?/i;

/** "Gare Routière Andohatapenaka (Maki)" -> "Andohatapenaka" */
export function nomCourtGare(nom: string): string {
  return nom.replace(PREFIXE_GARE, "").replace(/\(.*?\)/g, " ").replace(/\s+/g, " ").trim();
}

/** Mots-clés : nom court + alias entre parenthèses ("Maki"). Trois caractères minimum. */
export function motsClesGare(nom: string): string[] {
  const court = nomCourtGare(nom).toLowerCase();
  const alias = Array.from(nom.matchAll(/\(([^)]+)\)/g)).map((m) => m[1].trim().toLowerCase());
  return Array.from(new Set([court, ...alias].filter((k) => k.length >= 3)));
}

export function gares(zones: ZoneGare[]): ZoneGare[] {
  return zones.filter((z) => z.type === "gare");
}

/**
 * Mots-clés d'une coopérative : son nom sans le nom de la gare
 * ("Cotisse Transport Ambodivona" -> "cotisse transport") et son premier mot s'il est distinctif.
 */
export function motsClesCooperative(nom: string, gareCourt: string): string[] {
  const sansAlias = nom.replace(/\(.*?\)/g, " ").toLowerCase();
  const propre = sansAlias.replace(gareCourt.toLowerCase(), " ").replace(/\s+/g, " ").trim();
  const premier = propre.split(" ")[0] ?? "";
  return Array.from(new Set([propre, premier.length >= 6 ? premier : ""].filter((k) => k.length >= 3)));
}

/**
 * Filtres de la barre « Gares d'Antananarivo » : « Toutes les Gares » + une entrée par gare.
 * Les coopératives rattachées au même axe que la gare (ex. Cotisse, Trans Texpress -> Ambodivona)
 * s'ajoutent aux mots-clés, pour retrouver les colis qui citent la coopérative.
 */
export function gareFiltersFromZones(zones: ZoneGare[]): GareFilter[] {
  const cooperatives = zones.filter((z) => z.type === "cooperative");
  return [
    { id: "ALL", label: "Toutes les Gares", short: "Toutes Gares", keywords: [], axeCode: null },
    ...gares(zones).map((z) => {
      const court = nomCourtGare(z.nom);
      const coopsDuMemeAxe = cooperatives
        .filter((c) => z.axe_code && c.axe_code === z.axe_code)
        .flatMap((c) => motsClesCooperative(c.nom, court));
      return {
        id: court,
        label: `Gare ${court}`,
        short: court,
        // Les villes desservies (ex. Toamasina, Moramanga) retrouvent les colis de province rattachés à la gare
        keywords: Array.from(
          new Set([
            ...motsClesGare(z.nom),
            ...coopsDuMemeAxe,
            ...(z.villes ?? []).flatMap((v) => motsClesGare(v)),
          ])
        ),
        axeCode: z.axe_code ?? null,
      };
    }),
  ];
}

/** Options « gare -> axe urbain » pour le sélecteur d'axe. */
export function gareAxisOptions(zones: ZoneGare[]): { value: string; label: string }[] {
  return gares(zones)
    .filter((z) => z.axe_code)
    .map((z) => ({
      value: z.axe_code as string,
      label: `🏢 Gare ${nomCourtGare(z.nom)} ➔ ${z.axe_code}`,
    }));
}
