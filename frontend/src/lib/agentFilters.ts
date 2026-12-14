/**
 * Boutons « Filtrer par Agent Quai » des écrans de dispatch et de pointage.
 *
 * Tout le personnel qui réceptionne (agents, superviseurs, administrateurs) est toujours proposé,
 * même sans colis, et visible par tous les profils, agents compris. On y ajoute toute autre personne
 * ayant réellement réceptionné un colis affiché : sinon ses colis seraient comptés dans
 * « Tous les Agents » sans pouvoir être filtrés.
 */
export interface AgentFilter {
  id: string;
  label: string;
  short: string;
  icon: string;
}

/** Rôles listés dans le filtre (paramètre `role` de GET /auth/users). */
export const ROLES_FILTRE_AGENTS = "RECEPTIONNISTE,SUPERVISEUR,SUPER_ADMIN";

/** 🛡️ pour l'encadrement (admin, superviseur), 👤 pour les agents. */
export function iconeAgent(role?: string | null): string {
  return role === "SUPER_ADMIN" || role === "SUPERVISEUR" ? "🛡️" : "👤";
}

export function construireFiltresAgents(
  receptionnistes: { nom_complet: string; username: string; role?: string | null }[],
  colis: { receptionniste_nom?: string | null }[]
): AgentFilter[] {
  const filtres: AgentFilter[] = [
    { id: "ALL", label: "Tous les Agents Référents (Vue Direction)", short: "Tous les Agents", icon: "👥" },
    ...receptionnistes.map((u) => ({
      id: u.nom_complet,
      label: `${u.nom_complet} (${u.username})`,
      short: u.nom_complet,
      icon: iconeAgent(u.role),
    })),
  ];
  const connus = new Set(filtres.map((f) => f.id));
  for (const p of colis) {
    const nom = p.receptionniste_nom?.trim();
    if (nom && !connus.has(nom)) {
      connus.add(nom);
      filtres.push({ id: nom, label: nom, short: nom, icon: "👤" });
    }
  }
  return filtres;
}
