"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Columns3 } from "lucide-react";

interface ColumnChooserProps {
  /** Clé de mémorisation (par poste) : un tableau = une clé. */
  storageKey: string;
  children: React.ReactNode;
}

interface Colonne {
  index: number;
  nom: string;
}

/**
 * Ajoute un bouton « Colonnes » au tableau qu'il entoure : l'utilisateur coche les colonnes à garder et
 * décoche celles qui le gênent, pour ne plus faire défiler vers la droite. Le choix est mémorisé par poste.
 *
 * Le composant lit les en-têtes du `<table>` contenu et masque cellule par cellule (en tenant compte des
 * `colSpan`, des lignes de détail et des pieds de tableau) : aucune modification du tableau lui-même.
 * Les colonnes sans titre (cases à cocher, flèches de pliage) ne sont jamais masquables.
 */
export function ColumnChooser({ storageKey, children }: ColumnChooserProps) {
  const racine = useRef<HTMLDivElement>(null);
  const bouton = useRef<HTMLButtonElement>(null);
  const [colonnes, setColonnes] = useState<Colonne[]>([]);
  const [masquees, setMasquees] = useState<string[]>([]);
  const [ouvert, setOuvert] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const cle = `tms_colonnes_${storageKey}`;
  const masqueesRef = useRef<string[]>([]);
  masqueesRef.current = masquees;

  useEffect(() => {
    try {
      const enregistre = JSON.parse(localStorage.getItem(cle) || "[]");
      if (Array.isArray(enregistre)) setMasquees(enregistre.filter((x) => typeof x === "string"));
    } catch {
      /* choix illisible : tout reste affiché */
    }
  }, [cle]);

  const appliquer = useCallback(() => {
    const table = racine.current?.querySelector("table");
    if (!table) {
      setColonnes((prev) => (prev.length ? [] : prev));
      return;
    }
    const lignesEntete = table.tHead?.rows;
    const entete = lignesEntete && lignesEntete.length ? lignesEntete[lignesEntete.length - 1] : null;
    if (!entete) return;

    // Colonnes logiques (un `th` à colSpan 2 en compte deux)
    const liste: Colonne[] = [];
    let col = 0;
    for (const th of Array.from(entete.cells)) {
      const span = Number(th.dataset.spanOrig ?? th.colSpan) || 1;
      const nom = (th.textContent || "").replace(/\s+/g, " ").trim();
      if (span === 1 && nom) liste.push({ index: col, nom });
      col += span;
    }
    setColonnes((prev) =>
      prev.length === liste.length && prev.every((c, i) => c.index === liste[i].index && c.nom === liste[i].nom)
        ? prev
        : liste,
    );

    const cachees = new Set(liste.filter((c) => masqueesRef.current.includes(c.nom)).map((c) => c.index));
    for (const ligne of Array.from(table.rows)) {
      let position = 0;
      for (const cellule of Array.from(ligne.cells)) {
        if (cellule.dataset.spanOrig === undefined) cellule.dataset.spanOrig = String(cellule.colSpan);
        const span = Number(cellule.dataset.spanOrig) || 1;
        let visibles = 0;
        for (let i = position; i < position + span; i++) if (!cachees.has(i)) visibles++;
        if (visibles === 0) {
          cellule.style.display = "none";
        } else {
          cellule.style.display = "";
          if (span > 1) cellule.colSpan = visibles;
        }
        position += span;
      }
    }
  }, []);

  // Réapplique à chaque changement du tableau (pagination, dépliage, nouvelles données)
  useEffect(() => {
    appliquer();
    const racineEl = racine.current;
    if (!racineEl) return;
    const observateur = new MutationObserver(() => appliquer());
    observateur.observe(racineEl, { childList: true, subtree: true });
    return () => observateur.disconnect();
  }, [appliquer, masquees]);

  const basculer = (nom: string) => {
    const suite = masquees.includes(nom) ? masquees.filter((x) => x !== nom) : [...masquees, nom];
    setMasquees(suite);
    try {
      localStorage.setItem(cle, JSON.stringify(suite));
    } catch {
      /* stockage plein ou interdit : le choix reste valable pour cette page */
    }
  };

  const toutAfficher = () => {
    setMasquees([]);
    try {
      localStorage.removeItem(cle);
    } catch {
      /* idem */
    }
  };

  const ouvrir = () => {
    const r = bouton.current?.getBoundingClientRect();
    if (r) setPosition({ top: r.bottom + 4, left: Math.max(8, Math.min(r.left, window.innerWidth - 268)) });
    setOuvert((o) => !o);
  };

  const nbMasquees = colonnes.filter((c) => masquees.includes(c.nom)).length;

  return (
    <div ref={racine}>
      {colonnes.length > 0 && (
        <div className="sticky left-0 z-20 w-fit px-2 py-1.5">
          <button
            ref={bouton}
            type="button"
            onClick={ouvrir}
            data-cy={`colonnes-${storageKey}`}
            title="Choisir les colonnes affichées"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-lg border transition cursor-pointer ${
              nbMasquees > 0
                ? "bg-amber-50 text-amber-800 border-amber-300"
                : "bg-white text-slate-600 border-slate-300 hover:bg-slate-50"
            }`}
          >
            <Columns3 className="w-3.5 h-3.5" />
            Colonnes{nbMasquees > 0 ? ` (${nbMasquees} masquée${nbMasquees > 1 ? "s" : ""})` : ""}
          </button>
        </div>
      )}

      {ouvert && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOuvert(false)} />
          <div
            data-cy={`colonnes-menu-${storageKey}`}
            style={{ top: position.top, left: position.left }}
            className="fixed z-50 w-64 max-h-80 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-xl"
          >
            <div className="flex items-center justify-between px-1 pb-1.5 mb-1 border-b border-slate-100">
              <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Colonnes affichées</span>
              <button
                type="button"
                onClick={toutAfficher}
                className="text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer"
              >
                Tout afficher
              </button>
            </div>
            {colonnes.map((c) => (
              <label key={c.index} className="flex items-center gap-2 px-1.5 py-1 rounded-md hover:bg-slate-50 cursor-pointer text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={!masquees.includes(c.nom)}
                  onChange={() => basculer(c.nom)}
                  className="w-3.5 h-3.5 cursor-pointer"
                />
                <span className="truncate">{c.nom}</span>
              </label>
            ))}
          </div>
        </>
      )}

      {children}
    </div>
  );
}
