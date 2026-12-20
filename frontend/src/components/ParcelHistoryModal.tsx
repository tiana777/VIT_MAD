"use client";

import React, { useState, useEffect } from "react";
import {
  X,
  History,
  Clock,
  StickyNote,
  User,
  ShieldCheck,
  ArrowRight,
  Package,
  MapPin,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Edit,
  Truck,
  CreditCard,
  Send,
} from "lucide-react";
import { Parcel, ParcelHistoryItem } from "../types";
import { fetchParcelHistory } from "../lib/api";
import { StatusBadge } from "./StatusBadge";

interface ParcelHistoryModalProps {
  parcel: Parcel | null;
  isOpen: boolean;
  onClose: () => void;
}

interface Modification {
  champ: string;
  avant: string;
  apres: string;
}

/**
 * Découpe le détail d'un événement en lignes « Champ : avant ➔ après » (les fragments sont séparés par « • »
 * ou un retour à la ligne). Ce qui ne suit pas ce format reste affiché tel quel.
 */
function analyserModifications(brut?: string | null): { modifications: Modification[]; texte: string } {
  const modifications: Modification[] = [];
  const autres: string[] = [];
  for (const fragment of (brut || "").split(/\s*•\s*|\n+/).map((f) => f.trim()).filter(Boolean)) {
    const fleche = fragment.search(/➔|→/);
    if (fleche < 0) {
      autres.push(fragment);
      continue;
    }
    const gauche = fragment.slice(0, fleche).trim();
    const apres = fragment.slice(fleche + 1).trim();
    const coupure = gauche.lastIndexOf(" : ");
    if (coupure < 0) {
      autres.push(fragment);
      continue;
    }
    modifications.push({
      champ: gauche.slice(0, coupure).trim(),
      avant: gauche.slice(coupure + 3).trim(),
      apres,
    });
  }
  const texte = autres.join(" • ");
  return { modifications, texte: texte === "Action effectuée sur le flux" ? "" : texte };
}

export function ParcelHistoryModal({ parcel, isOpen, onClose }: ParcelHistoryModalProps) {
  const [historyItems, setHistoryItems] = useState<ParcelHistoryItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && parcel?.id) {
      loadHistory();
    } else {
      setHistoryItems([]);
      setError(null);
    }
  }, [isOpen, parcel?.id]);

  const loadHistory = async () => {
    if (!parcel?.id) return;
    setIsLoading(true);
    setError(null);
    try {
      const data = await fetchParcelHistory(parcel.id);
      setHistoryItems(data);
    } catch (err: any) {
      console.error("Erreur chargement historique:", err);
      setError(err.message || "Impossible de charger l'historique du colis.");
    } finally {
      setIsLoading(false);
    }
  };

  if (!isOpen || !parcel) return null;

  const getActionBadge = (action: string) => {
    switch (action) {
      case "RECEPTION_QUAI":
        return {
          bg: "bg-blue-100 text-blue-800 border-blue-200",
          icon: <Package className="w-3.5 h-3.5 text-blue-600" />,
          label: "Réception Quai Inbound",
        };
      case "MODIFICATION_AXE":
        return {
          bg: "bg-purple-100 text-purple-800 border-purple-200",
          icon: <MapPin className="w-3.5 h-3.5 text-purple-600" />,
          label: "Changement d'Axe",
        };
      case "MODIFICATION_INFOS":
        return {
          bg: "bg-amber-100 text-amber-800 border-amber-200",
          icon: <Edit className="w-3.5 h-3.5 text-amber-600" />,
          label: "Mise à jour Coordonnées",
        };
      case "MODIFICATION_ADMIN":
        return {
          bg: "bg-rose-100 text-rose-800 border-rose-200",
          icon: <Edit className="w-3.5 h-3.5 text-rose-600" />,
          label: "Modification administrateur",
        };
      case "MODIFICATION_ADRESSE_TARIF":
        return {
          bg: "bg-indigo-100 text-indigo-800 border-indigo-200",
          icon: <MapPin className="w-3.5 h-3.5 text-indigo-600" />,
          label: "Modification lieu / tarif",
        };
      case "NOTE_POINTAGE":
        return {
          bg: "bg-yellow-100 text-yellow-800 border-yellow-200",
          icon: <StickyNote className="w-3.5 h-3.5 text-yellow-700" />,
          label: "Mémo pointage",
        };
      case "MISE_EN_ATTENTE":
        return {
          bg: "bg-orange-100 text-orange-800 border-orange-300",
          icon: <Clock className="w-3.5 h-3.5 text-orange-600" />,
          label: "Mise en attente",
        };
      case "REPRISE_POINTAGE":
        return {
          bg: "bg-green-100 text-green-800 border-green-300",
          icon: <CheckCircle2 className="w-3.5 h-3.5 text-green-600" />,
          label: "Reprise (attente levée)",
        };
      case "AFFECTATION_LIVREUR":
        return {
          bg: "bg-teal-100 text-teal-800 border-teal-200",
          icon: <Truck className="w-3.5 h-3.5 text-teal-600" />,
          label: "Affectation Livreur",
        };
      case "REGLEMENT_PREPAYE":
        return {
          bg: "bg-emerald-100 text-emerald-800 border-emerald-200",
          icon: <CreditCard className="w-3.5 h-3.5 text-emerald-600" />,
          label: "Paiement Anticipé",
        };
      case "CHANGEMENT_STATUT":
      default:
        return {
          bg: "bg-slate-100 text-slate-800 border-slate-200",
          icon: <History className="w-3.5 h-3.5 text-slate-600" />,
          label: "Changement de Statut",
        };
    }
  };

  const getRoleBadge = (role?: string | null) => {
    switch (role) {
      case "SUPER_ADMIN":
        return { bg: "bg-rose-50 text-rose-700 border-rose-200", label: "Super Admin" };
      case "SUPERVISEUR":
        return { bg: "bg-indigo-50 text-indigo-700 border-indigo-200", label: "Superviseur" };
      case "RECEPTIONNISTE":
        return { bg: "bg-sky-50 text-sky-700 border-sky-200", label: "Agent Quai" };
      case "LIVREUR":
        return { bg: "bg-emerald-50 text-emerald-700 border-emerald-200", label: "Livreur" };
      default:
        return { bg: "bg-slate-50 text-slate-600 border-slate-200", label: role || "Agent" };
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-500/20 border border-blue-400/30 flex items-center justify-center text-blue-400">
              <History className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-base text-white tracking-wide">
                  BDR-{parcel.tracking_number}
                </h3>
                <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-white/10 text-white border border-white/20">
                  {parcel.flux_type}
                </span>
                <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-blue-500/30 text-blue-200 border border-blue-400/30">
                  {parcel.status_label || parcel.status}
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                Destinataire : <strong className="text-white">{parcel.recipient_name}</strong> • {parcel.axis_label}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={loadHistory}
              disabled={isLoading}
              title="Rafraîchir l'historique"
              className="p-2 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white transition disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? "animate-spin" : ""}`} />
            </button>
            <button
              onClick={onClose}
              className="p-2 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Creator & Latest Modifier Overview Banner */}
        <div className="px-6 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <User className="w-4 h-4 text-blue-600 shrink-0" />
            <span className="text-slate-600">
              Créé / Réceptionné par :{" "}
              <strong className="text-slate-900 font-semibold">
                {parcel.receptionniste_nom || "Agent Quai (REC)"}
              </strong>
            </span>
          </div>
          {parcel.dernier_agent_nom && (
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-indigo-600 shrink-0" />
              <span className="text-slate-600">
                Dernière intervention :{" "}
                <strong className="text-slate-900 font-semibold">
                  {parcel.dernier_agent_nom}
                </strong>
                {parcel.derniere_action_at && (
                  <span className="text-slate-400 font-normal"> ({parcel.derniere_action_at})</span>
                )}
              </span>
            </div>
          )}
        </div>

        {/* Content / Timeline */}
        <div className="p-6 overflow-y-auto space-y-4 flex-1">
          {isLoading && (
            <div className="flex flex-col items-center justify-center py-12 text-slate-400">
              <RefreshCw className="w-8 h-8 animate-spin text-blue-500 mb-2" />
              <p className="text-sm font-medium">Chargement de la traçabilité en direct...</p>
            </div>
          )}

          {error && (
            <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-3 text-rose-700 text-sm">
              <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Erreur de chargement</p>
                <p className="text-xs text-rose-600 mt-0.5">{error}</p>
                <button
                  onClick={loadHistory}
                  className="mt-2 text-xs font-bold underline hover:text-rose-900"
                >
                  Réessayer
                </button>
              </div>
            </div>
          )}

          {!isLoading && !error && historyItems.length === 0 && (
            <div className="text-center py-12 text-slate-400">
              <Package className="w-12 h-12 mx-auto text-slate-300 mb-2" />
              <p className="text-sm font-semibold text-slate-600">Aucun historique d&apos;action enregistré.</p>
              <p className="text-xs text-slate-400 mt-1">
                Le colis a été créé le {parcel.reception_date} par {parcel.receptionniste_nom || "l'Agent Quai"}.
              </p>
            </div>
          )}

          {!isLoading && !error && historyItems.length > 0 && (
            <ol className="relative ml-3 border-l-2 border-slate-200 space-y-5" data-cy="parcel-history-timeline">
              {historyItems.map((item, idx) => {
                const actionBadge = getActionBadge(item.action);
                const roleBadge = getRoleBadge(item.agent_role);
                const agent = item.agent_nom || "Agent Quai";
                const [jour, heure] = (item.horodatage || "").split(" ");
                const { modifications, texte } = analyserModifications(item.details || item.motif);
                const changeDeStatut = Boolean(item.statut_nouveau) && item.statut_precedent !== item.statut_nouveau;

                return (
                  <li key={item.id || idx} className="relative pl-7" data-cy={`history-event-${item.id || idx}`}>
                    <span className="absolute -left-[13px] top-3 flex h-6 w-6 items-center justify-center rounded-full bg-white border-2 border-slate-300 ring-4 ring-white">
                      {actionBadge.icon}
                    </span>
                    <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden hover:border-blue-300 transition">
                      {/* Quoi et quand */}
                      <div className="flex items-center justify-between gap-2 px-4 py-2.5 bg-slate-50 border-b border-slate-100">
                        <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-bold border ${actionBadge.bg}`}>
                          {actionBadge.icon}
                          {actionBadge.label}
                        </span>
                        <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                          {jour} <span className="text-slate-400">·</span> {heure}
                        </span>
                      </div>

                      {/* Modification : avant ➔ après */}
                      {(changeDeStatut || modifications.length > 0 || texte) && (
                        <div className="px-4 py-3 space-y-2">
                          {changeDeStatut && (
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400 w-24 shrink-0">Statut</span>
                              {item.statut_precedent ? (
                                <StatusBadge status={item.statut_precedent} size="xs" className="opacity-70" />
                              ) : (
                                <span className="text-[11px] text-slate-400 italic">Création</span>
                              )}
                              <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                              <StatusBadge status={item.statut_nouveau as string} size="xs" />
                            </div>
                          )}
                          {modifications.map((m, i) => (
                            <div key={i} className="flex flex-wrap items-center gap-2">
                              <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400 w-24 shrink-0">{m.champ}</span>
                              <span className="px-2 py-0.5 rounded-md text-xs bg-rose-50 text-rose-700 border border-rose-100 line-through decoration-rose-300 break-words max-w-full">
                                {m.avant || "—"}
                              </span>
                              <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                              <span className="px-2 py-0.5 rounded-md text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 break-words max-w-full">
                                {m.apres || "—"}
                              </span>
                            </div>
                          ))}
                          {texte && (
                            <p className="text-xs text-slate-600 leading-relaxed border-l-2 border-slate-200 pl-3">{texte}</p>
                          )}
                        </div>
                      )}

                      {/* Qui */}
                      <div className="flex items-center justify-between gap-2 px-4 py-2 border-t border-slate-100 bg-slate-50/60">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-800 text-[10px] font-bold text-white">
                            {agent.trim().split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase()}
                          </span>
                          <span className="text-[10px] uppercase tracking-wide text-slate-400 shrink-0">Par</span>
                          <span className="text-xs font-bold text-slate-900 truncate" title={agent}>{agent}</span>
                        </div>
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border shrink-0 ${roleBadge.bg}`}>
                          {roleBadge.label}
                        </span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
          <p className="text-xs text-slate-500">
            Traçabilité intégrale garantie • {historyItems.length} événement(s) enregistré(s)
          </p>
          <button
            onClick={onClose}
            className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-lg transition"
          >
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
}
