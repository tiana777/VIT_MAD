"use client";

import React, { useState, useEffect } from "react";
import { Sparkles, Key, CheckCircle, RefreshCw, AlertCircle, DollarSign, Cpu, BarChart3, Clock } from "lucide-react";
import { fetchAIConfig, saveAIConfig, fetchAIConsumption, AIConsumptionData } from "../../lib/api";

export default function AISettingsPage() {
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [maskedKey, setMaskedKey] = useState("");
  const [hasSavedKey, setHasSavedKey] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [modele, setModele] = useState("");
  const [workspaceId, setWorkspaceId] = useState("");
  const [modelesDisponibles, setModelesDisponibles] = useState<string[]>([]);

  const [consumptionData, setConsumptionData] = useState<AIConsumptionData | null>(null);
  const [isLoadingConsumption, setIsLoadingConsumption] = useState(false);

  const loadData = async () => {
    setIsLoadingConsumption(true);
    try {
      const cfg = await fetchAIConfig();
      setHasSavedKey(cfg.has_saved_key);
      setMaskedKey(cfg.masked_key || "");
      setModele(cfg.model || "");
      setWorkspaceId(cfg.workspace_id || "");
      setModelesDisponibles(cfg.modeles_disponibles || []);
      if (cfg.api_key && !apiKeyInput) {
        setApiKeyInput(cfg.api_key);
      }

      const cons = await fetchAIConsumption();
      setConsumptionData(cons);
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoadingConsumption(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSaveKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = apiKeyInput.trim();
    if (!clean && !modele) {
      alert("Veuillez saisir une clé API ou choisir un modèle.");
      return;
    }
    setIsSaving(true);
    setSaveMessage(null);
    try {
      const res = await saveAIConfig({
        apiKey: clean || undefined,
        model: modele || undefined,
        workspaceId: workspaceId.trim(),
      });
      setSaveMessage(res.message || "Clé API enregistrée avec succès.");
      setHasSavedKey(res.has_saved_key);
      await loadData();
    } catch (err: any) {
      alert(err.message || "Erreur lors de l'enregistrement de la clé API.");
    } finally {
      setIsSaving(false);
    }
  };

  const summary = consumptionData?.summary || {
    total_calls: 0,
    total_prompt_tokens: 0,
    total_completion_tokens: 0,
    total_tokens: 0,
    total_cost_usd: 0,
  };

  const logs = consumptionData?.logs || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-2 bg-purple-100 text-purple-700 rounded-xl">
              <Sparkles className="w-6 h-6" />
            </span>
            <h1 className="text-xl font-black text-slate-900 tracking-tight">
              Gestion Clé API & Consommation IA
            </h1>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Configurez votre clé Claude Vision (Anthropic) et suivez en temps réel les consommations de tokens et les coûts associés en USD.
          </p>
        </div>
        <button
          onClick={loadData}
          disabled={isLoadingConsumption}
          className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-50 transition shadow-xs"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoadingConsumption ? "animate-spin" : ""}`} />
          Actualiser
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* API Key Configuration Card */}
        <div className="lg:col-span-1 bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-5">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Key className="w-5 h-5 text-purple-600" />
            <h2 className="font-bold text-slate-900 text-sm">Clé API Claude (Anthropic)</h2>
          </div>

          <form onSubmit={handleSaveKey} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Clé API (sk-ant-...)
              </label>
              <input
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder="Collez votre clé API ici..."
                className="w-full px-3 py-2.5 text-xs rounded-xl border border-slate-300 bg-slate-50 text-slate-900 focus:outline-none focus:ring-2 focus:ring-purple-500 font-mono"
              />
              <p className="text-[11px] text-slate-400 mt-1">
                Générez gratuitement sur{" "}
                <a
                  href="https://console.anthropic.com/settings/keys"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-purple-600 font-bold underline"
                >
                  console Anthropic
                </a>
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Espace de travail Anthropic (optionnel)
              </label>
              <input
                type="text"
                value={workspaceId}
                onChange={(e) => setWorkspaceId(e.target.value)}
                placeholder="wrkspc_..."
                className="w-full px-3 py-2.5 text-xs rounded-xl border border-slate-300 bg-slate-50 text-slate-900 focus:outline-none focus:ring-2 focus:ring-purple-500 font-mono"
              />
              <p className="text-[11px] text-slate-400 mt-1">
                À renseigner si la clé est rattachée à un espace de travail (identifiant visible dans la console Anthropic). Laissez vide sinon.
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Modèle Claude utilisé pour l&apos;extraction IA
              </label>
              <select
                value={modele}
                onChange={(e) => setModele(e.target.value)}
                className="w-full px-3 py-2.5 text-xs rounded-xl border border-slate-300 bg-slate-50 text-slate-900 focus:outline-none focus:ring-2 focus:ring-purple-500"
              >
                {modelesDisponibles.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-slate-400 mt-1">
                Opus : meilleure précision, plus coûteux. Sonnet / Haiku : moins coûteux.
              </p>
            </div>

            {hasSavedKey && (
              <div className="flex items-center gap-2 p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 font-medium">
                <CheckCircle className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                <span>Clé active enregistrée ({maskedKey})</span>
              </div>
            )}

            {saveMessage && (
              <div className="p-2.5 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-800 font-medium">
                {saveMessage}
              </div>
            )}

            <button
              type="submit"
              disabled={isSaving}
              className="w-full py-2.5 bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs rounded-xl shadow-md transition cursor-pointer flex items-center justify-center gap-2"
            >
              {isSaving ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Enregistrement...
                </>
              ) : (
                <>
                  <CheckCircle className="w-3.5 h-3.5" /> Enregistrer la Clé API
                </>
              )}
            </button>
          </form>
        </div>

        {/* Consumption Overview & Metrics */}
        <div className="lg:col-span-2 space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-1">
              <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
                <span>Appels IA</span>
                <Cpu className="w-4 h-4 text-purple-600" />
              </div>
              <div className="text-2xl font-black text-slate-900">{summary.total_calls}</div>
              <div className="text-[10px] text-slate-400">Requêtes effectuées</div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-1">
              <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
                <span>Tokens Totaux</span>
                <BarChart3 className="w-4 h-4 text-blue-600" />
              </div>
              <div className="text-2xl font-black text-slate-900">{summary.total_tokens.toLocaleString("fr-FR")}</div>
              <div className="text-[10px] text-slate-400">Prompt + Completion</div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-1">
              <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
                <span>Prompt / Output</span>
                <Clock className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="text-xs font-bold text-slate-800">
                {summary.total_prompt_tokens.toLocaleString("fr-FR")} / {summary.total_completion_tokens.toLocaleString("fr-FR")}
              </div>
              <div className="text-[10px] text-slate-400">Tokens d&apos;entrée / sortie</div>
            </div>

            <div className="bg-gradient-to-br from-emerald-600 to-teal-700 text-white rounded-2xl shadow-md p-4 space-y-1">
              <div className="flex items-center justify-between text-emerald-100 text-xs font-semibold">
                <span>Coût Total (USD)</span>
                <DollarSign className="w-4 h-4 text-emerald-200" />
              </div>
              <div className="text-2xl font-black tracking-tight">${summary.total_cost_usd.toFixed(6)}</div>
              <div className="text-[10px] text-emerald-100">Tarif Claude Opus 5.5</div>
            </div>
          </div>

          {/* Detailed Consumption History Table */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="font-bold text-slate-900 text-sm">
                Détail des Consommations ({logs.length} appels enregistrés)
              </h2>
              <span className="text-xs text-slate-500">
                Tarif : $0.10 / M prompt • $0.40 / M completion
              </span>
            </div>

            {logs.length === 0 ? (
              <div className="text-center py-12 text-slate-400 text-xs">
                Aucun appel d&apos;IA enregistré pour le moment. Testez l&apos;importation par photo / scan de manifeste.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 text-slate-600 font-bold border-b border-slate-200">
                      <th className="py-2.5 px-3">#</th>
                      <th className="py-2.5 px-3">Date & Heure</th>
                      <th className="py-2.5 px-3">Modèle IA</th>
                      <th className="py-2.5 px-3 text-right">Prompt Tokens</th>
                      <th className="py-2.5 px-3 text-right">Completion</th>
                      <th className="py-2.5 px-3 text-right">Total Tokens</th>
                      <th className="py-2.5 px-3 text-right">Coût ($ USD)</th>
                      <th className="py-2.5 px-3">Détails</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 font-medium">
                    {logs.map((log, idx) => (
                      <tr key={log.id || idx} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-bold text-slate-400">{idx + 1}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-600">
                          {new Date(log.timestamp).toLocaleString("fr-FR")}
                        </td>
                        <td className="py-2.5 px-3 font-bold text-purple-700">{log.model_name}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-slate-600">
                          {log.prompt_tokens.toLocaleString("fr-FR")}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-slate-600">
                          {log.completion_tokens.toLocaleString("fr-FR")}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">
                          {log.total_tokens.toLocaleString("fr-FR")}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-600">
                          ${log.estimated_cost_usd.toFixed(6)}
                        </td>
                        <td className="py-2.5 px-3 text-slate-500 truncate max-w-[200px]" title={log.details || ""}>
                          {log.details || "---"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
