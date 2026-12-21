"use client";

/**
 * Sauvegardes de la base — réservé au compte sysadmin.
 * Créer, télécharger, supprimer. La restauration n'est pas proposée ici (opération manuelle).
 */

import { ColumnChooser } from "@/components/ColumnChooser";
import React, { useCallback, useEffect, useState } from "react";
import { DatabaseBackup, Download, Loader2, RefreshCw, Trash2 } from "lucide-react";
import {
  creerSauvegarde,
  fetchSauvegardes,
  supprimerSauvegarde,
  telechargerSauvegarde,
  type SauvegardeItem,
} from "@/lib/api";

export default function SauvegardesSysadminPage() {
  const [sauvegardes, setSauvegardes] = useState<SauvegardeItem[]>([]);
  const [chargement, setChargement] = useState(true);
  const [action, setAction] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: "ok" | "erreur"; texte: string } | null>(null);
  const [autorise, setAutorise] = useState<boolean | null>(null);

  const charger = useCallback(async () => {
    setChargement(true);
    try {
      setSauvegardes(await fetchSauvegardes());
      setAutorise(true);
    } catch (e) {
      setAutorise(false);
      setMessage({ type: "erreur", texte: (e as Error).message });
    } finally {
      setChargement(false);
    }
  }, []);

  useEffect(() => {
    charger();
  }, [charger]);

  const creer = async () => {
    setAction("creer");
    setMessage(null);
    try {
      const s = await creerSauvegarde();
      setMessage({ type: "ok", texte: `Sauvegarde créée : ${s.nom} (${s.taille_ko} Ko, vérifiée).` });
      await charger();
    } catch (e) {
      setMessage({ type: "erreur", texte: (e as Error).message });
    } finally {
      setAction(null);
    }
  };

  const telecharger = async (nom: string) => {
    setAction(`dl-${nom}`);
    try {
      await telechargerSauvegarde(nom);
    } catch (e) {
      setMessage({ type: "erreur", texte: (e as Error).message });
    } finally {
      setAction(null);
    }
  };

  const supprimer = async (nom: string) => {
    if (!window.confirm(`Supprimer définitivement la sauvegarde ${nom} ?\nCette action est irréversible.`)) return;
    setAction(`del-${nom}`);
    try {
      await supprimerSauvegarde(nom);
      setMessage({ type: "ok", texte: `Sauvegarde ${nom} supprimée.` });
      await charger();
    } catch (e) {
      setMessage({ type: "erreur", texte: (e as Error).message });
    } finally {
      setAction(null);
    }
  };

  if (autorise === false) {
    return (
      <div className="max-w-lg mx-auto mt-16 bg-white border border-rose-200 rounded-2xl p-6 text-center">
        <p className="text-3xl mb-2">🔒</p>
        <h2 className="text-base font-black text-slate-900">Accès réservé</h2>
        <p className="text-xs text-slate-600 mt-2">Cette page est réservée à l&apos;administrateur système.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4" data-cy="page-sauvegardes">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <DatabaseBackup className="w-4 h-4 text-emerald-600" /> Sauvegardes de la base
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Créer, télécharger ou supprimer une sauvegarde. La restauration reste une opération manuelle
            (TMS.bat, pour éviter un écrasement accidentel de la production).
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={charger}
            className="px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 rounded-lg border border-slate-200 flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Actualiser
          </button>
          <button
            type="button"
            onClick={creer}
            disabled={action !== null}
            data-cy="btn-creer-sauvegarde"
            className="px-3 py-1.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-lg flex items-center gap-1.5"
          >
            {action === "creer" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <DatabaseBackup className="w-3.5 h-3.5" />}
            Créer une sauvegarde
          </button>
        </div>
      </div>

      {message && (
        <div
          data-cy="sauvegardes-message"
          className={`text-xs font-semibold px-3 py-2 rounded-lg border ${
            message.type === "ok" ? "bg-emerald-50 text-emerald-800 border-emerald-200" : "bg-rose-50 text-rose-800 border-rose-200"
          }`}
        >
          {message.texte}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {chargement && sauvegardes.length === 0 ? (
          <div className="p-6 text-xs text-slate-500 flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" /> Chargement…
          </div>
        ) : sauvegardes.length === 0 ? (
          <p className="p-6 text-xs text-slate-500">Aucune sauvegarde pour le moment.</p>
        ) : (
          <ColumnChooser storageKey="sysadmin-sauvegardes-1"><table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="text-left px-4 py-2 font-bold">Fichier</th>
                <th className="text-left px-4 py-2 font-bold">Créée le</th>
                <th className="text-right px-4 py-2 font-bold">Taille</th>
                <th className="text-right px-4 py-2 font-bold">Actions</th>
              </tr>
            </thead>
            <tbody>
              {sauvegardes.map((s) => (
                <tr key={s.nom} className="border-t border-slate-100" data-cy="ligne-sauvegarde">
                  <td className="px-4 py-2 font-mono text-slate-800 break-all">{s.nom}</td>
                  <td className="px-4 py-2 text-slate-600 whitespace-nowrap">{s.cree_le}</td>
                  <td className="px-4 py-2 text-right text-slate-600 whitespace-nowrap">{s.taille_ko} Ko</td>
                  <td className="px-4 py-2 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => telecharger(s.nom)}
                      disabled={action !== null}
                      className="px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-50 rounded border border-blue-200 mr-1.5 inline-flex items-center gap-1"
                    >
                      <Download className="w-3 h-3" /> Télécharger
                    </button>
                    <button
                      type="button"
                      onClick={() => supprimer(s.nom)}
                      disabled={action !== null}
                      className="px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 rounded border border-rose-200 inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3 h-3" /> Supprimer
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table></ColumnChooser>
        )}
      </div>
    </div>
  );
}
