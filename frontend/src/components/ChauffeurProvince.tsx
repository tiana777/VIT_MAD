"use client";

import React, { useEffect, useState } from "react";
import { Camera, CheckCircle2, ClipboardCopy, AlertTriangle } from "lucide-react";
import { fetchDriverPhoto, markDriverSent, saveDriverPhoto } from "@/lib/api";
import { copierTexte } from "@/lib/clipboard";

/**
 * Colis PROVINCE : coordonnées du chauffeur qui transporte la marchandise (photo + contact + plaque) et trace de
 * leur envoi à l'expéditeur. Objectif : ne plus oublier de les lui envoyer.
 */
export interface ColisChauffeur {
  id: number;
  tracking_number: string;
  status: string;
  flux_type: string;
  recipient_name?: string;
  driver_contact?: string | null;
  vehicle_plate?: string | null;
  photo_chauffeur_prise?: boolean;
  chauffeur_envoye_at?: string | null;
  chauffeur_envoye_par?: string | null;
}

// Dès que le colis est confié à la gare (sous-traité) et jusqu'à la clôture, l'expéditeur doit avoir les coordonnées.
const STATUTS_CONCERNES = ["SOUS_TRAITE", "LIVRE", "ENCAISSE", "LIVRE_ENCAISSE", "CLOTURE_CAISSE"];

export function chauffeurConcerne(p: Pick<ColisChauffeur, "flux_type" | "status">): boolean {
  return p.flux_type === "PROVINCE" && STATUTS_CONCERNES.includes(p.status);
}

export function chauffeurAEnvoyer(p: ColisChauffeur): boolean {
  return chauffeurConcerne(p) && !p.chauffeur_envoye_at;
}

/** Pastille de rappel pour les listes : rouge tant que les coordonnées ne sont pas envoyées à l'expéditeur. */
export function ChauffeurBadge({ parcel: p }: { parcel: ColisChauffeur }) {
  if (!chauffeurConcerne(p)) return null;
  const rien = !p.photo_chauffeur_prise && !p.driver_contact && !p.vehicle_plate;
  if (p.chauffeur_envoye_at) {
    return (
      <span
        data-cy={`chauffeur-badge-${p.id}`}
        title={`Envoyées le ${p.chauffeur_envoye_at}${p.chauffeur_envoye_par ? ` par ${p.chauffeur_envoye_par}` : ""}`}
        className="px-2 py-0.5 text-[11px] font-bold rounded bg-emerald-50 text-emerald-800 border border-emerald-200 inline-flex items-center gap-1"
      >
        <CheckCircle2 className="w-3 h-3" /> Coordonnées chauffeur envoyées
      </span>
    );
  }
  return (
    <span
      data-cy={`chauffeur-badge-${p.id}`}
      className="px-2 py-0.5 text-[11px] font-bold rounded bg-red-50 text-red-700 border border-red-300 inline-flex items-center gap-1"
    >
      <AlertTriangle className="w-3 h-3" /> {rien ? "Coordonnées chauffeur manquantes" : "Coordonnées chauffeur à envoyer"}
    </span>
  );
}

/** Réduit la photo (téléphone = plusieurs Mo) en JPEG ~1280 px avant l'envoi. */
function reduirePhoto(fichier: File, max = 1280, qualite = 0.8): Promise<string> {
  return new Promise((resolve, reject) => {
    const lecteur = new FileReader();
    lecteur.onerror = () => reject(new Error("Lecture de la photo impossible."));
    lecteur.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Photo illisible : réessayez la prise de vue."));
      img.onload = () => {
        const ratio = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * ratio);
        canvas.height = Math.round(img.height * ratio);
        const ctx = canvas.getContext("2d");
        if (!ctx) return reject(new Error("Réduction de la photo impossible."));
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", qualite));
      };
      img.src = String(lecteur.result);
    };
    lecteur.readAsDataURL(fichier);
  });
}

/** Bloc du détail d'un colis province : photo, contact, plaque, et « envoyé à l'expéditeur ». */
export function ChauffeurSection({ parcel: p, onUpdated }: { parcel: ColisChauffeur; onUpdated?: () => void }) {
  const [prise, setPrise] = useState(Boolean(p.photo_chauffeur_prise));
  const [envoyeAt, setEnvoyeAt] = useState<string | null>(p.chauffeur_envoye_at ?? null);
  const [envoyePar, setEnvoyePar] = useState<string | null>(p.chauffeur_envoye_par ?? null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [copie, setCopie] = useState(false);

  useEffect(() => {
    let annule = false;
    if (prise) {
      fetchDriverPhoto(p.id).then((img) => !annule && setPhoto(img)).catch(() => undefined);
    }
    return () => {
      annule = true;
    };
  }, [p.id, prise]);

  if (p.flux_type !== "PROVINCE") return null;

  const appliquer = (dto: ColisChauffeur) => {
    setPrise(Boolean(dto.photo_chauffeur_prise));
    setEnvoyeAt(dto.chauffeur_envoye_at ?? null);
    setEnvoyePar(dto.chauffeur_envoye_par ?? null);
    onUpdated?.();
  };

  const action = async (fn: () => Promise<ColisChauffeur>) => {
    setOccupe(true);
    setErreur(null);
    try {
      appliquer(await fn());
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Action impossible.");
    } finally {
      setOccupe(false);
    }
  };

  const choisirPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fichier = e.target.files?.[0];
    e.target.value = "";
    if (!fichier) return;
    await action(async () => {
      const image = await reduirePhoto(fichier);
      const dto = await saveDriverPhoto(p.id, image);
      setPhoto(image);
      return dto;
    });
  };

  const message =
    `Colis ${p.tracking_number}${p.recipient_name ? ` (${p.recipient_name})` : ""} — coordonnées du chauffeur : ` +
    `contact ${p.driver_contact || "—"}, plaque ${p.vehicle_plate || "—"}.` +
    (prise ? " Photo des coordonnées jointe." : "");

  return (
    <div
      data-cy="chauffeur-section"
      className={`md:col-span-3 rounded-lg border p-3 space-y-2 ${
        envoyeAt ? "border-emerald-200 bg-emerald-50/80 text-emerald-900" : "border-red-300 bg-red-50/80 text-red-900"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-bold">Coordonnées du chauffeur (province)</p>
        {envoyeAt ? (
          <p className="font-semibold">✔ Envoyées à l&apos;expéditeur le {envoyeAt}{envoyePar ? ` par ${envoyePar}` : ""}</p>
        ) : (
          <p className="font-bold">⚠ À envoyer à l&apos;expéditeur</p>
        )}
      </div>
      <p>
        Contact : <strong>{p.driver_contact || "—"}</strong> · Plaque : <strong>{p.vehicle_plate || "—"}</strong>
      </p>
      {photo && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo} alt="Coordonnées du chauffeur" className="max-h-48 rounded-lg border border-slate-300 bg-white" />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <label className="px-3 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-bold cursor-pointer hover:bg-slate-900 inline-flex items-center gap-1">
          <Camera className="w-3.5 h-3.5" /> {prise ? "Remplacer la photo" : "Photographier les coordonnées"}
          <input type="file" accept="image/*" capture="environment" className="hidden" onChange={choisirPhoto} disabled={occupe} />
        </label>
        {!envoyeAt && (
          <>
            <button
              type="button"
              onClick={async () => {
                setCopie(await copierTexte(message));
                setTimeout(() => setCopie(false), 2000);
              }}
              className="px-3 py-1.5 rounded-lg border border-slate-400 bg-white text-slate-800 text-xs font-bold hover:bg-slate-50 inline-flex items-center gap-1"
            >
              <ClipboardCopy className="w-3.5 h-3.5" /> {copie ? "Copié ✔" : "Copier le message"}
            </button>
            <button
              type="button"
              onClick={() => action(() => markDriverSent(p.id))}
              disabled={occupe}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-50"
            >
              Marquer comme envoyé à l&apos;expéditeur
            </button>
          </>
        )}
      </div>
      {!envoyeAt && prise && (
        <p className="text-[11px] italic">Envoyez la photo à l&apos;expéditeur (WhatsApp) avec le message copié, puis marquez-la comme envoyée.</p>
      )}
      {erreur && <p className="text-red-700 font-semibold">{erreur}</p>}
    </div>
  );
}
