"use client";

import React, { useState } from "react";
import { Coins, X } from "lucide-react";
import type { ColisSuivi } from "./TrackingParcelTable";
import { updateParcelStatus, UpdateParcelStatusPayload } from "@/lib/api";
import { calculateParcelCollectionSplit } from "@/lib/cashSettlement";

interface BulkEncaissementModalProps {
  /** Colis sélectionnés qui peuvent être encaissés (statut et lieu déjà filtrés par l'écran). */
  parcels: ColisSuivi[];
  /** Colis sélectionnés laissés de côté (encaissement réparti avec l'expéditeur : à faire un par un). */
  exclus: number;
  onClose: () => void;
  onDone: (resultat: { ok: number[]; echecs: string[] }) => void;
}

const MODES_VIRTUELS = [
  { id: "MVOLA", label: "📱 Telma MVola" },
  { id: "AIRTEL", label: "📱 Airtel Money" },
  { id: "ORANGE_MONEY", label: "📱 Orange Money" },
  { id: "VIREMENT", label: "🏦 Virement / Bancaire" },
];

const ar = (n: number) => `${n.toLocaleString("fr-FR")} Ar`;

export function BulkEncaissementModal({ parcels, exclus, onClose, onDone }: BulkEncaissementModalProps) {
  const [lieu, setLieu] = useState<"LIVREUR" | "SIEGE">("LIVREUR");
  const [mode, setMode] = useState("");
  const [reference, setReference] = useState("");
  const [enCours, setEnCours] = useState(false);
  const [avancement, setAvancement] = useState(0);
  const [erreur, setErreur] = useState<string | null>(null);

  const total = parcels.reduce((s, p) => s + (p.total_to_collect || 0), 0);
  const aLivrerEtEncaisser = parcels.filter((p) => p.status === "ASSIGNE" || p.status === "EN_COURS").length;

  const valider = async () => {
    setErreur(null);
    if (lieu === "SIEGE") {
      if (!MODES_VIRTUELS.some((m) => m.id === mode)) {
        setErreur("Choisissez le mode de règlement (MVola, Airtel Money, Orange Money ou Virement).");
        return;
      }
      if (!reference.trim()) {
        setErreur("Saisissez la référence du paiement / de la transaction.");
        return;
      }
    }

    setEnCours(true);
    setAvancement(0);
    const ok: number[] = [];
    const echecs: string[] = [];
    for (const p of parcels) {
      try {
        const split = calculateParcelCollectionSplit({ ...p, encaissement_lieu: lieu } as unknown as Parameters<typeof calculateParcelCollectionSplit>[0]);
        const payload: UpdateParcelStatusPayload = {
          status: p.status === "LIVRE" || p.status === "SOUS_TRAITE" ? "ENCAISSE" : "LIVRE_ENCAISSE",
          encaissement_lieu: lieu,
          payment_method: lieu === "LIVREUR" ? "ESPECES" : mode,
          partner_reference: lieu === "LIVREUR" ? undefined : reference.trim(),
          montant_encaisse_livreur: split.courierMerchandise + split.courierFee,
          montant_encaisse_vendeur: split.vendorMerchandise + split.vendorFee,
        };
        await updateParcelStatus(p.id, payload);
        ok.push(p.id);
      } catch (e: any) {
        echecs.push(`BDR-${p.tracking_number} (${e?.message || "erreur"})`);
      }
      setAvancement((n) => n + 1);
    }
    setEnCours(false);
    onDone({ ok, echecs });
  };

  return (
    <div
      data-cy="modal-bulk-encaissement"
      className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4"
    >
      <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl border border-slate-200 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-emerald-100 text-emerald-700 rounded-xl">
              <Coins className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-black text-lg text-slate-800">Encaissement groupé</h3>
              <p className="text-xs text-slate-500">{parcels.length} colis · montant intégral (pas de vente partielle)</p>
            </div>
          </div>
          <button type="button" onClick={onClose} disabled={enCours} className="p-1.5 rounded-lg hover:bg-slate-100 disabled:opacity-40">
            <X className="w-5 h-5 text-slate-500" />
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Total à encaisser</p>
          <p className="text-3xl font-black text-emerald-600" data-cy="bulk-total">{ar(total)}</p>
          {aLivrerEtEncaisser > 0 && (
            <p className="text-[11px] text-slate-500 mt-1">
              {aLivrerEtEncaisser} colis {aLivrerEtEncaisser > 1 ? "seront aussi marqués livrés" : "sera aussi marqué livré"} ({parcels.length - aLivrerEtEncaisser} déjà {parcels.length - aLivrerEtEncaisser > 1 ? "livrés ou sous-traités" : "livré ou sous-traité"}).
            </p>
          )}
        </div>

        <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100 text-xs">
          {parcels.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-2 px-3 py-1.5">
              <span className="font-mono font-bold text-slate-800">BDR-{p.tracking_number}</span>
              <span className="truncate text-slate-600 flex-1">{p.recipient_name}</span>
              <span className="font-mono font-bold tabular-nums">{ar(p.total_to_collect || 0)}</span>
            </div>
          ))}
        </div>

        {exclus > 0 && (
          <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            {exclus} colis sélectionné(s) non inclus : encaissement réparti avec l&apos;expéditeur, à traiter un par un.
          </p>
        )}

        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-700">Qui encaisse les fonds ?</p>
          <div className="grid grid-cols-2 gap-2">
            {[
              { id: "LIVREUR" as const, label: "🛵 Par le livreur (espèces)" },
              { id: "SIEGE" as const, label: "🏢 Au quai (virtuel)" },
            ].map((o) => (
              <button
                key={o.id}
                type="button"
                data-cy={`bulk-lieu-${o.id.toLowerCase()}`}
                disabled={enCours}
                onClick={() => setLieu(o.id)}
                className={`p-2.5 text-xs font-bold rounded-lg border text-left transition ${
                  lieu === o.id
                    ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
                    : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>

        {lieu === "SIEGE" && (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              {MODES_VIRTUELS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  data-cy={`bulk-mode-${m.id.toLowerCase()}`}
                  disabled={enCours}
                  onClick={() => setMode(m.id)}
                  className={`p-2.5 text-xs font-bold rounded-lg border text-left transition ${
                    mode === m.id
                      ? "bg-indigo-50 border-indigo-500 text-indigo-800 ring-2 ring-indigo-500/20"
                      : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <input
              type="text"
              data-cy="bulk-reference"
              disabled={enCours}
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="Référence de la transaction (appliquée aux colis du lot)"
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        )}

        {erreur && <p className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{erreur}</p>}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={enCours}
            className="px-4 py-2 text-sm rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50"
          >
            Annuler
          </button>
          <button
            type="button"
            data-cy="bulk-confirmer"
            onClick={valider}
            disabled={enCours || parcels.length === 0}
            className="px-4 py-2 text-sm rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold disabled:opacity-50"
          >
            {enCours ? `Encaissement… ${avancement}/${parcels.length}` : `Encaisser ${parcels.length} colis · ${ar(total)}`}
          </button>
        </div>
      </div>
    </div>
  );
}
