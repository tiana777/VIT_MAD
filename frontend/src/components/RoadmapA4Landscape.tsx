"use client";

import React from "react";
import { createPortal } from "react-dom";
import { Printer, X } from "lucide-react";
import { Tour } from "@/types";
import { useCompany } from "@/context/CompanyContext";
import { fraisARecouvrer, fraisPayesParClient, marchandiseARecouvrer, totalARecouvrer } from "@/lib/tourTotals";

// Impression : seule la feuille de route est affichée, le reste de la page est masqué
const cssImpression = `
@media print {
  body > *:not(#feuille-print-root) { display: none !important; }
  #feuille-print-root { position: static !important; display: block !important; background: #fff !important; }
  @page { size: A4 landscape; margin: 6mm; }
  #feuille-print-root .a4-landscape-page { width: 100% !important; max-width: none !important; min-height: 0 !important; padding: 0 !important; border: none !important; box-shadow: none !important; }
  #feuille-print-root table { width: 100% !important; border-collapse: collapse; font-size: 9.5px !important; }
  #feuille-print-root th, #feuille-print-root td { padding: 3px 4px !important; font-size: 9.5px !important; line-height: 1.3 !important; word-break: break-word; }
  #feuille-print-root h1 { font-size: 13px !important; }
  #feuille-print-root h2 { font-size: 10px !important; }
}`;

// Texte limité à 30 caractères par ligne : coupure aux espaces, les mots trop longs sont découpés
const couperA30 = (texte: string | null | undefined): string => {
  const mots = String(texte || "").split(/\s+/).filter(Boolean);
  const lignes: string[] = [];
  let ligne = "";
  for (let mot of mots) {
    while (mot.length > 30) {
      if (ligne) {
        lignes.push(ligne);
        ligne = "";
      }
      lignes.push(mot.slice(0, 30));
      mot = mot.slice(30);
    }
    if (!ligne) ligne = mot;
    else if ((ligne + " " + mot).length <= 30) ligne += " " + mot;
    else {
      lignes.push(ligne);
      ligne = mot;
    }
  }
  if (ligne) lignes.push(ligne);
  return lignes.join(String.fromCharCode(10));
};

interface RoadmapA4LandscapeProps {
  tour: Tour;
  onClose?: () => void;
}

export const RoadmapA4Landscape: React.FC<RoadmapA4LandscapeProps> = ({ tour, onClose }) => {
  const { company } = useCompany();
  const parcels = tour.parcels || [];

  // Frais prépayés par l'expéditeur, colis province ou encaissement au siège : rien à encaisser chez le client
  const totalMerchandise = parcels.reduce((sum, p) => sum + marchandiseARecouvrer(p), 0);
  const totalFee = parcels.reduce((sum, p) => sum + fraisARecouvrer(p), 0);
  const grandTotal = totalARecouvrer(parcels);


  const rendu = (
    <div id="feuille-print-root" className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto print:static print:block print:inset-auto print:bg-white print:p-0 print:overflow-visible">
      <div className="bg-white text-black rounded-xl shadow-2xl w-full max-w-[96vw] 2xl:max-w-7xl overflow-hidden flex flex-col max-h-[92vh] border border-slate-300 print:max-h-none print:h-auto print:max-w-none print:rounded-none print:shadow-none print:border-0 print:static print:w-full print:overflow-visible">
        <div className="print:hidden p-4 bg-slate-900 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Printer className="w-5 h-5 text-blue-400" />
            <span className="font-bold text-sm">Aperçu Feuille de Route A4 Paysage</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              data-cy="print-a4-roadmap-btn"
              className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg flex items-center gap-1.5 transition-colors shadow"
            >
              <Printer className="w-4 h-4" />
              Imprimer A4
            </button>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                data-cy="close-a4-roadmap-btn"
                className="p-1 hover:bg-slate-800 text-slate-300 rounded-lg transition-colors"
                title="Fermer"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>

        <div className="p-3 sm:p-5 overflow-auto flex-1 bg-slate-100 print:overflow-visible print:block print:bg-white print:p-0">
          <div
            id="roadmap-a4-preview"
            data-cy="roadmap-a4-preview"
            className="a4-landscape-page w-full max-w-[297mm] min-h-[210mm] mx-auto bg-white p-5 sm:p-8 text-slate-900 border border-slate-200 shadow-md print:max-w-none print:min-h-0 print:w-full print:m-0 print:p-0 print:border-0 print:shadow-none"
          >
            <header className="flex items-start justify-between gap-6 border-b-2 border-slate-900 pb-3 print:pb-2">
              <div className="min-w-0">
                {company.logo_url && (
                  <img
                    src={company.logo_url}
                    alt="Logo"
                    className="max-h-12 max-w-[180px] object-contain mb-2"
                  />
                )}
                <h1 className="text-xl print:text-base font-black uppercase tracking-wide">
                  {company.company_name || company.app_name}
                </h1>
                <p className="text-xs print:text-[9px] font-bold uppercase">Logistique Urbaine & Régionale</p>
                <p className="text-[11px] print:text-[8px] text-slate-600">
                  {company.address || "Hub Central : Tsiazotafo / Analakely"}
                </p>
                <p className="text-[11px] print:text-[8px] text-slate-600">
                  Tél : {company.phone || "034 00 000 00"} • NIF : {company.nif} • STAT : {company.stat}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="inline-block bg-slate-900 text-white px-2 py-1 text-xs print:text-[9px] font-black uppercase tracking-wide">
                  Feuille de Route Livreur
                </p>
                <p className="mt-2 text-base print:text-sm font-black">
                  Tournée #{String(tour.id).padStart(4, "0")}
                </p>
                <p className="text-xs print:text-[9px] text-slate-600">{tour.tour_date}</p>
              </div>
            </header>

            <section className="grid grid-cols-2 md:grid-cols-4 print:grid-cols-4 gap-2 my-3 print:my-2 text-xs print:text-[9px]">
              <div className="border border-slate-300 rounded p-2 print:p-1.5">
                <p className="text-slate-500 uppercase font-bold">Livreur</p>
                <p className="font-bold">{tour.courier_name || `Livreur #${tour.courier_id}`}</p>
              </div>
              <div className="border border-slate-300 rounded p-2 print:p-1.5">
                <p className="text-slate-500 uppercase font-bold">Téléphone</p>
                <p className="font-bold">{tour.courier_phone_formatted || tour.courier_phone || "N/A"}</p>
              </div>
              <div className="border border-slate-300 rounded p-2 print:p-1.5">
                <p className="text-slate-500 uppercase font-bold">Véhicule</p>
                <p className="font-bold">{tour.courier_vehicle || "N/A"}</p>
              </div>
              <div className="border border-slate-300 rounded p-2 print:p-1.5">
                <p className="text-slate-500 uppercase font-bold">Colis / Total à encaisser</p>
                <p className="font-black">
                  {parcels.length} colis • {grandTotal.toLocaleString("fr-FR")} Ar
                </p>
              </div>
            </section>

            <section>
              <div className="flex items-end justify-between gap-3 mb-2">
                <h2 className="font-black text-sm print:text-[10px] uppercase">
                  Bordereaux de Distribution
                </h2>
                <p className="text-xs print:text-[9px] font-bold text-slate-600">
                  {parcels.length} colis
                </p>
              </div>

              <div className="overflow-x-auto print:overflow-visible">
                <table
                  data-cy="roadmap-print-table"
                  className="w-full table-fixed border-collapse text-left text-[10px] print:text-[9.5px]"
                >
                  <thead className="bg-slate-100 print:bg-slate-100 print:table-header-group">
                    <tr>
                      <th className="w-[7%] border border-slate-400 px-2 py-1.5 print:px-1 print:py-1">N° / BDR</th>
                      <th className="w-[12%] border border-slate-400 px-2 py-1.5 print:px-1 print:py-1">Expéditeur</th>
                      <th className="w-[14%] border border-slate-400 px-2 py-1.5 print:px-1 print:py-1">Destinataire / Téléphone</th>
                      <th className="w-[15%] border border-slate-400 px-2 py-1.5 print:px-1 print:py-1">Lieu de livraison</th>
                      <th className="w-[26%] border border-slate-400 px-2 py-1.5 print:px-1 print:py-1">Article / Consigne</th>
                      <th className="w-[4%] border border-slate-400 px-2 py-1.5 print:px-1 print:py-1">Flux</th>
                      <th className="w-[5%] border border-slate-400 px-2 py-1.5 print:px-1 print:py-1 text-right">COD</th>
                      <th className="w-[5%] border border-slate-400 px-2 py-1.5 print:px-1 print:py-1 text-right">Frais</th>
                      <th className="w-[12%] border border-slate-400 px-2 py-1.5 print:px-1 print:py-1">Obs</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parcels.map((parcel, index) => (
                      <tr
                        key={parcel.id}
                        data-cy={`roadmap-print-parcel-${parcel.id}`}
                        className={`align-top break-inside-avoid print:break-inside-avoid ${index % 2 === 1 ? "row-alt" : ""}`}
                      >
                        <td className="border border-slate-300 px-2 py-2 print:px-1 print:py-1 font-bold">
                          <span className="block text-slate-500">[{index + 1}]</span>
                          {parcel.tracking_number || "N/A"}
                        </td>
                        <td className="border border-slate-300 px-2 py-2 print:px-1 print:py-1 font-bold text-slate-800 break-words">
                          {couperA30(parcel.sender_name || "N/A")}
                        </td>
                        <td className="border border-slate-300 px-2 py-2 print:px-1 print:py-1 break-words">
                          <span className="block font-bold">{couperA30(parcel.recipient_name || "Client")}</span>
                          <span className="block">{parcel.recipient_phone_formatted || parcel.recipient_phone || "N/A"}</span>
                          <span className="block text-slate-500 text-[9px]">{parcel.operator || "—"}</span>
                        </td>
                        <td className="border border-slate-300 px-2 py-2 print:px-1 print:py-1 break-words">
                          <span className="block whitespace-pre-line">{couperA30(parcel.delivery_address || "—")}</span>
                          {parcel.axis_label && (
                            <span className="block mt-1 text-[9px] print:text-[7px] text-slate-500">
                              {parcel.axis_label}
                            </span>
                          )}
                        </td>
                        <td className="border border-slate-300 px-2 py-2 print:px-1 print:py-1 break-words">
                          {parcel.designation && (
                            <p className="whitespace-pre-line"><span className="font-bold">Article : </span>{couperA30(parcel.designation)}</p>
                          )}
                          {parcel.observation && (
                            <p className="mt-1 font-semibold">
                              <span className="font-bold">Consigne : </span>{couperA30(parcel.observation)}
                            </p>
                          )}
                          {parcel.en_attente && (<p className="mt-1 font-black text-orange-700">⏸ EN ATTENTE</p>)}
                          {(parcel.status === "ANNULE" || parcel.status === "RETOUR_EXPEDITEUR") && (
                            <p data-cy="roadmap-annulled" className="mt-1 font-black text-zinc-700">
                              🚫 ANNULÉ — colis au quai, ne pas livrer ni encaisser
                              <span className="block font-semibold text-slate-600">
                                Pour information : COD {Number(parcel.merchandise_amount || 0).toLocaleString("fr-FR")} Ar • Frais {Number(parcel.delivery_fee || 0).toLocaleString("fr-FR")} Ar
                              </span>
                            </p>
                          )}
                          {parcel.note_pointage && (<p className="mt-1 font-semibold whitespace-pre-line"><span className="font-bold">Mémo : </span>{couperA30(parcel.note_pointage)}</p>)}
                          {parcel.encaissement_lieu === "SIEGE" && (
                            <p className="mt-1 font-bold text-slate-600">COD récupéré au siège — ne pas encaisser</p>
                          )}
                          {!parcel.designation && !parcel.observation && parcel.encaissement_lieu !== "SIEGE" && "—"}
                        </td>
                        <td className="border border-slate-300 px-2 py-2 print:px-1 print:py-1 font-bold break-words">
                          {parcel.flux_type}
                        </td>
                        <td className="border border-slate-300 px-2 py-2 print:px-1 print:py-1 text-right font-black whitespace-nowrap">
                          {parcel.status === "ANNULE" || parcel.status === "RETOUR_EXPEDITEUR" || parcel.encaissement_lieu === "SIEGE" ? "0 Ar" : `${Number(parcel.merchandise_amount || 0).toLocaleString("fr-FR")} Ar`}
                        </td>
                        <td className="border border-slate-300 px-2 py-2 print:px-1 print:py-1 text-right font-black whitespace-nowrap">
                          {parcel.status !== "ANNULE" && parcel.status !== "RETOUR_EXPEDITEUR" && parcel.encaissement_lieu !== "SIEGE" && fraisPayesParClient(parcel) === 0 && Number(parcel.delivery_fee || 0) > 0
                            ? "Prépayé"
                            : `${fraisARecouvrer(parcel).toLocaleString("fr-FR")} Ar`}
                        </td>
                        <td className="border border-slate-300 px-2 py-2 print:px-1 print:py-1">
                          <div data-cy="roadmap-observation-field" className="min-h-10 print:min-h-8 border-b border-dotted border-slate-400" />
                        </td>
                      </tr>
                    ))}
                    {parcels.length === 0 && (
                      <tr>
                        <td colSpan={8} className="border border-slate-300 px-3 py-6 text-center text-slate-500">
                          Aucun colis dans cette tournée.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-1 bg-slate-100 border-x border-b border-slate-400 px-2 py-1.5 print:px-1 print:py-1 font-black text-[11px] print:text-[8.5px]">
                  <span>TOTAL À ENCAISSER PAR LE LIVREUR (Marchandises + Frais de livraison)</span>
                  <div className="flex items-center gap-3 text-right">
                    <span>Marchandises (COD) : {totalMerchandise.toLocaleString("fr-FR")} Ar</span>
                    <span>+ Frais de port : {totalFee.toLocaleString("fr-FR")} Ar</span>
                    <span className="text-blue-700">= TOTAL : {grandTotal.toLocaleString("fr-FR")} Ar</span>
                  </div>
                </div>
              </div>
            </section>

            <footer className="mt-4 print:mt-3">
              <p className="text-[9px] print:text-[7px] text-center text-slate-600 mb-3 print:mb-2">
                Le livreur reconnait avoir reçu les {parcels.length} colis et s&apos;engage à remettre les fonds lors de la décharge du soir.
              </p>
              <div className="grid grid-cols-2 gap-10 print:gap-8">
                <div>
                  <p className="font-bold text-[10px] print:text-[8px] uppercase">Visa Superviseur Quai</p>
                  <div className="h-12 print:h-9 border-b border-slate-400 mt-1" />
                </div>
                <div>
                  <p className="font-bold text-[10px] print:text-[8px] uppercase">Signature Livreur</p>
                  <div className="h-12 print:h-9 border-b border-slate-400 mt-1" />
                </div>
              </div>
              <p className="text-[8px] print:text-[6.5px] text-center text-slate-500 mt-3">
                {company.company_name || company.app_name} • {company.website || "www.tmsexpress.mg"} • NIF : {company.nif}
              </p>
            </footer>
          </div>
        </div>
      </div>
    </div>
  );
  if (typeof document === "undefined") return rendu;
  return createPortal(<>
    <style>{cssImpression}</style>
    {rendu}
  </>, document.body);
};
