"use client";

import { MemoButton, MemoText, PointageMemoModal } from "@/components/PointageMemo";
import React, { useState, useEffect } from "react";
import { ChevronDown as ChevronBas, ChevronRight as ChevronDroite } from "lucide-react";
import { styleLigneStatut } from "@/lib/statusTint";
import { ParcelDetailPanel } from "@/components/ParcelDetailPanel";
import { gareFiltersFromZones, gareAxisOptions, GareFilter, ZoneGare } from "@/lib/gares";
import { gareDuColis } from "@/lib/provinceGares";
import Link from "next/link";
import {
  Truck,
  Package,
  CheckCircle,
  Clock,
  Printer,
  MessageSquare,
  AlertCircle,
  AlertTriangle,
  Search,
  Filter,
  CheckSquare,
  Square,
  ArrowRight,
  Play,
  RotateCcw,
  Sparkles,
  MapPin,
  Building2,
  User,
  ShoppingBag,
  History,
} from "lucide-react";
import { ParcelHistoryModal } from "@/components/ParcelHistoryModal";
import { AxisBadge } from "@/components/AxisBadge";
import { OperatorBadge } from "@/components/OperatorBadge";
import { RoadmapA4Landscape } from "@/components/RoadmapA4Landscape";
import { WhatsAppModal } from "@/components/WhatsAppModal";
import {
  fetchCouriers,
  fetchParcels,
  fetchTours,
  fetchTourDetail,
  createOrAssignTour,
  reassignParcel,
  unassignParcelFromTour,
  startTour,
  overrideParcelAxis,
  updateCourierCapacity,
  fetchAxes,
  updateParcelContact,
  fetchUsers,
  fetchPartners,
  fetchMasterZones,
} from "@/lib/api";
import { Courier, LogisticAxis, Parcel, Tour, UserItem } from "@/types";
import { getTodayDateString } from "@/lib/date";
import { construireFiltresAgents, ROLES_FILTRE_AGENTS } from "@/lib/agentFilters";
import { useDateTravail } from "@/context/DateTravailContext";


import { usePermissions } from "@/context/PermissionsContext";
export default function DispatchProvincePage() {
  const [activeTab, setActiveTab] = useState<"dispatch" | "roadmaps">("dispatch");
  // Date de travail commune (barre du haut) : la même sur toutes les pages
  const { dateTravail: selectedDate } = useDateTravail();  // date unique : barre du haut
  const { peut } = usePermissions();  // boutons affichés selon les permissions du rôle

  // Master data
  const [couriers, setCouriers] = useState<Courier[]>([]);
  const [receptionists, setReceptionists] = useState<UserItem[]>([]);
  const [gareFilters, setGareFilters] = useState<GareFilter[]>(gareFiltersFromZones([]));
  // Partenaire (coopérative) -> gare de rattachement, ex. "Soatrans Coopérative" -> "Ambodivona"
  const [rattachements, setRattachements] = useState<Record<string, string>>({});
  const [zonesGaresState, setZonesGaresState] = useState<ZoneGare[]>([]);


  // Dispatch state (Écran 03B Province)
  const [stockParcels, setStockParcels] = useState<Parcel[]>([]);
  // Agents de quai + toute personne ayant réceptionné un colis du stock (voir lib/agentFilters)
  const receptionistFilters = construireFiltresAgents(receptionists, stockParcels);
  const [selectedGare, setSelectedGare] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedParcelIds, setSelectedParcelIds] = useState<number[]>([]);
  const [lignesOuvertes, setLignesOuvertes] = useState<number[]>([]);
  const [memoParcel, setMemoParcel] = useState<any | null>(null);
  const [assignedCourierId, setAssignedCourierId] = useState<number | "">("");
  const [courierCapacityInput, setCourierCapacityInput] = useState<number>(30);
  const [isUpdatingCapacity, setIsUpdatingCapacity] = useState<boolean>(false);
  const [isAssigning, setIsAssigning] = useState<boolean>(false);
  const [assignSuccessMessage, setAssignSuccessMessage] = useState<string | null>(null);

  // Roadmaps state (Écran 04 Province)
  const [tours, setTours] = useState<Tour[]>([]);
  const [selectedTourId, setSelectedTourId] = useState<number | null>(null);
  const [selectedTour, setSelectedTour] = useState<Tour | null>(null);
  const [isLoadingTourDetail, setIsLoadingTourDetail] = useState<boolean>(false);

  // Modals
  const [showRoadmapPrint, setShowRoadmapPrint] = useState<boolean>(false);
  const [showWhatsAppModal, setShowWhatsAppModal] = useState<boolean>(false);

  // Pagination state (Écran 03B) - 10 lignes max par page
  const [currentPage, setCurrentPage] = useState<number>(1);
  const ITEMS_PER_PAGE = 10;

  // Reassignment & Role state
  const [currentUserRole, setCurrentUserRole] = useState<string>(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("tms_user_role") || "SUPERVISEUR";
    }
    return "SUPERVISEUR";
  });
  const [activeUserNom, setActiveUserNom] = useState<string>(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("tms_user_nom") || "";
    }
    return "";
  });
  const [activeUserId, setActiveUserId] = useState<number | null>(() => {
    if (typeof window !== "undefined") {
      const uId = localStorage.getItem("tms_user_id");
      return uId ? Number(uId) : null;
    }
    return null;
  });
  const [selectedAgentFilter, setSelectedAgentFilter] = useState<string>("ALL");
  const [reassigningParcel, setReassigningParcel] = useState<Parcel | null>(null);
  const [reassignTargetCourierId, setReassignTargetCourierId] = useState<number | "">("");
  const [reassignReason, setReassignReason] = useState<string>("Panne de moto du livreur initial");
  const [isReassigning, setIsReassigning] = useState<boolean>(false);
  const [reassignFeedback, setReassignFeedback] = useState<string | null>(null);

  // Axis modification state (CDC 5.2)
  const [editingAxisParcel, setEditingAxisParcel] = useState<Parcel | null>(null);
  const [targetAxis, setTargetAxis] = useState<LogisticAxis>("AXE_PROVINCE");
  // Nouveau frais de livraison : saisie obligatoire à chaque changement d'axe (vide à l'ouverture)
  const [targetFee, setTargetFee] = useState<string>("");
  const [axisFeeError, setAxisFeeError] = useState<string | null>(null);
  const [provinceAxes, setProvinceAxes] = useState<{ id?: number; code: string; libelle: string }[]>([]);
  const [isSavingAxis, setIsSavingAxis] = useState<boolean>(false);
  const [axisFeedback, setAxisFeedback] = useState<string | null>(null);
  const [historyModalParcel, setHistoryModalParcel] = useState<Parcel | null>(null);

  // Couriers: Mutualized pool across all axes - couriers are NOT assigned to axes directly.
  // The supervisor manually selects any active courier for any delivery.
  const availableCouriers = couriers.filter((c) => c.active !== false);

  const selectedCourier = availableCouriers.find((c) => c.id === Number(assignedCourierId)) || couriers.find((c) => c.id === Number(assignedCourierId));
  const courierCapacity = selectedCourier ? Math.min(selectedCourier.max_parcels || 30, 30) : 30;

  // Calcul dynamique des colis déjà assignés au livreur
  const courierActiveTours = tours.filter(
    (t) => t.courier_id === Number(assignedCourierId) && t.status !== "CLOTURE"
  );
  const existingParcelsInTours = courierActiveTours.reduce(
    (sum, t) => sum + (t.parcels_count ?? (t.parcels ? t.parcels.length : 0)),
    0
  );
  const courierExistingParcelsCount = Math.max(
    existingParcelsInTours,
    selectedCourier?.today_parcels_count || 0
  );

  const totalProjectedLoad = courierExistingParcelsCount + selectedParcelIds.length;
  const isOverCapacity = totalProjectedLoad > courierCapacity;
  const isSurchargeOver30 = totalProjectedLoad > 30;
  const isSurcharge = isOverCapacity || isSurchargeOver30;

  useEffect(() => {
    if (selectedCourier) {
      setCourierCapacityInput(selectedCourier.max_parcels || 30);
    }
  }, [selectedCourier]);

  const loadData = async () => {
    try {
      const [couriersList, pAxes, uList, partnersList, zonesGares] = await Promise.all([
        fetchCouriers(),
        fetchAxes("PROVINCE").catch(() => []),
        fetchUsers(ROLES_FILTRE_AGENTS, false),
        fetchPartners().catch(() => []),
        fetchMasterZones({ type: "gare" }).catch(() => []),
      ]);
      setCouriers(couriersList);
      if (Array.isArray(pAxes)) {
        setProvinceAxes(pAxes);
      }
      setReceptionists(uList);
      // Filtres gares = référentiel ; les coopératives (partenaires) enrichissent les mots-clés ci-dessous
      const dynamicFilters = gareFiltersFromZones(Array.isArray(zonesGares) ? zonesGares : []);
      setZonesGaresState(Array.isArray(zonesGares) ? zonesGares : []);
      setGareFilters([...dynamicFilters]);

      if (Array.isArray(partnersList) && partnersList.length > 0) {
        const gareMap = new Map<string, string[]>();
        partnersList.forEach((p: any) => {
          const gare = (p.gare_rattachement || "").trim();
          if (gare) {
            if (!gareMap.has(gare)) {
              gareMap.set(gare, []);
            }
            if (p.nom) {
              gareMap.get(gare)!.push(p.nom.toLowerCase());
            }
          }
        });

        setRattachements(
          Object.fromEntries(
            partnersList
              .filter((p: any) => p.nom && (p.gare_rattachement || "").trim())
              .map((p: any) => [p.nom, (p.gare_rattachement || "").trim()])
          )
        );

        gareMap.forEach((coops, gareName) => {
          const existing = dynamicFilters.find(
            (f) => f.id.toLowerCase() === gareName.toLowerCase() || gareName.toLowerCase().includes(f.id.toLowerCase())
          );
          if (existing) {
            existing.keywords = Array.from(new Set([...existing.keywords, ...coops, gareName.toLowerCase()]));
          } else {
            dynamicFilters.push({
              id: gareName,
              label: `Gare ${gareName}`,
              short: gareName,
              keywords: [gareName.toLowerCase(), ...coops],
              axeCode: null,
            });
          }
        });
        setGareFilters([...dynamicFilters]);
      }
    } catch (e) {
      console.error("Error loading data", e);
    }
  };

  const loadStockParcels = async () => {
    try {
      // Stock de la date de travail seulement (reçus, reportés ou affectés ce jour-là)
      const parcels = await fetchParcels({ status: "EN_DEPOT", date: selectedDate });
      setStockParcels(parcels);
    } catch (e) {
      console.error("Error loading stock parcels", e);
    }
  };

  const loadTours = async () => {
    try {
      const toursList = await fetchTours(selectedDate);
      setTours(toursList);
      if (toursList.length > 0 && selectedTourId === null) {
        setSelectedTourId(toursList[0].id);
        loadTourDetail(toursList[0].id);
      }
    } catch (e) {
      console.error("Error loading tours", e);
    }
  };

  const loadTourDetail = async (tourId: number) => {
    setIsLoadingTourDetail(true);
    try {
      const detail = await fetchTourDetail(tourId);
      setSelectedTour(detail);
    } catch (e) {
      console.error("Error loading tour detail", e);
    } finally {
      setIsLoadingTourDetail(false);
    }
  };

  useEffect(() => {
    loadData();
    loadStockParcels();
  }, []);

  useEffect(() => {
    const updateRole = () => {
      const saved = localStorage.getItem("tms_user_role") || "SUPERVISEUR";
      const uNom = localStorage.getItem("tms_user_nom") || "";
      const uId = localStorage.getItem("tms_user_id");
      setCurrentUserRole(saved);
      setActiveUserNom(uNom);
      setActiveUserId(uId ? Number(uId) : null);
      loadStockParcels();
      loadTours();
    };
    updateRole();
    window.addEventListener("tms_role_change", updateRole);
    return () => window.removeEventListener("tms_role_change", updateRole);
  }, [selectedDate]);

  useEffect(() => {
    setSelectedParcelIds([]);
    setCurrentPage(1);
  }, [selectedGare, searchQuery]);

  // Visibilité transversale entre agents pour la province (traçabilité assurée par l'historique) :
  const isParcelOwnedByAgent = (p: Parcel) => {
    if (selectedAgentFilter !== "ALL") {
      const matchNom = Boolean(
        p.receptionniste_nom &&
        p.receptionniste_nom.trim().toLowerCase().includes(selectedAgentFilter.trim().toLowerCase())
      );
      return matchNom;
    }
    return true;
  };

  const visibleStockParcels = stockParcels.filter(isParcelOwnedByAgent);

  // Strictly province parcels
  const provinceParcels = visibleStockParcels.filter(
    (p) => p.axis === "AXE_PROVINCE" || p.flux_type === "PROVINCE" || (p.axis && p.axis.startsWith("AXE_PROV"))
  );

  const A_ATTRIBUER = "A_ATTRIBUER";
  const gareDeColis = (p: Parcel) => gareDuColis((p as any).partner_name, gareFilters, rattachements);
  const nbAAttribuer = provinceParcels.filter((p) => gareDeColis(p) === null).length;

  const filteredParcels = provinceParcels.filter((p) => {
    if (selectedAgentFilter !== "ALL") {
      if (p.receptionniste_nom !== selectedAgentFilter) {
        return false;
      }
    }
    // Un colis appartient à UNE seule gare : celle enregistrée sur le colis (sinon « À attribuer »)
    if (selectedGare !== "ALL" && gareDeColis(p) !== (selectedGare === A_ATTRIBUER ? null : selectedGare)) return false;
    if (searchQuery.trim() !== "") {
      const q = searchQuery.toLowerCase();
      const matchBDR = p.tracking_number.toLowerCase().includes(q);
      const matchClient = p.recipient_name.toLowerCase().includes(q);
      const matchPhone = p.recipient_phone.includes(q);
      const matchAddress = p.delivery_address.toLowerCase().includes(q);
      const matchSender = p.sender_name?.toLowerCase().includes(q);
      const matchItem = p.designation?.toLowerCase().includes(q);
      if (!matchBDR && !matchClient && !matchPhone && !matchAddress && !matchSender && !matchItem) {
        return false;
      }
    }
    return true;
  });

  // Pagination calculations (10 lignes max par page)
  const totalPages = Math.max(1, Math.ceil(filteredParcels.length / ITEMS_PER_PAGE));
  const paginatedParcels = filteredParcels.slice(
    (currentPage - 1) * ITEMS_PER_PAGE,
    currentPage * ITEMS_PER_PAGE
  );

  const handleToggleSelectCurrentPage = () => {
    if (!assignedCourierId) return;
    const pageIds = paginatedParcels.map((p) => p.id);
    const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedParcelIds.includes(id));
    if (allPageSelected) {
      setSelectedParcelIds((prev) => prev.filter((id) => !pageIds.includes(id)));
    } else {
      setSelectedParcelIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  const totalStockCount = provinceParcels.length;
  const totalStockCOD = provinceParcels.reduce((sum, p) => sum + p.total_to_collect, 0);

  const handleToggleSelectParcel = (id: number) => {
    if (!assignedCourierId) return;
    setSelectedParcelIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSelectAllVisible = () => {
    const visibleIds = filteredParcels.map((p) => p.id);
    const allSelected = visibleIds.every((id) => selectedParcelIds.includes(id));
    if (allSelected) {
      setSelectedParcelIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedParcelIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const handleSaveCapacity = async () => {
    if (!selectedCourier || courierCapacityInput <= 0) return;
    if (courierCapacityInput > 30) {
      alert("Surcharge interdite : un livreur ne peut pas transporter plus de 30 colis.");
      return;
    }
    setIsUpdatingCapacity(true);
    try {
      await updateCourierCapacity(selectedCourier.id, courierCapacityInput);
      setCouriers((prev) =>
        prev.map((c) =>
          c.id === selectedCourier.id ? { ...c, max_parcels: courierCapacityInput } : c
        )
      );
    } catch (err: any) {
      alert(err.message || "Erreur lors de la mise à jour de la capacité.");
    } finally {
      setIsUpdatingCapacity(false);
    }
  };

  const handleAssignToTour = async () => {
    if (selectedParcelIds.length === 0 || !assignedCourierId || isSurcharge) return;
    setIsAssigning(true);
    try {
      const res = await createOrAssignTour(Number(assignedCourierId), selectedDate, selectedParcelIds);
      setAssignSuccessMessage(
        `${selectedParcelIds.length} colis assigné(s) avec succès au livreur pour la tournée #${res.id} !`
      );
      setSelectedParcelIds([]);
      // Vider le livreur : les colis restants sont grisés tant qu'aucun livreur n'est choisi
      setAssignedCourierId("");
      await loadStockParcels();
      await loadTours();
      setTimeout(() => setAssignSuccessMessage(null), 5000);
    } catch (e: any) {
      alert(e.message || "Erreur lors de l'assignation de la tournée.");
    } finally {
      setIsAssigning(false);
    }
  };

  const handleSelectTour = (tourId: number) => {
    setSelectedTourId(tourId);
    loadTourDetail(tourId);
  };

  const handleStartTour = async (tourId: number) => {
    try {
      await startTour(tourId);
      await loadTours();
      await loadTourDetail(tourId);
    } catch (e: any) {
      alert(e.message || "Erreur lors du démarrage de la tournée.");
    }
  };

  const handleUnassign = async (tourId: number, parcelId: number) => {
    try {
      await unassignParcelFromTour(tourId, parcelId);
      await loadTours();
      await loadTourDetail(tourId);
      await loadStockParcels();
    } catch (e: any) {
      alert(e.message || "Erreur lors de la désassignation.");
    }
  };

  const handleConfirmReassign = async () => {
    if (!reassigningParcel || !reassignTargetCourierId) return;
    setIsReassigning(true);
    try {
      await reassignParcel(
        reassigningParcel.id,
        Number(reassignTargetCourierId),
        { tourDate: selectedDate, reason: reassignReason }
      );
      setReassignFeedback(
        `Colis BDR-${reassigningParcel.tracking_number} réassigné avec succès au coursier #${reassignTargetCourierId} !`
      );
      setReassigningParcel(null);
      await loadTours();
      if (selectedTourId) await loadTourDetail(selectedTourId);
      setTimeout(() => setReassignFeedback(null), 5000);
    } catch (e: any) {
      alert(e.message || "Erreur lors de la réassignation.");
    } finally {
      setIsReassigning(false);
    }
  };

  const handleConfirmOverrideAxis = async () => {
    if (!editingAxisParcel) return;
    const feeText = targetFee.trim();
    const fee = Number(feeText);
    if (feeText === "" || !Number.isInteger(fee) || fee < 0) {
      setAxisFeeError("Le nouveau frais de livraison est obligatoire (montant entier en Ar, 0 accepté).");
      return;
    }
    setAxisFeeError(null);
    setIsSavingAxis(true);
    try {
      await overrideParcelAxis(editingAxisParcel.id, targetAxis, fee);
      setAxisFeedback(
        `Axe du colis BDR-${editingAxisParcel.tracking_number} modifié vers ${targetAxis} • frais ${fee.toLocaleString("fr-FR")} Ar`
      );
      setEditingAxisParcel(null);
      await loadStockParcels();
      setTimeout(() => setAxisFeedback(null), 4000);
    } catch (e: any) {
      alert(e.message || "Erreur lors de la modification de l'axe.");
    } finally {
      setIsSavingAxis(false);
    }
  };

  const handleToggleEncaissementLieu = async (parcel: Parcel) => {
    const nextLieu = parcel.encaissement_lieu === "SIEGE" ? "LIVREUR" : "SIEGE";
    try {
      await updateParcelContact(parcel.id, { encaissement_lieu: nextLieu });
      setStockParcels((prev: Parcel[]) =>
        prev.map((p) => (p.id === parcel.id ? { ...p, encaissement_lieu: nextLieu } : p))
      );
    } catch (e: any) {
      alert("Erreur lors de la mise à jour du lieu d'encaissement : " + (e.message || e));
    }
  };

  const selectedParcelsTotal = provinceParcels
    .filter((p) => selectedParcelIds.includes(p.id))
    .reduce((sum, p) => sum + p.total_to_collect, 0);

  return (
    <div className="space-y-4">
      {/* ========================================================================= */}
      {/* SÉPARATION STRICTE : BANDEAU NAVIGATION VILLE VS PROVINCE                 */}
      {/* ========================================================================= */}
      <div className="grid grid-cols-2 gap-2 p-1 bg-white border border-slate-200 rounded-xl shadow-xs">
        <Link
          href="/dispatch"
          data-cy="nav-dispatch-urban"
          className="py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-all text-slate-600 hover:text-slate-900 hover:bg-slate-50 border border-transparent"
        >
          <span>🛵 1. LIVRAISON EN VILLE (URBAIN • 9 CORRIDORS RÉELS)</span>
        </Link>
        <Link
          href="/dispatch/province"
          data-cy="nav-dispatch-province"
          className="py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-all bg-purple-600 text-white shadow-xs border border-purple-600"
        >
          <span>🚌 2. EXPÉDITIONS PROVINCE (GARES ROUTIÈRES)</span>
        </Link>
      </div>

      {/* Header bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
              <Truck className="w-4 h-4 text-purple-600" />
              03B. Dispatching Régional — Expéditions Province
            </h1>
            <span className="px-2 py-0.5 text-[11px] font-semibold bg-purple-50 text-purple-700 border border-purple-200 rounded">
              Écran 03B • Gares Routières
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Gestion exclusive des dépôts en gares routières d&apos;Antananarivo (Ambodivona, Andohatapenaka).
          </p>
        </div>

        {/* Global Controls */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              loadStockParcels();
              loadTours();
            }}
            className="p-1.5 bg-white hover:bg-slate-100 text-slate-600 rounded-lg transition-colors border border-slate-200 shadow-xs"
            title="Rafraîchir"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Screen Mode Tabs (Écran 03B vs Écran 04) */}
      <div className="flex border-b border-slate-200 bg-slate-100/80 p-1 rounded-xl">
        <button
          onClick={() => setActiveTab("dispatch")}
          data-cy="tab-dispatch"
          className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-all ${
            activeTab === "dispatch"
              ? "bg-white text-purple-700 shadow-xs border border-slate-200/60"
              : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/50"
          }`}
        >
          <Package className="w-3.5 h-3.5 text-purple-600" />
          <span>Écran 03B • Dépôts Gares en Attente</span>
          <span className="ml-1 px-1.5 py-0.2 text-[10px] font-semibold rounded bg-purple-50 text-purple-700 border border-purple-200/60">
            {totalStockCount} en stock
          </span>
        </button>

        <button
          onClick={() => setActiveTab("roadmaps")}
          data-cy="tab-roadmaps"
          className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-all ${
            activeTab === "roadmaps"
              ? "bg-white text-purple-700 shadow-xs border border-slate-200/60"
              : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/50"
          }`}
        >
          <Printer className="w-3.5 h-3.5 text-slate-500" />
          <span>Écran 04 • Feuilles de Route Gares</span>
          <span className="ml-1 px-1.5 py-0.2 text-[10px] font-semibold rounded bg-slate-200 text-slate-700">
            {tours.length} tournées
          </span>
        </button>
      </div>

      {/* SUCCESS NOTIFICATION TOAST */}
      {assignSuccessMessage && (
        <div
          data-cy="assign-success-banner"
          className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl flex items-center justify-between shadow-xs text-xs font-medium"
        >
          <div className="flex items-center gap-2.5">
            <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{assignSuccessMessage}</span>
          </div>
          <button
            onClick={() => setActiveTab("roadmaps")}
            className="text-xs font-semibold text-emerald-700 underline hover:text-emerald-900 ml-4 flex items-center gap-1"
          >
            <span>Voir les feuilles de route</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* AXIS FEEDBACK */}
      {axisFeedback && (
        <div
          data-cy="axis-feedback-banner"
          className="p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl flex items-center justify-between shadow-xs text-xs font-medium"
        >
          <div className="flex items-center gap-2">
            <CheckCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>{axisFeedback}</span>
          </div>
          <button onClick={() => setAxisFeedback(null)} className="text-slate-500 hover:text-slate-800 text-xs underline">
            Fermer
          </button>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 1: ÉCRAN 03B - STOCK PROVINCE & ATTRIBUTION                           */}
      {/* ========================================================================= */}
      {activeTab === "dispatch" && (
        <div className="space-y-4">
          {/* KPI Cards */}
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            <div className="bg-white border border-slate-200 border-l-4 border-l-purple-500 p-3 rounded-xl shadow-xs">
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Colis Province en Stock</p>
              <div className="flex items-baseline gap-2 mt-0.5">
                <span className="text-base sm:text-lg font-bold text-purple-700 tabular-nums">{totalStockCount}</span>
                <span className="text-[11px] text-slate-400">dépôt coopératives</span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 border-l-4 border-l-emerald-500 p-3 rounded-xl shadow-xs">
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Total COD Province</p>
              <div className="flex items-baseline gap-2 mt-0.5">
                <span className="text-base sm:text-lg font-bold text-emerald-700 font-mono tabular-nums">
                  {totalStockCOD.toLocaleString("fr-FR")} Ar
                </span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 border-l-4 border-l-blue-500 p-3 rounded-xl shadow-xs">
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Livreurs Disponibles</p>
              <div className="flex items-baseline gap-2 mt-0.5">
                <span className="text-base sm:text-lg font-bold text-blue-700 tabular-nums">{couriers.length}</span>
                <span className="text-[11px] text-slate-400">pour liaisons gares</span>
              </div>
            </div>
          </div>

          {/* BARRE DE CONTRÔLE STICKY (Gares, Affectation Rapide, Recherche) */}
          <div
            data-cy="sticky-dispatch-controls"
            className="sticky top-0 z-20 bg-slate-50/95 backdrop-blur-md pt-2 pb-3 space-y-2.5 border-b border-slate-200/80 -mx-4 px-4 sm:-mx-8 sm:px-8 shadow-xs"
          >
            {/* Gare Filter Pills */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-slate-500" />
                  Gares Routières de Correspondance :
                </span>
                <span className="text-xs text-slate-500">
                  {filteredParcels.length} colis affiché(s)
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {gareFilters.map((g) => {
                  const count =
                    g.id === "ALL"
                      ? provinceParcels.length
                      : provinceParcels.filter((p) => gareDeColis(p) === g.id).length;
                  const isSelected = selectedGare === g.id;
                  return (
                    <button
                      key={g.id}
                      onClick={() => setSelectedGare(g.id)}
                      data-cy={`gare-filter-${g.id}`}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 border cursor-pointer ${
                        isSelected
                          ? "bg-purple-600 text-white border-purple-600 shadow-xs font-semibold"
                          : "bg-white hover:bg-slate-50 text-slate-700 border-slate-200 shadow-xs"
                      }`}
                    >
                      <span>{g.short}</span>
                      <span
                        className={`px-1.5 py-0.2 rounded-full text-[10px] tabular-nums font-mono ${
                          isSelected
                            ? "bg-purple-700 text-white"
                            : "bg-purple-50 text-purple-700 border border-purple-200"
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
                <button
                  onClick={() => setSelectedGare(A_ATTRIBUER)}
                  data-cy="gare-filter-a-attribuer"
                  title="Colis province sans gare ni coopérative enregistrée"
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 border cursor-pointer ${
                    selectedGare === A_ATTRIBUER
                      ? "bg-amber-600 text-white border-amber-600 shadow-xs font-semibold"
                      : "bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-300 shadow-xs"
                  }`}
                >
                  <span>⚠ À attribuer</span>
                  <span className="px-1.5 rounded-full text-[10px] tabular-nums font-mono bg-white text-amber-800 border border-amber-300">
                    {nbAAttribuer}
                  </span>
                </button>
              </div>
            </div>

            {/* Filter by Receptionist Agent */}
            <div className="pt-2 border-t border-slate-200/60 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <p className="text-xs font-semibold text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-purple-600" />
                    Filtrer par Agent Référent Quai :
                  </p>
                  {currentUserRole === "RECEPTIONNISTE" && activeUserNom && (
                    <span className="text-[11px] text-slate-500 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                      Session : <strong>{activeUserNom}</strong>
                    </span>
                  )}
                </div>
                {selectedAgentFilter !== "ALL" && (
                  <button
                    type="button"
                    onClick={() => setSelectedAgentFilter("ALL")}
                    className="text-[11px] font-bold text-purple-600 hover:text-purple-800 underline cursor-pointer"
                  >
                    Afficher tous les agents ({provinceParcels.length})
                  </button>
                )}
              </div>

                <div className="flex flex-wrap gap-1.5">
                  {receptionistFilters.map((f) => {
                    const count =
                      f.id === "ALL"
                        ? provinceParcels.length
                        : provinceParcels.filter((p) => p.receptionniste_nom === f.id).length;
                    const isSelected = selectedAgentFilter === f.id;

                    return (
                      <button
                        key={f.id}
                        type="button"
                        data-cy={`filter-agent-${f.id.toLowerCase().replace(/\s+/g, "-")}`}
                        onClick={() => setSelectedAgentFilter(f.id)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 border cursor-pointer ${
                          isSelected
                            ? "bg-slate-900 text-white border-slate-900 shadow-xs font-bold"
                            : "bg-white hover:bg-slate-50 text-slate-700 border-slate-200 shadow-xs"
                        }`}
                      >
                        <span>{f.icon}</span>
                        <span>{f.short}</span>
                        <span
                          className={`px-1.5 py-0.2 rounded-full text-[10px] tabular-nums font-mono font-bold ${
                            isSelected ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

            {/* Quick Assignment Toolbar */}
            <div className="bg-white border border-slate-200 p-3 rounded-xl shadow-xs flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
              {/* Selection actions */}
              <div className="flex items-center gap-2.5">
                <button
                  onClick={handleSelectAllVisible}
                  data-cy="select-all-btn"
                  className="flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition-colors border border-slate-200"
                >
                  {filteredParcels.length > 0 &&
                  filteredParcels.every((p) => selectedParcelIds.includes(p.id)) ? (
                    <CheckSquare className="w-3.5 h-3.5 text-purple-600" />
                  ) : (
                    <Square className="w-3.5 h-3.5 text-slate-400" />
                  )}
                  <span>Tout sélectionner ({filteredParcels.length})</span>
                </button>

                <div className="text-xs">
                  <span className="font-semibold text-slate-800" data-cy="selected-count">
                    {selectedParcelIds.length} sélectionné(s)
                  </span>
                  {selectedParcelIds.length > 0 && (
                    <span className="text-emerald-700 ml-2 font-semibold">
                      • COD : {selectedParcelsTotal.toLocaleString("fr-FR")} Ar
                    </span>
                  )}
                </div>
              </div>

              {/* Courier Selection & Parametric Capacity */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-slate-500 font-medium">Affecter au livreur :</span>
                  <select
                    value={assignedCourierId}
                    onChange={(e) => setAssignedCourierId(e.target.value ? Number(e.target.value) : "")}
                    data-cy="select-courier"
                    className="bg-white border border-slate-300 text-slate-900 text-xs font-medium px-2.5 py-1.5 rounded-lg focus:border-purple-500 focus:outline-none"
                  >
                    <option value="">-- Sélectionner un livreur --</option>
                    {availableCouriers.map((c) => {
                      const cTours = tours.filter((t) => t.courier_id === c.id && t.status !== "CLOTURE");
                      const cAssigned = Math.max(
                        cTours.reduce((sum, t) => sum + (t.parcels_count ?? (t.parcels ? t.parcels.length : 0)), 0),
                        c.today_parcels_count || 0
                      );
                      const cMax = Math.min(c.max_parcels || 30, 30);
                      return (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.vehicle_type} - {c.phone_formatted}){c.assigned_axis ? ` [${c.assigned_axis}]` : ""} — {cAssigned > 0 ? `${cAssigned}/${cMax} colis déjà assignés` : `0/${cMax} en cours`}
                        </option>
                      );
                    })}
                  </select>
                </div>

                {/* Courier Capacity Indicator & Configurator */}
                {selectedCourier && (
                  <div className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                    <span className="text-slate-500 font-medium">Capacité :</span>
                    <span
                      data-cy="courier-capacity-display"
                      className={`font-mono font-bold ${
                        isSurcharge ? "text-red-600" : "text-emerald-600"
                      }`}
                    >
                      {totalProjectedLoad} / {courierCapacity} max
                    </span>
                    {courierExistingParcelsCount > 0 && (
                      <span className="text-[10px] text-slate-500 font-normal">
                        ({courierExistingParcelsCount} existant{courierExistingParcelsCount > 1 ? "s" : ""} + {selectedParcelIds.length} sélectionné{selectedParcelIds.length > 1 ? "s" : ""})
                      </span>
                    )}
                    <div className="flex items-center gap-1 ml-1.5 border-l border-slate-200 pl-1.5">
                      <span className="text-[10px] text-slate-500">Plafond (max 30):</span>
                      <input
                        type="number"
                        min={1}
                        max={30}
                        data-cy="input-courier-capacity"
                        value={courierCapacityInput}
                        onChange={(e) => setCourierCapacityInput(Number(e.target.value))}
                        className="w-12 px-1 py-0.5 text-center font-mono font-semibold text-xs bg-white border border-slate-300 rounded text-slate-900 focus:outline-none focus:border-purple-500"
                      />
                      {peut("livreurs.capacite_axe") && (<button
                        type="button"
                        data-cy="btn-update-capacity"
                        onClick={handleSaveCapacity}
                        disabled={isUpdatingCapacity}
                        className="px-2 py-0.5 bg-purple-600 hover:bg-purple-500 text-white rounded text-[10px] font-bold"
                      >
                        {isUpdatingCapacity ? "..." : "OK"}
                      </button>)}
                    </div>
                  </div>
                )}

                {/* Assign button */}
                {peut("tournees.creer") && (<button
                  onClick={handleAssignToTour}
                  disabled={selectedParcelIds.length === 0 || !assignedCourierId || isAssigning || isSurcharge}
                  data-cy="assign-tour-btn"
                  className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold uppercase tracking-wider transition-all shadow-xs ${
                    selectedParcelIds.length > 0 && assignedCourierId && !isAssigning && !isSurcharge
                      ? "bg-purple-600 hover:bg-purple-500 text-white cursor-pointer"
                      : "bg-slate-100 text-slate-400 cursor-not-allowed border border-slate-200"
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>
                    {isAssigning
                      ? "Assignation..."
                      : isSurcharge
                      ? `Capacité dépassée (${totalProjectedLoad}/${courierCapacity})`
                      : `Assigner (${selectedParcelIds.length} colis)`}
                  </span>
                </button>)}
              </div>
            </div>

            {/* Capacity Overload Warning Alert */}
            {isSurcharge && (
              <div
                data-cy="capacity-warning-banner"
                className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs font-medium flex items-center gap-2 shadow-xs"
              >
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>
                  {isSurchargeOver30
                    ? `🚨 Surcharge stricte : un livreur ne peut transporter que 30 colis au maximum (${totalProjectedLoad} colis : ${courierExistingParcelsCount > 0 ? `${courierExistingParcelsCount} déjà assigné(s) + ` : ""}${selectedParcelIds.length} sélectionnés). Veuillez réduire le lot.`
                    : `Capacité maximale dépassée : le livreur ${selectedCourier?.name} ne peut prendre que ${courierCapacity} colis maximum (${courierExistingParcelsCount > 0 ? `${courierExistingParcelsCount} déjà assigné(s) + ` : ""}${selectedParcelIds.length} sélectionnés). Réduisez la sélection ou ajustez le plafond paramétrable.`}
                </span>
              </div>
            )}

            {/* Search Input */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher par N° BDR, Destinataire, Téléphone, Adresse..."
                className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:border-purple-500 shadow-xs"
              />
            </div>
          </div>

          {/* Province Table with 10 lines max & overflow-hidden */}
          <div
            data-cy="parcels-table-container"
            className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs"
          >
            <div className="overflow-x-auto overflow-y-hidden">
              {memoParcel && (
                <PointageMemoModal parcel={memoParcel} onClose={() => setMemoParcel(null)} onSaved={() => loadStockParcels()} />
              )}
              <table className="w-full text-left text-xs" data-cy="stock-parcels-table">
                <thead className="bg-slate-50 text-slate-600 text-[11px] uppercase tracking-wider font-semibold border-b border-slate-200 sticky top-0 z-10">
                  <tr>
                    <th className="w-8 py-2.5 px-1"></th>
                    <th className="py-2.5 px-3 w-10 text-center">
                      <input
                        type="checkbox"
                        checked={
                          paginatedParcels.length > 0 &&
                          paginatedParcels.every((p) => selectedParcelIds.includes(p.id))
                        }
                        onChange={handleToggleSelectCurrentPage}
                        disabled={!assignedCourierId}
                        title="Sélectionner tous les colis de la page courante"
                        className="rounded border-slate-300 text-purple-600 focus:ring-0 cursor-pointer"
                      />
                    </th>
                    <th className="py-2.5 px-3">N° BDR</th>
                    <th className="py-2.5 px-3">Expéditeur</th>
                    <th className="py-2.5 px-3">Destinataire Province</th>
                    <th className="py-2.5 px-3">Gare / Adresse</th>
                    <th className="py-2.5 px-3">Flux & Axe</th>
                    <th className="py-2.5 px-3 text-right">Montant COD</th>
                    <th className="py-2.5 px-3 text-center">Lieu Encaissement</th>
                    <th className="py-2.5 px-3 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {paginatedParcels.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-12 text-center text-slate-400">
                        <Package className="w-8 h-8 mx-auto text-slate-300 mb-2" />
                        <p className="font-semibold text-xs text-slate-600">Aucun colis Province en dépôt pour ces filtres.</p>
                      </td>
                    </tr>
                  ) : (
                    paginatedParcels.map((p) => {
                      const isSelected = selectedParcelIds.includes(p.id);
                      return (
                        <React.Fragment key={p.id}>
                        <tr
                          onClick={() => handleToggleSelectParcel(p.id)}
                          data-cy={`parcel-row-${p.id}`}
                          style={styleLigneStatut(p.status, isSelected ? "#f3e8ff" : undefined)}
                          className={`transition-colors ${!assignedCourierId ? "bg-slate-100/80 opacity-50 cursor-not-allowed" : "hover:bg-purple-50/40 cursor-pointer"} ${
                            isSelected ? "bg-purple-50/70" : ""
                          }`}
                        >
                          <td className="py-2.5 px-1 text-center" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => setLignesOuvertes((prev) => (prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id]))}
                              title="Afficher / masquer le détail du colis"
                              data-cy={`parcel-fold-${p.id}`}
                              className="p-1 rounded hover:bg-slate-200/70 text-slate-500 cursor-pointer"
                            >
                              {lignesOuvertes.includes(p.id) ? <ChevronBas className="w-4 h-4" /> : <ChevronDroite className="w-4 h-4" />}
                            </button>
                          </td>
                          <td className="py-2.5 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => handleToggleSelectParcel(p.id)}
                              disabled={!assignedCourierId}
                              className="rounded border-slate-300 text-purple-600 focus:ring-0 cursor-pointer"
                            />
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className="font-mono font-bold text-purple-700 text-xs block">
                              {p.tracking_number}
                            </span>
                            {p.receptionniste_nom && (
                              <div
                                className="text-[10px] text-slate-400 font-normal flex items-center gap-1 mt-0.5 truncate max-w-[130px]"
                                title={`Agent créateur : ${p.receptionniste_nom}`}
                              >
                                <span className="text-slate-300">👤</span>
                                <span className="truncate">{p.receptionniste_nom}</span>
                              </div>
                            )}
                            {p.dernier_agent_nom && p.dernier_agent_nom !== p.receptionniste_nom && (
                              <div
                                className="text-[10px] text-indigo-500 font-normal flex items-center gap-1 mt-0.5 truncate max-w-[130px]"
                                title={`Dernière action par : ${p.dernier_agent_nom} (${p.derniere_action || ''})`}
                              >
                                <span>⚡</span>
                                <span className="truncate">{p.dernier_agent_nom}</span>
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-slate-900 text-xs">{p.sender_name || "N/A"}</div>
                            <span className="text-[10px] text-slate-400 uppercase font-medium">
                              {p.sender_type || "CYBERMARCHAND"}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-slate-900 text-xs">{p.recipient_name}</div>
                            <div className="mt-0.5"><MemoButton parcel={p} onClick={() => setMemoParcel(p)} /><MemoText parcel={p} /></div>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <span className="font-mono text-slate-600 text-xs tabular-nums">
                                {p.recipient_phone_formatted || p.recipient_phone}
                              </span>
                              <OperatorBadge operator={p.operator} isSmall />
                            </div>
                            {p.observation && (
                              <div className="mt-1 max-w-[180px] truncate text-[10px] font-semibold text-blue-700" title={p.observation}>
                                Obs. : {p.observation}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 max-w-xs truncate text-slate-800 text-xs font-medium" title={p.delivery_address}>
                            {p.delivery_address}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <AxisBadge axis={p.axis} isManual={p.is_manual_axis} />
                              <span className="px-1.5 py-0.2 rounded text-[10px] font-semibold uppercase bg-purple-50 text-purple-700 border border-purple-200">
                                {p.flux_type}
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold text-emerald-700 font-mono text-xs tabular-nums">
                            {p.total_to_collect_formatted || `${p.total_to_collect.toLocaleString("fr-FR")} Ar`}
                          </td>
                          <td className="py-2.5 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                            {peut("colis.modifier_contact") && (<button
                              type="button"
                              data-cy={`toggle-encaissement-lieu-${p.id}`}
                              onClick={() => handleToggleEncaissementLieu(p)}
                              title="Cliquer pour basculer : Récupéré au Siège ↔ Récupéré par Livreur"
                              className={`px-2.5 py-1 rounded-full text-[10px] font-bold border transition inline-flex items-center gap-1 cursor-pointer shadow-2xs ${
                                p.encaissement_lieu === "SIEGE"
                                  ? "bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100"
                                  : "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                              }`}
                            >
                              {p.encaissement_lieu === "SIEGE" ? "🏢 Au Siège" : "🛵 Par Livreur"}
                            </button>)}
                          </td>
                          <td className="py-2.5 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                            <div className="flex items-center justify-center gap-1">
                              <button
                                onClick={() => {
                                  setEditingAxisParcel(p);
                                  setTargetAxis(p.axis);
                                  setTargetFee("");
                                  setAxisFeeError(null);
                                }}
                                data-cy={`edit-axis-btn-${p.id}`}
                                title="Modifier l'axe province"
                                className="px-2 py-0.5 bg-slate-50 hover:bg-purple-50 text-slate-600 hover:text-purple-700 border border-slate-200 rounded text-[10px] font-medium flex items-center gap-1 transition shadow-xs cursor-pointer"
                              >
                                <MapPin className="w-3 h-3 text-purple-600" />
                                <span>Axe</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setHistoryModalParcel(p)}
                                title="Historique & Traçabilité (qui a fait quoi sur ce colis)"
                                className="p-1 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded transition border border-transparent hover:border-blue-200 cursor-pointer"
                              >
                                <History className="w-3.5 h-3.5 text-slate-500" />
                              </button>
                            </div>
                          </td>
                        </tr>
                        {lignesOuvertes.includes(p.id) && (
                          <tr data-cy={`parcel-detail-${p.id}`} style={styleLigneStatut(p.status)} className="border-b border-slate-300">
                            <td colSpan={10} className="p-0">
                              <ParcelDetailPanel parcel={p} />
                            </td>
                          </tr>
                        )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Controls Bar */}
            {filteredParcels.length > 0 && (
              <div
                data-cy="pagination-container"
                className="p-3 border-t border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs"
              >
                <div className="text-slate-500 font-medium flex items-center gap-2">
                  <span>
                    Affichage de{" "}
                    <strong className="text-slate-900 font-mono">
                      {(currentPage - 1) * ITEMS_PER_PAGE + 1}
                    </strong>{" "}
                    à{" "}
                    <strong className="text-slate-900 font-mono">
                      {Math.min(currentPage * ITEMS_PER_PAGE, filteredParcels.length)}
                    </strong>{" "}
                    sur{" "}
                    <strong className="text-slate-900 font-mono" data-cy="pagination-total-count">
                      {filteredParcels.length}
                    </strong>{" "}
                    colis
                  </span>
                  <span className="text-[10px] px-2 py-0.5 bg-purple-50 text-purple-700 border border-purple-200 rounded-md font-semibold">
                    10 lignes max / page
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCurrentPage(1)}
                    disabled={currentPage === 1}
                    data-cy="btn-page-first"
                    className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed font-medium text-xs transition shadow-2xs"
                    title="Première page"
                  >
                    « Début
                  </button>
                  <button
                    type="button"
                    onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                    disabled={currentPage === 1}
                    data-cy="btn-page-prev"
                    className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed font-medium text-xs transition shadow-2xs"
                  >
                    ‹ Précédent
                  </button>

                  <div className="flex items-center gap-1">
                    {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                      let pageNum = i + 1;
                      if (totalPages > 5) {
                        if (currentPage <= 3) pageNum = i + 1;
                        else if (currentPage >= totalPages - 2) pageNum = totalPages - 4 + i;
                        else pageNum = currentPage - 2 + i;
                      }
                      const isActive = pageNum === currentPage;
                      return (
                        <button
                          key={pageNum}
                          type="button"
                          onClick={() => setCurrentPage(pageNum)}
                          data-cy={`btn-page-${pageNum}`}
                          className={`w-7 h-7 rounded-lg text-xs font-bold transition ${
                            isActive
                              ? "bg-purple-600 text-white shadow-xs"
                              : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 shadow-2xs"
                          }`}
                        >
                          {pageNum}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                    disabled={currentPage === totalPages}
                    data-cy="btn-page-next"
                    className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed font-medium text-xs transition shadow-2xs"
                  >
                    Suivant ›
                  </button>
                  <button
                    type="button"
                    onClick={() => setCurrentPage(totalPages)}
                    disabled={currentPage === totalPages}
                    data-cy="btn-page-last"
                    className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed font-medium text-xs transition shadow-2xs"
                    title="Dernière page"
                  >
                    Fin »
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: ROADMAPS & FEUILLES DE ROUTE PROVINCE                              */}
      {/* ========================================================================= */}
      {activeTab === "roadmaps" && (
        <div className="space-y-4">
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                <Truck className="w-4 h-4 text-purple-600" />
                Tournées Province pour le {selectedDate} ({tours.length})
              </h2>
            </div>

            {reassignFeedback && (
              <div
                data-cy="reassign-feedback-banner"
                className="mb-3 p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center justify-between"
              >
                <span>✓ {reassignFeedback}</span>
                <button onClick={() => setReassignFeedback(null)} className="underline text-[10px] font-bold">
                  Fermer
                </button>
              </div>
            )}

            {tours.length === 0 ? (
              <div className="p-8 bg-white border border-slate-200 rounded-xl text-center text-slate-500 shadow-xs">
                <Truck className="w-9 h-9 mx-auto text-slate-400 mb-2" />
                <p className="font-bold text-slate-700 text-sm">Aucune tournée active pour cette date</p>
                <p className="text-xs text-slate-500 mt-1">
                  Passez sur l&apos;onglet &quot;Écran 03B • Dépôts Gares&quot; pour affecter des colis aux coursiers.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {tours.map((t) => {
                  const isSelected = selectedTourId === t.id;
                  return (
                    <div
                      key={t.id}
                      onClick={() => handleSelectTour(t.id)}
                      data-cy={`tour-card-${t.id}`}
                      className={`p-3.5 rounded-xl border cursor-pointer transition-all ${
                        isSelected
                          ? "bg-purple-50/80 border-purple-500 shadow-xs ring-1 ring-purple-500/20"
                          : "bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/50 shadow-xs"
                      }`}
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-mono font-bold text-purple-700">
                              #TOUR-{String(t.id).padStart(4, "0")}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                                t.status === "CLOTURE"
                                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                  : t.status === "EN_COURS"
                                  ? "bg-purple-50 text-purple-700 border border-purple-200"
                                  : "bg-indigo-50 text-indigo-700 border border-indigo-200"
                              }`}
                            >
                              {t.status}
                            </span>
                          </div>
                          <h3 className="text-xs font-bold text-slate-900 mt-1">
                            {t.courier_name || `Livreur #${t.courier_id}`}
                          </h3>
                          <p className="text-[11px] text-slate-500">{t.courier_vehicle || "Deux-roues"}</p>
                        </div>
                        <div className="text-right">
                          <span className="text-xs font-semibold text-slate-600">
                            {t.parcels_count || t.parcels?.length || 0} colis
                          </span>
                          <p className="text-xs font-bold text-emerald-700 font-mono mt-0.5">
                            {t.theoretical_total.toLocaleString("fr-FR")} Ar
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Selected tour detail */}
          {selectedTour && (
            <div className="space-y-3">
              <div className="bg-white border border-slate-200 p-4 rounded-xl shadow-xs">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono font-bold px-2 py-0.5 bg-purple-50 text-purple-700 border border-purple-200 rounded">
                        #TOUR-{String(selectedTour.id).padStart(4, "0")}
                      </span>
                      <h2 className="text-base font-bold text-slate-900">
                        Feuille de Route : {selectedTour.courier_name}
                      </h2>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 mt-1.5">
                      <span>
                        📞 <strong>Contact :</strong> {selectedTour.courier_phone_formatted || selectedTour.courier_phone || "N/A"}
                      </span>
                      <span>
                        🛵 <strong>Véhicule :</strong> {selectedTour.courier_vehicle || "Standard"}
                      </span>
                      <span>
                        📦 <strong>Total Colis :</strong> {selectedTour.parcels?.length || 0}
                      </span>
                      <span className="text-emerald-700 font-bold">
                        💰 <strong>Total Dû Livreur :</strong> {selectedTour.theoretical_total.toLocaleString("fr-FR")} Ar
                      </span>
                      {selectedTour.parcels?.some((p) => p.encaissement_lieu === "SIEGE") && (
                        <span className="text-blue-700 font-bold bg-blue-50 px-2 py-0.5 rounded border border-blue-200 text-[11px]">
                          🏢 Dont au Siège : {selectedTour.parcels.filter(p => p.encaissement_lieu === "SIEGE").reduce((sum, p) => sum + p.total_to_collect, 0).toLocaleString("fr-FR")} Ar (non réclamé au livreur)
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => setShowRoadmapPrint(true)}
                      data-cy="open-a4-roadmap-btn"
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-semibold transition-colors border border-slate-200 shadow-xs"
                    >
                      <Printer className="w-3.5 h-3.5 text-purple-600" />
                      <span>Feuille A4 paysage</span>
                    </button>
                    <button
                      onClick={() => setShowWhatsAppModal(true)}
                      data-cy="share-whatsapp-btn"
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-lg text-xs font-semibold transition-colors border border-emerald-200 shadow-xs"
                    >
                      <MessageSquare className="w-3.5 h-3.5 text-emerald-600" />
                      <span>WhatsApp</span>
                    </button>
                    {selectedTour.status === "ASSIGNE" && (
                      peut("tournees.demarrer") ? (<button
                        onClick={() => handleStartTour(selectedTour.id)}
                        data-cy="start-tour-btn"
                        className="flex items-center gap-1.5 px-3.5 py-1.5 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-xs font-semibold transition-colors shadow-xs"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>Démarrer</span>
                      </button>) : null
                    )}
                  </div>
                </div>
              </div>

              {/* Parcels in tour */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs divide-y divide-slate-100">
                {selectedTour.parcels?.map((p, idx) => (
                  <div key={p.id} className="p-3 flex items-center justify-between hover:bg-slate-50 transition-colors">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900 text-xs">#{idx + 1} BDR-{p.tracking_number}</span>
                        <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded border ${
                          p.encaissement_lieu === "SIEGE"
                            ? "bg-blue-50 text-blue-700 border-blue-200"
                            : "bg-emerald-50 text-emerald-700 border-emerald-200"
                        }`}>
                          {p.encaissement_lieu === "SIEGE" ? "🏢 COD au Siège" : "🛵 COD Livreur"}
                        </span>
                      </div>
                      <span className="text-xs text-slate-500 block mt-0.5">{p.recipient_name} ({p.delivery_address})</span>
                    </div>
                    <div className="flex items-center gap-3">
                      {p.encaissement_lieu === "SIEGE" ? (
                        <div className="text-right">
                          <span className="font-mono font-bold text-blue-700 text-xs tabular-nums block">
                            0 Ar à décharger
                          </span>
                          <span className="text-[10px] text-slate-400">
                            ({p.total_to_collect?.toLocaleString("fr-FR")} Ar au siège)
                          </span>
                        </div>
                      ) : (
                        <span className="font-mono font-bold text-emerald-700 text-xs tabular-nums">
                          {p.total_to_collect_formatted || `${p.total_to_collect.toLocaleString("fr-FR")} Ar`}
                        </span>
                      )}
                      {selectedTour.status === "ASSIGNE" && (
                        peut("tournees.retirer_colis") ? (<button
                          onClick={() => handleUnassign(selectedTour.id, p.id)}
                          data-cy={`unassign-btn-${p.id}`}
                          className="px-2 py-1 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[10px] font-semibold rounded transition-colors"
                        >
                          Désassigner
                        </button>) : null
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* MODAL: EDIT AXIS */}
      {editingAxisParcel && (
        <div
          data-cy="modal-edit-axis"
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-in fade-in"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 space-y-3.5 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <span className="p-2 bg-purple-50 text-purple-600 rounded-lg border border-purple-100">
                  <MapPin className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">Sélection Manuelle de l&apos;Axe Logistique</h3>
                  <p className="text-[11px] text-slate-500 font-mono">Colis BDR-{editingAxisParcel.tracking_number}</p>
                </div>
              </div>
              <button
                onClick={() => setEditingAxisParcel(null)}
                className="text-slate-400 hover:text-slate-700 text-sm p-1"
              >
                ✕
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 block uppercase tracking-wider">
                Choisir le Nouvel Axe
              </label>
              <select
                data-cy="select-override-axis"
                value={targetAxis}
                onChange={(e) => setTargetAxis(e.target.value as LogisticAxis)}
                className="w-full bg-white border border-slate-300 text-slate-800 font-medium text-xs rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500"
              >
                <optgroup label="🛵 Réseau Urbain (Grand Tanà - 9 Axes Réels)">
                  <option value="AXE_CENTRE_1">1. Axe Centre Ville 1 (Hyper-Centre & Analakely)</option>
                  <option value="AXE_CENTRE_2">2. Axe Centre Ville 2 (Péri-Centre & Antanimena)</option>
                  <option value="AXE_ITAOSY">3. Axe Itaosy (67Ha, Itaosy & Ouest)</option>
                  <option value="AXE_AMPITATAFIKA">4. Axe Ampitatafika (Ampefiloha & Fenoarivo)</option>
                  <option value="AXE_AMBOHIMANGAKELY">5. Axe Ambohimangakely (Besarety & RN2)</option>
                  <option value="AXE_SABOTSY_NAMEHANA">6. Axe Sabotsy Namehana (Ankadikely & RN3)</option>
                  <option value="AXE_IVATO">7. Axe Ivato (RN4 Digue & Aéroport)</option>
                  <option value="AXE_IAVOLOHA">8. Axe Iavoloha (RN7 Sud & Tanjombato)</option>
                  <option value="AXE_ALASORA">9. Axe Alasora (Mandroseza & By-pass)</option>
                </optgroup>
                {/* Une gare dont l'axe figure déjà dans le groupe urbain n'ajoute rien : pas de valeur en double */}
                {gareAxisOptions(zonesGaresState)
                  .filter((o) => !["AXE_CENTRE_1", "AXE_CENTRE_2", "AXE_ITAOSY", "AXE_AMPITATAFIKA", "AXE_AMBOHIMANGAKELY", "AXE_SABOTSY_NAMEHANA", "AXE_IVATO", "AXE_IAVOLOHA", "AXE_ALASORA"].includes(o.value))
                  .length > 0 && (
                  <optgroup label="🏢 Gares Routières (référentiel)">
                    {gareAxisOptions(zonesGaresState)
                      .filter((o) => !["AXE_CENTRE_1", "AXE_CENTRE_2", "AXE_ITAOSY", "AXE_AMPITATAFIKA", "AXE_AMBOHIMANGAKELY", "AXE_SABOTSY_NAMEHANA", "AXE_IVATO", "AXE_IAVOLOHA", "AXE_ALASORA"].includes(o.value))
                      .map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                  </optgroup>
                )}
              </select>
            </div>

            {/* Nouveau frais de livraison : obligatoire à chaque changement d'axe */}
            <div className="space-y-1.5">
              <label htmlFor="input-override-axis-fee" className="text-xs font-semibold text-slate-700 block uppercase tracking-wider">
                Nouveau frais de livraison (Ar) <span className="text-rose-600">*</span>
              </label>
              <input
                id="input-override-axis-fee"
                data-cy="input-override-axis-fee"
                type="number"
                min={0}
                step={500}
                inputMode="numeric"
                required
                value={targetFee}
                onChange={(e) => {
                  setTargetFee(e.target.value);
                  setAxisFeeError(null);
                }}
                placeholder={`Frais actuel : ${editingAxisParcel.delivery_fee.toLocaleString("fr-FR")} Ar`}
                className={`w-full bg-white border text-slate-800 font-medium text-xs rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500 ${
                  axisFeeError ? "border-rose-400" : "border-slate-300"
                }`}
              />
              {axisFeeError && <p className="text-[11px] text-rose-600 font-medium">{axisFeeError}</p>}
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingAxisParcel(null)}
                className="px-3.5 py-1.5 font-medium text-xs text-slate-600 hover:text-slate-900 transition"
              >
                Annuler
              </button>
              <button
                data-cy="btn-confirm-override-axis"
                onClick={handleConfirmOverrideAxis}
                disabled={isSavingAxis || targetFee.trim() === ""}
                className="px-4 py-2 bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white font-semibold text-xs uppercase tracking-wider rounded-lg transition shadow-xs flex items-center gap-1.5"
              >
                {isSavingAxis ? "Enregistrement..." : "Confirmer"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modals Thermal Ticket & WhatsApp */}
      {showRoadmapPrint && selectedTour && (
        <RoadmapA4Landscape tour={selectedTour} onClose={() => setShowRoadmapPrint(false)} />
      )}
      {showWhatsAppModal && selectedTour && (
        <WhatsAppModal tour={selectedTour} onClose={() => setShowWhatsAppModal(false)} />
      )}

      {/* Modal d'historique et de traçabilité des flux province */}
      <ParcelHistoryModal
        parcel={historyModalParcel}
        isOpen={Boolean(historyModalParcel)}
        onClose={() => setHistoryModalParcel(null)}
      />
    </div>
  );
}
