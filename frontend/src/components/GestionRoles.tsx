"use client";

/**
 * Gestionnaire de rôles & permissions (onglet du Référentiel).
 *
 * Matrice rôle × permission : chaque case cochée accorde une action. Le Super Admin a toujours
 * tout (non modifiable). Créer un rôle par copie d'un autre, le renommer, le supprimer s'il n'est
 * attribué à aucun compte. Le serveur vérifie chaque droit et journalise chaque modification.
 */

import { ColumnChooser } from "@/components/ColumnChooser";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Copy, KeyRound, Loader2, Pencil, Plus, Save, Trash2, Undo2 } from "lucide-react";
import {
  creerRole,
  fetchCataloguePermissions,
  fetchRoles,
  modifierRole,
  supprimerRole,
  type PermissionCatalogue,
  type RoleDetail,
} from "@/lib/api";
import { usePermissions } from "@/context/PermissionsContext";

export function GestionRoles() {
  const { rafraichir } = usePermissions();
  const [catalogue, setCatalogue] = useState<PermissionCatalogue[]>([]);
  const [roles, setRoles] = useState<RoleDetail[]>([]);
  const [brouillon, setBrouillon] = useState<Record<string, Set<string>>>({});
  const [chargement, setChargement] = useState(true);
  const [enregistrement, setEnregistrement] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: "ok" | "erreur"; texte: string } | null>(null);
  const [nouveau, setNouveau] = useState<{ code: string; libelle: string; copier_de: string } | null>(null);
  const [filtre, setFiltre] = useState("");

  const charger = useCallback(async () => {
    setChargement(true);
    try {
      const [cat, liste] = await Promise.all([fetchCataloguePermissions(), fetchRoles()]);
      setCatalogue(cat);
      setRoles(liste);
      setBrouillon(Object.fromEntries(liste.map((r) => [r.code, new Set(r.permissions)])));
    } catch (e) {
      setMessage({ type: "erreur", texte: (e as Error).message });
    } finally {
      setChargement(false);
    }
  }, []);

  useEffect(() => {
    charger();
  }, [charger]);

  const modules = useMemo(() => {
    const f = filtre.trim().toLowerCase();
    const groupes: Record<string, PermissionCatalogue[]> = {};
    catalogue
      .filter((p) => !f || p.libelle.toLowerCase().includes(f) || p.code.includes(f) || p.module.toLowerCase().includes(f))
      .forEach((p) => {
        (groupes[p.module] ||= []).push(p);
      });
    return Object.entries(groupes);
  }, [catalogue, filtre]);

  const modifie = (r: RoleDetail) => {
    const b = brouillon[r.code];
    if (!b) return false;
    return b.size !== r.permissions.length || r.permissions.some((p) => !b.has(p));
  };

  const basculer = (role: string, code: string) => {
    setBrouillon((prev) => {
      const s = new Set(prev[role]);
      if (s.has(code)) s.delete(code);
      else s.add(code);
      return { ...prev, [role]: s };
    });
  };

  const basculerModule = (role: string, liste: PermissionCatalogue[], cocher: boolean) => {
    setBrouillon((prev) => {
      const s = new Set(prev[role]);
      liste.forEach((p) => (cocher ? s.add(p.code) : s.delete(p.code)));
      return { ...prev, [role]: s };
    });
  };

  const annuler = (r: RoleDetail) => setBrouillon((prev) => ({ ...prev, [r.code]: new Set(r.permissions) }));

  const enregistrer = async (r: RoleDetail) => {
    setEnregistrement(r.code);
    setMessage(null);
    try {
      const maj = await modifierRole(r.code, { permissions: Array.from(brouillon[r.code] || []) });
      setRoles((prev) => prev.map((x) => (x.code === maj.code ? maj : x)));
      setBrouillon((prev) => ({ ...prev, [maj.code]: new Set(maj.permissions) }));
      setMessage({ type: "ok", texte: `Permissions du rôle « ${maj.libelle} » enregistrées.` });
      rafraichir();
    } catch (e) {
      setMessage({ type: "erreur", texte: (e as Error).message });
    } finally {
      setEnregistrement(null);
    }
  };

  const renommer = async (r: RoleDetail) => {
    const libelle = window.prompt(`Nouveau nom du rôle ${r.code} :`, r.libelle);
    if (!libelle || libelle.trim() === r.libelle) return;
    try {
      const maj = await modifierRole(r.code, { libelle: libelle.trim() });
      setRoles((prev) => prev.map((x) => (x.code === maj.code ? maj : x)));
      setMessage({ type: "ok", texte: `Rôle renommé en « ${maj.libelle} ».` });
    } catch (e) {
      setMessage({ type: "erreur", texte: (e as Error).message });
    }
  };

  const supprimer = async (r: RoleDetail) => {
    if (!window.confirm(`Supprimer le rôle « ${r.libelle} » ? Cette action est définitive.`)) return;
    try {
      await supprimerRole(r.code);
      setMessage({ type: "ok", texte: `Rôle « ${r.libelle} » supprimé.` });
      charger();
    } catch (e) {
      setMessage({ type: "erreur", texte: (e as Error).message });
    }
  };

  const creer = async () => {
    if (!nouveau) return;
    try {
      const r = await creerRole({
        code: nouveau.code,
        libelle: nouveau.libelle,
        copier_de: nouveau.copier_de || null,
      });
      setNouveau(null);
      setMessage({ type: "ok", texte: `Rôle « ${r.libelle} » créé (${r.permissions.length} permissions).` });
      charger();
    } catch (e) {
      setMessage({ type: "erreur", texte: (e as Error).message });
    }
  };

  if (chargement && roles.length === 0) {
    return (
      <div className="flex items-center gap-2 text-xs text-slate-500 p-6">
        <Loader2 className="w-4 h-4 animate-spin" /> Chargement des rôles…
      </div>
    );
  }

  return (
    <div className="space-y-3.5" data-cy="gestion-roles">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-violet-600" /> Rôles &amp; permissions
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Cochez ce que chaque rôle peut faire. Les boutons et menus s&apos;affichent selon ces cases ; le serveur
            applique les mêmes règles. Le Super Admin a toujours tous les droits.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            value={filtre}
            onChange={(e) => setFiltre(e.target.value)}
            placeholder="Filtrer une permission…"
            className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 w-48 focus:outline-none focus:border-violet-400"
            data-cy="filtre-permissions"
          />
          <button
            type="button"
            onClick={() => setNouveau({ code: "", libelle: "", copier_de: "RECEPTIONNISTE" })}
            className="px-3 py-1.5 bg-violet-600 hover:bg-violet-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5"
            data-cy="btn-nouveau-role"
          >
            <Plus className="w-3.5 h-3.5" /> Nouveau rôle
          </button>
        </div>
      </div>

      {message && (
        <div
          data-cy="roles-message"
          className={`text-xs font-semibold px-3 py-2 rounded-lg border ${
            message.type === "ok"
              ? "bg-emerald-50 text-emerald-800 border-emerald-200"
              : "bg-rose-50 text-rose-800 border-rose-200"
          }`}
        >
          {message.texte}
        </div>
      )}

      {nouveau && (
        <div className="bg-violet-50 border border-violet-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-2 items-end" data-cy="form-nouveau-role">
          <label className="text-[11px] font-semibold text-slate-700">
            Code (A-Z, 0-9, _)
            <input
              value={nouveau.code}
              onChange={(e) => setNouveau({ ...nouveau, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "_") })}
              placeholder="CAISSIER"
              className="mt-1 w-full text-xs border border-slate-200 rounded-lg px-2 py-1.5 bg-white"
              data-cy="input-code-role"
            />
          </label>
          <label className="text-[11px] font-semibold text-slate-700">
            Nom affiché
            <input
              value={nouveau.libelle}
              onChange={(e) => setNouveau({ ...nouveau, libelle: e.target.value })}
              placeholder="Caissier"
              className="mt-1 w-full text-xs border border-slate-200 rounded-lg px-2 py-1.5 bg-white"
              data-cy="input-libelle-role"
            />
          </label>
          <label className="text-[11px] font-semibold text-slate-700">
            Copier les droits de
            <select
              value={nouveau.copier_de}
              onChange={(e) => setNouveau({ ...nouveau, copier_de: e.target.value })}
              className="mt-1 w-full text-xs border border-slate-200 rounded-lg px-2 py-1.5 bg-white"
            >
              <option value="">(aucun droit)</option>
              {roles.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.libelle}
                </option>
              ))}
            </select>
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={creer}
              disabled={nouveau.code.length < 3 || !nouveau.libelle.trim()}
              className="flex-1 px-3 py-1.5 bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1.5"
              data-cy="btn-creer-role"
            >
              <Copy className="w-3.5 h-3.5" /> Créer
            </button>
            <button type="button" onClick={() => setNouveau(null)} className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-white rounded-lg border border-slate-200">
              Annuler
            </button>
          </div>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-auto max-h-[70vh]">
        <ColumnChooser storageKey="gestionroles.tsx-1"><table className="w-full text-xs border-collapse" data-cy="matrice-roles">
          <thead className="sticky top-0 z-10 bg-slate-50">
            <tr>
              <th className="text-left px-3 py-2 font-bold text-slate-700 border-b border-slate-200 min-w-[260px] sticky left-0 bg-slate-50">
                Permission
              </th>
              {roles.map((r) => (
                <th key={r.code} className="px-2 py-2 border-b border-slate-200 min-w-[120px] align-top">
                  <div className="font-bold text-slate-800">{r.libelle}</div>
                  <div className="text-[10px] text-slate-400 font-mono">{r.code}</div>
                  <div className="text-[10px] text-slate-500">
                    {r.nb_utilisateurs} compte{r.nb_utilisateurs > 1 ? "s" : ""}
                  </div>
                  {r.modifiable ? (
                    <div className="flex items-center justify-center gap-1 mt-1">
                      {modifie(r) && (
                        <>
                          <button
                            type="button"
                            onClick={() => enregistrer(r)}
                            disabled={enregistrement === r.code}
                            title="Enregistrer"
                            className="p-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white"
                            data-cy={`btn-enregistrer-role-${r.code}`}
                          >
                            {enregistrement === r.code ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />}
                          </button>
                          <button type="button" onClick={() => annuler(r)} title="Annuler les changements" className="p-1 rounded hover:bg-slate-200 text-slate-600">
                            <Undo2 className="w-3 h-3" />
                          </button>
                        </>
                      )}
                      <button type="button" onClick={() => renommer(r)} title="Renommer" className="p-1 rounded hover:bg-slate-200 text-slate-600">
                        <Pencil className="w-3 h-3" />
                      </button>
                      {!r.systeme && r.nb_utilisateurs === 0 && (
                        <button
                          type="button"
                          onClick={() => supprimer(r)}
                          title="Supprimer ce rôle"
                          className="p-1 rounded hover:bg-rose-100 text-rose-600"
                          data-cy={`btn-supprimer-role-${r.code}`}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="text-[10px] text-emerald-700 font-semibold mt-1">Tous les droits</div>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {modules.map(([module, liste]) => (
              <React.Fragment key={module}>
                <tr className="bg-slate-100/70">
                  <td className="px-3 py-1.5 font-bold text-[10px] uppercase tracking-wider text-slate-500 sticky left-0 bg-slate-100">
                    {module}
                  </td>
                  {roles.map((r) => {
                    const b = brouillon[r.code] || new Set<string>();
                    const tous = liste.every((p) => b.has(p.code));
                    return (
                      <td key={r.code} className="text-center">
                        {r.modifiable && (
                          <button
                            type="button"
                            onClick={() => basculerModule(r.code, liste, !tous)}
                            className="text-[10px] text-violet-600 hover:underline"
                          >
                            {tous ? "tout retirer" : "tout cocher"}
                          </button>
                        )}
                      </td>
                    );
                  })}
                </tr>
                {liste.map((p) => (
                  <tr key={p.code} className="border-b border-slate-100 hover:bg-violet-50/30">
                    <td className="px-3 py-1.5 sticky left-0 bg-white">
                      <div className="text-slate-800">{p.libelle}</div>
                      <div className="text-[10px] text-slate-400 font-mono">{p.code}</div>
                    </td>
                    {roles.map((r) => {
                      const coche = !r.modifiable || (brouillon[r.code]?.has(p.code) ?? false);
                      return (
                        <td key={r.code} className="text-center">
                          <input
                            type="checkbox"
                            checked={coche}
                            disabled={!r.modifiable}
                            onChange={() => basculer(r.code, p.code)}
                            className="w-4 h-4 accent-violet-600 cursor-pointer disabled:cursor-not-allowed"
                            data-cy={`perm-${r.code}-${p.code}`}
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </React.Fragment>
            ))}
          </tbody>
        </table></ColumnChooser>
      </div>
    </div>
  );
}
