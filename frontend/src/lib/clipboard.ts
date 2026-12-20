/**
 * Copie un texte dans le presse-papiers.
 *
 * `navigator.clipboard` n'existe que sur une page sécurisée (HTTPS ou localhost). Les postes qui ouvrent
 * l'application en `http://<IP du serveur>:3000` ne l'ont pas : on bascule alors sur la méthode historique
 * (zone de texte masquée + `document.execCommand("copy")`), qui fonctionne en HTTP.
 * Retourne true si la copie a réussi.
 */
export async function copierTexte(texte: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(texte);
      return true;
    } catch {
      // refus de permission : on tente la méthode de secours
    }
  }
  if (typeof document === "undefined") return false;
  const zone = document.createElement("textarea");
  zone.value = texte;
  zone.setAttribute("readonly", "");
  zone.style.position = "fixed";
  zone.style.top = "0";
  zone.style.left = "0";
  zone.style.opacity = "0";
  document.body.appendChild(zone);
  const focusAvant = document.activeElement as HTMLElement | null;
  try {
    zone.focus();
    zone.select();
    zone.setSelectionRange(0, texte.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    document.body.removeChild(zone);
    focusAvant?.focus?.();
  }
}
