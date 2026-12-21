"use client";

import React, { useState } from "react";

interface PaginatedProps<T> {
  items: T[];
  /** Nombre de lignes par page (10 par défaut). */
  pageSize?: number;
  libelle?: string;
  /** Reçoit les lignes de la page courante ; entoure en général un `<table>`. */
  children: (lignes: T[]) => React.ReactNode;
}

/**
 * Affiche une liste par pages de 10 lignes avec une barre de navigation en dessous.
 * L'état de page est interne : on peut donc l'utiliser dans une boucle ou un tableau imbriqué.
 * Les totaux se calculent toujours sur `items` en entier, jamais sur la page affichée.
 */
export function Paginated<T>({ items, pageSize = 10, libelle = "colis", children }: PaginatedProps<T>) {
  const [page, setPage] = useState(1);
  const total = Math.max(1, Math.ceil(items.length / pageSize));
  const courante = Math.min(page, total);
  const debut = (courante - 1) * pageSize;
  const lignes = items.slice(debut, debut + pageSize);

  return (
    <>
      {children(lignes)}
      {items.length > pageSize && (
        <div
          data-cy="pagination-bar"
          className="p-3 border-t border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs"
        >
          <span className="text-slate-500 font-medium">
            Affichage de <strong className="text-slate-900 font-mono">{debut + 1}</strong> à{" "}
            <strong className="text-slate-900 font-mono">{Math.min(debut + pageSize, items.length)}</strong> sur{" "}
            <strong className="text-slate-900 font-mono">{items.length}</strong> {libelle}
            <span className="ml-2 text-[10px] px-2 py-0.5 bg-blue-50 text-blue-700 border border-blue-200 rounded-md font-semibold">
              {pageSize} lignes max / page
            </span>
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPage(1)}
              disabled={courante === 1}
              data-cy="page-premiere"
              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed font-medium"
            >
              « Début
            </button>
            <button
              type="button"
              onClick={() => setPage(Math.max(1, courante - 1))}
              disabled={courante === 1}
              data-cy="page-precedente"
              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed font-medium"
            >
              ‹ Précédent
            </button>
            <span className="px-2 font-semibold text-slate-700 tabular-nums">
              Page {courante} / {total}
            </span>
            <button
              type="button"
              onClick={() => setPage(Math.min(total, courante + 1))}
              disabled={courante === total}
              data-cy="page-suivante"
              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed font-medium"
            >
              Suivant ›
            </button>
            <button
              type="button"
              onClick={() => setPage(total)}
              disabled={courante === total}
              data-cy="page-derniere"
              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed font-medium"
            >
              Fin »
            </button>
          </div>
        </div>
      )}
    </>
  );
}
