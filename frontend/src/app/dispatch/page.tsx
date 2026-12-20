"use client";

import { MemoButton, MemoText, PointageMemoModal } from "@/components/PointageMemo";
import React, { useState, useEffect, useMemo } from "react";
import { ChevronDown as ChevronBas, ChevronRight as ChevronDroite } from "lucide-react";
import { styleLigneStatut } from "@/lib/statusTint";
import { ParcelDetailPanel } from "@/components/ParcelDetailPanel";
import { gareFiltersFromZones, gareAxisOptions, ZoneGare } from "@/lib/gares";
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
  Trash2,
  History,
} from "lucide-react";
import { ParcelHistoryModal } from "@/components/ParcelHistoryModal";
import { AxisBadge } from "@/components/AxisBadge";
import { OperatorBadge } from "@/components/OperatorBadge";
import { RoadmapA4Landscape } from "@/components/RoadmapA4Landscape";
import { WhatsAppModal } from "@/components/WhatsAppModal";
import {
  fetchAxes,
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
  updateCourierAxis,
  deleteParcel,
  bulkDeleteParcels,
  fetchUsers,
  fetchMasterZones,
} from "@/lib/api";
import { AxisInfo, Courier, LogisticAxis, Parcel, Tour, UserItem } from "@/types";
import { getTodayDateString } from "@/lib/date";
import { construireFiltresAgents, ROLES_FILTRE_AGENTS } from "@/lib/agentFilters";
import { totalARecouvrer } from "@/lib/tourTotals";
import { useDateTravail } from "@/context/DateTravailContext";



import { usePermissions } from "@/context/PermissionsContext";
export default function DispatchPage() {
  // Gares lues dans le référentiel (zones type=gare) : aucune liste codée en dur
  const [gareZones, setGareZones] = useState<ZoneGare[]>([]);
  const gareFilters = useMemo(() => gareFiltersFromZones(gareZones), [gareZones]);
  useEffect(() => {
    fetchMasterZones({ type: "gare" })
      .then((z: any) => setGareZones(Array.isArray(z) ? z : []))
      .catch(() => setGareZones([]));
  }, []);
  const [activeTab, setActiveTab] = useState<"dispatch" | "roadmaps">("dispatch");
  const [roadmapStatusFilter, setRoadmapStatusFilter] = useState<"ALL" | "ACTIVE" | "ARCHIVED">("ALL");
  // Date de travail commune (barre du haut) : la même sur toutes les pages
  const { dateTravail: selectedDate } = useDateTravail();  // date unique : barre du haut
  const { peut } = usePermissions();  // boutons affichés selon les permissions du rôle

  // Master data
  const [couriers, setCouriers] = useState<Courier[]>([]);
  const [axes, setAxes] = useState<AxisInfo[]>([]);
  // Filtres d'axe construits depuis le référentiel (table axes), sans liste en dur
  const AXIS_OPTIONS = useMemo<{ code: LogisticAxis | "ALL"; label: string; short: string }[]>(
    () => [
      { code: "ALL", label: "Tous les Axes", short: "Tous" },
      ...axes
        .filter((a) => a.type_axe !== "PROVINCE")
        .map((a) => ({
          code: a.code as LogisticAxis,
          label: a.libelle,
          short: a.libelle.replace(/^Axe\s+/i, "").split(/[\s(]/)[0],
        })),
    ],
    [axes],
  );
  const [receptionists, setReceptionists] = useState<UserItem[]>([]);


  // Dispatch state (Écran 03)
  const [stockParcels, setStockParcels] = useState<Parcel[]>([]);
  // Agents de quai + toute personne ayant réceptionné un colis du stock (voir lib/agentFilters)
  const receptionistFilters = construireFiltresAgents(receptionists, stockParcels);
  const [selectedAxis, setSelectedAxis] = useState<LogisticAxis | "ALL">("ALL");
  const [selectedGare, setSelectedGare] = useState<string>("ALL");
  const [selectedAgentFilter, setSelectedAgentFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedParcelIds, setSelectedParcelIds] = useState<number[]>([]);
  // Colis dont la ligne est dépliée (détail + bande de statut), dans les tableaux de cette page
  const [lignesOuvertes, setLignesOuvertes] = useState<number[]>([]);
  const [memoParcel, setMemoParcel] = useState<any | null>(null);
  const [assignedCourierId, setAssignedCourierId] = useState<number | "">("");
  const [courierCapacityInput, setCourierCapacityInput] = useState<number>(30);
  const [isUpdatingCapacity, setIsUpdatingCapacity] = useState<boolean>(false);
  const [isAssigning, setIsAssigning] = useState<boolean>(false);
  const [assignSuccessMessage, setAssignSuccessMessage] = useState<string | null>(null);

  // Pagination state (Écran 03) - 10 lignes max par page
  const [currentPage, setCurrentPage] = useState<number>(1);
  const ITEMS_PER_PAGE = 10;

  // Roadmaps state (Écran 04)
  const [tours, setTours] = useState<Tour[]>([]);
  const [selectedTourId, setSelectedTourId] = useState<number | null>(null);
  const [selectedTour, setSelectedTour] = useState<Tour | null>(null);
  const [isLoadingTourDetail, setIsLoadingTourDetail] = useState<boolean>(false);

  // Modals
  const [showRoadmapPrint, setShowRoadmapPrint] = useState<boolean>(false);
  const [showWhatsAppModal, setShowWhatsAppModal] = useState<boolean>(false);
  const [historyModalParcel, setHistoryModalParcel] = useState<Parcel | null>(null);

  // Role & Reassignment state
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
  const [reassigningParcel, setReassigningParcel] = useState<Parcel | null>(null);
  const [reassignTargetCourierId, setReassignTargetCourierId] = useState<number | "">("");
  const [reassignReason, setReassignReason] = useState<string>("Panne de moto du livreur initial");
  const [isReassigning, setIsReassigning] = useState<boolean>(false);
  const [reassignFeedback, setReassignFeedback] = useState<string | null>(null);

  // Axis modification state (CDC Section 5.2)
  const [editingAxisParcel, setEditingAxisParcel] = useState<Parcel | null>(null);
  const [targetAxis, setTargetAxis] = useState<LogisticAxis>("AXE_CENTRE_1");
  // Nouveau frais de livraison : saisie obligatoire à chaque changement d'axe (vide à l'ouverture)
  const [targetFee, setTargetFee] = useState<string>("");
  const [axisFeeError, setAxisFeeError] = useState<string | null>(null);
  const [isSavingAxis, setIsSavingAxis] = useState<boolean>(false);
  const [axisFeedback, setAxisFeedback] = useState<string | null>(null);

  // Privilege flag: Superviseur & Super Admin can delete parcels
  const isPrivileged = peut("colis.supprimer_hors_depot");  // suppression à tout statut

  // Deletion modal & handler states
  const [deleteConfirmModal, setDeleteConfirmModal] = useState<{
    isOpen: boolean;
    parcel?: Parcel;
    isBulk?: boolean;
  } | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [deleteFeedback, setDeleteFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const handleConfirmDeleteSingle = async (parcel: Parcel) => {
    try {
      setIsDeleting(true);
      await deleteParcel(parcel.id);
      setSelectedParcelIds((prev) => prev.filter((id) => id !== parcel.id));
      setDeleteFeedback({
        type: "success",
        text: `Colis BDR-${parcel.tracking_number} supprimé avec succès !`,
      });
      setDeleteConfirmModal(null);
      await loadStockParcels();
    } catch (e: any) {
      setDeleteFeedback({
        type: "error",
        text: e.message || "Erreur lors de la suppression du colis.",
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleConfirmBulkDelete = async () => {
    try {
      setIsDeleting(true);
      const res = await bulkDeleteParcels(selectedParcelIds);
      setSelectedParcelIds([]);
      setDeleteFeedback({
        type: "success",
        text: `${res.deleted_count} colis supprimé(s) avec succès !`,
      });
      setDeleteConfirmModal(null);
      await loadStockParcels();
    } catch (e: any) {
      setDeleteFeedback({
        type: "error",
        text: e.message || "Erreur lors de la suppression groupée des colis.",
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleOpenEditAxisModal = (parcel: Parcel) => {
    setEditingAxisParcel(parcel);
    setTargetAxis(parcel.axis);
    setTargetFee("");
    setAxisFeeError(null);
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
      const updated: Parcel = await overrideParcelAxis(editingAxisParcel.id, targetAxis, fee);
      setAxisFeedback(
        `Axe du colis BDR-${editingAxisParcel.tracking_number} modifié vers ${targetAxis} • frais ${fee.toLocaleString("fr-FR")} Ar`
      );
      // La réponse du serveur fait foi (axe, flux, frais et total à encaisser recalculés)
      setStockParcels((prev) => prev.map((p) => (p.id === editingAxisParcel.id ? { ...p, ...updated } : p)));
      if (selectedTour) {
        setSelectedTour((prev) => {
          if (!prev || !prev.parcels) return prev;
          return {
            ...prev,
            parcels: prev.parcels.map((p) => (p.id === editingAxisParcel.id ? { ...p, ...updated } : p)),
          };
        });
      }
      setEditingAxisParcel(null);
      setTimeout(() => setAxisFeedback(null), 4000);
    } catch (e: any) {
      alert(e.message || "Erreur lors de la modification de l'axe logistique.");
    } finally {
      setIsSavingAxis(false);
    }
  };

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

  const handleOpenReassignModal = (parcel: Parcel) => {
    if (parcel.status === "EN_COURS" && !peut("colis.reassigner_en_cours")) {
      alert("🔒 Action restreinte : Seul le Super Admin est habilité à réassigner d'urgence un colis déjà en cours de livraison.");
      return;
    }
    setReassigningParcel(parcel);
    const otherCourier = couriers.find((c) => c.id !== (parcel.courier_id || selectedTour?.courier_id));
    setReassignTargetCourierId(otherCourier ? otherCourier.id : "");
  };

  const handleConfirmReassign = async () => {
    if (!reassigningParcel || !reassignTargetCourierId) return;
    setIsReassigning(true);
    try {
      const targetCourier = couriers.find((c) => c.id === Number(reassignTargetCourierId));
      await reassignParcel(reassigningParcel.id, Number(reassignTargetCourierId), {
        tourDate: selectedDate,
        reason: reassigningParcel.status === "EN_COURS" ? reassignReason : undefined,
      });

      setReassignFeedback(
        `Colis BDR-${reassigningParcel.tracking_number} réassigné avec succès à ${targetCourier?.name || "Livreur"} !`
      );
      setReassigningParcel(null);

      await loadStockParcels();
      await loadTours();
      if (selectedTour) {
        const updated = await fetchTourDetail(selectedTour.id);
        setSelectedTour(updated);
      }
      setTimeout(() => setReassignFeedback(null), 5000);
    } catch (e: any) {
      alert(e.message || "Erreur lors de la réassignation.");
    } finally {
      setIsReassigning(false);
    }
  };

  // Initial load
  useEffect(() => {
    loadMasterData();
    loadStockParcels();
    loadTours();
  }, [selectedDate]);

  const loadMasterData = async () => {
    try {
      const [cList, aList, uList] = await Promise.all([
        fetchCouriers(),
        fetchAxes(),
        fetchUsers(ROLES_FILTRE_AGENTS, false),
      ]);
      setCouriers(cList);
      setAxes(aList);
      setReceptionists(uList);
    } catch (e) {
      console.error("Error loading master data", e);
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

  const handleSelectTour = (tourId: number) => {
    setSelectedTourId(tourId);
    loadTourDetail(tourId);
  };

  // Strictly Urban parcels on this page (CDC Section 4.1 & Écran 03A)
  // Province shipments (flux_type PROVINCE or province axis) belong exclusively to /dispatch/province
  const isProvinceParcel = (p: Parcel) =>
    p.flux_type === "PROVINCE" ||
    Boolean(p.axis && (p.axis === "AXE_PROVINCE" || p.axis.includes("PROV")));

  // Visibilité transversale entre agents (traçabilité assurée par l'historique d'audit) :
  // Les agents de quai peuvent voir tous les colis du Hub
  // Le filtre selectedAgentFilter permet de cibler un agent si désiré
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
  const urbanStockParcels = visibleStockParcels.filter((p) => !isProvinceParcel(p));
  const totalProvinceStock = visibleStockParcels.filter((p) => isProvinceParcel(p)).length;

  // Couriers: Mutualized pool across all axes - couriers are NOT assigned to axes directly.
  // The supervisor manually selects any active courier for any delivery.
  const availableCouriers = couriers.filter((c) => c.active !== false);

  const selectedCourier = couriers.find((c) => c.id === Number(assignedCourierId));
  const courierCapacity = selectedCourier ? Math.min(selectedCourier.max_parcels || 30, 30) : 30;

  // Calcul dynamique des colis déjà assignés au livreur (tournées actives du jour ou colis rattachés)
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

  // Reset selected parcels & page when axis corridor or filters change
  useEffect(() => {
    setSelectedParcelIds([]);
    setCurrentPage(1);
  }, [selectedAxis]);

  useEffect(() => {
    setSelectedParcelIds([]);
    setCurrentPage(1);
  }, [selectedAgentFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [selectedGare, searchQuery]);

  // Synchronize assigned courier with available couriers
  useEffect(() => {
    if (selectedCourier) {
      setCourierCapacityInput(selectedCourier.max_parcels || 30);
    }
  }, [selectedCourier]);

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

  // Filtered parcels for Écran 03A: all parcels (urban & province gares) grouped by the 9 real axes
  const sourceParcels = urbanStockParcels;
  const filteredParcels = sourceParcels.filter((p) => {
    if (selectedAxis !== "ALL" && p.axis !== selectedAxis) {
      return false;
    }
    // Appliquer le filtre d'agent si sélectionné dans le menu déroulant
    if (selectedAgentFilter !== "ALL") {
      if (p.receptionniste_nom !== selectedAgentFilter) {
        return false;
      }
    }
    if (searchQuery.trim() !== "") {
      const q = searchQuery.toLowerCase();
      const matchBDR = p.tracking_number.toLowerCase().includes(q);
      const matchClient = p.recipient_name?.toLowerCase().includes(q);
      const matchPhone = p.recipient_phone?.includes(q);
      const matchAddress = p.delivery_address?.toLowerCase().includes(q);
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

  // Selection handlers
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

  // Assign parcels to tour
  const handleAssignToTour = async () => {
    if (selectedParcelIds.length === 0 || !assignedCourierId || isOverCapacity) return;
    setIsAssigning(true);
    try {
      const res = await createOrAssignTour(Number(assignedCourierId), selectedDate, selectedParcelIds);
      const assignedCourier = couriers.find((c) => c.id === Number(assignedCourierId));
      setAssignSuccessMessage(
        `${selectedParcelIds.length} colis assigné(s) avec succès à la tournée de ${assignedCourier?.name || "Livreur"} !`
      );
      // Retirer immédiatement les colis assignés du stock en dépôt affiché
      setStockParcels((prev) => prev.filter((p) => !selectedParcelIds.includes(p.id)));
      setSelectedParcelIds([]);
      // Vider le livreur : les colis restants sont grisés tant qu'aucun livreur n'est choisi
      setAssignedCourierId("");
      await loadStockParcels();
      await loadTours();
      setTimeout(() => setAssignSuccessMessage(null), 4000);
    } catch (e: any) {
      alert(e.message || "Erreur lors de l'assignation de la tournée.");
    } finally {
      setIsAssigning(false);
    }
  };

  // Unassign parcel from roadmap
  const handleUnassignParcel = async (parcelId: number) => {
    if (!selectedTour) return;
    if (!confirm("Voulez-vous retirer ce colis de la tournée et le réintégrer au stock en dépôt ?")) return;
    try {
      const updated = await unassignParcelFromTour(selectedTour.id, parcelId);
      setSelectedTour(updated);
      await loadStockParcels();
      await loadTours();
    } catch (e: any) {
      alert(e.message || "Erreur lors du retrait du colis.");
    }
  };

  // Start tour (Passer en cours)
  const handleStartTour = async () => {
    if (!selectedTour) return;
    try {
      const updated = await startTour(selectedTour.id);
      setSelectedTour(updated);
      await loadTours();
    } catch (e: any) {
      alert(e.message || "Erreur lors du démarrage de la tournée.");
    }
  };

  // Aggregated metrics for Écran 03 (strictly scoped to visibleStockParcels)
  const totalStockCount = visibleStockParcels.length;
  const totalStockCOD = visibleStockParcels.reduce((sum, p) => sum + p.total_to_collect, 0);
  const selectedParcelsTotal = visibleStockParcels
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
          className="py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-all bg-blue-600 text-white shadow-xs border border-blue-600"
        >
          <span>🛵 1. LIVRAISON EN VILLE (URBAIN • 9 CORRIDORS RÉELS)</span>
        </Link>
        <Link
          href="/dispatch/province"
          data-cy="nav-dispatch-province"
          className="py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-all text-slate-600 hover:text-slate-900 hover:bg-slate-50 border border-transparent"
        >
          <span>🚌 2. EXPÉDITIONS PROVINCE (GARES ROUTIÈRES)</span>
          {totalProvinceStock > 0 && (
            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-purple-100 text-purple-700 border border-purple-200">
              {totalProvinceStock} en attente
            </span>
          )}
        </Link>
      </div>

      {/* Top Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
              <Truck className="w-4 h-4 text-blue-600" />
              03A. Dispatching Urbain — Livraison en Ville
            </h1>
            <span className="px-2 py-0.5 text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200 rounded">
              Hub Tsiazotafo • Grand Tanà
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            03. Dispatching & Feuilles de Route • Affectation matinale des 7 axes radiaux urbains aux coursiers (Plafond de colis paramétrable)
          </p>
        </div>

        {/* Date Selector & Refresh */}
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

      {/* Screen Mode Tabs (Écran 03 vs Écran 04) */}
      <div className="flex border-b border-slate-200 bg-slate-100/80 p-1 rounded-xl">
        <button
          onClick={() => setActiveTab("dispatch")}
          data-cy="tab-dispatch"
          className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-all ${
            activeTab === "dispatch"
              ? "bg-white text-blue-700 shadow-xs border border-slate-200/60"
              : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/50"
          }`}
        >
          <Package className="w-3.5 h-3.5 text-blue-600" />
          <span>Écran 03 • Dispatching Matinal</span>
          <span className="ml-1 px-1.5 py-0.2 text-[10px] font-semibold rounded bg-blue-50 text-blue-700 border border-blue-200/60">
            {totalStockCount} en stock
          </span>
        </button>

        <button
          onClick={() => setActiveTab("roadmaps")}
          data-cy="tab-roadmaps"
          className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-all ${
            activeTab === "roadmaps"
              ? "bg-white text-blue-700 shadow-xs border border-slate-200/60"
              : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/50"
          }`}
        >
          <Printer className="w-3.5 h-3.5 text-slate-500" />
          <span>Écran 04 • Feuilles de Route A4 paysage</span>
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

      {/* AXIS MODIFICATION TOAST */}
      {axisFeedback && (
        <div
          data-cy="axis-feedback-banner"
          className="p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl flex items-center justify-between shadow-xs text-xs font-medium"
        >
          <div className="flex items-center gap-2">
            <CheckCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>{axisFeedback}</span>
          </div>
          <button
            onClick={() => setAxisFeedback(null)}
            className="text-slate-500 hover:text-slate-800 text-xs underline"
          >
            Fermer
          </button>
        </div>
      )}

      {/* DELETE FEEDBACK TOAST */}
      {deleteFeedback && (
        <div
          data-cy="delete-feedback-banner"
          className={`p-2.5 border rounded-xl flex items-center justify-between shadow-xs text-xs font-medium ${
            deleteFeedback.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          <div className="flex items-center gap-2">
            {deleteFeedback.type === "success" ? (
              <CheckCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
            )}
            <span>{deleteFeedback.text}</span>
          </div>
          <button
            onClick={() => setDeleteFeedback(null)}
            className="text-slate-500 hover:text-slate-800 text-xs underline"
          >
            Fermer
          </button>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 1: ÉCRAN 03 - DISPATCHING MATINAL                                     */}
      {/* ========================================================================= */}
      {activeTab === "dispatch" && (
        <div className="space-y-3.5">
          {/* KPI Summary Cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 border-l-4 border-l-amber-500 p-3 rounded-xl shadow-xs">
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Colis en Stock (Hub)</p>
              <div className="flex items-baseline gap-2 mt-0.5">
                <span className="text-base sm:text-lg font-bold text-amber-600 tabular-nums">{totalStockCount}</span>
                <span className="text-[11px] text-slate-400">statut EN_DEPOT</span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 border-l-4 border-l-emerald-500 p-3 rounded-xl shadow-xs">
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Total COD à Répartir</p>
              <div className="flex items-baseline gap-2 mt-0.5">
                <span className="text-base sm:text-lg font-bold text-emerald-700 font-mono tabular-nums">
                  {totalStockCOD.toLocaleString("fr-FR")} Ar
                </span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 border-l-4 border-l-purple-500 p-3 rounded-xl shadow-xs">
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Colis Gares / Province</p>
              <div className="flex items-baseline gap-2 mt-0.5">
                <span className="text-base sm:text-lg font-bold text-purple-700 tabular-nums">{totalProvinceStock}</span>
                <span className="text-[11px] text-slate-400">dépôt coopératives</span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 border-l-4 border-l-blue-500 p-3 rounded-xl shadow-xs">
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Coursiers Actifs</p>
              <div className="flex items-baseline gap-2 mt-0.5">
                <span className="text-base sm:text-lg font-bold text-blue-700 tabular-nums">{couriers.length}</span>
                <span className="text-[11px] text-slate-400">disponibles quai</span>
              </div>
            </div>
          </div>

          {/* BARRE DE CONTRÔLE STICKY (Filtres Axes, Affectation Rapide, Recherche) */}
          <div
            data-cy="sticky-dispatch-controls"
            className="sticky top-0 z-20 bg-slate-50/95 backdrop-blur-md pt-2 pb-3 space-y-2.5 border-b border-slate-200/80 -mx-4 px-4 sm:-mx-8 sm:px-8 shadow-xs"
          >
            {/* Axis Radial Tabs */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
                  <Filter className="w-3.5 h-3.5 text-slate-500" />
                  Filtrer par Axe Logistique Radial :
                </p>
                <span className="text-xs text-slate-500">
                  {filteredParcels.length} colis affiché(s)
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {AXIS_OPTIONS.map((ax) => {
                  const count =
                    ax.code === "ALL"
                      ? urbanStockParcels.length
                      : ax.code === "AXE_PROVINCE"
                      ? visibleStockParcels.filter((p) => isProvinceParcel(p)).length
                      : urbanStockParcels.filter((p) => p.axis === ax.code).length;
                  const isSelected = selectedAxis === ax.code;

                  return (
                    <button
                      key={ax.code}
                      onClick={() => setSelectedAxis(ax.code)}
                      data-cy={`axis-filter-${ax.code}`}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 border ${
                        isSelected
                          ? "bg-blue-600 text-white border-blue-600 shadow-xs font-semibold"
                          : "bg-white hover:bg-slate-50 text-slate-700 border-slate-200 shadow-xs"
                      }`}
                    >
                      <span>{ax.short}</span>
                      <span
                        className={`px-1.5 py-0.2 rounded-full text-[10px] tabular-nums ${
                          isSelected ? "bg-blue-700 text-white" : "bg-slate-100 text-slate-500"
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Sub-filters for Province Gares */}
              {selectedAxis === "AXE_PROVINCE" && (
                <div className="p-2.5 bg-purple-50/70 border border-purple-200 rounded-xl mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-semibold text-purple-800 flex items-center gap-1">
                    <Building2 className="w-3.5 h-3.5" /> Gares d&apos;Antananarivo :
                  </span>
                  {gareFilters.map((g) => {
                    const keywords = g.keywords?.length ? g.keywords : [g.id.toLowerCase()];
                    const count =
                      g.id === "ALL"
                        ? visibleStockParcels.filter((p) => isProvinceParcel(p)).length
                        : visibleStockParcels.filter((p) => {
                            if (!isProvinceParcel(p)) return false;
                            const text = `${p.delivery_address} ${p.axis_label} ${(p as any).nom_partenaire || ""}`.toLowerCase();
                            return keywords.some((k) => text.includes(k.toLowerCase()));
                          }).length;
                    const isSelected = selectedGare === g.id;
                    return (
                      <button
                        key={g.id}
                        onClick={() => setSelectedGare(g.id)}
                        className={`px-2 py-0.5 text-xs rounded-md font-medium transition-colors flex items-center gap-1.5 border cursor-pointer ${
                          isSelected
                            ? "bg-purple-600 text-white border-purple-600 font-semibold"
                            : "bg-white text-purple-700 hover:bg-purple-100 border-purple-200 shadow-2xs"
                        }`}
                      >
                        <span>{g.label}</span>
                        <span
                          className={`px-1.5 py-0.2 rounded-full text-[10px] tabular-nums font-mono ${
                            isSelected
                              ? "bg-purple-700 text-white"
                              : "bg-purple-100 text-purple-700 border border-purple-200"
                          }`}
                        >
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Filter by Receptionist Agent */}
              <div className="pt-2 border-t border-slate-200/60 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs text-slate-600 font-medium">
                  <User className="w-3.5 h-3.5 text-blue-600" />
                  <span>Filtrer par Agent Quai :</span>
                  {currentUserRole === "RECEPTIONNISTE" && activeUserNom && (
                    <span className="text-[11px] text-slate-500 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                      Session : <strong>{activeUserNom}</strong>
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {receptionistFilters.map((f) => {
                    const count =
                      f.id === "ALL"
                        ? sourceParcels.length
                        : sourceParcels.filter((p) => p.receptionniste_nom === f.id).length;
                    const isSelected = selectedAgentFilter === f.id;

                    return (
                      <button
                        key={f.id}
                        type="button"
                        data-cy={`filter-agent-${f.id.toLowerCase().replace(/\s+/g, "-")}`}
                        onClick={() => setSelectedAgentFilter(f.id)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 border cursor-pointer ${
                          isSelected
                            ? "bg-slate-900 text-white border-slate-900 shadow-xs font-semibold"
                            : "bg-white hover:bg-slate-50 text-slate-700 border-slate-200 shadow-xs"
                        }`}
                      >
                        <span>{f.icon}</span>
                        <span>{f.short}</span>
                        <span
                          className={`px-1.5 py-0.2 rounded-full text-[10px] tabular-nums font-mono ${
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
            </div>

            {/* Quick Assignment Toolbar */}
            <div className="bg-white border border-slate-200 p-2.5 rounded-xl shadow-xs flex flex-wrap items-center justify-between gap-2.5">
              {/* Selection indicators */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSelectAllVisible}
                  data-cy="select-all-btn"
                  className="flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition-colors border border-slate-200 cursor-pointer"
                  title="Sélectionner tous les colis affichés"
                >
                  {filteredParcels.length > 0 &&
                  filteredParcels.every((p) => selectedParcelIds.includes(p.id)) ? (
                    <CheckSquare className="w-3.5 h-3.5 text-blue-600" />
                  ) : (
                    <Square className="w-3.5 h-3.5 text-slate-400" />
                  )}
                  <span>Tout ({filteredParcels.length})</span>
                </button>

                <div className="text-xs flex items-center gap-1.5">
                  <span className="font-semibold text-slate-800" data-cy="selected-count">
                    {selectedParcelIds.length} sélectionné(s)
                  </span>
                  {selectedParcelIds.length > 0 && (
                    <span className="text-emerald-700 font-semibold font-mono bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                      COD : {selectedParcelsTotal.toLocaleString("fr-FR")} Ar
                    </span>
                  )}
                </div>

                {isPrivileged && selectedParcelIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setDeleteConfirmModal({ isOpen: true, isBulk: true })}
                    data-cy="btn-bulk-delete-parcels"
                    className="flex items-center gap-1 px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-300 rounded-lg text-xs font-bold transition shadow-xs cursor-pointer ml-1"
                    title="Supprimer définitivement les colis sélectionnés (Superviseur / Super Admin)"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                    <span>Supprimer ({selectedParcelIds.length})</span>
                  </button>
                )}
              </div>

              {/* Courier picker & Assign Action */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-slate-500 font-medium">Affecter à :</span>
                  <select
                    value={assignedCourierId}
                    onChange={(e) => setAssignedCourierId(e.target.value ? Number(e.target.value) : "")}
                    data-cy="select-courier"
                    disabled={availableCouriers.length === 0}
                    className="border text-xs font-medium px-2.5 py-1.5 rounded-lg focus:border-blue-500 focus:outline-none bg-white border-slate-300 text-slate-900 max-w-[280px] sm:max-w-[340px] truncate"
                  >
                    <option value="">-- Sélectionner un livreur --</option>
                    {availableCouriers.length === 0 ? (
                      <option value="" disabled>
                        Aucun livreur disponible
                      </option>
                    ) : (
                      availableCouriers.map((c) => {
                        const cTours = tours.filter((t) => t.courier_id === c.id && t.status !== "CLOTURE");
                        const cAssigned = Math.max(
                          cTours.reduce((sum, t) => sum + (t.parcels_count ?? (t.parcels ? t.parcels.length : 0)), 0),
                          c.today_parcels_count || 0
                        );
                        const cMax = Math.min(c.max_parcels || 30, 30);
                        return (
                          <option key={c.id} value={c.id}>
                            {c.name} • {c.vehicle_type} ({c.phone_formatted}) — {cAssigned > 0 ? `${cAssigned}/${cMax} assignés` : `0/${cMax} en cours`}
                          </option>
                        );
                      })
                    )}
                  </select>
                </div>

                {/* Courier Capacity Indicator & Surcharge Configurator (Max 30 colis) */}
                {selectedCourier && (
                  <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs">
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
                      <span className="text-[10px] text-slate-400 font-normal">
                        ({courierExistingParcelsCount} act. + {selectedParcelIds.length} sél.)
                      </span>
                    )}
                    <div className="flex items-center gap-1 ml-1 border-l border-slate-200 pl-1.5">
                      <span className="text-[10px] text-slate-400">Plafond :</span>
                      <input
                        type="number"
                        min={1}
                        max={30}
                        data-cy="input-courier-capacity"
                        value={courierCapacityInput}
                        onChange={(e) => setCourierCapacityInput(Number(e.target.value))}
                        className="w-10 px-1 py-0.5 text-center font-mono font-semibold text-xs bg-white border border-slate-300 rounded text-slate-900 focus:outline-none focus:border-blue-500"
                      />
                      {peut("livreurs.capacite_axe") && (<button
                        type="button"
                        data-cy="btn-update-capacity"
                        onClick={handleSaveCapacity}
                        disabled={isUpdatingCapacity}
                        className="px-1.5 py-0.5 bg-blue-600 hover:bg-blue-500 text-white rounded text-[10px] font-bold"
                      >
                        {isUpdatingCapacity ? "..." : "OK"}
                      </button>)}
                    </div>
                  </div>
                )}

                {peut("tournees.creer") && (<button
                  onClick={handleAssignToTour}
                  disabled={selectedParcelIds.length === 0 || !assignedCourierId || isAssigning || isSurcharge}
                  data-cy="assign-tour-btn"
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold uppercase tracking-wider transition-all shadow-xs ${
                    selectedParcelIds.length > 0 && assignedCourierId && !isAssigning && !isSurcharge
                      ? "bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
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

            {/* Capacity Overload & Surcharge Warning Alert */}
            {isSurcharge && (
              <div
                data-cy="capacity-warning-banner"
                className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs font-medium flex items-center gap-2 shadow-xs"
              >
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>
                  {isSurchargeOver30
                    ? `🚨 Surcharge stricte : un livreur ne peut transporter que 30 colis au maximum (${totalProjectedLoad} colis : ${courierExistingParcelsCount > 0 ? `${courierExistingParcelsCount} déjà assigné(s) + ` : ""}${selectedParcelIds.length} sélectionnés). Veuillez réduire le lot à assigner.`
                    : `Capacité maximale dépassée : le livreur ${selectedCourier?.name} ne peut prendre que ${courierCapacity} colis maximum (${courierExistingParcelsCount > 0 ? `${courierExistingParcelsCount} déjà assigné(s) + ` : ""}${selectedParcelIds.length} sélectionnés). Réduisez la sélection ou ajustez le plafond paramétrable.`}
                </span>
              </div>
            )}

            {/* Search bar */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Recherche rapide : N° BDR, client, téléphone, lieu, article ou expéditeur..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-white border border-slate-200 text-slate-800 pl-8 pr-8 py-1.5 rounded-lg text-xs focus:border-blue-500 focus:outline-none placeholder-slate-400 shadow-xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600 text-xs"
                  title="Effacer la recherche"
                >
                  ✕
                </button>
              )}
            </div>
          </div>

          {/* Parcels Table with 10 lines max & overflow-hidden */}
          <div
            data-cy="parcels-table-container"
            className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs"
          >
            <div className="overflow-x-auto overflow-y-hidden">
              {memoParcel && (
                <PointageMemoModal parcel={memoParcel} onClose={() => setMemoParcel(null)} onSaved={() => loadStockParcels()} />
              )}
              <table className="w-full text-left text-xs" data-cy="stock-parcels-table">
                <thead className="bg-slate-50 text-slate-600 font-semibold uppercase tracking-wider border-b border-slate-200 text-[11px] sticky top-0 z-10">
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
                        className="rounded border-slate-300 text-blue-600 focus:ring-0 cursor-pointer"
                      />
                    </th>
                    <th className="py-2.5 px-3">BDR</th>
                    <th className="py-2.5 px-3">Donneur d&apos;Ordre</th>
                    <th className="py-2.5 px-3">Destinataire & Contact</th>
                    <th className="py-2.5 px-3">Lieu & Axe Logistique</th>
                    <th className="py-2.5 px-3">Désignation Marchandise</th>
                    <th className="py-2.5 px-3">Flux</th>
                    <th className="py-2.5 px-3 text-right">À Encaisser</th>
                    <th className="py-2.5 px-3 text-center">Statut</th>
                    <th className="py-2.5 px-3 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {paginatedParcels.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="py-12 text-center text-slate-400">
                        <Package className="w-8 h-8 mx-auto text-slate-300 mb-2" />
                        <p className="font-semibold text-xs text-slate-600">Aucun colis en attente de dispatch</p>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          Tous les colis de ce filtre ont été assignés ou le stock est vide.
                        </p>
                      </td>
                    </tr>
                  ) : (
                    paginatedParcels.map((p, index) => {
                      const isSelected = selectedParcelIds.includes(p.id);
                      return (
                        <React.Fragment key={p.id}>
                        <tr
                          onClick={() => handleToggleSelectParcel(p.id)}
                          data-cy={`parcel-row-${p.id}`}
                          style={styleLigneStatut(p.status, isSelected ? "#dbeafe" : undefined)}
                          className={`transition-colors ${!assignedCourierId ? "bg-slate-100/80 opacity-50 cursor-not-allowed" : "hover:bg-blue-50/40 cursor-pointer"} ${
                            isSelected ? "bg-blue-50/70" : ""
                          } ${index % 2 === 1 && !isSelected && assignedCourierId ? "row-alt" : ""}`}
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
                              className="rounded border-slate-300 text-blue-600 focus:ring-0 cursor-pointer"
                            />
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className="font-mono font-bold text-blue-700 text-xs block">
                              {p.tracking_number}
                            </span>
                            {p.receptionniste_nom && (
                              <div
                                className="text-[10px] text-slate-400 font-normal flex items-center gap-1 mt-0.5 truncate max-w-[130px]"
                                title={`Agent quai ayant réceptionné : ${p.receptionniste_nom}`}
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
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="font-semibold text-slate-900 text-xs truncate max-w-[140px]">{p.sender_name || "N/A"}</div>
                            <span className="text-[10px] text-slate-400 uppercase font-medium">
                              {p.sender_type || "CYBERMARCHAND"}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="font-semibold text-slate-900 text-xs">{p.recipient_name}</div>
                            <div className="mt-0.5"><MemoButton parcel={p} onClick={() => setMemoParcel(p)} /><MemoText parcel={p} /></div>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <span className="font-mono text-slate-600 text-xs tabular-nums">
                                {p.recipient_phone_formatted}
                              </span>
                              <OperatorBadge operator={p.operator} isSmall />
                            </div>
                            {p.observation && (
                              <div className="mt-1 max-w-[180px] truncate text-[10px] font-semibold text-blue-700" title={p.observation}>
                                Obs. : {p.observation}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 max-w-xs">
                            <div className="truncate text-slate-800 text-xs font-medium" title={p.delivery_address}>
                              {p.delivery_address}
                            </div>
                            <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                              <AxisBadge axis={p.axis} isManual={p.is_manual_axis} />
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenEditAxisModal(p);
                                }}
                                data-cy={`edit-axis-btn-${p.id}`}
                                title="Modifier manuellement l'axe logistique"
                                className="px-1.5 py-0.5 bg-slate-50 hover:bg-blue-50 text-slate-600 hover:text-blue-700 border border-slate-200 rounded text-[10px] font-medium flex items-center gap-1 transition shadow-xs"
                              >
                                <MapPin className="w-3 h-3 text-blue-500" />
                                <span>Modifier</span>
                              </button>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 max-w-[200px]">
                            <div className="text-slate-700 truncate text-xs font-medium" title={p.designation || "-"}>
                              {p.designation || <span className="text-slate-400 italic">-</span>}
                            </div>
                            {p.observation && (
                              <div className="mt-1">
                                {p.observation.toUpperCase().includes("URGENT") ? (
                                  <span className="inline-flex items-center gap-1 text-[9px] font-extrabold text-rose-800 bg-rose-100 px-1.5 py-0.5 rounded border border-rose-300 animate-pulse">
                                    ⚡ {p.observation}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[9px] font-semibold text-blue-800 bg-blue-50 px-1.5 py-0.5 rounded border border-blue-200" title={p.observation}>
                                    ⏰ {p.observation}
                                  </span>
                                )}
                              </div>
                            )}
                            {p.reschedule_date && (
                              <div className="mt-1">
                                <span className="inline-flex items-center gap-1 text-[9px] font-semibold text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                                  🗓️ Planifié : {p.reschedule_date}
                                </span>
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase inline-flex items-center gap-1 ${
                                p.flux_type === "COD"
                                  ? "bg-blue-50 text-blue-700 border border-blue-200"
                                  : p.flux_type === "SIMPLE"
                                  ? "bg-teal-50 text-teal-700 border border-teal-200"
                                  : p.flux_type === "PROVINCE"
                                  ? "bg-amber-50 text-amber-700 border border-amber-200"
                                  : "bg-purple-50 text-purple-700 border border-purple-200"
                              }`}
                            >
                              <span>
                                {p.flux_type === "COD"
                                  ? "💵"
                                  : p.flux_type === "SIMPLE"
                                  ? "📄"
                                  : p.flux_type === "PROVINCE"
                                  ? "🚐"
                                  : "🏢"}
                              </span>
                              <span>{p.flux_type}</span>
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold text-emerald-700 font-mono text-xs tabular-nums whitespace-nowrap">
                            {p.total_to_collect.toLocaleString("fr-FR")} Ar
                          </td>
                          <td className="py-2.5 px-3 text-center whitespace-nowrap">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                              En Dépôt
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-center whitespace-nowrap">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setHistoryModalParcel(p);
                                }}
                                data-cy={`btn-history-parcel-${p.id}`}
                                title="Historique & Traçabilité (qui a fait quoi sur ce colis)"
                                className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition border border-transparent hover:border-blue-200 cursor-pointer"
                              >
                                <History className="w-3.5 h-3.5 text-slate-500" />
                              </button>
                              {isPrivileged && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setDeleteConfirmModal({ isOpen: true, parcel: p, isBulk: false });
                                  }}
                                  data-cy={`btn-delete-parcel-${p.id}`}
                                  title="Supprimer définitivement ce colis (Superviseur / Super Admin)"
                                  className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition border border-transparent hover:border-rose-200 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                        {lignesOuvertes.includes(p.id) && (
                          <tr data-cy={`parcel-detail-${p.id}`} style={styleLigneStatut(p.status)} className="border-b border-slate-300">
                            <td colSpan={11} className="p-0">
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
                  <span className="text-[10px] px-2 py-0.5 bg-blue-50 text-blue-700 border border-blue-200 rounded-md font-semibold">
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
                              ? "bg-blue-600 text-white shadow-xs"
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
      {/* TAB 2: ÉCRAN 04 - FEUILLES DE ROUTE & TICKETS 80 MM                      */}
      {/* ========================================================================= */}
      {activeTab === "roadmaps" && (
        <div className="space-y-4">
          {/* Tours List Header / Selector */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
              <h2 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                <Truck className="w-4 h-4 text-blue-600" />
                Feuilles de Route du {selectedDate} ({tours.length})
              </h2>
              <div className="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setRoadmapStatusFilter("ALL")}
                  className={`px-2.5 py-1 rounded-md transition ${roadmapStatusFilter === "ALL" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-500 hover:text-slate-700"}`}
                >
                  Toutes ({tours.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRoadmapStatusFilter("ACTIVE")}
                  className={`px-2.5 py-1 rounded-md transition ${roadmapStatusFilter === "ACTIVE" ? "bg-white text-blue-700 shadow-2xs" : "text-slate-500 hover:text-slate-700"}`}
                >
                  Actives ({tours.filter((t) => t.status !== "CLOTURE").length})
                </button>
                <button
                  type="button"
                  onClick={() => setRoadmapStatusFilter("ARCHIVED")}
                  className={`px-2.5 py-1 rounded-md transition ${roadmapStatusFilter === "ARCHIVED" ? "bg-white text-emerald-700 shadow-2xs" : "text-slate-500 hover:text-slate-700"}`}
                >
                  🔒 Archives Clôturées ({tours.filter((t) => t.status === "CLOTURE").length})
                </button>
              </div>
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
                  Passez sur l&apos;onglet &quot;Écran 03 • Dispatching&quot; pour affecter des colis aux coursiers.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {tours
                  .filter((t) =>
                    roadmapStatusFilter === "ALL"
                      ? true
                      : roadmapStatusFilter === "ARCHIVED"
                      ? t.status === "CLOTURE"
                      : t.status !== "CLOTURE"
                  )
                  .map((t) => {
                  const isSelected = selectedTourId === t.id;
                  const isClosed = t.status === "CLOTURE";
                  return (
                    <div
                      key={t.id}
                      onClick={() => handleSelectTour(t.id)}
                      data-cy={`tour-card-${t.id}`}
                      className={`p-3.5 rounded-xl border cursor-pointer transition-all ${
                        isSelected
                          ? isClosed
                            ? "bg-slate-100/90 border-slate-400 shadow-xs ring-1 ring-slate-400/20"
                            : "bg-blue-50/80 border-blue-500 shadow-xs ring-1 ring-blue-500/20"
                          : isClosed
                          ? "bg-slate-50/70 border-slate-200/80 opacity-75 hover:bg-slate-100/60 shadow-xs"
                          : "bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/50 shadow-xs"
                      }`}
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-mono font-bold text-blue-700">
                              #TOUR-{String(t.id).padStart(4, "0")}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                                t.status === "CLOTURE"
                                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                  : t.status === "EN_COURS"
                                  ? "bg-blue-50 text-blue-700 border border-blue-200"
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
                            {totalARecouvrer(t.parcels).toLocaleString("fr-FR")} Ar
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Selected Tour Detailed Roadmap */}
          {selectedTour && (
            <div className="space-y-3">
              {/* Tour Header Action Card */}
              <div className="bg-white border border-slate-200 p-4 rounded-xl shadow-xs">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono font-bold px-2 py-0.5 bg-blue-50 text-blue-700 border border-blue-200 rounded">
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
                        💰 <strong>Total à recouvrer :</strong> {totalARecouvrer(selectedTour.parcels).toLocaleString("fr-FR")} Ar
                      </span>
                      {selectedTour.theoretical_total > 0 && (
                        <span className="text-blue-700 font-bold">
                          🧾 <strong>Déjà dû au quai (livrés) :</strong> {selectedTour.theoretical_total.toLocaleString("fr-FR")} Ar
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Actions: A4 Roadmap Print, WhatsApp, Start */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => setShowRoadmapPrint(true)}
                      data-cy="open-a4-roadmap-btn"
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-semibold transition-colors border border-slate-200 shadow-xs"
                    >
                      <Printer className="w-3.5 h-3.5 text-blue-600" />
                      <span>Feuille A4 paysage</span>
                    </button>

                    <button
                      onClick={() => setShowWhatsAppModal(true)}
                      data-cy="open-whatsapp-btn"
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-lg text-xs font-semibold transition-colors border border-emerald-200 shadow-xs"
                    >
                      <MessageSquare className="w-3.5 h-3.5 text-emerald-600" />
                      <span>WhatsApp</span>
                    </button>

                    {selectedTour.status === "ASSIGNE" && (
                      peut("tournees.demarrer") ? (<button
                        onClick={handleStartTour}
                        data-cy="start-tour-btn"
                        className="flex items-center gap-1.5 px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold transition-colors shadow-xs"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>Démarrer la Tournée (En Cours)</span>
                      </button>) : null
                    )}
                  </div>
                </div>
              </div>

              {/* Roadmap Table with Emargement Column */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
                <div className="p-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <h3 className="font-bold text-xs text-slate-800 flex items-center gap-2">
                    <span>Bordereaux de Tournée & Emargements Clients</span>
                    <span className="text-xs text-slate-500 font-normal">
                      ({selectedTour.parcels?.length || 0} livraisons)
                    </span>
                  </h3>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs" data-cy="roadmap-parcels-table">
                    <thead className="bg-slate-50 text-slate-500 font-semibold uppercase tracking-wider border-b border-slate-200 text-[10px]">
                      <tr>
                        <th className="w-8 py-2.5 px-1"></th>
                        <th className="py-2.5 px-3 w-12 text-center">N°</th>
                        <th className="py-2.5 px-3">BDR</th>
                        <th className="py-2.5 px-3">Destinataire & Tél</th>
                        <th className="py-2.5 px-3">Adresse / Lieu</th>
                        <th className="py-2.5 px-3">Marchandise</th>
                        <th className="py-2.5 px-3">Flux</th>
                        <th className="py-2.5 px-3 text-right">À Recouvrer</th>
                        <th className="py-2.5 px-3 text-center">Statut</th>
                        <th className="py-2.5 px-3 text-center w-36">Émargement Client</th>
                        <th className="py-2.5 px-3 text-center w-24">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-medium">
                      {selectedTour.parcels?.map((p, index) => (
                        <React.Fragment key={p.id}>
                        <tr style={styleLigneStatut(p.status)} className="hover:brightness-95 transition border-b border-slate-100">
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
                          <td className="py-2.5 px-3 text-center font-semibold text-slate-400">
                            {index + 1}
                          </td>
                          <td className="py-2.5 px-3 font-mono font-bold text-blue-600">
                            {p.tracking_number}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-bold text-slate-900">{p.recipient_name}</div>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <span className="font-mono text-slate-500 text-[11px]">
                                {p.recipient_phone_formatted}
                              </span>
                              <OperatorBadge operator={p.operator} />
                            </div>
                          </td>
                          <td className="py-2.5 px-3 max-w-xs">
                            <div className="truncate text-slate-700" title={p.delivery_address}>
                              {p.delivery_address}
                            </div>
                            <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                              <AxisBadge axis={p.axis} isManual={p.is_manual_axis} />
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenEditAxisModal(p);
                                }}
                                data-cy={`edit-axis-btn-${p.id}`}
                                title="Modifier manuellement l'axe logistique"
                                className="px-1.5 py-0.5 bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-blue-600 border border-slate-200 rounded text-[10px] font-semibold flex items-center gap-1 transition shadow-xs"
                              >
                                <MapPin className="w-3 h-3 text-blue-600" />
                                <span>Modifier</span>
                              </button>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 max-w-[160px]">
                            <span className="text-slate-600 truncate block">
                              {p.designation || "-"}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="px-2 py-0.5 rounded text-[10px] font-semibold uppercase bg-slate-100 text-slate-700 border border-slate-200">
                              {p.flux_type}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold text-emerald-700 font-mono text-xs tabular-nums">
                            {p.total_to_collect.toLocaleString("fr-FR")} Ar
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                p.status === "ENCAISSE" || p.status === "LIVRE_ENCAISSE"
                                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                  : p.status === "LIVRE"
                                  ? "bg-teal-50 text-teal-700 border border-teal-200"
                                  : p.status === "EN_COURS"
                                  ? "bg-blue-50 text-blue-700 border border-blue-200"
                                  : "bg-indigo-50 text-indigo-700 border border-indigo-200"
                              }`}
                            >
                              {p.status}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <div className="h-7 border border-dashed border-slate-300 rounded flex items-center justify-center text-[10px] text-slate-400 bg-slate-50/50">
                              Signature Dest.
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              {!["LIVRE", "ENCAISSE", "LIVRE_ENCAISSE", "CLOTURE_CAISSE"].includes(p.status) && (
                                peut("colis.reassigner") ? (<button
                                  onClick={() => handleOpenReassignModal(p)}
                                  data-cy={`reassign-btn-${p.id}`}
                                  className={`px-2 py-1 text-[10px] font-semibold rounded transition-colors flex items-center gap-1 ${
                                    p.status === "EN_COURS"
                                      ? peut("colis.reassigner_en_cours")
                                        ? "bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100"
                                        : "bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed opacity-60"
                                      : "bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200"
                                  }`}
                                  title={
                                    p.status === "EN_COURS"
                                      ? peut("colis.reassigner_en_cours")
                                        ? "👑 Réassignation d'urgence (Super Admin)"
                                        : "🔒 Réservé au Super Admin pour les colis en cours"
                                      : "Réassigner à un autre coursier"
                                  }
                                >
                                  {p.status === "EN_COURS" && peut("colis.reassigner_en_cours") ? "👑 Urgence" : "Réassigner"}
                                </button>) : null
                              )}

                              {selectedTour.status === "ASSIGNE" && (
                                peut("tournees.retirer_colis") ? (<button
                                  onClick={() => handleUnassignParcel(p.id)}
                                  data-cy={`unassign-btn-${p.id}`}
                                  className="px-2 py-1 text-[10px] font-semibold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded transition-colors"
                                  title="Retirer de la tournée et remettre en dépôt"
                                >
                                  Retirer
                                </button>) : null
                              )}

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
                            <td colSpan={11} className="p-0">
                              <ParcelDetailPanel parcel={p} />
                            </td>
                          </tr>
                        )}
                        </React.Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* THERMAL TICKET 80 MM MODAL */}
      {showRoadmapPrint && selectedTour && (
        <RoadmapA4Landscape tour={selectedTour} onClose={() => setShowRoadmapPrint(false)} />
      )}

      {/* WHATSAPP MODAL */}
      {showWhatsAppModal && selectedTour && (
        <WhatsAppModal tour={selectedTour} onClose={() => setShowWhatsAppModal(false)} />
      )}

      {/* REASSIGN MODAL (CDC Section 3 & 8.1) */}
      {reassigningParcel && (
        <div
          data-cy="reassign-modal"
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-in fade-in"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 space-y-3.5 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <span className="p-2 bg-blue-50 text-blue-600 rounded-lg border border-blue-100">
                  <Truck className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">
                    {reassigningParcel.status === "EN_COURS"
                      ? "👑 Réassignation d'Urgence Terrain (Super Admin)"
                      : "Réassignation de Colis"}
                  </h3>
                  <p className="text-[11px] text-slate-500 font-mono">
                    BDR-{reassigningParcel.tracking_number} • {reassigningParcel.recipient_name}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setReassigningParcel(null)}
                className="text-slate-400 hover:text-slate-700 text-sm p-1"
              >
                ✕
              </button>
            </div>

            <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-1 text-xs text-slate-600">
              <p>
                <strong className="text-slate-700">Destinataire :</strong> {reassigningParcel.recipient_name} (
                {reassigningParcel.recipient_phone_formatted || reassigningParcel.recipient_phone})
              </p>
              <p className="truncate">
                <strong className="text-slate-700">Adresse :</strong> {reassigningParcel.delivery_address}
              </p>
              <p>
                <strong className="text-slate-700">Statut actuel :</strong>{" "}
                <span
                  className={`font-semibold ${
                    reassigningParcel.status === "EN_COURS" ? "text-blue-700" : "text-indigo-700"
                  }`}
                >
                  {reassigningParcel.status}
                </span>
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 block uppercase tracking-wider">
                Sélectionner le Nouveau Coursier
              </label>
              <select
                data-cy="reassign-courier-select"
                value={reassignTargetCourierId}
                onChange={(e) => setReassignTargetCourierId(Number(e.target.value))}
                className="w-full bg-white border border-slate-300 text-slate-800 font-medium text-xs rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              >
                <option value="">-- Choisir un coursier --</option>
                {couriers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.vehicle_type})
                  </option>
                ))}
              </select>
            </div>

            {reassigningParcel.status === "EN_COURS" && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-amber-800 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5" />
                  Motif Circonstancié d'Urgence (Obligatoire)
                </label>
                <input
                  data-cy="reassign-reason-input"
                  type="text"
                  value={reassignReason}
                  onChange={(e) => setReassignReason(e.target.value)}
                  placeholder="Ex: Panne de moto, accident, renfort quai..."
                  className="w-full bg-white border border-amber-300 text-slate-800 text-xs rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                />
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setReassigningParcel(null)}
                className="px-3.5 py-1.5 font-medium text-xs text-slate-600 hover:text-slate-900 transition"
              >
                Annuler
              </button>
              <button
                data-cy="btn-confirm-reassign"
                type="button"
                disabled={isReassigning || !reassignTargetCourierId}
                onClick={handleConfirmReassign}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold text-xs uppercase tracking-wider rounded-lg transition shadow-xs flex items-center gap-1.5"
              >
                {isReassigning ? "En cours..." : "Confirmer la Réassignation"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EDIT AXIS MODAL (CDC Section 5.2) */}
      {editingAxisParcel && (
        <div
          data-cy="modal-edit-axis"
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-in fade-in"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 space-y-3.5 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <span className="p-2 bg-blue-50 text-blue-600 rounded-lg border border-blue-100">
                  <MapPin className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">
                    Sélection Manuelle de l&apos;Axe Logistique
                  </h3>
                  <p className="text-[11px] text-slate-500 font-mono">
                    BDR-{editingAxisParcel.tracking_number} • {editingAxisParcel.recipient_name}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setEditingAxisParcel(null)}
                className="text-slate-400 hover:text-slate-700 text-sm p-1"
              >
                ✕
              </button>
            </div>

            {/* Info card */}
            <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-1 text-xs text-slate-600">
              <p>
                <strong className="text-slate-700">Destinataire :</strong> {editingAxisParcel.recipient_name} ({editingAxisParcel.recipient_phone_formatted || editingAxisParcel.recipient_phone})
              </p>
              <p className="truncate">
                <strong className="text-slate-700">Adresse / Lieu :</strong> {editingAxisParcel.delivery_address}
              </p>
              <div className="flex items-center gap-2 pt-1">
                <span className="text-slate-700 font-semibold">Axe actuel :</span>
                <AxisBadge axis={editingAxisParcel.axis} isManual={editingAxisParcel.is_manual_axis} />
              </div>
            </div>

            {/* Form select with isolated Optgroups (Urbain vs Province) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-700 block uppercase tracking-wider">
                  Choisir le Nouvel Axe
                </label>
                <span className="text-[10px] text-amber-600 font-medium">
                  ⚡ Choix manuel prioritaire
                </span>
              </div>
              <select
                data-cy="select-override-axis"
                value={targetAxis}
                onChange={(e) => setTargetAxis(e.target.value as LogisticAxis)}
                className="w-full bg-white border border-slate-300 text-slate-800 font-medium text-xs rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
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
                {gareAxisOptions(gareZones)
                  .filter((o) => !["AXE_CENTRE_1", "AXE_CENTRE_2", "AXE_ITAOSY", "AXE_AMPITATAFIKA", "AXE_AMBOHIMANGAKELY", "AXE_SABOTSY_NAMEHANA", "AXE_IVATO", "AXE_IAVOLOHA", "AXE_ALASORA"].includes(o.value))
                  .length > 0 && (
                  <optgroup label="🏢 Gares Routières (référentiel)">
                    {gareAxisOptions(gareZones)
                      .filter((o) => !["AXE_CENTRE_1", "AXE_CENTRE_2", "AXE_ITAOSY", "AXE_AMPITATAFIKA", "AXE_AMBOHIMANGAKELY", "AXE_SABOTSY_NAMEHANA", "AXE_IVATO", "AXE_IAVOLOHA", "AXE_ALASORA"].includes(o.value))
                      .map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                  </optgroup>
                )}
                <optgroup label="🚚 Expéditions Province">
                  <option value="AXE_PROVINCE">Axe Province / Gares routières</option>
                </optgroup>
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
                className={`w-full bg-white border text-slate-800 font-medium text-xs rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 ${
                  axisFeeError ? "border-rose-400" : "border-slate-300"
                }`}
              />
              {axisFeeError && <p className="text-[11px] text-rose-600 font-medium">{axisFeeError}</p>}
            </div>

            {/* Explanatory note */}
            <div className="p-2.5 bg-blue-50 border border-blue-200 rounded-xl text-[11px] text-blue-900 leading-relaxed">
              💡 <strong>Règle Métier (CDC 5.2) :</strong> La sélection de l&apos;axe est 100% manuelle et modifiable. Si l&apos;axe Province est choisi, le flux bascule automatiquement en <strong>PROVINCE</strong>. S&apos;il est rebasculé en corridor urbain, le flux redevient <strong>COD</strong> ou <strong>SIMPLE</strong>.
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
                type="button"
                disabled={isSavingAxis || targetFee.trim() === ""}
                onClick={handleConfirmOverrideAxis}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold text-xs uppercase tracking-wider rounded-lg transition shadow-xs flex items-center gap-1.5"
              >
                {isSavingAxis ? "Modification..." : "Valider l'Axe"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Confirmation de Suppression de Colis (Superviseur & Super Admin) */}
      {deleteConfirmModal?.isOpen && (
        <div
          data-cy="modal-delete-confirm"
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
        >
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden transform transition-all">
            <div className="p-4 bg-gradient-to-r from-rose-600 to-red-700 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-white/20 flex items-center justify-center font-bold text-base">
                  ⚠️
                </div>
                <div>
                  <h3 className="text-sm font-bold tracking-wide">
                    {deleteConfirmModal.isBulk
                      ? `Confirmer la suppression de ${selectedParcelIds.length} colis`
                      : `Confirmer la suppression du colis`}
                  </h3>
                  <p className="text-[11px] text-rose-100">
                    Action réservée au Superviseur et Super Admin
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !isDeleting && setDeleteConfirmModal(null)}
                className="text-white/80 hover:text-white p-1.5 rounded-lg hover:bg-white/10 transition"
              >
                ✕
              </button>
            </div>

            <div className="p-5 space-y-3">
              {deleteConfirmModal.isBulk ? (
                <div>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    Êtes-vous sûr de vouloir supprimer définitivement les{" "}
                    <strong className="text-rose-700 font-bold">{selectedParcelIds.length} colis sélectionnés</strong> ?
                  </p>
                  <p className="text-[11px] text-slate-500 mt-2 bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                    Cette action est <strong>irréversible</strong>. Les colis seront définitivement effacés de la base de données.
                  </p>
                </div>
              ) : deleteConfirmModal.parcel ? (
                <div>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    Êtes-vous sûr de vouloir supprimer définitivement le colis{" "}
                    <strong className="font-mono text-blue-700">
                      BDR-{deleteConfirmModal.parcel.tracking_number}
                    </strong>{" "}
                    destiné à <strong>{deleteConfirmModal.parcel.recipient_name}</strong> ?
                  </p>
                  <div className="text-[11px] text-slate-600 mt-2 bg-slate-50 p-2.5 rounded-lg border border-slate-200 space-y-1">
                    <div><strong>Adresse :</strong> {deleteConfirmModal.parcel.delivery_address}</div>
                    <div><strong>Montant :</strong> {deleteConfirmModal.parcel.total_to_collect?.toLocaleString()} Ar</div>
                    <div><strong>Axe :</strong> {deleteConfirmModal.parcel.axis}</div>
                  </div>
                  <p className="text-[11px] text-rose-600 font-semibold mt-2">
                    ⚠️ Attention : cette action est irréversible.
                  </p>
                </div>
              ) : null}
            </div>

            <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeleteConfirmModal(null)}
                className="px-3.5 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-600 hover:bg-slate-100 transition disabled:opacity-50"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => {
                  if (deleteConfirmModal.isBulk) {
                    handleConfirmBulkDelete();
                  } else if (deleteConfirmModal.parcel) {
                    handleConfirmDeleteSingle(deleteConfirmModal.parcel);
                  }
                }}
                data-cy="btn-confirm-delete-modal"
                className="px-4 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-sm transition flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                {isDeleting ? "Suppression en cours..." : "Supprimer définitivement"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal d'historique et de traçabilité des flux */}
      <ParcelHistoryModal
        parcel={historyModalParcel}
        isOpen={Boolean(historyModalParcel)}
        onClose={() => setHistoryModalParcel(null)}
      />
    </div>
  );
}
