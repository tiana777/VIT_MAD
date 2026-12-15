"use client";

/**
 * Permissions de l'utilisateur connecté (gestionnaire de rôles).
 *
 * - Reçues à la connexion (/auth/login) puis rafraîchies depuis /auth/me à chaque chargement
 *   et à chaque changement de session (événement « tms_role_change ») : un droit modifié dans
 *   le gestionnaire s'applique sans reconnexion.
 * - peut("colis.supprimer") : afficher ou non un bouton, une page, une action.
 * - Le serveur vérifie toujours la même permission : masquer un bouton n'est qu'un confort,
 *   la sécurité est côté serveur.
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { fetchCurrentUser } from "@/lib/api";

const CLE = "tms_permissions";

interface PermissionsContextValue {
  permissions: string[];
  charge: boolean;
  peut: (code: string | string[]) => boolean;
  rafraichir: () => Promise<void>;
}

const PermissionsContext = createContext<PermissionsContextValue>({
  permissions: [],
  charge: false,
  peut: () => false,
  rafraichir: async () => {},
});

function lireStockage(): string[] | null {
  if (typeof window === "undefined") return null;
  try {
    const v = JSON.parse(localStorage.getItem(CLE) || "null");
    return Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

export function enregistrerPermissions(permissions: string[] | undefined | null) {
  if (typeof window === "undefined") return;
  if (permissions) localStorage.setItem(CLE, JSON.stringify(permissions));
  else localStorage.removeItem(CLE);
}

export function PermissionsProvider({ children }: { children: React.ReactNode }) {
  const [permissions, setPermissions] = useState<string[]>([]);
  const [charge, setCharge] = useState(false);

  const rafraichir = useCallback(async () => {
    if (typeof window === "undefined" || !localStorage.getItem("tms_token")) {
      setPermissions([]);
      setCharge(true);
      return;
    }
    const memo = lireStockage();
    if (memo) {
      setPermissions(memo);
      setCharge(true);
    }
    const me = await fetchCurrentUser();
    if (me && Array.isArray(me.permissions)) {
      enregistrerPermissions(me.permissions);
      setPermissions(me.permissions);
    }
    setCharge(true);
  }, []);

  useEffect(() => {
    rafraichir();
    const surChangement = () => {
      rafraichir();
    };
    window.addEventListener("tms_role_change", surChangement);
    window.addEventListener("focus", surChangement);
    return () => {
      window.removeEventListener("tms_role_change", surChangement);
      window.removeEventListener("focus", surChangement);
    };
  }, [rafraichir]);

  const valeur = useMemo<PermissionsContextValue>(() => {
    const ensemble = new Set(permissions);
    return {
      permissions,
      charge,
      peut: (code) => (Array.isArray(code) ? code.some((c) => ensemble.has(c)) : ensemble.has(code)),
      rafraichir,
    };
  }, [permissions, charge, rafraichir]);

  return <PermissionsContext.Provider value={valeur}>{children}</PermissionsContext.Provider>;
}

export function usePermissions() {
  return useContext(PermissionsContext);
}

/** Affiche son contenu seulement si l'utilisateur a la permission (ou l'une des permissions). */
export function Autorise({ si, children }: { si: string | string[]; children: React.ReactNode }) {
  const { peut } = usePermissions();
  return peut(si) ? <>{children}</> : null;
}

/** Permission d'accès de chaque page du menu. */
export const PERMISSION_PAGE: Record<string, string> = {
  "/": "page.tableau_de_bord",
  "/inbound": "page.reception",
  "/import": "page.import",
  "/dispatch": "page.dispatch",
  "/dispatch/province": "page.province",
  "/couriers": "page.livreurs",
  "/tracking": "page.pointage",
  "/cash": "page.caisse",
  "/crm": "page.expediteurs",
  "/referentiel": "page.referentiel",
  "/scorecards": "page.performance",
  "/disputes": "page.litiges",
  "/ai-settings": "page.ia",
};

export function permissionDePage(chemin: string): string | undefined {
  if (PERMISSION_PAGE[chemin]) return PERMISSION_PAGE[chemin];
  const prefixe = Object.keys(PERMISSION_PAGE)
    .filter((p) => p !== "/" && chemin.startsWith(p + "/"))
    .sort((a, b) => b.length - a.length)[0];
  return prefixe ? PERMISSION_PAGE[prefixe] : undefined;
}
