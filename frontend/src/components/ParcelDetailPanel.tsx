"use client";

import React, { useState } from "react";
import { Phone } from "lucide-react";
import { ParcelStatusStepper } from "./ParcelStatusStepper";
import { confirmReturnAmount, handBackToSender } from "@/lib/api";
import { ChauffeurSection } from "./ChauffeurProvince";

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
  /** Vente partielle : COD prévu avant la vente, montant (Ar) de marchandise non prise à rendre, retour confirmé. */
  montant_marchandise_initial?: number | null;
  montant_a_retourner?: number;
  retour_marchandise_confirme?: boolean;
  marchandise_rendue_at?: string | null;
  marchandise_rendue_par?: string | null;
  /** Colis province : coordonnées du chauffeur (contact, plaque, photo) et trace de leur envoi à l'expéditeur. */
  driver_contact?: string | null;
  vehicle_plate?: string | null;
  photo_chauffeur_prise?: boolean;
  chauffeur_envoye_at?: string | null;
  chauffeur_envoye_par?: string | null;
}

const DEJA_ENCAISSES = ["ENCAISSE", "LIVRE_ENCAISSE", "CLOTURE_CAISSE"];
const ar = (n?: number | null) => `${(n || 0).toLocaleString("fr-FR")} Ar`;

/** Contenu d'une ligne dépliée : bande de statut + destinataire, expédition, montants, observations. */
export function ParcelDetailPanel({ parcel: p, onUpdated }: { parcel: ColisSuivi; onUpdated?: () => void }) {
  const [retourConfirme, setRetourConfirme] = useState(Boolean(p.retour_marchandise_confirme));
  const [rendu, setRendu] = useState(Boolean(p.marchandise_rendue_at));
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const aRetourner = Number(p.montant_a_retourner || 0);

  const confirmerRetour = async () => {
    setEnCours(true);
    setErreur(null);
    try {
      await confirmReturnAmount(p.id);
      setRetourConfirme(true);
      onUpdated?.();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Confirmation impossible.");
    } finally {
      setEnCours(false);
    }
  };

  const rendreExpediteur = async () => {
    if (!confirm(`Confirmer la remise à l'expéditeur de la marchandise non prise (${ar(aRetourner)}) ?`)) return;
    setEnCours(true);
    setErreur(null);
    try {
      await handBackToSender(p.id);
      setRendu(true);
      onUpdated?.();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Remise impossible.");
    } finally {
      setEnCours(false);
    }
  };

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

          {["SOUS_TRAITE", "LIVRE", "ENCAISSE", "LIVRE_ENCAISSE", "CLOTURE_CAISSE"].includes(p.status) && (
            <ChauffeurSection parcel={p} onUpdated={onUpdated} />
          )}

          {aRetourner > 0 && (
            <div
              className={`md:col-span-3 rounded-lg border p-3 flex flex-wrap items-center justify-between gap-2 ${
                rendu ? "border-emerald-200 bg-emerald-50/80 text-emerald-900" : "border-orange-300 bg-orange-50/80 text-orange-900"
              }`}
              data-cy="retour-marchandise"
            >
              <p>
                Vente partielle : <strong>{ar(p.merchandise_amount)}</strong> vendus sur{" "}
                <strong>{ar(p.montant_marchandise_initial ?? p.merchandise_amount + aRetourner)}</strong> prévus —{" "}
                <strong>{ar(aRetourner)}</strong> de marchandise non prise à retourner à l&apos;expéditeur
                {rendu
                  ? ` (rendu à l'expéditeur ✔${p.marchandise_rendue_at ? ` le ${p.marchandise_rendue_at}` : ""}${p.marchandise_rendue_par ? ` par ${p.marchandise_rendue_par}` : ""})`
                  : retourConfirme
                    ? " (au bureau, pas encore rendu)"
                    : " (retour en attente)"}
              </p>
              {!retourConfirme && (
                <button
                  type="button"
                  onClick={confirmerRetour}
                  disabled={enCours}
                  className="px-3 py-1.5 rounded-lg bg-orange-600 text-white text-xs font-bold hover:bg-orange-700 disabled:opacity-50"
                >
                  {enCours ? "Confirmation…" : "Confirmer le retour"}
                </button>
              )}
              {retourConfirme && !rendu && (
                <button
                  type="button"
                  onClick={rendreExpediteur}
                  disabled={enCours}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-50"
                >
                  {enCours ? "Enregistrement…" : "Rendu à l'expéditeur"}
                </button>
              )}
              {erreur && <p className="w-full text-red-700 font-semibold">{erreur}</p>}
            </div>
          )}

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
