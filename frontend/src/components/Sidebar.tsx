"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCompany } from "@/context/CompanyContext";
import { PERMISSION_PAGE, usePermissions } from "@/context/PermissionsContext";
import {
  PackagePlus,
  FileSpreadsheet,
  Truck,
  CheckCircle2,
  LayoutDashboard,
  Wallet,
  AlertTriangle,
  Award,
  Settings,
  Users,
  MapPin,
  Bike,
  Sparkles,
  ChevronsLeft,
  ChevronsRight,
  DatabaseBackup,
} from "lucide-react";

// Barre réduite (icônes seules) : choix gardé au rechargement
const CLE_REDUITE = "tms_sidebar_reduite";

const navigation = [
  { name: "Tableau de Bord", href: "/", icon: LayoutDashboard },
  { name: "Réception Quai & Inbound", href: "/inbound", icon: PackagePlus },
  { name: "Importation Fichiers", href: "/import", icon: FileSpreadsheet },
  { name: "Dispatching Urbain", href: "/dispatch", icon: Truck },
  { name: "Expéditions Province", href: "/dispatch/province", icon: MapPin },
  { name: "Flotte & Livreurs", href: "/couriers", icon: Bike },
  { name: "Pointage Terrain", href: "/tracking", icon: CheckCircle2 },
  { name: "Caisse & Rapprochements", href: "/cash", icon: Wallet },
  { name: "Gestion Expéditeurs", href: "/crm", icon: Users },
  { name: "Référentiel Logistique", href: "/referentiel", icon: Settings },
  { name: "Performance Flotte", href: "/scorecards", icon: Award },
  { name: "Litiges & Recouvrement", href: "/disputes", icon: AlertTriangle },
  { name: "Clé API & Consommation IA", href: "/ai-settings", icon: Sparkles },
];

export const Sidebar: React.FC = () => {
  const pathname = usePathname();
  // Chaque entrée du menu n'apparaît qu'avec sa permission de page (gestionnaire de rôles)
  const { peut } = usePermissions();
  const { company } = useCompany();
  const [reduite, setReduite] = useState<boolean>(false);
  const [isSysadmin, setIsSysadmin] = useState<boolean>(false);
  useEffect(() => {
    setReduite(localStorage.getItem(CLE_REDUITE) === "1");
    setIsSysadmin(localStorage.getItem("tms_user_role") === "SYSADMIN");
  }, []);
  const basculer = () => {
    setReduite((r) => {
      localStorage.setItem(CLE_REDUITE, r ? "0" : "1");
      return !r;
    });
  };

  return (
    <aside className={`${reduite ? "w-16" : "w-64"} transition-[width] duration-200 flex-shrink-0 bg-white text-slate-800 flex flex-col h-screen sticky top-0 border-r border-slate-200/90 shadow-xs z-20`}>
      <div className={`border-b border-slate-100 flex items-center ${reduite ? "flex-col gap-2 p-2" : "justify-between p-4"}`}>
        <div className={`min-w-0 flex items-center gap-2 ${reduite ? "justify-center" : "pr-1"}`}>
          {company.logo_url ? (
            <img
              src={company.logo_url}
              alt={company.app_name || "Logo"}
              className="h-8 w-auto max-w-[48px] object-contain rounded flex-shrink-0"
            />
          ) : (
            <span className="text-blue-600 flex-shrink-0 text-base">⚡</span>
          )}
          <div className={`min-w-0 ${reduite ? "hidden" : ""}`}>
            <h1 className="text-sm font-black tracking-tight text-slate-900 truncate">
              {company.app_name || "TMS EXPRESS"}
            </h1>
            <p className="text-[10px] text-slate-400 font-medium truncate">
              {company.address || "Hub Central Antananarivo"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          {!reduite && (
            <span className="px-1.5 py-0.5 text-[10px] bg-blue-50 text-blue-700 font-bold rounded border border-blue-200">
              {company.currency}
            </span>
          )}
          <button
            type="button"
            onClick={basculer}
            title={reduite ? "Agrandir le menu" : "Réduire le menu (icônes seules)"}
            aria-label={reduite ? "Agrandir le menu" : "Réduire le menu"}
            className="p-1 rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
            data-cy="sidebar-toggle"
          >
            {reduite ? <ChevronsRight className="w-4 h-4" /> : <ChevronsLeft className="w-4 h-4" />}
          </button>
        </div>
      </div>

      <nav className="flex-1 px-2.5 py-3 space-y-0.5 overflow-y-auto">
        <p className={`${reduite ? "hidden" : ""} px-2.5 text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-1.5`}>
          Modules d&apos;Exploitation
        </p>
        {navigation.filter((item) => peut(PERMISSION_PAGE[item.href] ?? "")).map((item) => {
          const isActive = pathname === item.href;
          const Icon = item.icon;
          return (
            <Link
              key={item.name}
              href={item.href}
              title={reduite ? item.name : undefined}
              aria-label={item.name}
              className={`flex items-center ${reduite ? "justify-center px-0 py-2.5" : "gap-2.5 px-2.5 py-2"} rounded-lg text-xs font-medium transition-colors ${
                isActive
                  ? "bg-blue-600 text-white shadow-xs font-semibold"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              <Icon className={`${reduite ? "w-4 h-4" : "w-3.5 h-3.5"} flex-shrink-0 ${isActive ? "text-white" : "text-slate-400"}`} />
              {!reduite && <span>{item.name}</span>}
            </Link>
          );
        })}
        {isSysadmin && (
          <Link
            href="/sysadmin/sauvegardes"
            title={reduite ? "Sauvegardes" : undefined}
            aria-label="Sauvegardes"
            className={`flex items-center ${reduite ? "justify-center px-0 py-2.5" : "gap-2.5 px-2.5 py-2"} rounded-lg text-xs font-medium transition-colors ${
              pathname === "/sysadmin/sauvegardes"
                ? "bg-blue-600 text-white shadow-xs font-semibold"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <DatabaseBackup className={`${reduite ? "w-4 h-4" : "w-3.5 h-3.5"} flex-shrink-0 ${pathname === "/sysadmin/sauvegardes" ? "text-white" : "text-slate-400"}`} />
            {!reduite && <span>Sauvegardes</span>}
          </Link>
        )}
      </nav>

      <div className={`${reduite ? "hidden" : ""} p-3 border-t border-slate-100 bg-slate-50/60`}>
        <div className="flex items-center gap-2 text-[11px] text-slate-500 font-medium">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
          <span>Fuseau : GMT+3 (Indian/Antananarivo)</span>
        </div>
        <p className="text-[10px] text-slate-400 mt-0.5">Devise : Ariary Malgache (MGA)</p>
      </div>
    </aside>
  );
};
