"use client";

import React from "react";
import { Phone } from "lucide-react";
import { ParcelStatusStepper } from "./ParcelStatusStepper";

/**
 * Champs du colis réellement lus par le tableau et l'encaissement groupé. Le Suivi manipule son propre type
 * `Parcel` (légèrement différent de celui de `@/types`) : on décrit donc ici le strict nécessaire.
 */
export interface ColisSuivi {
  id: number;
  tracking_number: string;
  status: string;
  flux_type: string;
  recipient_name: string;
  recipient_phone: string;
  recipient_phone_formatted?: string | null;
  sender_name?: string | null;
  axis_label: string;
  reception_date?: string;
  delivery_address?: string | null;
  designation?: string | null;
  en_attente?: boolean;
  encaissement_lieu?: string | null;
  payment_method?: string | null;
  total_to_collect: number;
  merchandise_amount: number;
  delivery_fee: number;
  frais_prepayes_vendeur?: boolean;
  frais_chez_vendeur?: boolean;
  tour_id?: number | null;
  courier_id?: number | null;
  dernier_agent_nom?: string | null;
  derniere_action?: string | null;
  observation?: string | null;
  note_pointage?: string | null;
  incident_reason?: string | null;
}

const DEJA_ENCAISSES = ["ENCAISSE", "LIVRE_ENCAISSE", "CLOTURE_CAISSE"];
const ar = (n?: number | null) => `${(n || 0).toLocaleString("fr-FR")} Ar`;

/** Contenu d'une ligne dépliée : bande de statut + destinataire, expédition, montants, observations. */
export function ParcelDetailPanel({ parcel: p }: { parcel: ColisSuivi }) {
  return (
    <>
        <ParcelStatusStepper
          status={p.status as never}
          fluxType={p.flux_type as never}
          aTournee={Boolean(p.tour_id || p.courier_id)}
          className="border-b border-slate-200/70 bg-white/50"
        />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-4 text-xs">
          <div className="rounded-lg border border-slate-200 bg-white/80 p-3 space-y-1">
            <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Destinataire</p>
            <p className="font-semibold text-slate-900">{p.recipient_name}</p>
            <a href={`tel:${p.recipient_phone}`} className="inline-flex items-center gap-1 font-mono text-slate-700 hover:underline">
              <Phone className="w-3 h-3" /> {p.recipient_phone_formatted || p.recipient_phone}
            </a>
            <p className="text-slate-600">{p.delivery_address || "Adresse non renseignée"}</p>
            {p.designation && <p className="text-slate-500">Désignation : {p.designation}</p>}
          </div>

          <div className="rounded-lg border border-slate-200 bg-white/80 p-3 space-y-1">
            <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Expédition</p>
            <p>Expéditeur : <strong className="text-slate-900">{p.sender_name || "—"}</strong></p>
            <p>Axe : <strong className="text-slate-900">{p.axis_label}</strong></p>
            <p>Flux : <strong className="text-slate-900">{p.flux_type}</strong></p>
            <p className="text-slate-500">Reçu le {p.reception_date}</p>
            {p.dernier_agent_nom && (
              <p className="text-slate-500">
                Dernière action : {p.derniere_action || "—"} — <strong>{p.dernier_agent_nom}</strong>
              </p>
            )}
          </div>

          <div className="rounded-lg border border-slate-200 bg-white/80 p-3 space-y-1">
            <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
              {DEJA_ENCAISSES.includes(p.status) ? "Montant encaissé" : "Montant à recouvrer"}
            </p>
            <p className="text-base font-black font-mono text-slate-900">{ar(p.total_to_collect)}</p>
            <p className="text-slate-600">
              Marchandise {ar(p.merchandise_amount)} · Port {ar(p.delivery_fee)}
              {p.frais_prepayes_vendeur && (p.frais_chez_vendeur ? " (gardés par la boutique)" : " (prépayés à TMS)")}
            </p>
            {p.payment_method && DEJA_ENCAISSES.includes(p.status) && (
              <p className="text-slate-600">Règlement : <strong>{p.payment_method}</strong>{p.encaissement_lieu ? ` · ${p.encaissement_lieu}` : ""}</p>
            )}
          </div>

          {(p.observation || p.note_pointage || p.incident_reason) && (
            <div className="md:col-span-3 rounded-lg border border-amber-200 bg-amber-50/80 p-3 space-y-0.5 text-amber-900">
              {p.observation && <p>Observation : {p.observation}</p>}
              {p.note_pointage && <p>Mémo pointage : {p.note_pointage}</p>}
              {p.incident_reason && <p>Motif : {p.incident_reason}</p>}
            </div>
          )}
        </div>
    </>
  );
}
