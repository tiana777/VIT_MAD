"use client";

import React, { useState } from "react";
import { createPortal } from "react-dom";
import { StickyNote } from "lucide-react";
import { updateParcelPointageNote } from "@/lib/api";

export interface MemoParcel {
  id: number;
  tracking_number: string;
  recipient_name: string;
  note_pointage?: string | null;
  en_attente?: boolean;
}

// Bouton « Mémo » affiché sur chaque colis (ouvre la fenêtre de modification)
export function MemoButton({ parcel, onClick }: { parcel: MemoParcel; onClick: () => void }) {
  return (
    <button
      type="button"
      data-cy={`btn-memo-${parcel.id}`}
      title="Mémo pointage / mise en attente"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className="relative inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-600 hover:bg-red-700 text-white text-[10px] font-bold whitespace-nowrap"
    >
      <StickyNote className="w-3 h-3" />
      Mémo
      {parcel.note_pointage && (
        <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-white ring-2 ring-red-600" />
      )}
      {parcel.en_attente && <span>⏸</span>}
    </button>
  );
}

// Texte du mémo et de l'attente, affiché sous le destinataire
export function MemoText({ parcel }: { parcel: MemoParcel }) {
  if (!parcel.note_pointage && !parcel.en_attente) return null;
  return (
    <div
      className="mt-1 max-w-[200px] text-[10px] font-semibold text-red-700 break-words"
      title={parcel.note_pointage || ""}
    >
      {parcel.en_attente && <span className="inline-block mr-1 px-1 rounded bg-orange-100 text-orange-800 border border-orange-300">⏸ En attente</span>}
      {parcel.note_pointage && <span>📝 {parcel.note_pointage}</span>}
    </div>
  );
}

// Fenêtre de modification du mémo et de la mise en attente
export function PointageMemoModal({
  parcel,
  onClose,
  onSaved,
}: {
  parcel: MemoParcel;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const [note, setNote] = useState(parcel.note_pointage || "");
  const [attente, setAttente] = useState(!!parcel.en_attente);
  const [saving, setSaving] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  const enregistrer = async () => {
    setSaving(true);
    setErreur(null);
    try {
      await updateParcelPointageNote(parcel.id, { note_pointage: note, en_attente: attente });
      await onSaved();
      onClose();
    } catch (e: any) {
      setErreur(e?.message || "Erreur lors de l'enregistrement du mémo.");
    } finally {
      setSaving(false);
    }
  };

  const contenu = (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
      data-cy="modal-memo-pointage"
      onClick={onClose}
    >
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
        <div>
          <h3 className="font-black text-slate-900">Mémo pointage</h3>
          <p className="text-xs text-slate-500">
            Colis BDR-{parcel.tracking_number} • {parcel.recipient_name}
          </p>
        </div>
        <label className="block text-xs font-bold text-slate-700">
          Pour mémoire
          <textarea
            data-cy="input-memo-pointage"
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </label>
        <label className="flex items-center gap-2 text-sm font-bold text-slate-700">
          <input
            type="checkbox"
            data-cy="check-memo-attente"
            checked={attente}
            onChange={(e) => setAttente(e.target.checked)}
          />
          Mis en attente (bloque livraison, refus et report)
        </label>
        {erreur && <p className="text-xs text-rose-700 font-semibold">{erreur}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-3 py-2 text-sm rounded-lg border border-slate-300">
            Annuler
          </button>
          <button
            type="button"
            data-cy="btn-memo-save"
            disabled={saving}
            onClick={enregistrer}
            className="px-3 py-2 text-sm rounded-lg bg-slate-900 text-white disabled:opacity-50"
          >
            {saving ? "Enregistrement…" : "Enregistrer"}
          </button>
        </div>
      </div>
    </div>
  );
  if (typeof document === "undefined") return contenu;
  return createPortal(contenu, document.body);
}
