"use client";

import { ColumnChooser } from "@/components/ColumnChooser";
import { Paginated } from "@/components/Paginated";
import React, { useState, useEffect } from "react";
import {
  Users,
  Search,
  PlusCircle,
  Building2,
  ShoppingBag,
  User,
  Phone,
  MapPin,
  Mail,
  FileText,
  Printer,
  TrendingUp,
  Wallet,
  CheckCircle2,
  Clock,
  ArrowRight,
  X,
  Edit2,
  RefreshCw,
  Truck,
  } from "lucide-react";
import { Parcel, Vendor, Payout, Courier } from "@/types";
import { sanitizePhoneInput } from "@/lib/phone";
import { getTodayDateString } from "@/lib/date";
import { calculateVendorPayoutBreakdown, getVendorPrepaidCodAmount, estAnnule } from "@/lib/cashSettlement";
import { useCompany } from "@/context/CompanyContext";
import {
  createPayout,
  createVendor,
  fetchParcels,
  fetchPayouts,
  fetchVendors,
  fetchCouriers,
  updateVendor,
} from "@/lib/api";
import { useDateTravail } from "@/context/DateTravailContext";

import { usePermissions } from "@/context/PermissionsContext";
export default function CRMVendorsPage() {
  const { company } = useCompany();
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [parcels, setParcels] = useState<Parcel[]>([]);
  const [scheduledParcels, setScheduledParcels] = useState<Parcel[]>([]);
  const [couriers, setCouriers] = useState<Courier[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  // Date de travail commune (barre du haut) : la même sur toutes les pages
  const { dateTravail: selectedDate } = useDateTravail();  // date unique : barre du haut
  const { peut } = usePermissions();  // boutons affichés selon les permissions du rôle
  const [selectedType, setSelectedType] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedVendorId, setSelectedVendorId] = useState<number | null>(null);

  // Modals
  const [isNewVendorModalOpen, setIsNewVendorModalOpen] = useState<boolean>(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState<boolean>(false);
  const [isStatementModalOpen, setIsStatementModalOpen] = useState<boolean>(false);

  // Payout states
  const [vendorPayouts, setVendorPayouts] = useState<Payout[]>([]);
  const [payoutMode, setPayoutMode] = useState<string>("MVOLA");
  const [payoutReference, setPayoutReference] = useState<string>("");
  const [payoutSubmitting, setPayoutSubmitting] = useState<boolean>(false);
  const [lastGeneratedPayout, setLastGeneratedPayout] = useState<Payout | null>(null);

  // Form states
  const [formName, setFormName] = useState<string>("");
  const [formType, setFormType] = useState<string>("CYBERMARCHAND");
  const [formPhone, setFormPhone] = useState<string>("");
  const [formAddress, setFormAddress] = useState<string>("");
  const [formEmail, setFormEmail] = useState<string>("");
  const [formContact, setFormContact] = useState<string>("");
  const [formNifStat, setFormNifStat] = useState<string>("");
  const [formPaymentTerms, setFormPaymentTerms] = useState<string>("COMPTANT");
  const [formSubmitting, setFormSubmitting] = useState<boolean>(false);

  useEffect(() => {
    loadData(selectedDate);
  }, [selectedDate]);

  async function loadData(date = selectedDate) {
    setLoading(true);
    try {
      const [vs, ps, dayParcels, cs] = await Promise.all([
        fetchVendors(),
        fetchParcels(),
        fetchParcels({ date }),
        fetchCouriers("ALL", true),
      ]);
      setVendors(vs);
      setParcels(ps);
      setScheduledParcels(dayParcels);
      setCouriers(cs);
      if (vs.length > 0 && !selectedVendorId) {
        setSelectedVendorId(vs[0].id);
      }
    } catch (e) {
      console.error("Erreur chargement CRM", e);
    } finally {
      setLoading(false);
    }
  }

  async function loadVendorPayouts(vId: number) {
    try {
      const payouts = await fetchPayouts(vId);
      setVendorPayouts(payouts);
    } catch (e) {
      console.warn("Erreur chargement reversements", e);
    }
  }

  useEffect(() => {
    if (selectedVendorId) {
      loadVendorPayouts(selectedVendorId);
      setLastGeneratedPayout(null);
    }
  }, [selectedVendorId]);

  async function handleCreatePayout() {
    if (!selectedVendor) return;
    if (unreversedDeliveredParcels.length === 0) {
      alert("Aucun colis en attente de reversement pour ce donneur d'ordre.");
      return;
    }
    if (netDueToVendor < 0) {
      alert(
        `Les frais de livraison dépassent le COD disponible de ${Math.abs(netDueToVendor).toLocaleString("fr-FR")} Ar. `
        + "Le solde est reporté et sera compensé par un prochain reversement.",
      );
      return;
    }
    setPayoutSubmitting(true);
    try {
      const res = await createPayout({
        vendor_id: selectedVendor.id,
        parcel_ids: unreversedDeliveredParcels.map((p) => p.id),
        payment_mode: payoutMode,
        payment_reference: payoutReference.trim() || undefined,
        notes: `Reversement officiel émis le ${new Date().toLocaleDateString("fr-FR")}`,
      });
      setLastGeneratedPayout(res);
      await loadData();
      await loadVendorPayouts(selectedVendor.id);
    } catch (err: any) {
      alert(err.message || "Erreur lors de la validation du reversement.");
    } finally {
      setPayoutSubmitting(false);
    }
  }

  async function handleCreateVendor(e: React.FormEvent) {
    e.preventDefault();
    if (!formName.trim()) {
      alert("Le nom de l'expéditeur est obligatoire.");
      return;
    }
    setFormSubmitting(true);
    try {
      const newV = await createVendor({
        nom: formName.trim(),
        type_expediteur: formType,
        telephone: formPhone.trim() || undefined,
        adresse: formAddress.trim() || undefined,
        email: formEmail.trim() || undefined,
        contact_responsable: formContact.trim() || undefined,
        nif_stat: formNifStat.trim() || undefined,
        modalite_paiement: formPaymentTerms,
      });
      setIsNewVendorModalOpen(false);
      resetForm();
      await loadData();
      if (newV?.id) setSelectedVendorId(newV.id);
    } catch (err: any) {
      alert(err.message || "Erreur lors de la création de l'expéditeur.");
    } finally {
      setFormSubmitting(false);
    }
  }

  async function handleUpdateVendor(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedVendorId) return;
    setFormSubmitting(true);
    try {
      await updateVendor(selectedVendorId, {
        nom: formName.trim(),
        type_expediteur: formType,
        telephone: formPhone.trim() || undefined,
        adresse: formAddress.trim() || undefined,
        email: formEmail.trim() || undefined,
        contact_responsable: formContact.trim() || undefined,
        nif_stat: formNifStat.trim() || undefined,
        modalite_paiement: formPaymentTerms,
      });
      setIsEditModalOpen(false);
      await loadData();
    } catch (err: any) {
      alert(err.message || "Erreur lors de la mise à jour.");
    } finally {
      setFormSubmitting(false);
    }
  }

  function resetForm() {
    setFormName("");
    setFormType("CYBERMARCHAND");
    setFormPhone("");
    setFormAddress("");
    setFormEmail("");
    setFormContact("");
    setFormNifStat("");
    setFormPaymentTerms("COMPTANT");
  }

  function openEditModal(v: Vendor) {
    setFormName(v.nom);
    setFormType(v.type_expediteur || "CYBERMARCHAND");
    setFormPhone(v.telephone || "");
    setFormAddress(v.adresse || "");
    setFormEmail(v.email || "");
    setFormContact(v.contact_responsable || "");
    setFormNifStat(v.nif_stat || "");
    setFormPaymentTerms(v.modalite_paiement || "COMPTANT");
    setIsEditModalOpen(true);
  }

  // Le relevé d'un expéditeur ne disparaît jamais, versé ou non : le reversement peut être retiré des jours
  // plus tard et validé à ce moment-là. Tous les expéditeurs ayant des colis restent donc listés ;
  // la date de travail sert seulement à repérer ceux du jour (affichés en premier).
  const vendorsDuJour = new Set(scheduledParcels.map((parcel) => parcel.vendor_id));
  const vendorsWithParcels = new Set(parcels.map((parcel) => parcel.vendor_id));
  vendorsDuJour.forEach((id) => vendorsWithParcels.add(id));
  const selectedDateLabel = selectedDate
    ? new Date(`${selectedDate}T00:00:00`).toLocaleDateString("fr-FR")
    : "toutes dates";

  const filteredVendors = vendors.filter((v) => {
    if (!vendorsWithParcels.has(v.id)) return false;
    if (selectedType !== "ALL" && v.type_expediteur !== selectedType) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const n = (v.nom || "").toLowerCase();
      const t = (v.telephone || "").toLowerCase();
      const c = (v.contact_responsable || "").toLowerCase();
      return n.includes(q) || t.includes(q) || c.includes(q);
    }
    return true;
  }).sort((a, b) => Number(vendorsDuJour.has(b.id)) - Number(vendorsDuJour.has(a.id)));

  const selectedVendor = filteredVendors.find((v) => v.id === selectedVendorId) || filteredVendors[0];

  useEffect(() => {
    if (selectedVendor?.id !== selectedVendorId) {
      setSelectedVendorId(selectedVendor?.id ?? null);
    }
  }, [selectedVendor, selectedVendorId]);

  // Vendor statistics
  const vendorParcels = parcels.filter((p) => p.vendor_id === selectedVendor?.id);
  const vendorParcelsForDate = scheduledParcels.filter((p) => p.vendor_id === selectedVendor?.id);
  const totalVolume = vendorParcels.length;
  const deliveredParcels = vendorParcels.filter((p) =>
    ["LIVRE", "ENCAISSE", "LIVRE_ENCAISSE", "CLOTURE_CAISSE"].includes(p.status)
  );
  // Colis à solder : livrés non reversés + refusés dont les frais restent à récupérer chez l'expéditeur
  // (même sélection que le backend, payout_use_cases.get_pending_payouts).
  const unreversedDeliveredParcels = vendorParcels.filter((p) => {
    if (p.remittance_id || p.remittance_status === "REVERSE") return false;
    if (deliveredParcels.includes(p)) return true;
    return ["ANNULE_RETOUR", "RETOUR_BOUTIQUE"].includes(p.status)
      && calculateVendorPayoutBreakdown(p).feeToRecover > 0;
  });
  // Relevé imprimé = relevé JOURNALIER : les colis de la date de travail + ceux encore à solder (reportés d'un
  // jour précédent, car ils sont dans les totaux validés). Les colis déjà reversés d'une autre date en sortent.
  // Le versement est daté du jour réel de validation : « livré samedi, versé lundi » reste tracé colis par colis.
  const idsDuJour = new Set(vendorParcelsForDate.map((p) => p.id));
  const idsASolder = new Set(unreversedDeliveredParcels.map((p) => p.id));
  // Vente partielle : le colis reste au relevé, même déjà reversé, tant que les articles non pris ne sont pas
  // rendus — sinon le total « à vous retourner » porte sur un colis absent de la liste.
  const idsARendre = new Set(
    vendorParcels.filter((p) => (p.montant_a_retourner || 0) > 0 && !p.marchandise_rendue_at).map((p) => p.id),
  );
  const releveParcels = vendorParcels.filter(
    (p) => idsDuJour.has(p.id) || idsASolder.has(p.id) || idsARendre.has(p.id),
  );
  const deliveredReleve = releveParcels.filter((p) =>
    ["LIVRE", "ENCAISSE", "LIVRE_ENCAISSE", "CLOTURE_CAISSE"].includes(p.status),
  );
  const payoutDuColis = new Map<number, Payout>();
  vendorPayouts.forEach((po) => (po.colis || []).forEach((c) => payoutDuColis.set(c.id, po)));
  const dateFr = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("fr-FR");
  const libelleVerse = (p: Parcel) => {
    const po = payoutDuColis.get(p.id);
    return po ? `Versé le ${dateFr(po.date_reversement)} (${po.reference_reversement})` : "Déjà reversé";
  };
  const deliveredCount = deliveredParcels.length;
  const successRate = totalVolume > 0 ? ((deliveredCount / totalVolume) * 100).toFixed(1) : "0.0";

  // Financial reconciliation for vendor
  // For Cybermarchand: Net à reverser = Total COD perçu - Frais de livraison TMS (CDC §13.3)
  const totalCodCollected = unreversedDeliveredParcels.reduce(
    (sum, p) => sum + calculateVendorPayoutBreakdown(p).merchandiseToReverse,
    0,
  );
  const totalDeliveryFees = unreversedDeliveredParcels.reduce(
    (sum, p) => sum + calculateVendorPayoutBreakdown(p).feeToRecover,
    0,
  );
  // Inclut la marchandise payée par le client directement à la boutique (« Déjà réglé ») :
  // avant, ces montants n'apparaissaient pas (0 Ar alors que la caisse les affichait).
  const totalCodAlreadyReceivedByVendor = unreversedDeliveredParcels.reduce(
    (sum, p) => sum + calculateVendorPayoutBreakdown(p).vendorMerchandiseReceived + getVendorPrepaidCodAmount(p),
    0,
  );
  const totalFeesAlreadyReceivedByOperations = unreversedDeliveredParcels.reduce((sum, p) => {
    const split = calculateVendorPayoutBreakdown(p);
    return sum + split.courierFeeReceived + split.siegeFeeReceived;
  }, 0);
  const netDueToVendor = totalCodCollected - totalDeliveryFees;
  // Part des frais à récupérer qui vient des colis refusés (déjà incluse dans totalDeliveryFees).
  const refusedFeesToRecover = unreversedDeliveredParcels
    .filter((p) => ["ANNULE_RETOUR", "RETOUR_BOUTIQUE"].includes(p.status))
    .reduce((sum, p) => sum + calculateVendorPayoutBreakdown(p).feeToRecover, 0);
  // Vente partielle : marchandise non prise encore à rendre à l'expéditeur (au livreur ou au bureau).
  // Pour information : jamais comptée dans le net à reverser.
  const parcelsToReturn = vendorParcels.filter((p) => (p.montant_a_retourner || 0) > 0 && !p.marchandise_rendue_at);
  const totalToReturn = parcelsToReturn.reduce((sum, p) => sum + (p.montant_a_retourner || 0), 0);
  // Pour information (rapprochement) : COD et frais des colis annulés et refusés, jamais comptés ci-dessus
  // (les frais non perçus d'un refus restent, eux, dans « Frais TMS à récupérer »).
  const annulledParcels = releveParcels.filter((p) => estAnnule(p));
  const refusedParcels = releveParcels.filter((p) => ["ANNULE_RETOUR", "RETOUR_BOUTIQUE"].includes(p.status));
  const sommeInfo = (list: typeof vendorParcels) => ({
    cod: list.reduce((sum, p) => sum + (p.merchandise_amount || 0), 0),
    frais: list.reduce((sum, p) => sum + (p.delivery_fee || 0), 0),
  });
  const annulledInfo = sommeInfo(annulledParcels);
  const refusedInfo = sommeInfo(refusedParcels);

  const getCourierName = (parcel: Parcel) => {
    if (!parcel.courier_id) return "Non assigné";
    return couriers.find((courier) => courier.id === parcel.courier_id)?.name
      || `Livreur #${parcel.courier_id}`;
  };
  const sortByCourier = (items: Parcel[]) =>
    [...items].sort((a, b) => {
      const aUnassigned = !a.courier_id;
      const bUnassigned = !b.courier_id;
      if (aUnassigned !== bUnassigned) return aUnassigned ? 1 : -1;

      return (
        getCourierName(a).localeCompare(getCourierName(b), "fr", { sensitivity: "base" })
        || a.tracking_number.localeCompare(b.tracking_number, "fr", { numeric: true })
      );
    });
  const sortedVendorParcelsForDate = sortByCourier(vendorParcelsForDate);
  const sortedVendorParcels = sortByCourier(releveParcels);

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      <div className={`space-y-6 ${isStatementModalOpen ? "print:hidden" : ""}`}>
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-500/10 flex items-center justify-center text-blue-600 font-bold border border-blue-500/20">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-2xl font-black text-slate-900 tracking-tight">
              Écran 09 : CRM Donneurs d'Ordre & Répertoire Expéditeurs
            </h1>
            <p className="text-xs text-slate-500 font-medium">
              Gestion des cybermarchands, particuliers et entreprises partenaires, reversements et bordereaux financiers (CDC §9)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => loadData()}
            disabled={loading}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-xl transition border border-slate-200"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Actualiser</span>
          </button>
          {peut("expediteurs.gerer") && (<button
            onClick={() => {
              resetForm();
              setIsNewVendorModalOpen(true);
            }}
            className="flex items-center gap-2 px-4 py-2 text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white rounded-xl transition shadow-md shadow-blue-600/20"
          >
            <PlusCircle className="w-4 h-4" />
            <span>Nouveau Donneur d'Ordre</span>
          </button>)}
        </div>
      </div>

      {/* Main Grid: Directory + Detail Card */}
      <div className="space-y-6">
        {/* Top: searchable vendor directory */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center gap-3 bg-slate-50/50">
            <div className="relative xl:w-72 shrink-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Rechercher par nom, téléphone..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-200 rounded-xl outline-none focus:border-blue-500 bg-white"
                data-cy="vendor-directory-search"
              />
            </div>

            {/* Type Filter Buttons */}
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: "ALL", label: "Tous" },
                { id: "CYBERMARCHAND", label: "Boutiques" },
                { id: "ENTREPRISE", label: "Entreprises" },
                { id: "PARTICULIER", label: "Particuliers" },
              ].map((t) => (
                <button
                  key={t.id}
                  onClick={() => setSelectedType(t.id)}
                  className={`py-2 px-3 shrink-0 text-[10px] font-bold rounded-lg transition text-center ${
                    selectedType === t.id
                      ? "bg-blue-600 text-white shadow-sm"
                      : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
                  }`}
                  data-cy={`vendor-type-${t.id}`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* Vendors list */}
          <div className="px-4 pt-3 text-[11px] font-semibold text-slate-500">
            {loading
              ? "Recherche des colis..."
              : `${filteredVendors.length} expéditeur(s) avec colis — ${vendorsDuJour.size} du jour (${selectedDateLabel})`}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 p-3 bg-white" data-cy="vendor-directory-list">
            {filteredVendors.map((v) => {
              const isSelected = selectedVendor?.id === v.id;
              let icon = <ShoppingBag className="w-4 h-4 text-blue-600" />;
              let badgeBg = "bg-blue-50 text-blue-700 border-blue-200";

              if (v.type_expediteur === "ENTREPRISE") {
                icon = <Building2 className="w-4 h-4 text-indigo-600" />;
                badgeBg = "bg-indigo-50 text-indigo-700 border-indigo-200";
              } else if (v.type_expediteur === "PARTICULIER") {
                icon = <User className="w-4 h-4 text-emerald-600" />;
                badgeBg = "bg-emerald-50 text-emerald-700 border-emerald-200";
              }

              return (
                <div
                  key={v.id}
                  onClick={() => setSelectedVendorId(v.id)}
                  className={`min-w-0 p-3 cursor-pointer transition flex items-start justify-between gap-2 rounded-xl border ${
                    isSelected
                      ? "bg-blue-50/70 border-blue-500 ring-1 ring-blue-200"
                      : "bg-slate-50/60 border-slate-200 hover:border-blue-300 hover:bg-slate-50"
                  }`}
                  data-cy={`vendor-card-${v.id}`}
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div className="p-2 rounded-xl bg-slate-100 border border-slate-200 mt-0.5">
                      {icon}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h4 className="text-xs font-bold text-slate-900 truncate" title={v.nom}>
                        {v.nom}
                        {vendorsDuJour.has(v.id) && (
                          <span className="ml-1.5 align-middle text-[8px] font-bold px-1 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200">
                            Du jour
                          </span>
                        )}
                      </h4>
                      <p className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                        <Phone className="w-3 h-3 text-slate-400" />
                        <span>{v.telephone || "N/A"}</span>
                      </p>
                      {v.adresse && (
                        <p className="text-[10px] text-slate-400 flex items-center gap-1 mt-0.5 truncate max-w-[150px]">
                          <MapPin className="w-2.5 h-2.5" />
                          <span>{v.adresse}</span>
                        </p>
                      )}
                    </div>
                  </div>

                  <span className={`shrink-0 max-w-[105px] truncate text-[8px] font-bold px-1.5 py-0.5 rounded-full border ${badgeBg}`} title={v.type_expediteur || "BOUTIQUE"}>
                    {v.type_expediteur || "BOUTIQUE"}
                  </span>
                </div>
              );
            })}
            {filteredVendors.length === 0 && (
              <div className="w-full p-8 text-center text-slate-400 text-xs">
                {loading
                  ? "Chargement des expéditeurs..."
                  : `Aucun expéditeur avec colis — ${selectedDateLabel}.`}
              </div>
            )}
          </div>
        </div>

        {/* Full width: Vendor profile and parcel history */}
        <div className="space-y-6">
          {selectedVendor ? (
            <>
              {/* Profile Card */}
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 xl:p-5 grid grid-cols-1 xl:grid-cols-12 gap-4 xl:gap-5 items-center">
                <div className="xl:col-span-3 flex xl:flex-col 2xl:flex-row items-center xl:items-start 2xl:items-center gap-3 min-w-0">
                  <div className="w-11 h-11 shrink-0 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center font-black border border-blue-200 text-lg">
                    {selectedVendor.nom.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <span className="text-[9px] font-bold uppercase tracking-wider text-blue-600">
                      {selectedVendor.type_expediteur || "CYBERMARCHAND"}
                    </span>
                    <h2 className="text-base font-black text-slate-900 leading-tight truncate" title={selectedVendor.nom}>
                      {selectedVendor.nom}
                    </h2>
                    <p className="text-[10px] text-slate-500 font-medium mt-0.5">
                      Modalité : <strong>{selectedVendor.modalite_paiement}</strong>
                    </p>
                  </div>
                  <div className="flex xl:flex-col 2xl:flex-row gap-1.5 shrink-0">
                    {peut("expediteurs.gerer") && (<button
                      onClick={() => openEditModal(selectedVendor)}
                      className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition border border-slate-200 text-[10px] font-semibold flex items-center gap-1"
                      title="Modifier les coordonnées"
                    >
                      <Edit2 className="w-3 h-3" />
                      <span>Modifier</span>
                    </button>)}
                    <button
                      data-cy="open-vendor-statement"
                      onClick={() => setIsStatementModalOpen(true)}
                      className="p-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg transition text-[10px] font-bold flex items-center gap-1 shadow-sm whitespace-nowrap"
                    >
                      <FileText className="w-3 h-3" />
                      <span>Relevé de Compte</span>
                    </button>
                  </div>
                </div>

                {/* Contact & Administrative Details */}
                <div className="xl:col-span-4 grid grid-cols-1 2xl:grid-cols-2 gap-x-3 gap-y-1.5 text-[10px] border-y xl:border-y-0 xl:border-x border-slate-100 py-3 xl:py-0 xl:px-4 min-w-0">
                  <div className="flex items-center gap-1.5 text-slate-700 min-w-0">
                    <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="truncate">Tél. <strong>{selectedVendor.telephone || "Non renseigné"}</strong></span>
                  </div>
                  <div className="flex items-center gap-1.5 text-slate-700 min-w-0">
                    <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="truncate">Référent <strong>{selectedVendor.contact_responsable || "Non renseigné"}</strong></span>
                  </div>
                  <div className="flex items-center gap-1.5 text-slate-700 min-w-0">
                    <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="truncate" title={selectedVendor.adresse || "Non renseignée"}>
                      Adresse <strong>{selectedVendor.adresse || "Non renseignée"}</strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-slate-700 min-w-0">
                    <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="truncate">NIF / STAT <strong>{selectedVendor.nif_stat || "N/A"}</strong></span>
                  </div>
                  <div className="flex items-center gap-1.5 text-slate-700 min-w-0">
                    <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="truncate">Email <strong>{selectedVendor.email || "Non renseigné"}</strong></span>
                  </div>
                  <div className="flex items-center gap-1.5 text-slate-700 min-w-0">
                    <Wallet className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="truncate">Conditions <strong>{selectedVendor.modalite_paiement}</strong></span>
                  </div>
                </div>

                {/* Volume & Delivery Performance */}
                <div className="xl:col-span-5 grid grid-cols-3 gap-2 min-w-0">
                  <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200 min-w-0">
                    <span className="block text-[8px] sm:text-[9px] font-bold text-slate-400 uppercase truncate">Volume Confié</span>
                    <p className="text-base sm:text-lg font-black text-slate-900 mt-1 truncate">{totalVolume} Colis</p>
                    <p className="text-[9px] text-slate-500 mt-0.5 truncate">Historique total</p>
                  </div>
                  <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200 min-w-0">
                    <span className="block text-[8px] sm:text-[9px] font-bold text-slate-400 uppercase truncate">Taux de Succès</span>
                    <p className="text-base sm:text-lg font-black text-emerald-600 mt-1 truncate">{successRate} %</p>
                    <p className="text-[9px] text-slate-500 mt-0.5 truncate">{deliveredCount} livrés & encaissés</p>
                  </div>
                  <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200 min-w-0">
                    <span className="block text-[8px] sm:text-[9px] font-bold text-slate-400 uppercase truncate">Fonds COD</span>
                    <p className="text-base sm:text-lg font-black text-blue-700 mt-1 truncate">
                      {totalCodCollected.toLocaleString("fr-FR")} Ar
                    </p>
                    <p className="text-[9px] text-slate-500 mt-0.5 truncate">Marchandise encaissée</p>
                  </div>
                </div>
              </div>

              {/* Recent Parcels by Vendor */}
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="p-4 border-b border-slate-200 flex items-center justify-between">
                  <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                    <Clock className="w-4 h-4 text-slate-500" />
                    Colis de la date — {selectedDateLabel}
                  </h3>
                  <span className="text-xs text-slate-500 font-semibold">{vendorParcelsForDate.length} colis</span>
                </div>

                <div className="overflow-y-auto max-h-[420px]" data-cy="vendor-parcels-table">
                  <ColumnChooser storageKey="crm-1"><Paginated items={sortedVendorParcelsForDate}>{(lignes) => (
<table className="w-full text-left text-sm">
                    <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500 font-bold uppercase tracking-wider border-b border-slate-200">
                      <tr>
                        <th className="px-4 py-2.5">Bordereau</th>
                        <th className="px-4 py-2.5">Destinataire</th>
                        <th className="px-4 py-2.5">Lieu / Quartier Précis</th>
                        <th className="px-4 py-2.5">Livreur</th>
                        <th className="px-4 py-2.5 text-right">Marchandise</th>
                        <th className="px-4 py-2.5 text-center">Statut</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {lignes.map((p) => {
                        const isProvince = p.flux_type === "PROVINCE" || (p.axis && p.axis.includes("PROV"));
                        return (
                          <tr
                            key={p.id}
                            data-cy={`vendor-delivery-parcel-row-${p.id}`}
                            className="hover:bg-slate-50 transition-colors"
                          >
                            <td className="px-4 py-2.5 font-mono font-bold text-slate-900 whitespace-nowrap">
                              {p.tracking_number}
                            </td>
                            <td className="px-4 py-2.5">
                              <span className="font-semibold text-slate-800 block text-xs">
                                {p.recipient_name || "Client"}
                              </span>
                              {p.recipient_phone && (
                                <span className="text-[10px] text-slate-400 font-mono block">
                                  {p.recipient_phone}
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-2.5">
                              <span className="text-xs font-bold text-slate-800 block leading-tight" title={p.delivery_address}>
                                {p.delivery_address || "Lieu non précisé"}
                              </span>
                              <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500 mt-0.5">
                                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                  isProvince ? "bg-purple-500" : "bg-blue-500"
                                }`} />
                                <span>
                                  {isProvince
                                    ? "Gare / Province"
                                    : (p.axis_label || p.axis?.replace("AXE_", "").replace(/_/g, " ") || "Axe Urbain")}
                                </span>
                              </span>
                            </td>
                            <td className="px-4 py-2.5">
                              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 whitespace-nowrap">
                                <Truck className="w-3.5 h-3.5 text-slate-400" />
                                {getCourierName(p)}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 text-right font-bold text-slate-900 whitespace-nowrap">
                              {p.merchandise_amount.toLocaleString("fr-FR")} Ar
                            </td>
                            <td className="px-4 py-2.5 text-center whitespace-nowrap">
                              <span className={`px-2 py-0.5 text-[10px] font-bold rounded-full border ${
                                ["LIVRE", "ENCAISSE", "LIVRE_ENCAISSE", "CLOTURE_CAISSE"].includes(p.status)
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                  : p.status === "REPORTE"
                                  ? "bg-amber-50 text-amber-700 border-amber-200"
                                  : p.status === "ANNULE_RETOUR" || p.status === "RETOUR_BOUTIQUE"
                                  ? "bg-rose-50 text-rose-700 border-rose-200"
                                  : "bg-slate-100 text-slate-700 border-slate-200"
                              }`}>
                                {p.status}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                      {vendorParcelsForDate.length === 0 && (
                        <tr>
                          <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                            Aucun colis pour cet expéditeur à cette date.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
)}</Paginated></ColumnChooser>
                </div>
              </div>

              {/* Historique des Reversements Effectués */}
              {vendorPayouts.length > 0 && (
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                  <div className="p-4 border-b border-slate-200 flex items-center justify-between bg-emerald-50/40">
                    <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                      <Wallet className="w-4 h-4 text-emerald-600" />
                      Historique des Reversements Validés ({vendorPayouts.length})
                    </h3>
                  </div>

                  <div className="overflow-x-auto max-h-56">
                    <ColumnChooser storageKey="crm-2"><table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-500 font-bold uppercase tracking-wider border-b border-slate-200">
                        <tr>
                          <th className="px-4 py-2">Bordereau Référence</th>
                          <th className="px-4 py-2">Date</th>
                          <th className="px-4 py-2">Mode & Preuve</th>
                          <th className="px-4 py-2 text-center">Colis</th>
                          <th className="px-4 py-2 text-right">Net Versé</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {vendorPayouts.map((pay) => (
                          <tr key={pay.id} className="hover:bg-slate-50">
                            <td className="px-4 py-2 font-mono font-bold text-blue-900">{pay.reference_reversement}</td>
                            <td className="px-4 py-2 text-slate-600">{pay.date_reversement}</td>
                            <td className="px-4 py-2 text-slate-700">
                              <span className="font-semibold">{pay.mode_reglement}</span>
                              {pay.reference_preuve && (
                                <span className="text-[10px] text-slate-400 block font-mono">{pay.reference_preuve}</span>
                              )}
                            </td>
                            <td className="px-4 py-2 text-center font-bold text-slate-800">{pay.nombre_colis}</td>
                            <td className="px-4 py-2 text-right font-black text-emerald-600">{pay.solde_net_verse_formatted}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table></ColumnChooser>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-12 text-center text-slate-400">
              <Users className="w-12 h-12 text-slate-300 mx-auto mb-2" />
              <p className="font-bold text-sm">Sélectionnez un donneur d'ordre</p>
              <p className="text-xs text-slate-400 mt-1">La fiche récapitulative et les reversements apparaîtront ici.</p>
            </div>
          )}
        </div>
      </div>

      {/* MODAL 1 : Nouveau Donneur d'Ordre */}
      {isNewVendorModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-lg rounded-2xl border border-slate-200 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="p-5 border-b border-slate-200 flex items-center justify-between bg-blue-50/50">
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5 text-blue-600" />
                <h3 className="text-base font-black text-slate-900">
                  Enregistrement d'un Nouveau Donneur d'Ordre
                </h3>
              </div>
              <button onClick={() => setIsNewVendorModalOpen(false)} className="text-slate-400 hover:text-slate-600 p-1">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateVendor} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Nom / Raison Sociale : *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="ex: Mod'Tanà Boutique"
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    className="w-full text-xs font-bold border border-slate-200 rounded-xl px-3 py-2 outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Catégorie :
                  </label>
                  <select
                    value={formType}
                    onChange={(e) => setFormType(e.target.value)}
                    className="w-full text-xs font-semibold border border-slate-200 rounded-xl px-3 py-2 outline-none focus:border-blue-500 bg-white"
                  >
                    <option value="CYBERMARCHAND">Cybermarchand / E-Commerce</option>
                    <option value="ENTREPRISE">Entreprise / B2B</option>
                    <option value="PARTICULIER">Particulier</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Modalité de Paiement :
                  </label>
                  <select
                    value={formPaymentTerms}
                    onChange={(e) => setFormPaymentTerms(e.target.value)}
                    className="w-full text-xs font-semibold border border-slate-200 rounded-xl px-3 py-2 outline-none focus:border-blue-500 bg-white"
                  >
                    <option value="COMPTANT">Comptant à la livraison</option>
                    <option value="FACTURE_MENSUELLE">Facturation Fin de Mois</option>
                    <option value="PREPAYE">Compte Prépayé</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Téléphone Principal :
                  </label>
                  <input
                    type="tel"
                    maxLength={10}
                    placeholder="0340000000"
                    value={formPhone}
                    onChange={(e) => setFormPhone(sanitizePhoneInput(e.target.value))}
                    className="w-full text-xs font-mono border border-slate-200 rounded-xl px-3 py-2 outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Contact / Référent :
                  </label>
                  <input
                    type="text"
                    placeholder="Nom du gérant"
                    value={formContact}
                    onChange={(e) => setFormContact(e.target.value)}
                    className="w-full text-xs border border-slate-200 rounded-xl px-3 py-2 outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Adresse / Box / Pavillon :
                </label>
                <input
                  type="text"
                  placeholder="ex: Box 14 Pavillon Analakely"
                  value={formAddress}
                  onChange={(e) => setFormAddress(e.target.value)}
                  className="w-full text-xs border border-slate-200 rounded-xl px-3 py-2 outline-none focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Email :
                  </label>
                  <input
                    type="email"
                    placeholder="contact@boutique.mg"
                    value={formEmail}
                    onChange={(e) => setFormEmail(e.target.value)}
                    className="w-full text-xs border border-slate-200 rounded-xl px-3 py-2 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    NIF / STAT :
                  </label>
                  <input
                    type="text"
                    placeholder="Numéro fiscal"
                    value={formNifStat}
                    onChange={(e) => setFormNifStat(e.target.value)}
                    className="w-full text-xs border border-slate-200 rounded-xl px-3 py-2 outline-none"
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsNewVendorModalOpen(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={formSubmitting}
                  className="px-5 py-2 text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white rounded-xl transition shadow-md shadow-blue-600/20"
                >
                  {formSubmitting ? "Enregistrement..." : "Créer le Donneur d'Ordre"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2 : Modification */}
      {isEditModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-lg rounded-2xl border border-slate-200 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="p-5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-2">
                <Edit2 className="w-5 h-5 text-slate-700" />
                <h3 className="text-base font-black text-slate-900">
                  Modifier les Coordonnées de l'Expéditeur
                </h3>
              </div>
              <button onClick={() => setIsEditModalOpen(false)} className="text-slate-400 hover:text-slate-600 p-1">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleUpdateVendor} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Nom / Raison Sociale :
                </label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  className="w-full text-xs font-bold border border-slate-200 rounded-xl px-3 py-2 outline-none focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Téléphone :
                  </label>
                  <input
                    type="tel"
                    maxLength={10}
                    placeholder="0340000000"
                    value={formPhone}
                    onChange={(e) => setFormPhone(sanitizePhoneInput(e.target.value))}
                    className="w-full text-xs font-mono border border-slate-200 rounded-xl px-3 py-2 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Modalité de Paiement :
                  </label>
                  <select
                    value={formPaymentTerms}
                    onChange={(e) => setFormPaymentTerms(e.target.value)}
                    className="w-full text-xs font-semibold border border-slate-200 rounded-xl px-3 py-2 outline-none bg-white"
                  >
                    <option value="COMPTANT">Comptant</option>
                    <option value="FACTURE_MENSUELLE">Facturation Mensuelle</option>
                    <option value="PREPAYE">Prépayé</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Adresse :
                </label>
                <input
                  type="text"
                  value={formAddress}
                  onChange={(e) => setFormAddress(e.target.value)}
                  className="w-full text-xs border border-slate-200 rounded-xl px-3 py-2 outline-none"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsEditModalOpen(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={formSubmitting}
                  className="px-5 py-2 text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white rounded-xl transition shadow-sm"
                >
                  {formSubmitting ? "Mise à jour..." : "Enregistrer les Modifications"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      </div>

      {/* MODAL 3 : Bordereau de Reversement & Relevé Financier */}
      {isStatementModalOpen && selectedVendor && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 print:p-0 print:static print:inset-auto print:bg-transparent print:block print:overflow-visible">
          <div data-cy="vendor-statement-modal" className="bg-white w-full max-w-[96vw] 2xl:max-w-7xl min-w-0 rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[92vh] print:max-h-none print:h-auto print:overflow-visible print:border-none print:shadow-none print:rounded-none print:static print:w-full">
            
            {/* Header Modal Bar (Screen only) */}
            <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-white text-slate-900 print:hidden shrink-0">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-blue-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  Facture / Bordereau de Reversement Financier
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsStatementModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-100 transition cursor-pointer"
                title="Fermer la fenêtre"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Document Content (Scrollable on Screen, Full Multi-page Flow on Print) */}
            <div className="min-w-0 p-5 sm:p-6 overflow-y-auto space-y-5 text-xs print:px-0 print:py-0 print:mx-auto print:max-w-[190mm] print:overflow-visible print:space-y-3 print:text-[9px]">
              
              {/* Document Header (Company Settings & Donneur d'Ordre) */}
              <div className="flex flex-wrap justify-between items-start gap-3 border-b border-slate-200 pb-4 print:pb-2.5 print:border-slate-300">
                <div className="min-w-0 flex-1 break-words">
                  <h4 className="text-base print:text-sm font-black text-slate-900 tracking-tight flex items-center gap-1.5">
                    <span>{company.company_name || company.app_name}</span>
                  </h4>
                  {company.app_name && company.app_name !== company.company_name && (
                    <p className="text-[11px] print:text-[8.5px] text-slate-600">{company.app_name}</p>
                  )}
                  {company.address && (
                    <p className="text-[11px] print:text-[8.5px] text-slate-600">{company.address}</p>
                  )}
                  {(company.phone || company.email) && (
                    <p className="text-[11px] print:text-[8.5px] text-slate-600">
                      {[company.phone && `Tél : ${company.phone}`, company.email]
                        .filter(Boolean)
                        .join(" • ")}
                    </p>
                  )}
                  <p className="text-[10px] print:text-[8px] text-slate-600">
                    NIF : {company.nif} • STAT : {company.stat}
                    {company.rcs && ` • RCS : ${company.rcs}`}
                    {company.cif && ` • CIF : ${company.cif}`}
                  </p>
                  {company.website && (
                    <p className="text-[10px] print:text-[8px] text-slate-600">{company.website}</p>
                  )}
                  <p className="text-[10px] print:text-[8px] text-slate-400 mt-1">
                    Émis le {new Date().toLocaleDateString("fr-FR")} à {new Date().toLocaleTimeString("fr-FR", { hour: '2-digit', minute: '2-digit' })}
                  </p>
                </div>
                <div className="min-w-0 max-w-full sm:max-w-[45%] text-right break-words">
                  <span className="text-[10px] print:text-[8px] font-bold text-slate-400 uppercase tracking-wider block">
                    Destinataire Donneur d'Ordre
                  </span>
                  <h4 className="text-base print:text-sm font-black text-blue-900 print:text-black">{selectedVendor.nom}</h4>
                  <p className="text-[11px] print:text-[8.5px] text-slate-600">{selectedVendor.adresse || "Antananarivo"}</p>
                  <p className="text-[11px] print:text-[8.5px] text-slate-600 font-mono">Tél : {selectedVendor.telephone}</p>
                  {selectedVendor.contact_responsable && (
                    <p className="text-[11px] print:text-[8.5px] text-slate-600">
                      Référent : {selectedVendor.contact_responsable}
                    </p>
                  )}
                  {selectedVendor.email && (
                    <p className="text-[11px] print:text-[8.5px] text-slate-600">{selectedVendor.email}</p>
                  )}
                  {selectedVendor.nif_stat && (
                    <p className="text-[10px] print:text-[8px] text-slate-600">
                      NIF / STAT : {selectedVendor.nif_stat}
                    </p>
                  )}
                  <span className="inline-block mt-0.5 text-[9px] print:text-[7.5px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 print:border-slate-300">
                    Modalité : {selectedVendor.modalite_paiement}
                  </span>
                </div>
              </div>

              {/* Parcels Table Section */}
              <div>
                <div className="flex flex-wrap items-start justify-between gap-2 mb-2">
                  <h5 className="min-w-0 font-bold text-slate-800 uppercase tracking-wider text-[11px] print:text-[9px]">
                    Relevé Détaillé des Colis du {selectedDateLabel} (Urbains & Province)
                  </h5>
                  <div className="flex flex-wrap items-center gap-2 text-[10px] print:text-[8px]">
                    <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold print:bg-transparent print:border-slate-300 print:text-black">
                      ✓ {deliveredReleve.length} Livré(s) & Encaissé(s)
                    </span>
                    <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 font-semibold print:bg-transparent print:border-slate-300 print:text-black">
                      ⚠️ {releveParcels.length - deliveredReleve.length} Non Livré(s) (Report / Annulé)
                    </span>
                  </div>
                </div>

                {/* Table Container - Fits nicely on screen, 100% width on A4 print */}
                <div data-cy="vendor-remittance-table-container" className="overflow-x-auto rounded-xl border border-slate-200 print:border-slate-300 print:overflow-visible">
                  <table className="w-full table-fixed text-left text-xs print:text-[8.5px] border-collapse">
                    <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px] print:text-[8px] print:bg-slate-100 print:table-header-group">
                      <tr className="border-b border-slate-200 print:border-slate-300">
                        <th className="px-2.5 py-2 print:py-1 print:px-1.5 w-[11%] whitespace-nowrap">Bordereau</th>
                        <th className="px-2.5 py-2 print:py-1 print:px-1.5 w-[16%]">Destinataire & Tél</th>
                        <th className="px-2.5 py-2 print:py-1 print:px-1.5 w-[17%]">Destination / Axe</th>
                        <th className="px-2.5 py-2 print:py-1 print:px-1.5 w-[10%]">Livreur</th>
                        <th className="px-2.5 py-2 print:py-1 print:px-1.5 w-[14%]">Statut & Motif</th>
                        <th className="px-2.5 py-2 print:py-1 print:px-1.5 w-[10%] text-right whitespace-nowrap">Marchandise</th>
                        <th className="px-2.5 py-2 print:py-1 print:px-1.5 w-[10%] text-right whitespace-nowrap">Frais TMS</th>
                        <th className="px-2.5 py-2 print:py-1 print:px-1.5 w-[12%] text-right whitespace-nowrap">À Reverser</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 print:divide-slate-200">
                      {sortedVendorParcels.map((p) => {
                        const isDelivered = ["LIVRE", "ENCAISSE", "LIVRE_ENCAISSE", "CLOTURE_CAISSE"].includes(p.status);
                        const isProvince = p.flux_type === "PROVINCE" || p.axis.includes("PROV");
                        const payoutBreakdown = calculateVendorPayoutBreakdown(p);
                        const parcelNetDue = payoutBreakdown.netToVendor;
                        // Non livré et non refusé (en dépôt, en tournée, reporté) : aucun argent perçu
                        // (avant : « À reverser : 60 000 Ar, reçu par : Livreur » sur un colis en dépôt).
                        const isAnnule = estAnnule(p);
                        const isEnAttente = !isDelivered && !isAnnule && !["ANNULE_RETOUR", "RETOUR_BOUTIQUE"].includes(p.status);
                        const codRegleBoutique = getVendorPrepaidCodAmount(p);
                        const isAlreadyRemitted = Boolean(p.remittance_id) || p.remittance_status === "REVERSE";
                        const isDirectSenderPaid = p.payment_method === "MVOLA" && (
                          (p.observation && p.observation.toLowerCase().includes("direct")) ||
                          (p.incident_reason && p.incident_reason.toLowerCase().includes("direct"))
                        );

                        return (
                          <tr
                            key={p.id}
                            data-cy={`vendor-remittance-parcel-row-${p.id}`}
                            className={`${!isDelivered ? "bg-amber-50/30 print:bg-transparent" : ""} print:break-inside-avoid hover:bg-slate-50/50 transition-colors`}
                          >
                            <td className="px-2.5 py-2 print:py-1 print:px-1.5 font-mono font-bold text-slate-900 whitespace-nowrap text-xs print:text-[8.5px]">
                              {p.tracking_number}
                            </td>
                            <td className="px-2.5 py-2 print:py-1 print:px-1.5">
                              <span className="font-semibold text-slate-800 block text-xs print:text-[8.5px]">
                                {p.recipient_name || "Client"}
                              </span>
                              <span className="text-[10px] print:text-[7.5px] text-slate-500 font-mono whitespace-nowrap block">
                                {p.recipient_phone}
                              </span>
                            </td>
                            <td className="px-2.5 py-2 print:py-1 print:px-1.5">
                              <span className="text-[11px] print:text-[8px] text-slate-700 block leading-tight" title={p.delivery_address}>
                                {p.delivery_address}
                              </span>
                              <span className={`inline-block text-[9px] print:text-[7px] font-bold px-1 rounded mt-0.5 ${
                                isProvince ? "bg-purple-100 text-purple-700 print:bg-transparent print:border print:border-slate-300 print:text-black" : "bg-blue-100 text-blue-700 print:bg-transparent print:border print:border-slate-300 print:text-black"
                              }`}>
                                {isProvince ? "Province" : p.axis_label || p.axis}
                              </span>
                            </td>
                            <td className="px-2.5 py-2 print:py-1 print:px-1.5 break-words">
                              <span className="inline-flex items-start gap-1 text-[11px] print:text-[8px] font-semibold text-slate-700">
                                <Truck className="w-3 h-3 text-slate-400 shrink-0" />
                                {getCourierName(p)}
                              </span>
                            </td>
                            <td className="px-2.5 py-2 print:py-1 print:px-1.5">
                              {isDelivered ? (
                                <span className="inline-flex items-center gap-1 text-[10px] print:text-[7.5px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 whitespace-nowrap print:bg-transparent print:border-slate-300 print:text-black">
                                  ✓ Livré & Encaissé
                                </span>
                              ) : (
                                <div>
                                  <span className={`inline-flex items-center gap-1 text-[10px] print:text-[7.5px] font-bold px-1.5 py-0.5 rounded border whitespace-nowrap ${
                                    p.status === "REPORTE"
                                      ? "bg-amber-100 text-amber-800 border-amber-200 print:bg-transparent print:border-slate-300 print:text-black"
                                      : p.status === "ANNULE_RETOUR"
                                      ? "bg-rose-100 text-rose-800 border-rose-200 print:bg-transparent print:border-slate-300 print:text-black"
                                      : p.status === "ANNULE"
                                      ? "bg-zinc-100 text-zinc-700 border-zinc-300 print:bg-transparent print:border-slate-300 print:text-black"
                                      : "bg-slate-100 text-slate-700 border-slate-200 print:bg-transparent print:border-slate-300 print:text-black"
                                  }`}>
                                    {p.status_label || p.status}
                                  </span>
                                  {(p.incident_reason || p.reschedule_date) && (
                                    <span className="text-[9px] print:text-[7px] text-slate-500 block italic mt-0.5" title={p.incident_reason || p.reschedule_date || ""}>
                                      {p.incident_reason || `Reporté au ${p.reschedule_date}`}
                                    </span>
                                  )}
                                </div>
                              )}
                            </td>
                            <td className="px-2.5 py-2 print:py-1 print:px-1.5 text-right font-medium text-slate-700 whitespace-nowrap text-xs print:text-[8.5px] font-mono">
                              {p.merchandise_amount.toLocaleString("fr-FR")} Ar
                              <span className="block text-[9px] font-sans font-semibold text-emerald-700 print:text-black">
                                À reverser : {(isEnAttente ? 0 : payoutBreakdown.merchandiseToReverse).toLocaleString("fr-FR")} Ar
                              </span>
                              {(p.montant_a_retourner || 0) > 0 && (
                                <span
                                  data-cy={`vendor-return-amount-${p.id}`}
                                  className="block text-[9px] font-sans font-bold text-orange-700 print:text-black"
                                >
                                  Marchandise non prise à vous retourner : {(p.montant_a_retourner || 0).toLocaleString("fr-FR")} Ar
                                  {p.marchandise_rendue_at ? " (rendu)" : p.retour_marchandise_confirme ? " (au bureau, à récupérer)" : " (en attente)"}
                                </span>
                              )}
                              <span className="block text-[8px] font-sans text-slate-500 print:text-black">
                                {isAnnule
                                  ? "Annulé : pour information, non compté"
                                  : isEnAttente
                                  ? "Non livré : rien de perçu"
                                  : codRegleBoutique > 0
                                  ? `Réglée directement à la boutique (${codRegleBoutique.toLocaleString("fr-FR")} Ar)`
                                  : payoutBreakdown.vendorMerchandiseReceived > 0
                                  ? "Reçu par : Expéditeur"
                                  : payoutBreakdown.siegeMerchandiseReceived > 0
                                    ? "Reçu par : Quai"
                                    : payoutBreakdown.courierMerchandiseReceived > 0
                                      ? "Reçu par : Livreur"
                                      : "Aucune marchandise perçue"}
                              </span>
                            </td>
                            <td className="px-2.5 py-2 print:py-1 print:px-1.5 text-right text-slate-600 text-xs print:text-[8.5px] font-mono">
                              <span className="whitespace-nowrap">{p.delivery_fee.toLocaleString("fr-FR")} Ar</span>
                              <span className="block text-[9px] font-sans font-semibold text-rose-700 print:text-black">
                                {isAnnule ? "Non réclamé (annulé) :" : p.status === "ANNULE_RETOUR" ? "Frais à réclamer chez l'expéditeur :" : "À récupérer :"} {(isEnAttente || isAnnule ? 0 : payoutBreakdown.feeToRecover).toLocaleString("fr-FR")} Ar
                              </span>
                              <span className="block text-[8px] font-sans text-slate-500 print:text-black">
                                {isAnnule
                                  ? "Annulé : pour information, non compté"
                                  : isEnAttente
                                  ? "Non livré : rien de perçu"
                                  : payoutBreakdown.vendorFeeReceived > 0
                                  ? "Reçu par : Expéditeur"
                                  : payoutBreakdown.siegeFeeReceived > 0
                                    ? "Reçu par : Quai"
                                    : payoutBreakdown.courierFeeReceived > 0
                                      ? "Reçu par : Livreur"
                                      : "Non perçu par TMS"}
                              </span>
                              {p.frais_prepayes_vendeur && (
                                <span className="block text-[9px] leading-tight font-sans font-bold text-amber-700">
                                  {p.frais_chez_vendeur ? "Gardés par la boutique (déduits)" : "Déjà payés à TMS"}
                                </span>
                              )}
                            </td>
                            <td className="px-2.5 py-2 print:py-1 print:px-1.5 text-right font-bold text-xs print:text-[8.5px] font-mono leading-tight">
                              {isDelivered ? (
                                isAlreadyRemitted ? (
                                  <span className="text-slate-500 print:text-black text-[10px] print:text-[8px]">{libelleVerse(p)}</span>
                                ) : isDirectSenderPaid ? (
                                  <span className="text-amber-700 print:text-black text-[10px] print:text-[8px]" title="Déjà payé direct expéditeur">
                                    0 Ar (Direct Mvola)
                                  </span>
                                ) : parcelNetDue < 0 ? (
                                  <span className="text-rose-700 print:text-black">
                                    <span className="block">À récupérer :</span>
                                    <span className="block whitespace-nowrap">{Math.abs(parcelNetDue).toLocaleString("fr-FR")} Ar</span>
                                  </span>
                                ) : (
                                  <span className="text-emerald-700 print:text-black">
                                    +{parcelNetDue.toLocaleString("fr-FR")} Ar
                                  </span>
                                )
                              ) : ["ANNULE_RETOUR", "RETOUR_BOUTIQUE"].includes(p.status) && payoutBreakdown.feeToRecover > 0 ? (
                                // Refus : aucun COD, mais les frais non payés sont dus par l'expéditeur — en évidence
                                // (ils étaient noyés dans « 0 Ar (Non livré) » alors que le total les comptait déjà).
                                isAlreadyRemitted ? (
                                  <span className="text-slate-500 print:text-black text-[10px] print:text-[8px]">{libelleVerse(p)}</span>
                                ) : (
                                  <span
                                    data-cy={`vendor-refused-fee-due-${p.id}`}
                                    className="block rounded-md border border-rose-300 bg-rose-50 px-1.5 py-1 text-rose-700 print:border-black print:bg-transparent print:text-black"
                                  >
                                    <span className="block text-[10px] print:text-[8px] font-bold uppercase leading-tight">À réclamer chez l&apos;expéditeur</span>
                                    <span className="block whitespace-nowrap text-sm print:text-xs font-black">
                                      −{payoutBreakdown.feeToRecover.toLocaleString("fr-FR")} Ar
                                    </span>
                                  </span>
                                )
                              ) : (
                                <span className="text-slate-400 print:text-slate-500 text-[10px] print:text-[7.5px] italic">
                                  {isAnnule ? "0 Ar (Annulé, non compté)" : "0 Ar (Non livré)"}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                      {releveParcels.length === 0 && (
                        <tr>
                          <td colSpan={8} className="px-3 py-4 text-center text-slate-400">
                            Aucun colis pour cet expéditeur à cette date.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Financial Recap Box */}
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-2 print:bg-white print:border-slate-300 print:p-2.5 print:space-y-1 print:break-inside-avoid">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 text-xs print:text-[8.5px] text-slate-500 pb-1 border-b border-slate-200 print:border-slate-300">
                  <span>Volume Total Colis sur le Bordereau :</span>
                  <span className="font-semibold text-slate-700 print:text-black">
                    {releveParcels.length} colis ({deliveredReleve.length} livrés & encaissés, {releveParcels.length - deliveredReleve.length} non livrés)
                  </span>
                </div>
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 font-semibold text-slate-700 print:text-black text-xs print:text-[8.5px]">
                  <span>Marchandise à reverser (colis en attente de reversement) :</span>
                  <span className="shrink-0 font-mono font-bold">{totalCodCollected.toLocaleString("fr-FR")} Ar</span>
                </div>
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 font-semibold text-slate-500 print:text-black text-xs print:text-[8.5px]">
                  <span>Frais TMS à récupérer auprès de l&apos;expéditeur :</span>
                  <span className="shrink-0 font-mono font-bold text-rose-600 print:text-black">{totalDeliveryFees.toLocaleString("fr-FR")} Ar</span>
                </div>
                {refusedFeesToRecover > 0 && (
                  <div data-cy="vendor-refused-fees-due" className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 text-sm print:text-[10px] font-black text-rose-700 print:text-black">
                    <span>dont frais à réclamer chez l&apos;expéditeur (colis refusés) :</span>
                    <span className="shrink-0 font-mono">{refusedFeesToRecover.toLocaleString("fr-FR")} Ar</span>
                  </div>
                )}
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 text-xs print:text-[8.5px] text-slate-500">
                  <span>COD déjà reçu directement par l&apos;expéditeur (non reversé) :</span>
                  <span className="shrink-0 font-mono font-bold">{totalCodAlreadyReceivedByVendor.toLocaleString("fr-FR")} Ar</span>
                </div>
                {refusedParcels.length > 0 && (
                  <div data-cy="vendor-refused-info" className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 text-xs print:text-[8.5px] text-slate-500">
                    <span>Pour information — {refusedParcels.length} refus (COD non perçu ; frais non perçus déjà comptés ci-dessus) :</span>
                    <span className="shrink-0 font-mono font-bold">
                      COD {refusedInfo.cod.toLocaleString("fr-FR")} Ar • Frais {refusedInfo.frais.toLocaleString("fr-FR")} Ar
                    </span>
                  </div>
                )}
                {annulledParcels.length > 0 && (
                  <div data-cy="vendor-annulled-info" className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 text-xs print:text-[8.5px] text-slate-500">
                    <span>Pour information — {annulledParcels.length} annulé(s), remis au quai (non comptés) :</span>
                    <span className="shrink-0 font-mono font-bold">
                      COD {annulledInfo.cod.toLocaleString("fr-FR")} Ar • Frais {annulledInfo.frais.toLocaleString("fr-FR")} Ar
                    </span>
                  </div>
                )}
                {totalToReturn > 0 && (
                  <div data-cy="vendor-return-total" className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 text-xs print:text-[8.5px] font-semibold text-orange-800 print:text-black">
                    <span>Marchandise non prise à vous retourner ({parcelsToReturn.length} colis, vente partielle — non comptée dans le net) :</span>
                    <span className="shrink-0 font-mono font-bold">{totalToReturn.toLocaleString("fr-FR")} Ar</span>
                  </div>
                )}
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 text-xs print:text-[8.5px] text-slate-500">
                  <span>Frais déjà reçus par livreur / quai (référencés dans le relevé) :</span>
                  <span className="shrink-0 font-mono font-bold">{totalFeesAlreadyReceivedByOperations.toLocaleString("fr-FR")} Ar</span>
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-2 font-black text-sm print:text-xs text-slate-900 print:text-black pt-2 border-t border-slate-200 print:border-slate-300">
                  <span className={`min-w-0 ${netDueToVendor < 0 ? "text-rose-700 print:text-black" : "text-blue-900 print:text-black"}`}>
                    {netDueToVendor < 0
                      ? "SOLDE À RÉCUPÉRER AUPRÈS DE L'EXPÉDITEUR :"
                      : "NET À REVERSER AU DONNEUR D'ORDRE :"}
                  </span>
                  <span
                    data-cy="vendor-net-settlement"
                    className={`text-base print:text-sm font-mono font-black ${netDueToVendor < 0 ? "text-rose-700 print:text-black" : "text-blue-900 print:text-black"}`}
                  >
                    {Math.abs(netDueToVendor).toLocaleString("fr-FR")} Ar
                  </span>
                </div>
                {netDueToVendor < 0 && (
                  <p data-cy="vendor-negative-balance" className="text-[10px] text-rose-700 font-semibold">
                    Les colis restent en attente de reversement. Ce solde sera compensé par les prochains COD de cet expéditeur.
                  </p>
                )}
              </div>

              {/* Official Signatures Box (Printed on A4 paper) */}
              <div className="hidden print:grid grid-cols-2 gap-6 pt-3 mt-2 border-t border-slate-300 text-[9px] print:break-inside-avoid">
                <div className="border border-slate-300 rounded-lg p-2.5 text-center h-24 flex flex-col justify-between">
                  <p className="font-bold uppercase tracking-wider text-slate-800">
                    Pour TMS EXPRESS Madagascar<br />
                    <span className="font-normal text-[8px] text-slate-500">Visa Caisse Centrale & Trésorerie</span>
                  </p>
                  <div className="border-t border-dashed border-slate-300 pt-1 text-[7.5px] text-slate-400">
                    Date, Visa & Signature autorisée
                  </div>
                </div>
                <div className="border border-slate-300 rounded-lg p-2.5 text-center h-24 flex flex-col justify-between">
                  <p className="font-bold uppercase tracking-wider text-slate-800">
                    Pour le Donneur d'Ordre<br />
                    <span className="font-normal text-[8.5px] text-slate-500">Bon pour accord & Décharge financière</span>
                  </p>
                  <div className="border-t border-dashed border-slate-300 pt-1 text-[7.5px] text-slate-400">
                    Reçu le montant net • Nom & Signature
                  </div>
                </div>
              </div>

              {/* Super Admin Payment Execution Section (Screen only) */}
              <div className="print:hidden">
                {lastGeneratedPayout ? (
                  <div className="bg-emerald-50 border border-emerald-200 p-4 rounded-xl flex items-start gap-3">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                    <div>
                      <h5 className="font-bold text-emerald-900 text-xs">
                        Reversement Validé & Enregistré avec Succès !
                      </h5>
                      <p className="text-[11px] text-emerald-700 mt-0.5">
                        Bordereau Officiel : <strong className="font-mono">{lastGeneratedPayout.reference_reversement}</strong> — Montant : {lastGeneratedPayout.solde_net_verse_formatted} via {lastGeneratedPayout.mode_reglement}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl space-y-3">
                    <h5 className="font-bold text-slate-800 text-xs uppercase tracking-wider">
                      Ordonnancement du Règlement (Super Admin - CDC §3.4)
                    </h5>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                          Canal de Reversement
                        </label>
                        <select
                          value={payoutMode}
                          onChange={(e) => setPayoutMode(e.target.value)}
                          className="w-full text-xs border border-slate-200 rounded-lg p-2 bg-white outline-none focus:border-blue-500 font-semibold"
                        >
                          <option value="MVOLA">Mvola (Telma)</option>
                          <option value="AIRTEL_MONEY">Airtel Money</option>
                          <option value="ORANGE_MONEY">Orange Money</option>
                          <option value="ESPECES">Espèces au Guichet</option>
                          <option value="VIREMENT">Virement Bancaire</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                          Référence de Preuve / Transaction
                        </label>
                        <input
                          type="text"
                          placeholder="Ex: MV-20261109-0821"
                          value={payoutReference}
                          onChange={(e) => setPayoutReference(e.target.value)}
                          className="w-full text-xs border border-slate-200 rounded-lg p-2 bg-white outline-none focus:border-blue-500"
                        />
                      </div>
                    </div>
                    <div className="flex justify-end pt-1">
                      {peut("reversements.gerer") && (<button
                        type="button"
                        data-cy="vendor-payout-submit"
                        disabled={
                          payoutSubmitting
                          || unreversedDeliveredParcels.length === 0
                          || netDueToVendor < 0
                        }
                        onClick={handleCreatePayout}
                        className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold rounded-xl text-xs transition flex items-center gap-1.5 shadow-sm"
                      >
                        <Wallet className="w-3.5 h-3.5" />
                        <span>{payoutSubmitting ? "Validation..." : "Valider & Émettre le Reversement"}</span>
                      </button>)}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Modal Bottom Action Bar (Screen only - Hidden on Print) */}
            <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between print:hidden shrink-0">
              <span className="text-[11px] text-slate-500 italic">Émis le {new Date().toLocaleDateString("fr-FR")}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsStatementModalOpen(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-200 rounded-xl transition cursor-pointer"
                >
                  Fermer
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-4 py-2 text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white rounded-xl transition flex items-center gap-1.5 shadow-sm cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Imprimer le Bordereau</span>
                </button>
              </div>
            </div>

          </div>
        </div>
      )}
    </div>
  );
}
