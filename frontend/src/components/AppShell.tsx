"use client";

import React, { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Sidebar } from "./Sidebar";
import { HeaderUserRole } from "./HeaderUserRole";
import { useDateTravail } from "../context/DateTravailContext";
import { permissionDePage, usePermissions } from "../context/PermissionsContext";
import { getTodayDateString } from "../lib/date";

export function isUserAuthenticated(): boolean {
  if (typeof window === "undefined") return false;
  let token = localStorage.getItem("tms_token");
  if (!token) return false;
  try {
    const parts = token.split(".");
    if (parts.length === 3) {
      let payloadB64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
      const rem = payloadB64.length % 4;
      if (rem) payloadB64 += "=".repeat(4 - rem);
      const payload = JSON.parse(atob(payloadB64));
      if (payload.exp && payload.exp < Date.now() / 1000) {
        localStorage.removeItem("tms_token");
        return false;
      }
    }
  } catch {
    localStorage.removeItem("tms_token");
    return false;
  }
  return true;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { dateTravail, setDateTravail, chargementDate } = useDateTravail();
  const { peut, charge: permissionsChargees } = usePermissions();
  const permissionPage = permissionDePage(pathname);
  const pageInterdite = permissionsChargees && !!permissionPage && !peut(permissionPage);
  const isLoginPage = pathname === "/login";
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [checkingAuth, setCheckingAuth] = useState<boolean>(true);

  // Molette sur un champ numérique sélectionné : Chrome modifie la valeur (ex. COD 50 000 -> 50 044)
  // sans que l'agent s'en aperçoive. On désélectionne le champ : la page défile, le montant reste intact.
  useEffect(() => {
    const protegerMontants = (e: WheelEvent) => {
      const cible = e.target;
      if (cible instanceof HTMLInputElement && cible.type === "number" && cible === document.activeElement) {
        cible.blur();
      }
    };
    document.addEventListener("wheel", protegerMontants, { capture: true, passive: true });
    return () => document.removeEventListener("wheel", protegerMontants, { capture: true });
  }, []);

  useEffect(() => {
    const checkAuth = () => {
      const authed = isUserAuthenticated();
      setIsAuthenticated(authed);
      setCheckingAuth(false);

      if (!authed && pathname !== "/login") {
        router.replace("/login");
      }
    };

    checkAuth();
    window.addEventListener("tms_role_change", checkAuth);
    return () => window.removeEventListener("tms_role_change", checkAuth);
  }, [pathname, router]);

  // Si on est sur la page de connexion, on affiche directement la page login sans layout
  if (isLoginPage) {
    return <main className="min-h-screen">{children}</main>;
  }

  // Pendant la vérification d'authentification ou si non connecté, redirection
  if (checkingAuth || !isAuthenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-[3px] border-blue-600 border-t-transparent rounded-full animate-spin" />
          <p className="text-xs text-slate-500 font-medium">Chargement...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 antialiased">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0 overflow-y-auto">
        <header className="bg-white border-b border-slate-200 px-6 sm:px-8 py-2.5 flex items-center justify-between shadow-xs sticky top-0 z-20">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span className="text-xs font-semibold text-slate-700">Hub Central</span>
            <span className="text-xs text-slate-300">•</span>
            <span className="text-xs text-slate-500">Antananarivo</span>
          </div>
          {/* Date de travail commune : filtre les colis de toutes les pages et date la réception */}
          <label
            className={`flex items-center gap-2 px-2.5 py-1 rounded-lg border text-xs font-semibold ${
              dateTravail === getTodayDateString()
                ? "bg-slate-50 border-slate-200 text-slate-700"
                : "bg-amber-50 border-amber-300 text-amber-800"
            }`}
            title="Date de travail : seuls les colis de cette date sont affichés sur toutes les pages"
          >
            <span>📅 Date de travail</span>
            <input
              type="date"
              value={dateTravail}
              onChange={(e) => setDateTravail(e.target.value)}
              className="bg-transparent font-bold text-slate-900 focus:outline-none cursor-pointer"
              data-cy="date-travail-globale"
            />
            {chargementDate && (
              <span
                className="w-3.5 h-3.5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin"
                aria-label="Chargement"
              />
            )}
            {dateTravail !== getTodayDateString() && (
              <button
                type="button"
                onClick={() => setDateTravail(getTodayDateString())}
                className="px-1.5 py-0.5 rounded bg-amber-600 hover:bg-amber-700 text-white text-[10px]"
              >
                Aujourd&apos;hui
              </button>
            )}
          </label>
          <HeaderUserRole />
        </header>
        <main className="relative flex-1 p-4 sm:p-6 lg:p-8 min-w-0 max-w-full overflow-x-hidden">
          {chargementDate && (
            <div
              className="absolute inset-0 z-30 flex items-start justify-center pt-24 bg-white/60 backdrop-blur-[1px]"
              data-cy="chargement-date"
            >
              <div className="flex items-center gap-3 px-4 py-2.5 rounded-xl bg-white border border-slate-200 shadow-md">
                <div className="w-5 h-5 border-[3px] border-blue-600 border-t-transparent rounded-full animate-spin" />
                <span className="text-sm font-semibold text-slate-700">
                  Chargement du {dateTravail.split("-").reverse().join("/")}…
                </span>
              </div>
            </div>
          )}
          {pageInterdite ? (
            <div className="max-w-lg mx-auto mt-16 bg-white border border-rose-200 rounded-2xl p-6 text-center shadow-sm" data-cy="page-interdite">
              <p className="text-3xl mb-2">🔒</p>
              <h2 className="text-base font-black text-slate-900">Accès non autorisé</h2>
              <p className="text-xs text-slate-600 mt-2">
                Votre rôle n&apos;a pas la permission d&apos;ouvrir cette page. Demandez-la à un administrateur
                (Référentiel → Rôles &amp; permissions).
              </p>
            </div>
          ) : (
            children
          )}
        </main>
      </div>
    </div>
  );
}
