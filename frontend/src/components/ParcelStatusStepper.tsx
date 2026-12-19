import React from "react";
import { Check, ChevronRight } from "lucide-react";

interface Etape {
  code: string;
  label: string;
}

/** Circuit urbain : le dépôt, la tournée, la livraison puis l'argent. */
const ETAPES_URBAIN: Etape[] = [
  { code: "EN_DEPOT", label: "En dépôt" },
  { code: "ASSIGNE", label: "Assigné" },
  { code: "EN_COURS", label: "En cours" },
  { code: "LIVRE", label: "Livré" },
  { code: "ENCAISSE", label: "Encaissé" },
];

/** Circuit province / sous-traité : le colis part du dépôt directement à la gare (sans tournée). */
const ETAPES_PROVINCE: Etape[] = [
  { code: "EN_DEPOT", label: "En dépôt" },
  { code: "SOUS_TRAITE", label: "Sous-traité gare" },
  { code: "LIVRE", label: "Livré" },
  { code: "ENCAISSE", label: "Encaissé" },
];

/** Étape atteinte (index) pour chaque statut du circuit nominal. */
const RANG_URBAIN: Record<string, number> = {
  EN_DEPOT: 0,
  ASSIGNE: 1,
  EN_COURS: 2,
  LIVRE: 3,
  ENCAISSE: 4,
  LIVRE_ENCAISSE: 4,
  CLOTURE_CAISSE: 4,
};

const RANG_PROVINCE: Record<string, number> = {
  EN_DEPOT: 0,
  SOUS_TRAITE: 1,
  LIVRE: 2,
  ENCAISSE: 3,
  LIVRE_ENCAISSE: 3,
  CLOTURE_CAISSE: 3,
};

/** Statuts où l'argent est encaissé : la dernière étape est atteinte, donc franchie. */
const STATUTS_ENCAISSES = ["ENCAISSE", "LIVRE_ENCAISSE", "CLOTURE_CAISSE"];

/** Statuts hors circuit : le colis a quitté le parcours nominal. */
const HORS_CIRCUIT: Record<string, { label: string; classes: string }> = {
  REPORTE: { label: "Reporté", classes: "bg-orange-50 text-orange-800 border-orange-300" },
  ANNULE_RETOUR: { label: "Refusé / Retour", classes: "bg-rose-50 text-rose-800 border-rose-300" },
  ANNULE: { label: "Annulé (au quai)", classes: "bg-zinc-100 text-zinc-700 border-zinc-400" },
  RETOUR_BOUTIQUE: { label: "Retourné boutique", classes: "bg-slate-100 text-slate-700 border-slate-300" },
  RETOUR_EXPEDITEUR: { label: "Retourné expéditeur", classes: "bg-zinc-100 text-zinc-700 border-zinc-400" },
};

interface ParcelStatusStepperProps {
  status: string;
  fluxType?: string | null;
  /** Une tournée ou un livreur est rattaché : le colis est au moins passé par « Assigné ». */
  aTournee?: boolean;
  className?: string;
}

/**
 * Bande de progression d'un colis : En dépôt ▶ Assigné ▶ En cours ▶ Livré ▶ Encaissé.
 *
 * Étapes franchies pleines, étape actuelle surlignée, étapes à venir grisées.
 * Province / sous-traité : circuit court (dépôt ▶ gare ▶ livré ▶ encaissé).
 * Statut hors circuit (reporté, refusé, annulé, retourné) : le statut ne dit pas jusqu'où le colis
 * était allé ; on ne montre donc que ce qui est certain (le dépôt, et l'assignation si une tournée
 * est rattachée) et le statut réel est affiché en pastille à la fin.
 */
export const ParcelStatusStepper: React.FC<ParcelStatusStepperProps> = ({
  status,
  fluxType,
  aTournee = false,
  className = "",
}) => {
  const statut = (status || "").toUpperCase();
  const province = fluxType === "PROVINCE" || statut === "SOUS_TRAITE";
  const etapes = province ? ETAPES_PROVINCE : ETAPES_URBAIN;
  const rangs = province ? RANG_PROVINCE : RANG_URBAIN;

  const horsCircuit = HORS_CIRCUIT[statut];
  // Hors circuit : seul le certain est affiché (dépôt, et assignation si une tournée est rattachée).
  const rang = horsCircuit ? (!province && aTournee ? 1 : 0) : rangs[statut] ?? 0;
  const encaisse = !horsCircuit && STATUTS_ENCAISSES.includes(statut);
  const clotures = statut === "CLOTURE_CAISSE";

  return (
    <div
      data-cy={`status-stepper-${statut.toLowerCase()}`}
      role="list"
      aria-label={`Progression du colis : ${horsCircuit ? horsCircuit.label : etapes[rang]?.label ?? statut}`}
      className={`flex flex-wrap items-center gap-y-1 px-3 py-2 ${className}`}
    >
      {etapes.map((etape, i) => {
        // Hors circuit, l'étape « rang » (ex. Assigné) est certaine mais n'est plus en cours.
        const franchie = i < rang || (i === rang && (encaisse || !!horsCircuit));
        const actuelle = i === rang && !franchie;
        return (
          <React.Fragment key={etape.code}>
            <span
              role="listitem"
              aria-current={actuelle ? "step" : undefined}
              data-etape={etape.code}
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold whitespace-nowrap select-none ${
                franchie
                  ? "bg-emerald-50 text-emerald-800 border-emerald-300"
                  : actuelle
                  ? "bg-blue-600 text-white border-blue-700 shadow-sm"
                  : "bg-slate-50 text-slate-400 border-slate-200"
              }`}
            >
              {franchie ? (
                <Check className="w-3 h-3 shrink-0" />
              ) : (
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${actuelle ? "bg-white" : "bg-slate-300"}`}
                />
              )}
              {etape.label}
            </span>
            {i < etapes.length - 1 && (
              <ChevronRight
                aria-hidden="true"
                className={`w-4 h-4 mx-0.5 shrink-0 ${i < rang || (i === rang && franchie) ? "text-emerald-500" : "text-slate-300"}`}
              />
            )}
          </React.Fragment>
        );
      })}

      {horsCircuit && (
        <>
          <ChevronRight aria-hidden="true" className="w-4 h-4 mx-0.5 shrink-0 text-slate-300" />
          <span
            role="listitem"
            aria-current="step"
            data-etape={statut}
            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-black uppercase tracking-wide whitespace-nowrap ${horsCircuit.classes}`}
          >
            {horsCircuit.label}
          </span>
        </>
      )}

      {clotures && (
        <span
          data-etape="CLOTURE_CAISSE"
          className="ml-2 inline-flex items-center gap-1 rounded-full border border-emerald-400 bg-emerald-100 px-2.5 py-0.5 text-[11px] font-black text-emerald-900"
        >
          <Check className="w-3 h-3" /> Clôturé caisse
        </span>
      )}
    </div>
  );
};
