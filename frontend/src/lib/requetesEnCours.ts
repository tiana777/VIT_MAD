/**
 * Compte les requêtes réseau en cours (toutes les fetch de l'application), pour savoir quand
 * une page a fini de recharger ses données après un changement de date de travail.
 * L'interception de window.fetch est installée une seule fois et ne modifie pas les requêtes.
 */
let enCours = 0;
let installe = false;
const abonnes = new Set<(n: number) => void>();

function notifier() {
  abonnes.forEach((f) => f(enCours));
}

export function installerSuiviRequetes(): void {
  if (installe || typeof window === "undefined") return;
  installe = true;
  const fetchOrigine = window.fetch.bind(window);
  window.fetch = async (...args: Parameters<typeof fetch>) => {
    enCours += 1;
    notifier();
    try {
      return await fetchOrigine(...args);
    } finally {
      enCours = Math.max(0, enCours - 1);
      notifier();
    }
  };
}

export function requetesEnCours(): number {
  return enCours;
}

export function suivreRequetes(f: (n: number) => void): () => void {
  abonnes.add(f);
  return () => {
    abonnes.delete(f);
  };
}
