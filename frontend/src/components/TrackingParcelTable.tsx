"use client";

import { ColumnChooser } from "@/components/ColumnChooser";
import React, { useState } from "react";
import { Ban, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, CheckCircle2, Coins, History } from "lucide-react";
import { StatusBadge } from "./StatusBadge";
import { styleLigneStatut } from "@/lib/statusTint";
import { ParcelDetailPanel } from "./ParcelDetailPanel";
import { ChauffeurBadge, chauffeurConcerne } from "./ChauffeurProvince";
import { Paginated } from "./Paginated";

import type { ColisSuivi } from "./ParcelDetailPanel";
export type { ColisSuivi };

interface TrackingParcelTableProps<T extends ColisSuivi> {
  parcels: T[];
  selectedIds: number[];
  onToggle: (id: number) => void;
  onToggleAll: () => void;
  /** Droit de pointer (livrer / encaisser). */
  peutPointer: boolean;
  disabled?: boolean;
  onMarkDelivered: (parcel: T) => void;
  onEncaisser: (parcel: T) => void;
  /** Droit d'annuler une commande (client qui annule, colis remis au quai). */
  peutAnnuler?: boolean;
  onAnnuler?: (parcel: T) => void;
  onHistory: (parcel: T) => void;
}

const FLUX_BADGES: Record<string, { label: string; classes: string }> = {
  COD: { label: "💵 COD", classes: "bg-blue-50 text-blue-700 border-blue-200" },
  SIMPLE: { label: "📄 Port payé", classes: "bg-teal-50 text-teal-700 border-teal-200" },
  PROVINCE: { label: "🚐 Province", classes: "bg-amber-50 text-amber-700 border-amber-200" },
  ENTREPRISE: { label: "🏢 Entreprise", classes: "bg-purple-50 text-purple-700 border-purple-200" },
};

const SANS_MONTANT = ["ANNULE", "ANNULE_RETOUR", "RETOUR_BOUTIQUE", "RETOUR_EXPEDITEUR"];
const DEJA_ENCAISSES = ["ENCAISSE", "LIVRE_ENCAISSE", "CLOTURE_CAISSE"];

const ar = (n?: number | null) => `${(n || 0).toLocaleString("fr-FR")} Ar`;

export function TrackingParcelTable<T extends ColisSuivi>({
  parcels,
  selectedIds,
  onToggle,
  onToggleAll,
  peutPointer,
  disabled,
  onMarkDelivered,
  onEncaisser,
  peutAnnuler,
  onAnnuler,
  onHistory,
}: TrackingParcelTableProps<T>) {
  const [ouverts, setOuverts] = useState<number[]>([]);
  const toutSelectionne = parcels.length > 0 && parcels.every((p) => selectedIds.includes(p.id));
  const toutOuvert = parcels.length > 0 && parcels.every((p) => ouverts.includes(p.id));

  const basculer = (id: number) =>
    setOuverts((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-x-auto" data-cy="tracking-table">
      <ColumnChooser storageKey="trackingparceltable.tsx-1"><Paginated items={parcels}>{(lignes) => (
      <table className="w-full text-xs border-collapse">
        <thead>
          <tr className="bg-slate-800 text-slate-100 text-[11px] uppercase tracking-wider">
            <th className="w-9 px-2 py-2.5 text-center">
              <input
                type="checkbox"
                checked={toutSelectionne}
                onChange={onToggleAll}
                title="Tout sélectionner"
                data-cy="table-select-all"
                className="w-4 h-4 cursor-pointer"
              />
            </th>
            <th className="w-9 px-1 py-2.5 text-center">
              <button
                type="button"
                onClick={() => setOuverts(toutOuvert ? [] : parcels.map((p) => p.id))}
                title={toutOuvert ? "Tout replier" : "Tout déplier"}
                data-cy="table-expand-all"
                className="p-1 rounded hover:bg-white/15 cursor-pointer"
              >
                {toutOuvert ? <ChevronsDownUp className="w-4 h-4" /> : <ChevronsUpDown className="w-4 h-4" />}
              </button>
            </th>
            <th className="px-2 py-2.5 text-left">N° BDR</th>
            <th className="px-2 py-2.5 text-left">Destinataire</th>
            <th className="px-2 py-2.5 text-left hidden lg:table-cell">Expéditeur</th>
            <th className="px-2 py-2.5 text-left">Flux</th>
            <th className="px-2 py-2.5 text-left hidden md:table-cell">Axe</th>
            <th className="px-2 py-2.5 text-left">Statut</th>
            <th className="px-2 py-2.5 text-right">À recouvrer</th>
            <th className="px-2 py-2.5 text-right">Actions</th>
          </tr>
        </thead>
        <tbody>
          {lignes.map((p) => {
            const ouvert = ouverts.includes(p.id);
            const coche = selectedIds.includes(p.id);
            const pointable = peutPointer && !p.en_attente;
            const peutLivrer = pointable && (p.status === "ASSIGNE" || p.status === "EN_COURS");
            const peutEncaisser = pointable && ["ASSIGNE", "EN_COURS", "LIVRE", "SOUS_TRAITE"].includes(p.status);
            return (
              <React.Fragment key={p.id}>
                <tr
                  data-cy={`table-row-${p.id}`}
                  data-status={p.status}
                  onClick={() => basculer(p.id)}
                  style={styleLigneStatut(p.status)}
                  className="border-b border-slate-200 cursor-pointer hover:brightness-95 transition"
                >
                  <td className="px-2 py-2 text-center" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={coche}
                      onChange={() => onToggle(p.id)}
                      data-cy={`table-select-${p.id}`}
                      className="w-4 h-4 cursor-pointer"
                    />
                  </td>
                  <td className="px-1 py-2 text-center text-slate-500">
                    {ouvert ? <ChevronDown className="w-4 h-4 inline" /> : <ChevronRight className="w-4 h-4 inline" />}
                  </td>
                  <td className="px-2 py-2 font-mono font-bold text-slate-900 whitespace-nowrap">
                    BDR-{p.tracking_number}
                    {p.en_attente && (
                      <span className="ml-1.5 px-1.5 py-0.5 text-[10px] font-bold rounded border bg-orange-100 text-orange-800 border-orange-300">
                        ⏸ Attente
                      </span>
                    )}
                  </td>
                  <td className="px-2 py-2">
                    <div className="font-semibold text-slate-900 truncate max-w-[200px]">{p.recipient_name}</div>
                    <div className="text-[11px] text-slate-500 font-mono">{p.recipient_phone}</div>
                  </td>
                  <td className="px-2 py-2 text-slate-700 hidden lg:table-cell truncate max-w-[160px]">
                    {p.sender_name || "—"}
                  </td>
                  <td className="px-2 py-2 whitespace-nowrap">
                    <span
                      data-cy={`table-flux-${p.id}`}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${(FLUX_BADGES[p.flux_type] || { classes: "bg-slate-50 text-slate-600 border-slate-200" }).classes}`}
                    >
                      {(FLUX_BADGES[p.flux_type] || { label: p.flux_type }).label}
                    </span>
                  </td>
                  <td className="px-2 py-2 text-slate-700 hidden md:table-cell">
                    <div className="max-w-[170px] truncate" title={p.axis_label}>{p.axis_label}</div>
                  </td>
                  <td className="px-2 py-2 whitespace-nowrap">
                    <StatusBadge status={p.status} encaissement_lieu={p.encaissement_lieu} size="xs" />
                    {chauffeurConcerne(p) && (
                      <div className="mt-1"><ChauffeurBadge parcel={p} /></div>
                    )}
                  </td>
                  <td className="px-2 py-2 text-right font-mono font-bold tabular-nums text-slate-900 whitespace-nowrap">
                    {SANS_MONTANT.includes(p.status) ? <span className="text-slate-400">—</span> : ar(p.total_to_collect)}
                  </td>
                  <td className="px-2 py-2 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                    <div className="inline-flex items-center gap-1.5">
                      {peutLivrer && (
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => onMarkDelivered(p)}
                          data-cy={`table-deliver-${p.id}`}
                          title="Marquer comme livré (l'encaissement se fait ensuite)"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Livré
                        </button>
                      )}
                      {peutEncaisser && (
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => onEncaisser(p)}
                          data-cy={`table-encaisser-${p.id}`}
                          title={p.status === "LIVRE" || p.status === "SOUS_TRAITE" ? "Encaisser" : "Livrer et encaisser"}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer"
                        >
                          <Coins className="w-3.5 h-3.5" /> Encaisser
                        </button>
                      )}
                      {peutAnnuler && onAnnuler && ["EN_DEPOT", "ASSIGNE", "EN_COURS", "REPORTE", "SOUS_TRAITE"].includes(p.status) && (
                        <button
                          type="button"
                          disabled={disabled || p.en_attente}
                          onClick={() => onAnnuler(p)}
                          data-cy={`table-annuler-${p.id}`}
                          title="Commande annulée par le client : le colis est remis au quai, rien n'est compté"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-zinc-300 bg-white hover:bg-zinc-100 disabled:opacity-50 text-zinc-700 text-[11px] font-bold cursor-pointer"
                        >
                          <Ban className="w-3.5 h-3.5" /> Annulée
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onHistory(p)}
                        data-cy={`table-history-${p.id}`}
                        title="Historique"
                        className="p-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 cursor-pointer"
                      >
                        <History className="w-3.5 h-3.5 text-slate-600" />
                      </button>
                    </div>
                  </td>
                </tr>

                {ouvert && (
                  <tr data-cy={`table-detail-${p.id}`} style={styleLigneStatut(p.status)} className="border-b border-slate-300">
                    <td colSpan={10} className="p-0">
                      <ParcelDetailPanel parcel={p} />
                    </td>
                  </tr>
                )}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
      )}</Paginated></ColumnChooser>
    </div>
  );
}
