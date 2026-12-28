"use client";

import { ColumnChooser } from "@/components/ColumnChooser";
import React, { useState, useEffect, useMemo } from "react";
import {
  CheckCircle2,
  Clock,
  XCircle,
  Ban,
  Truck,
  RotateCcw,
  Search,
  Filter,
  DollarSign,
  Phone,
  MapPin,
  AlertCircle,
  Play,
  Share2,
  Building2,
  ArrowRight,
  ShieldCheck,
  User,
  Package,
  Plus,
  Trash2,
  Sparkles,
  CreditCard,
  History,
  Lock,
  StickyNote,
  Archive,
  Coins,
  LayoutGrid,
  Rows3,
} from "lucide-react";
import { TrackingParcelTable } from "../../components/TrackingParcelTable";
import { ChauffeurBadge } from "../../components/ChauffeurProvince";
import { BulkEncaissementModal } from "../../components/BulkEncaissementModal";
import { ParcelHistoryModal } from "../../components/ParcelHistoryModal";
import { ParcelStatusStepper } from "../../components/ParcelStatusStepper";
import {
  fetchTours,
  fetchTourDetail,
  fetchCouriers,
  fetchParcels,
  updateParcelStatus,
  updateParcelContact,
  adminEditParcel,
  fetchDriverPhoto,
  markDriverSent,
  fetchAxes,
  fetchMasterZones,
  fetchDetectionConfig,
  updateParcelPointageNote,
  reassignParcel,
  returnParcelToDepot,
  markParcelPrepaid,
  startTour,
  deleteParcel,
  bulkDeleteParcels,
  fetchUsers,
  fetchPartners,
  UpdateParcelStatusPayload,
  fetchMotifs,
  addMotif,
  deleteMotif,
  MotifType,
} from "../../lib/api";
import { UserItem } from "../../types";
import { calculateParcelCollectionSplit, calculateVendorPayoutBreakdown, calculerArgentColis, getVendorPrepaidAmount, montantsPourInfo } from "@/lib/cashSettlement";
import {
  appliquerConfigDetection,
  detectAxisClient,
  isProvinceDestination,
  syncMasterZones,
  trouverGareOuVille,
} from "@/lib/axis";
import { iconeAgent, ROLES_FILTRE_AGENTS } from "@/lib/agentFilters";
import {
  detectMalagasyPhone,
  cleanMalagasyPhone,
  formatMalagasyPhone,
  isValidMalagasyPhone,
  sanitizePhoneInput,
} from "../../lib/phone";
import { getTodayDateString, getTomorrowDateString } from "../../lib/date";
import { useDateTravail } from "@/context/DateTravailContext";
import { copierTexte } from "@/lib/clipboard";

import { usePermissions } from "@/context/PermissionsContext";
interface Courier {
  id: number;
  name: string;
  phone: string;
  phone_formatted: string;
  vehicle_type: string;
  active: boolean;
}

interface Parcel {
  id: number;
  tracking_number: string;
  reception_date: string;
  vendor_id: number;
  sender_name?: string;
  sender_type?: string;
  sender_phone?: string;
  recipient_name: string;
  recipient_phone: string;
  recipient_phone_formatted: string;
  operator: string;
  delivery_address: string;
  designation?: string;
  axis: string;
  axis_label: string;
  flux_type: string;
  merchandise_amount: number;
  delivery_fee: number;
  total_to_collect: number;
  total_to_collect_formatted: string;
  partner_fee: number;
  status: string;
  status_label: string;
  tour_id?: number;
  courier_id?: number;
  payment_method?: string;
  reschedule_date?: string;
  incident_reason?: string;
  partner_name?: string;
  partner_reference?: string;
  driver_contact?: string;
  vehicle_plate?: string;
  receptionniste_id?: number | null;
  receptionniste_nom?: string | null;
  dernier_agent_id?: number | null;
  dernier_agent_nom?: string | null;
  derniere_action?: string | null;
  derniere_action_at?: string | null;
  observation?: string;
  encaissement_lieu?: string;
  frais_prepayes_vendeur?: boolean;
  frais_chez_vendeur?: boolean;
  note_pointage?: string | null;
  en_attente?: boolean;
  repartition_vendeur?: string | null;
  montant_encaisse_livreur?: number | null;
  montant_encaisse_vendeur?: number | null;
  montant_marchandise_initial?: number | null;
  montant_a_retourner?: number;
  retour_marchandise_confirme?: boolean;
  marchandise_rendue_at?: string | null;
  marchandise_rendue_par?: string | null;
  photo_chauffeur_prise?: boolean;
  chauffeur_envoye_at?: string | null;
  chauffeur_envoye_par?: string | null;
}

interface Tour {
  id: number;
  tour_date: string;
  courier_id: number;
  courier_name?: string;
  courier_phone?: string;
  courier_phone_formatted?: string;
  courier_vehicle?: string;
  status: string;
  theoretical_total: number;
  actual_remitted: number;
  discrepancy: number;
  parcels_count?: number;
  parcels?: Parcel[];
}

export default function TrackingPage() {
  // Date de travail commune (barre du haut) : la même sur toutes les pages
  const { dateTravail: selectedDate } = useDateTravail();  // date unique : barre du haut
  const { peut } = usePermissions();  // boutons affichés selon les permissions du rôle
  const [selectedCourierId, setSelectedCourierId] = useState<number | "ALL">("ALL");
  const [tours, setTours] = useState<Tour[]>([]);
  const [couriers, setCouriers] = useState<Courier[]>([]);
  const [selectedTourId, setSelectedTourId] = useState<number | "ALL">("ALL");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [fluxFilter, setFluxFilter] = useState<string>("ALL");
  const [receptionistFilter, setReceptionistFilter] = useState<number | "ALL">("ALL");
  const [senderFilter, setSenderFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");

  const [parcels, setParcels] = useState<Parcel[]>([]);
  const [receptionists, setReceptionists] = useState<UserItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [feedbackMessage, setFeedbackMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Modals state
  const [activeModal, setActiveModal] = useState<"DELIVER" | "MARK_DELIVERED" | "PREPAID" | "RESCHEDULE" | "CANCEL" | "ANNULER" | "OUTSOURCE" | "REASSIGN" | "EDIT_DELIVERY" | "PHONE" | null>(null);
  // Annulation (statut ANNULE) : motif obligatoire, colis remis au quai, montants non comptés
  const [annulReason, setAnnulReason] = useState<string>("");
  const [targetParcel, setTargetParcel] = useState<Parcel | null>(null);
  const [historyModalParcel, setHistoryModalParcel] = useState<any | null>(null);
  // Mémo « pour mémoire » et mise en attente au pointage
  const [pointageModal, setPointageModal] = useState<{ parcel: Parcel } | null>(null);
  const [pointageForm, setPointageForm] = useState<{ note: string; attente: boolean }>({ note: "", attente: false });
  const [pointageSaving, setPointageSaving] = useState(false);
  // Récapitulatif à envoyer à l'expéditeur (colis livrés / refusés / reportés)
  const [recapOpen, setRecapOpen] = useState(false);
  const [recapSender, setRecapSender] = useState<string>("");
  const [recapCopied, setRecapCopied] = useState(false);
  const [recapSelectedIds, setRecapSelectedIds] = useState<number[]>([]);

  const montantAr = (n: number | null | undefined) => `${Math.round(Number(n) || 0).toLocaleString('fr-FR')} Ar`;
  const dateReportFr = (iso?: string | null): string => {
    if (!iso) return "";
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
  };
  const STATUTS_RECAP = [
    "LIVRE", "ENCAISSE", "LIVRE_ENCAISSE", "ANNULE_RETOUR", "ANNULE", "REPORTE", "SOUS_TRAITE",
    "RETOUR_EXPEDITEUR", "RETOUR_BOUTIQUE",
  ];
  // Un colis refusé puis « remis au bureau » (EN_DEPOT) n'a plus un statut « clos », mais il a eu
  // un incident : incident_reason reste rempli (jamais effacé) tant qu'il n'est pas résolu —
  // sans cette règle, le colis disparaissait du récap dès qu'il revenait au dépôt.
  const estRecapitulable = (p: Parcel) =>
    STATUTS_RECAP.includes(p.status) || (p.status === "EN_DEPOT" && !!p.incident_reason);
  const closedIdsOf = (sender: string): number[] =>
    scopedParcels
      .filter((p) => (p.sender_name || "") === sender && estRecapitulable(p))
      .map((p) => p.id);
  const ouvrirRecap = (sender: string, ids: number[]) => {
    setRecapSender(sender);
    setRecapSelectedIds(ids);
    setRecapCopied(false);
    setRecapOpen(true);
  };
  const toggleRecapId = (id: number) =>
    setRecapSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const buildRecap = (sender: string): string => {
    const lignes: string[] = [];
    scopedParcels
      .filter((p) => (p.sender_name || "") === sender && recapSelectedIds.includes(p.id))
      .forEach((p) => {
        let icone = "";
        let libelle = "";
        if (["LIVRE", "ENCAISSE", "LIVRE_ENCAISSE"].includes(p.status)) {
          icone = "✅";
          libelle = "Livré";
        } else if (p.status === "ANNULE_RETOUR") {
          icone = "❌";
          libelle = "Refusé";
        } else if (p.status === "ANNULE") {
          icone = "🚫";
          libelle = "Annulé (colis au quai)";
        } else if (p.status === "REPORTE") {
          icone = "⏳";
          libelle = p.reschedule_date ? `Reporté au ${dateReportFr(p.reschedule_date)}` : "Reporté";
        } else if (p.status === "SOUS_TRAITE") {
          icone = "🏪";
          libelle = "Sous-traité gare";
        } else if (p.status === "RETOUR_EXPEDITEUR") {
          icone = "🔙";
          libelle = "Retourné à vous (annulé)";
        } else if (p.status === "RETOUR_BOUTIQUE") {
          icone = "🔙";
          libelle = "Retourné boutique (refus)";
        } else if (p.status === "EN_DEPOT" && p.incident_reason) {
          // Refusé puis remis au bureau : pas encore clos, mais toujours visible (correctif récap)
          icone = "📦";
          libelle = "Refusé, remis au bureau (en attente de retour)";
        } else {
          return; // colis encore en cours : pas dans le récap
        }
        const ar = (n: number | null | undefined) => `${Math.round(Number(n) || 0).toLocaleString('fr-FR')} Ar`;
        let ligne = `${icone} BDR-${p.tracking_number} • ${p.recipient_name} (${p.recipient_phone}) — ${libelle}`;
        if (["ANNULE", "ANNULE_RETOUR", "RETOUR_EXPEDITEUR", "RETOUR_BOUTIQUE"].includes(p.status) || (p.status === "EN_DEPOT" && p.incident_reason)) {
          // Rien à encaisser : montants rappelés pour information (rapprochement)
          ligne += `
     Pour information : COD ${ar(p.merchandise_amount)} • Frais ${ar(p.delivery_fee)} • rien encaissé`;
        } else {
          ligne += `
     COD : ${ar(p.merchandise_amount)} • Frais : ${ar(p.delivery_fee)} • Total à encaisser : ${ar(p.total_to_collect)}`;
        }
        const details = [p.incident_reason ? `Motif : ${p.incident_reason}` : null, p.note_pointage ? `Note : ${p.note_pointage}` : null].filter(Boolean);
        if (details.length) ligne += `\n     ↳ ${details.join(" | ")}`;
        if (p.flux_type === "PROVINCE") {
          // Colis province : la contrepartie de la livraison à la gare est les coordonnées du chauffeur
          // (à envoyer avec le récap pour que l'expéditeur puisse suivre son colis).
          const chauffeur = [
            p.driver_contact ? `contact ${p.driver_contact}` : null,
            p.vehicle_plate ? `plaque ${p.vehicle_plate}` : null,
          ].filter(Boolean);
          ligne += `\n     🚐 Chauffeur : ${chauffeur.length ? chauffeur.join(" • ") : "coordonnées non renseignées"}${p.photo_chauffeur_prise ? " • photo des coordonnées jointe" : ""}`;
        }
        lignes.push(ligne);
      });
    const corps = lignes.length ? lignes.join("\n") : "Aucun colis livré, refusé ou reporté pour le moment.";
    return `Bonjour ${sender},\nVoici le récapitulatif de vos colis :\n\n${corps}\n\nMerci.`;
  };

  const telephoneWhatsApp = (sender: string): string | null => {
    const pDeSender = scopedParcels.find((p) => (p.sender_name || "") === sender && p.sender_phone);
    if (!pDeSender?.sender_phone) return null;
    let chiffres = pDeSender.sender_phone.replace(/\D/g, "");
    if (chiffres.startsWith("0")) chiffres = "261" + chiffres.slice(1);
    return chiffres || null;
  };
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Priority 9: Edit delivery details (Address & Fee)
  const [editDeliveryAddress, setEditDeliveryAddress] = useState<string>("");
  const [editDeliveryFee, setEditDeliveryFee] = useState<number>(0);

  // Prepaid states (Paiement direct en ligne / Siège)
  const [prepaidType, setPrepaidType] = useState<"ALL" | "ALL_TO_VENDOR" | "MERCHANDISE_ONLY">("ALL");
  const [prepaidPaymentMethod, setPrepaidPaymentMethod] = useState<string>("MVOLA");
  const [prepaidReference, setPrepaidReference] = useState<string>("");

  // Role & Reassignment states
  const [currentUserRole, setCurrentUserRole] = useState<string>("SUPERVISEUR");
  const [activeUsername, setActiveUsername] = useState<string>("");
  const [activeUserId, setActiveUserId] = useState<number | null>(null);
  const [activeUserNom, setActiveUserNom] = useState<string>("");
  const [reassignTargetCourierId, setReassignTargetCourierId] = useState<number | "">("");
  const [reassignReason, setReassignReason] = useState<string>("Panne de moto du livreur initial");
  // Vrai quand la modale de réassignation sert au retour au dépôt suivi d'une réassignation immédiate
  const [isReturnToDepot, setIsReturnToDepot] = useState<boolean>(false);

  useEffect(() => {
    const updateRole = () => {
      const saved = localStorage.getItem("tms_user_role") || "SUPERVISEUR";
      setCurrentUserRole(saved);
      const username = localStorage.getItem("tms_username") || "";
      setActiveUsername(username);
      const uid = localStorage.getItem("tms_user_id");
      setActiveUserId(uid ? Number(uid) : null);
      const unom = localStorage.getItem("tms_user_nom") || "";
      setActiveUserNom(unom);

      // Si l'utilisateur connecté est un LIVREUR, filtrer automatiquement sur son identifiant
      if (saved === "LIVREUR" && uid) {
        setSelectedCourierId(Number(uid));
      }
    };
    updateRole();
    window.addEventListener("tms_role_change", updateRole);
    return () => window.removeEventListener("tms_role_change", updateRole);
  }, []);

  // Privilege flag: Superviseur & Super Admin can delete parcels
  const isPrivileged = peut("colis.supprimer_hors_depot");  // suppression à tout statut

  // Bulk selection and delete states for tracking page
  const [selectedTrackingParcelIds, setSelectedTrackingParcelIds] = useState<number[]>([]);
  // Présentation de la liste : cartes détaillées ou tableau dont chaque ligne se déplie (choix mémorisé par poste)
  const [vueListe, setVueListe] = useState<"CARTES" | "TABLEAU">("CARTES");
  const [bulkEncaissementOuvert, setBulkEncaissementOuvert] = useState(false);
  useEffect(() => {
    if (localStorage.getItem("tms_suivi_vue") === "TABLEAU") setVueListe("TABLEAU");
  }, []);
  const choisirVue = (v: "CARTES" | "TABLEAU") => {
    setVueListe(v);
    localStorage.setItem("tms_suivi_vue", v);
  };
  const [deleteConfirmModal, setDeleteConfirmModal] = useState<{
    isOpen: boolean;
    parcel?: Parcel;
    isBulk?: boolean;
  } | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  // Modal for modifying address & fee according to status (Priorité 9)
  const [editLocationModal, setEditLocationModal] = useState<{
    isOpen: boolean;
    parcel: Parcel | null;
  }>({ isOpen: false, parcel: null });
  const [editAddressInput, setEditAddressInput] = useState<string>("");
  const [editAxisInfo, setEditAxisInfo] = useState<{ mode: "URBAIN" | "PROVINCE"; axis: string; gare: string; manual: boolean }>({
    mode: "URBAIN",
    axis: "",
    gare: "",
    manual: false,
  });
  const [editFeeInput, setEditFeeInput] = useState<number>(3000);
  const [isSubmittingEdit, setIsSubmittingEdit] = useState<boolean>(false);
  const [editError, setEditError] = useState<string | null>(null);

  const toggleSelectParcel = (id: number) => {
    setSelectedTrackingParcelIds((prev) =>
      prev.includes(id) ? prev.filter((pId) => pId !== id) : [...prev, id]
    );
  };

  const handleSelectAllFiltered = () => {
    const visibleIds = filteredParcels.map((p) => p.id);
    const allSelected =
      visibleIds.length > 0 && visibleIds.every((id) => selectedTrackingParcelIds.includes(id));
    if (allSelected) {
      setSelectedTrackingParcelIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedTrackingParcelIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const handleConfirmDeleteSingle = async (parcel: Parcel) => {
    try {
      setIsDeleting(true);
      await deleteParcel(parcel.id);
      setFeedbackMessage({
        type: "success",
        text: `Colis BDR-${parcel.tracking_number} supprimé avec succès !`,
      });
      setSelectedTrackingParcelIds((prev) => prev.filter((id) => id !== parcel.id));
      setDeleteConfirmModal(null);
      await loadData();
    } catch (err: any) {
      setFeedbackMessage({
        type: "error",
        text: err.message || "Erreur lors de la suppression du colis.",
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleConfirmBulkDelete = async () => {
    try {
      setIsDeleting(true);
      const res = await bulkDeleteParcels(selectedTrackingParcelIds);
      setFeedbackMessage({
        type: "success",
        text: `${res.deleted_count} colis supprimé(s) avec succès !`,
      });
      setSelectedTrackingParcelIds([]);
      setDeleteConfirmModal(null);
      await loadData();
    } catch (err: any) {
      setFeedbackMessage({
        type: "error",
        text: err.message || "Erreur lors de la suppression groupée des colis.",
      });
    } finally {
      setIsDeleting(false);
    }
  };

  // Dynamic lists for modal reasons (editable, non-hardcoded & persisted in localStorage)
  const [cancelReasonsList, setCancelReasonsList] = useState<string[]>([]);
  const [rescheduleReasonsList, setRescheduleReasonsList] = useState<string[]>([]);

  // Form states for modals (initialized dynamically from lists)
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<string>("ESPECES");
  const [mobileMoneyPhone, setMobileMoneyPhone] = useState<string>("");

  // Lieu et répartition de l'encaissement (Livreur/Hub vs Direct Vendeur vs Siège)
  const [encaissementLieu, setEncaissementLieu] = useState<"LIVREUR" | "DIRECT_VENDEUR" | "SIEGE">("LIVREUR");
  const [repartitionVendeur, setRepartitionVendeur] = useState<"COD_SEUL" | "TOUT_VENDEUR" | "FRAIS_SEUL">("COD_SEUL");

  const [rescheduleDate, setRescheduleDate] = useState<string>(getTomorrowDateString);
  const [rescheduleReason, setRescheduleReason] = useState<string>("");
  const [customRescheduleReason, setCustomRescheduleReason] = useState<string>("");
  const [isCreatingRescheduleReason, setIsCreatingRescheduleReason] = useState<boolean>(false);
  const [newRescheduleReasonInput, setNewRescheduleReasonInput] = useState<string>("");

  const [cancelReason, setCancelReason] = useState<string>("");
  const [customCancelReason, setCustomCancelReason] = useState<string>("");
  const [isCreatingCancelReason, setIsCreatingCancelReason] = useState<boolean>(false);
  const [newCancelReasonInput, setNewCancelReasonInput] = useState<string>("");
  const [cancelFeeOption, setCancelFeeOption] = useState<"NONE" | "FRAIS_ENCAISSES" | "FRAIS_A_RECLAMER">("NONE");
  const [cancelCollectedFee, setCancelCollectedFee] = useState<number>(0);

  // Partial delivery & return states (ex: client prend 2 chaussures au lieu de 3)
  const [isPartialDelivery, setIsPartialDelivery] = useState<boolean>(false);
  const [partialMerchandiseAmount, setPartialMerchandiseAmount] = useState<number>(0);
  const [partialReturnNotes, setPartialReturnNotes] = useState<string>("");

  // Phone verification & live correction states (CDC 7.1)
  const [testPhoneInput, setTestPhoneInput] = useState<string>("");
  const [isUpdatingPhone, setIsUpdatingPhone] = useState<boolean>(false);
  const [phoneUpdateSuccess, setPhoneUpdateSuccess] = useState<string | null>(null);
  const [phoneUpdateError, setPhoneUpdateError] = useState<string | null>(null);

  const [partnerName, setPartnerName] = useState<string>("");
  // Coopératives de transport du référentiel (Référentiel > Partenaires), plus de liste écrite en dur
  const [cooperatives, setCooperatives] = useState<{ id: number; nom: string; gare_rattachement?: string | null }[]>([]);
  useEffect(() => {
    fetchPartners("COOPERATIVE")
      .then((liste: { id: number; nom: string; gare_rattachement?: string | null }[]) => setCooperatives(Array.isArray(liste) ? liste : []))
      .catch(() => setCooperatives([]));
  }, []);
  const [editMemoInput, setEditMemoInput] = useState<string>("");
  const [paymentReference, setPaymentReference] = useState<string>("");
  const [partnerReference, setPartnerReference] = useState<string>("");
  const [partnerFee, setPartnerFee] = useState<number>(10000);
  const [driverContact, setDriverContact] = useState<string>("");
  const [vehiclePlate, setVehiclePlate] = useState<string>("");

  // Motifs de refus / report : chargés depuis la base (partagés par tous les postes).
  // Les anciens motifs personnalisés gardés dans le navigateur sont repris en base une seule fois.
  useEffect(() => {
    const charger = async (type: MotifType, cleLocale: string) => {
      let motifs = await fetchMotifs(type);
      try {
        const anciens = JSON.parse(localStorage.getItem(cleLocale) || "[]");
        if (Array.isArray(anciens)) {
          for (const m of anciens) {
            if (typeof m === "string" && m.trim() && !motifs.includes(m.trim())) {
              motifs = await addMotif(type, m.trim());
            }
          }
        }
        localStorage.removeItem(cleLocale);
      } catch (e) {
        console.warn(`Reprise des motifs locaux ${cleLocale} impossible`, e);
      }
      return motifs;
    };
    charger("refus", "tms_cancel_reasons")
      .then((motifs) => {
        setCancelReasonsList(motifs);
        setCancelReason((actuel) => (actuel && motifs.includes(actuel) ? actuel : motifs[0] || ""));
      })
      .catch((e) => console.warn("Chargement des motifs de refus impossible", e));
    charger("report", "tms_reschedule_reasons")
      .then((motifs) => {
        setRescheduleReasonsList(motifs);
        setRescheduleReason((actuel) => (actuel && motifs.includes(actuel) ? actuel : motifs[0] || ""));
      })
      .catch((e) => console.warn("Chargement des motifs de report impossible", e));
  }, []);

  // Load data
  useEffect(() => {
    loadData();
  }, [selectedDate, selectedCourierId, currentUserRole, activeUserId]);

  const loadData = async () => {
    setIsLoading(true);
    try {
      const dateParam = selectedDate || undefined;
      const courierParam = selectedCourierId === "ALL" ? undefined : selectedCourierId;

      const [tList, cList, pList, uList] = await Promise.all([
        fetchTours(dateParam),
        fetchCouriers(),
        fetchParcels({
          date: dateParam,
          courier_id: courierParam,
        }),
        // Tous les profils (agent compris) voient le filtre « Agent Réception Quai », admin et superviseur inclus
        fetchUsers(ROLES_FILTRE_AGENTS, false),
      ]);
      setTours(tList || []);
      setCouriers(cList || []);
      // If we got parcels from API
      setParcels(pList || []);
      if (uList && uList.length > 0) {
        setReceptionists(uList);
      }
    } catch (e) {
      console.error("Erreur chargement données pointage", e);
    } finally {
      setIsLoading(false);
    }
  };

  // Filtered tours for selected courier
  const availableTours = useMemo(() => {
    if (selectedCourierId === "ALL") return tours;
    return tours.filter((t) => t.courier_id === selectedCourierId);
  }, [tours, selectedCourierId]);

  // Active courier object
  const activeCourier = useMemo(() => {
    if (selectedCourierId === "ALL") return null;
    return couriers.find((c) => c.id === selectedCourierId) || null;
  }, [couriers, selectedCourierId]);

  // Helper to get active tour
  const currentTour = useMemo(() => {
    if (selectedTourId === "ALL") {
      if (selectedCourierId !== "ALL" && availableTours.length > 0) {
        return availableTours[0];
      }
      return null;
    }
    return tours.find((t) => t.id === selectedTourId) || null;
  }, [tours, selectedTourId, selectedCourierId, availableTours]);

  // Helper for status matching
  const matchesStatusFilter = (status: string, filter: string): boolean => {
    if (filter === "ALL") return true;
    if (filter === "IN_PROGRESS") return ["ASSIGNE", "EN_COURS"].includes(status);
    if (filter === "LIVRE") return ["LIVRE", "LIVRE_ENCAISSE", "CLOTURE_CAISSE"].includes(status);
    if (filter === "ENCAISSE") return ["ENCAISSE", "LIVRE_ENCAISSE", "CLOTURE_CAISSE"].includes(status);
    return status === filter;
  };

  const receptionistFilterParcels = useMemo(() => {
    let list = parcels;
    if (selectedCourierId !== "ALL") {
      list = list.filter((p) => p.courier_id === selectedCourierId);
    }
    if (selectedTourId !== "ALL") {
      list = list.filter((p) => p.tour_id === selectedTourId);
    }
    if (fluxFilter !== "ALL") {
      list = list.filter((p) => (p.flux_type || "COD") === fluxFilter);
    }
    // Colis province regroupés en tête de liste (ordre stable pour le reste)
    return [...list].sort((a, b) => (a.flux_type === "PROVINCE" ? 0 : 1) - (b.flux_type === "PROVINCE" ? 0 : 1));
  }, [parcels, selectedCourierId, selectedTourId, fluxFilter]);

  // Boutons agent : comptes RECEPTIONNISTE + toute personne ayant réceptionné un colis affiché
  // (superviseur, admin…), sinon ses colis comptent dans « Tous les Agents » sans être filtrables.
  const agentsQuai = useMemo(() => {
    const liste = receptionists.map((a) => ({
      id: a.id,
      nom_complet: a.nom_complet,
      username: a.username as string | undefined,
      role: a.role as string | undefined,
    }));
    const connus = new Set(liste.map((a) => a.id));
    for (const p of receptionistFilterParcels) {
      if (p.receptionniste_id && !connus.has(p.receptionniste_id)) {
        connus.add(p.receptionniste_id);
        liste.push({ id: p.receptionniste_id, nom_complet: p.receptionniste_nom || `Agent #${p.receptionniste_id}`, username: undefined, role: undefined });
      }
    }
    return liste;
  }, [receptionists, receptionistFilterParcels]);

  // Scoped parcels for currently selected tour / courier / agent / flux (used to compute dynamic tab counts and live metrics)
  const scopedParcels = useMemo(() => {
    if (receptionistFilter === "ALL") return receptionistFilterParcels;
    return receptionistFilterParcels.filter((p) => p.receptionniste_id === receptionistFilter);
  }, [receptionistFilterParcels, receptionistFilter]);

  // Tab counts dynamically calculated for the scoped parcels
  const tabCounts = useMemo(() => {
    return {
      ALL: scopedParcels.length,
      IN_PROGRESS: scopedParcels.filter((p) => matchesStatusFilter(p.status, "IN_PROGRESS")).length,
      LIVRE: scopedParcels.filter((p) => matchesStatusFilter(p.status, "LIVRE")).length,
      ENCAISSE: scopedParcels.filter((p) => matchesStatusFilter(p.status, "ENCAISSE")).length,
      REPORTE: scopedParcels.filter((p) => matchesStatusFilter(p.status, "REPORTE")).length,
      ANNULE_RETOUR: scopedParcels.filter((p) => matchesStatusFilter(p.status, "ANNULE_RETOUR")).length,
      ANNULE: scopedParcels.filter((p) => matchesStatusFilter(p.status, "ANNULE")).length,
      SOUS_TRAITE: scopedParcels.filter((p) => matchesStatusFilter(p.status, "SOUS_TRAITE")).length,
      EN_ATTENTE: scopedParcels.filter((p) => p.en_attente).length,
    };
  }, [scopedParcels]);

  // Expéditeurs présents dans les colis du livreur / de la tournée sélectionnés
  // Récap expéditeur : photos des coordonnées chauffeur des colis province cochés (chargées à la demande).
  const [recapPhotos, setRecapPhotos] = useState<Record<number, string>>({});
  const [recapChauffeurErreur, setRecapChauffeurErreur] = useState<string | null>(null);
  useEffect(() => {
    if (!recapOpen) return;
    scopedParcels
      .filter((p) => p.flux_type === "PROVINCE" && p.photo_chauffeur_prise && recapSelectedIds.includes(p.id) && !recapPhotos[p.id])
      .forEach((p) => {
        fetchDriverPhoto(p.id)
          .then((img) => img && setRecapPhotos((prev) => ({ ...prev, [p.id]: img })))
          .catch(() => undefined);
      });
  }, [recapOpen, recapSelectedIds, scopedParcels, recapPhotos]);

  const senderOptions = useMemo(
    () => Array.from(new Set(scopedParcels.map((p) => p.sender_name || "").filter(Boolean))).sort((a, b) => a.localeCompare(b)),
    [scopedParcels]
  );

  // Filtered parcels: scoped parcels further filtered by status tab and search query
  const filteredParcels = useMemo(() => {
    return scopedParcels.filter((p) => {
      // Filtre par expéditeur (pointage)
      if (senderFilter !== "ALL" && (p.sender_name || "") !== senderFilter) return false;
      // Status filter (onglet « En attente » : indicateur de pointage, indépendant du statut)
      if (statusFilter === "EN_ATTENTE") {
        if (!p.en_attente) return false;
      } else if (statusFilter !== "ALL") {
        if (!matchesStatusFilter(p.status, statusFilter)) return false;
      }
      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchTracking = p.tracking_number.toLowerCase().includes(q);
        const matchRecipient = p.recipient_name.toLowerCase().includes(q);
        const matchPhone = p.recipient_phone.includes(q);
        const matchAddress = p.delivery_address.toLowerCase().includes(q);
        const matchDesignation = (p.designation || "").toLowerCase().includes(q);
        if (!matchTracking && !matchRecipient && !matchPhone && !matchAddress && !matchDesignation) {
          return false;
        }
      }
      return true;
    });
  }, [scopedParcels, statusFilter, searchQuery, senderFilter]);

  // Statistics calculation
  const stats = useMemo(() => {
    const list = scopedParcels;
    const total = list.length;
    const delivered = list.filter((p) =>
      ["LIVRE", "ENCAISSE", "LIVRE_ENCAISSE", "CLOTURE_CAISSE"].includes(p.status)
    ).length;
    const cashed = list.filter((p) =>
      ["ENCAISSE", "LIVRE_ENCAISSE", "CLOTURE_CAISSE"].includes(p.status)
    ).length;
    const inProgress = list.filter((p) => ["ASSIGNE", "EN_COURS"].includes(p.status)).length;
    const rescheduled = list.filter((p) => p.status === "REPORTE").length;
    const canceled = list.filter((p) => p.status === "ANNULE_RETOUR").length;
    const annulled = list.filter((p) => p.status === "ANNULE").length;
    const outsourced = list.filter((p) => p.status === "SOUS_TRAITE").length;

    // Même règle que le tableau de bord (fonction partagée) : annulé non compté, refus = frais
    // réellement perçus seulement (avant : refus attendu pour son montant entier, frais perçus oubliés)
    const { recouvre: collectedCash, attendu: theoreticalCash } = calculerArgentColis(list);

    const completionRate = total > 0 ? Math.round(((delivered + canceled + annulled + outsourced) / total) * 100) : 0;

    return {
      total,
      delivered,
      cashed,
      inProgress,
      rescheduled,
      canceled,
      annulled,
      outsourced,
      collectedCash,
      theoreticalCash,
      completionRate,
    };
  }, [scopedParcels]);

  // Start tour handler
  const handleStartTour = async (tourId: number) => {
    try {
      setIsSubmitting(true);
      await startTour(tourId);
      setFeedbackMessage({
        type: "success",
        text: `Tournée #${tourId} démarrée avec succès ! Les colis sont passés au statut EN COURS.`,
      });
      await loadData();
    } catch (e: any) {
      setFeedbackMessage({
        type: "error",
        text: e.message || "Erreur lors du démarrage de la tournée.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenReturnDepotModal = (parcel: Parcel) => {
    handleOpenReassignModal(parcel);
    setIsReturnToDepot(true);
  };

  // Édition administrateur : tous statuts sauf clôturé
  const [currentRole, setCurrentRole] = useState<string>("");
  const [adminEdit, setAdminEdit] = useState<{ parcel: any; form: Record<string, string> } | null>(null);
  const [adminEditSaving, setAdminEditSaving] = useState<boolean>(false);
  const [adminAxes, setAdminAxes] = useState<{ code: string; libelle: string }[]>([]);
  const [adminGares, setAdminGares] = useState<{ id: number; nom: string; type: string; axe_code?: string }[]>([]);
  useEffect(() => {
    setCurrentRole(localStorage.getItem("tms_user_role") || "");
    // Mots-clés et gares de détection d'axe, lus depuis la base (même chargement que import / réception)
    fetchDetectionConfig().then((cfg) => {
      if (cfg) appliquerConfigDetection(cfg);
    });
    fetchAxes().then((d: any) => {
      if (Array.isArray(d)) {
        setAdminAxes(d);
        syncMasterZones(
          d.flatMap((axis: any) =>
            (axis.zones_details || []).map((zone: any) => ({ ...zone, axe_code: zone.axe_code || axis.code }))
          )
        );
      }
    });
    fetchMasterZones().then((z: any) => {
      if (Array.isArray(z)) {
        syncMasterZones(z);
        setAdminGares(z.filter((g: any) => g.type === "gare" || g.type === "cooperative"));
      }
    });
  }, []);

  const adminFormFromParcel = (p: any): Record<string, string> => ({
    recipient_name: p.recipient_name || "",
    recipient_phone: p.recipient_phone || "",
    delivery_address: p.delivery_address || "",
    designation: p.designation || "",
    observation: p.observation || "",
    merchandise_amount: String(p.merchandise_amount ?? 0),
    delivery_fee: String(p.delivery_fee ?? 0),
    encaissement_lieu: p.encaissement_lieu || "LIVREUR",
    // non = le client paie les frais ; tms = prépayés à TMS ; boutique = gardés par la boutique (retenus au reversement)
    frais_prepayes_vendeur: !p.frais_prepayes_vendeur ? "non" : p.frais_chez_vendeur ? "boutique" : "tms",
    axis: p.axis || "",
    gare: "",
  });

  const openAdminEdit = (parcel: any) => setAdminEdit({ parcel, form: adminFormFromParcel(parcel) });

  const submitAdminEdit = async () => {
    if (!adminEdit) return;
    const base = adminFormFromParcel(adminEdit.parcel);
    const payload: Record<string, any> = {};
    Object.keys(adminEdit.form).forEach((k) => {
      // "gare" est une aide de saisie uniquement : le colis ne stocke pas de gare, seul l'axe est enregistré
      if (k === "gare") return;
      if (adminEdit.form[k] !== base[k]) {
        if (k === "merchandise_amount" || k === "delivery_fee") payload[k] = Number(adminEdit.form[k]);
        else if (k === "frais_prepayes_vendeur") {
          payload.frais_prepayes_vendeur = adminEdit.form[k] !== "non";
          payload.frais_chez_vendeur = adminEdit.form[k] === "boutique";
        }
        else payload[k] = adminEdit.form[k];
      }
    });
    if (Object.keys(payload).length === 0) {
      setFeedbackMessage({
        type: "error",
        text: "Aucune modification à enregistrer : modifiez un champ (l'adresse, l'axe, un montant…) avant d'enregistrer.",
      });
      return;
    }
    setAdminEditSaving(true);
    try {
      await adminEditParcel(adminEdit.parcel.id, payload);
      setFeedbackMessage({
        type: "success",
        text: `Colis BDR-${adminEdit.parcel.tracking_number} : modification enregistrée (${Object.keys(payload).join(", ")}).`,
      });
      setAdminEdit(null);
      await loadData();
    } catch (e: any) {
      alert(e.message || "Erreur lors de la modification administrateur.");
    } finally {
      setAdminEditSaving(false);
    }
  };

  const renderAdminEditModal = () => {
    if (!adminEdit) return null;
    const f = adminEdit.form;
    const set = (k: string, v: string) =>
      setAdminEdit((prev) => (prev ? { ...prev, form: { ...prev.form, [k]: v } } : prev));
    const champ = (label: string, k: string, type = "text") => (
      <label className="block text-xs font-bold text-slate-700">
        {label}
        <input
          type={type}
          value={f[k]}
          onChange={(e) => set(k, e.target.value)}
          className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
        />
      </label>
    );
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setAdminEdit(null)}>
        <div
          className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-5 space-y-3"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-slate-900">Édition administrateur</h3>
            <span className="text-[11px] text-slate-500">Statut : {adminEdit.parcel.status}</span>
          </div>
          {champ("Destinataire", "recipient_name")}
          {champ("Téléphone", "recipient_phone")}
          <label className="block text-xs font-bold text-slate-700">
            Adresse
            <input
              type="text"
              value={f.delivery_address}
              onChange={(e) => {
                const v = e.target.value;
                setAdminEdit((prev) => {
                  if (!prev) return prev;
                  const t = v.trim();
                  let axis = prev.form.axis;
                  let gare = "";
                  if (t) {
                    const g = trouverGareOuVille(t);
                    if (g) {
                      axis = g.axis;
                      gare = g.name;
                    } else {
                      const det = detectAxisClient(t);
                      if (!det.isFallback) axis = det.axis;
                    }
                  }
                  return { ...prev, form: { ...prev.form, delivery_address: v, axis, gare } };
                });
              }}
              className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
            />
            <span className="block text-[11px] font-normal text-slate-500 mt-0.5">
              L&apos;axe est recalculé automatiquement à partir de l&apos;adresse.
            </span>
          </label>
          {champ("Désignation", "designation")}
          {champ("Remarque", "observation")}
          {champ("Montant marchandise (Ar)", "merchandise_amount", "number")}
          {champ("Frais de livraison (Ar)", "delivery_fee", "number")}
          <label className="block text-xs font-bold text-slate-700">
            Lieu d&apos;encaissement
            <select
              value={f.encaissement_lieu}
              onChange={(e) => set("encaissement_lieu", e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
            >
              <option value="LIVREUR">Livreur</option>
              <option value="DIRECT_VENDEUR">Direct vendeur</option>
              <option value="SIEGE">Siège</option>
            </select>
          </label>
          <label className="block text-xs font-bold text-slate-700">
            Frais de livraison
            <select
              value={f.frais_prepayes_vendeur}
              onChange={(e) => set("frais_prepayes_vendeur", e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
            >
              <option value="non">Payés par le client</option>
              <option value="tms">Prépayés à TMS par l&apos;expéditeur</option>
              <option value="boutique">Gardés par la boutique (retenus au reversement)</option>
            </select>
          </label>
          <label className="block text-xs font-bold text-slate-700">
            Gare / coopérative (règle l&apos;axe)
            <select
              value={f.gare || ""}
              onChange={(e) => {
                const g = adminGares.find((x) => x.nom === e.target.value);
                setAdminEdit((prev) =>
                  prev
                    ? {
                        ...prev,
                        form: {
                          ...prev.form,
                          gare: e.target.value,
                          axis: g?.axe_code ? g.axe_code : prev.form.axis,
                        },
                      }
                    : prev
                );
              }}
              className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
            >
              <option value="">-- Choisir une gare --</option>
              <optgroup label="🏢 Gares Routières">
                {adminGares.filter((g) => g.type === "gare").map((g) => (
                  <option key={g.id} value={g.nom}>{g.nom}</option>
                ))}
              </optgroup>
              <optgroup label="🚌 Coopératives">
                {adminGares.filter((g) => g.type === "cooperative").map((g) => (
                  <option key={g.id} value={g.nom}>{g.nom}</option>
                ))}
              </optgroup>
            </select>
            {f.gare && (
              <span className="block text-[11px] font-normal text-slate-500 mt-0.5">
                {adminGares.find((x) => x.nom === f.gare)?.axe_code
                  ? `Axe appliqué par ${f.gare} : ${adminGares.find((x) => x.nom === f.gare)?.axe_code}. La gare n'est pas enregistrée, seul l'axe l'est.`
                  : `${f.gare} n'a pas d'axe lié : choisissez l'axe manuellement.`}
              </span>
            )}
          </label>
          <label className="block text-xs font-bold text-slate-700">
            Axe
            <select
              value={f.axis}
              onChange={(e) => set("axis", e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
            >
              {adminAxes.map((a) => (
                <option key={a.code} value={a.code}>
                  {a.libelle || a.code}
                </option>
              ))}
            </select>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAdminEdit(null)} className="px-3 py-2 text-sm rounded-lg border border-slate-300">
              Annuler
            </button>
            <button
              type="button"
              disabled={adminEditSaving}
              onClick={submitAdminEdit}
              className="px-3 py-2 text-sm rounded-lg bg-slate-900 text-white disabled:opacity-50"
            >
              {adminEditSaving ? "Enregistrement…" : "Enregistrer"}
            </button>
          </div>
        </div>
      </div>
    );
  };

  const handleOpenReassignModal = (parcel: Parcel) => {
    setIsReturnToDepot(false);
    if (parcel.status === "EN_COURS" && !peut("colis.reassigner_en_cours")) {
      setFeedbackMessage({
        type: "error",
        text: "🔒 Action restreinte : Seul le Super Admin est habilité à réassigner d'urgence un colis déjà en cours de livraison.",
      });
      return;
    }
    openModal("REASSIGN", parcel);
    const otherCourier = couriers.find((c) => c.id !== parcel.courier_id);
    setReassignTargetCourierId(otherCourier ? otherCourier.id : "");
  };

  const openModal = (
    modalType: "DELIVER" | "MARK_DELIVERED" | "PREPAID" | "RESCHEDULE" | "CANCEL" | "ANNULER" | "OUTSOURCE" | "REASSIGN" | "EDIT_DELIVERY",
    parcel: Parcel
  ) => {
    setTargetParcel(parcel);
    setActiveModal(modalType);
    // Le message de l'action précédente ne doit pas recouvrir le titre de la nouvelle fenêtre
    setFeedbackMessage(null);
    if (modalType === "OUTSOURCE") {
      // Coopérative déjà connue du colis, sinon la première du référentiel
      setPartnerName(parcel.partner_name || cooperatives[0]?.nom || "");
    }
    setPrepaidType("ALL");
    setPrepaidPaymentMethod("MVOLA");
    setPrepaidReference("");
    setTestPhoneInput(parcel.recipient_phone || "");
    setMobileMoneyPhone(parcel.recipient_phone || "");
    setPhoneUpdateSuccess(null);
    setPhoneUpdateError(null);
    setIsCreatingCancelReason(false);
    setIsCreatingRescheduleReason(false);
    setNewCancelReasonInput("");
    setNewRescheduleReasonInput("");
    setAnnulReason("");
    setIsPartialDelivery(false);
    setPartialMerchandiseAmount(parcel.merchandise_amount || 0);
    setPartialReturnNotes("");
    // Chaque colis repart d'un choix vierge : pas de mode ni de référence hérités du colis précédent
    setSelectedPaymentMethod("ESPECES");
    setPaymentReference("");
    setEncaissementLieu((parcel.encaissement_lieu as any) || "LIVREUR");
    setRepartitionVendeur(
      parcel.repartition_vendeur === "FRAIS_SEUL" || parcel.repartition_vendeur === "TOUT_VENDEUR"
        ? parcel.repartition_vendeur
        : "COD_SEUL"
    );
    setEditDeliveryAddress(parcel.delivery_address || "");
    setEditDeliveryFee(parcel.delivery_fee || 0);
  };

  // Motifs dynamiques : création / suppression enregistrées en base (parametres_systeme)
  const enregistrerMotif = async (
    type: MotifType,
    texte: string,
    setListe: (l: string[]) => void,
    setSelection: (m: string) => void
  ) => {
    try {
      const motifs = await addMotif(type, texte);
      setListe(motifs);
      setSelection(motifs.find((m) => m.toLowerCase() === texte.toLowerCase()) || texte);
    } catch (e: any) {
      setFeedbackMessage({ type: "error", text: e.message || "Erreur lors de l'enregistrement du motif." });
    }
  };

  const supprimerMotif = async (
    type: MotifType,
    motif: string,
    selection: string,
    setListe: (l: string[]) => void,
    setSelection: (m: string) => void
  ) => {
    try {
      const motifs = await deleteMotif(type, motif);
      setListe(motifs);
      if (selection === motif) setSelection(motifs[0] || "");
    } catch (e: any) {
      setFeedbackMessage({ type: "error", text: e.message || "Erreur lors de la suppression du motif." });
    }
  };

  const handleAddCancelReason = async (reasonToAdd?: string) => {
    const text = (reasonToAdd || newCancelReasonInput).trim();
    if (!text) return;
    await enregistrerMotif("refus", text, setCancelReasonsList, setCancelReason);
    setNewCancelReasonInput("");
    setIsCreatingCancelReason(false);
  };

  const handleDeleteCancelReason = (reasonToDelete: string) =>
    supprimerMotif("refus", reasonToDelete, cancelReason, setCancelReasonsList, setCancelReason);

  const handleAddRescheduleReason = async (reasonToAdd?: string) => {
    const text = (reasonToAdd || newRescheduleReasonInput).trim();
    if (!text) return;
    await enregistrerMotif("report", text, setRescheduleReasonsList, setRescheduleReason);
    setNewRescheduleReasonInput("");
    setIsCreatingRescheduleReason(false);
  };

  const handleDeleteRescheduleReason = (reasonToDelete: string) =>
    supprimerMotif("report", reasonToDelete, rescheduleReason, setRescheduleReasonsList, setRescheduleReason);

  // Live Phone Number Verification & Customer Contact Update (CDC Section 7.1)
  const handleUpdateParcelPhone = async () => {
    if (!targetParcel) return;
    const phoneCheck = detectMalagasyPhone(testPhoneInput);
    if (!phoneCheck.isValid) {
      setPhoneUpdateError(phoneCheck.errorMessage || "Numéro malgache non conforme");
      return;
    }

    try {
      setIsUpdatingPhone(true);
      setPhoneUpdateError(null);
      await updateParcelContact(targetParcel.id, {
        recipient_phone: phoneCheck.cleaned,
      });

      // Update in local state for instantaneous feedback
      setParcels((prev) =>
        prev.map((p) =>
          p.id === targetParcel.id
            ? {
                ...p,
                recipient_phone: phoneCheck.cleaned,
                recipient_phone_formatted: phoneCheck.formatted,
                operator: phoneCheck.operator || p.operator,
              }
            : p
        )
      );

      setTargetParcel((prev) =>
        prev
          ? {
              ...prev,
              recipient_phone: phoneCheck.cleaned,
              recipient_phone_formatted: phoneCheck.formatted,
              operator: phoneCheck.operator || prev.operator,
            }
          : null
      );

      setPhoneUpdateSuccess(`Numéro mis à jour avec succès : ${phoneCheck.formatted} (${phoneCheck.operator})`);
    } catch (e: any) {
      setPhoneUpdateError(e.message || "Erreur lors de la mise à jour du numéro");
    } finally {
      setIsUpdatingPhone(false);
    }
  };

  // Submit Pointage
  const submitPointage = async () => {
    if (!targetParcel || !activeModal) return;

    try {
      setIsSubmitting(true);

      if (activeModal === "REASSIGN" && isReturnToDepot) {
        // Retour au dépôt simple : le colis repasse EN_DEPOT, jamais réassigné ici
        await returnParcelToDepot(targetParcel.id);
        setFeedbackMessage({
          type: "success",
          text: `Colis BDR-${targetParcel.tracking_number} remis au dépôt (non réassigné).`,
        });
        await loadData();
        closeModal();
        return;
      }

      if (activeModal === "REASSIGN") {
        if (!reassignTargetCourierId) {
          throw new Error("Veuillez choisir un coursier cible pour la réassignation.");
        }
        const targetCourier = couriers.find((c) => c.id === Number(reassignTargetCourierId));
        await reassignParcel(targetParcel.id, Number(reassignTargetCourierId), {
          tourDate: selectedDate,
          reason: targetParcel.status === "EN_COURS" ? reassignReason : undefined,
        });

        setFeedbackMessage({
          type: "success",
          text: `Colis BDR-${targetParcel.tracking_number} réassigné avec succès à ${targetCourier?.name || "Livreur"} !`,
        });

        await loadData();
        closeModal();
        return;
      }

      if (activeModal === "PREPAID") {
        const updated = await markParcelPrepaid(targetParcel.id, {
          prepaid_type: prepaidType,
          payment_method: prepaidPaymentMethod,
          payment_reference: prepaidReference.trim() || undefined,
        });

        setFeedbackMessage({
          type: "success",
          text: `Pointage validé : Paiement anticipé enregistré pour le colis ${targetParcel.tracking_number} (${prepaidPaymentMethod}) ! COD neutralisé à ${updated.total_to_collect?.toLocaleString()} Ar.`,
        });

        setParcels((prev) =>
          prev.map((p) => (p.id === targetParcel.id ? updated : p))
        );
        closeModal();
        return;
      }

      const payload: UpdateParcelStatusPayload = { status: "EN_COURS" };

      let partialObservation: string | undefined;
      if (activeModal === "DELIVER") {
        // Toutes les vérifications AVANT le moindre appel API : sinon le montant
        // marchandise était déjà réduit alors que l'encaissement échouait ensuite.
        if (encaissementLieu !== "LIVREUR" && !paymentReference.trim()) {
          throw new Error("Veuillez saisir la référence du paiement virtuel / transaction.");
        }
        if (isPartialDelivery) {
          if (partialMerchandiseAmount <= 0) {
            throw new Error("Veuillez saisir le montant réel de la marchandise achetée.");
          }
          if (partialMerchandiseAmount > (targetParcel.montant_marchandise_initial ?? targetParcel.merchandise_amount)) {
            throw new Error("Le montant partiel ne peut pas dépasser le COD initial.");
          }
          const returnNote = partialReturnNotes.trim()
            ? `Vente partielle (${partialMerchandiseAmount.toLocaleString("fr-FR")} Ar) - Reste retourné : ${partialReturnNotes.trim()}`
            : `Vente partielle (${partialMerchandiseAmount.toLocaleString("fr-FR")} Ar au lieu de ${targetParcel.merchandise_amount.toLocaleString("fr-FR")} Ar) - Articles non retenus retournés au Hub`;

          partialObservation = targetParcel.observation
            ? `${targetParcel.observation} | ${returnNote}`
            : returnNote;

          await updateParcelContact(targetParcel.id, {
            merchandise_amount: partialMerchandiseAmount,
            observation: partialObservation,
            vente_partielle: true,
          });
        }

        payload.status = targetParcel.status === "LIVRE" || targetParcel.status === "SOUS_TRAITE" ? "ENCAISSE" : "LIVRE_ENCAISSE";
        if (encaissementLieu === "LIVREUR") {
          payload.payment_method = "ESPECES";
          payload.partner_reference = undefined;
        } else {
          // Quai / expéditeur : règlement virtuel uniquement. L'état reste à « ESPECES » (valeur du livreur)
          // tant qu'aucun bouton n'est cliqué : sans ce contrôle, un paiement en espèces était enregistré.
          if (!["MVOLA", "AIRTEL", "ORANGE_MONEY", "VIREMENT"].includes(selectedPaymentMethod)) {
            throw new Error("Choisissez le mode de règlement (MVola, Airtel Money, Orange Money ou Virement).");
          }
          payload.payment_method = selectedPaymentMethod;
          payload.partner_reference = paymentReference.trim() || undefined;
          if (!payload.partner_reference) {
            throw new Error("Veuillez saisir la référence du paiement virtuel / transaction.");
          }
        }
        payload.encaissement_lieu = encaissementLieu;
        if (encaissementLieu === "DIRECT_VENDEUR") {
          payload.repartition_vendeur = repartitionVendeur;
        }
        const collectionSplit = calculateParcelCollectionSplit(
          {
            ...targetParcel,
            merchandise_amount: isPartialDelivery
              ? partialMerchandiseAmount
              : targetParcel.merchandise_amount,
            encaissement_lieu: encaissementLieu,
            repartition_vendeur: repartitionVendeur,
          },
          isPartialDelivery ? partialMerchandiseAmount : targetParcel.merchandise_amount,
        );
        payload.montant_encaisse_livreur =
          collectionSplit.courierMerchandise + collectionSplit.courierFee;
        payload.montant_encaisse_vendeur =
          collectionSplit.vendorMerchandise + collectionSplit.vendorFee;
      } else if (activeModal === "MARK_DELIVERED") {
        payload.status = "LIVRE";
      } else if (activeModal === "RESCHEDULE") {
        payload.status = "REPORTE";
        payload.reschedule_date = rescheduleDate;
        if (targetParcel.status === "REPORTE") {
          // Colis déjà reporté : seul le changement de date est permis (le motif initial est conservé)
          if (!rescheduleDate) {
            throw new Error("Veuillez choisir la nouvelle date de report.");
          }
          if (targetParcel.reschedule_date && targetParcel.reschedule_date.slice(0, 10) === rescheduleDate) {
            throw new Error("La nouvelle date est identique à la date de report actuelle.");
          }
        } else {
          payload.incident_reason =
            rescheduleReason === "Autre" ? customRescheduleReason.trim() : rescheduleReason;
          if (!payload.incident_reason) {
            throw new Error("Veuillez préciser le motif circonstancié du report.");
          }
        }
      } else if (activeModal === "CANCEL") {
        payload.status = "ANNULE_RETOUR";
        const baseReason = cancelReason === "Autre" ? customCancelReason.trim() : cancelReason;
        if (!baseReason) {
          throw new Error("Veuillez préciser le motif explicite de l'annulation/refus.");
        }

        let feeNote = "";
        const expectedFee = targetParcel.delivery_fee || 0;
        if (cancelFeeOption === "FRAIS_ENCAISSES") {
          const collected = Number(cancelCollectedFee) || 0;
          const remaining = Math.max(0, expectedFee - collected);
          feeNote = ` | Retourné — Frais encaissés par le livreur : ${collected.toLocaleString("fr-FR")} Ar`;
          if (remaining > 0) {
            feeNote += ` | Frais à réclamer chez l'expéditeur : ${remaining.toLocaleString("fr-FR")} Ar`;
          }
        } else if (cancelFeeOption === "FRAIS_A_RECLAMER" || expectedFee > 0) {
          feeNote = ` | Frais à réclamer chez l'expéditeur : ${expectedFee.toLocaleString("fr-FR")} Ar`;
        }

        payload.incident_reason = `${baseReason}${feeNote}`;
        // Montant chiffré : c'est lui que la décharge du soir réclame au livreur.
        payload.montant_encaisse_livreur =
          cancelFeeOption === "FRAIS_ENCAISSES" ? Math.min(Number(cancelCollectedFee) || 0, expectedFee) : 0;
      } else if (activeModal === "ANNULER") {
        // Commande annulée : colis remis au quai ; rien encaissé, rien réclamé (affiché pour information)
        payload.status = "ANNULE";
        payload.incident_reason = annulReason.trim();
        if (!payload.incident_reason) {
          throw new Error("Veuillez préciser le motif de l'annulation.");
        }
      } else if (activeModal === "OUTSOURCE") {
        if (!partnerName.trim()) throw new Error("Choisissez la coopérative de transport.");
        payload.status = "SOUS_TRAITE";
        payload.partner_name = partnerName;
        payload.partner_reference = partnerReference.trim();
        payload.partner_fee = Number(partnerFee) || 0;
        payload.driver_contact = driverContact.trim() || undefined;
        payload.vehicle_plate = vehiclePlate.trim() || undefined;
        payload.encaissement_lieu = encaissementLieu;
        if (encaissementLieu === "DIRECT_VENDEUR") {
          payload.repartition_vendeur = repartitionVendeur;
        }
        if (!payload.partner_reference) {
          throw new Error("Le numéro de récépissé officiel de la coopérative est obligatoire.");
        }
      }

      const reponseServeur: Parcel | undefined = await updateParcelStatus(targetParcel.id, payload);

      setFeedbackMessage({
        type: "success",
        text:
          activeModal === "MARK_DELIVERED"
            ? `Pointage validé : Colis BDR-${targetParcel.tracking_number} marqué comme LIVRÉ avec succès !`
            : activeModal === "DELIVER"
            ? `Pointage validé : Encaissement enregistré pour le colis ${targetParcel.tracking_number} (${selectedPaymentMethod}) !`
            : `Pointage validé pour le colis ${targetParcel.tracking_number} (${targetParcel.recipient_name}) !`,
      });

      // Update state locally for immediate snappy feedback
      setParcels((prev) =>
        prev.map((p) =>
          p.id === targetParcel.id
            ? {
                ...p,
                status: payload.status,
                payment_method: payload.payment_method,
                reschedule_date: payload.reschedule_date,
                incident_reason: payload.incident_reason,
                partner_name: payload.partner_name,
                partner_reference: payload.partner_reference,
                partner_fee: payload.partner_fee ?? p.partner_fee,
                driver_contact: payload.driver_contact,
                vehicle_plate: payload.vehicle_plate,
                encaissement_lieu: payload.encaissement_lieu || p.encaissement_lieu,
                repartition_vendeur: payload.repartition_vendeur || p.repartition_vendeur,
                montant_encaisse_livreur: payload.montant_encaisse_livreur,
                montant_encaisse_vendeur: payload.montant_encaisse_vendeur,
                merchandise_amount:
                  activeModal === "DELIVER" && isPartialDelivery
                    ? partialMerchandiseAmount
                    : p.merchandise_amount,
                total_to_collect:
                  activeModal === "DELIVER" && isPartialDelivery
                    ? partialMerchandiseAmount + (p.frais_prepayes_vendeur ? 0 : (p.delivery_fee || 0))
                    : p.total_to_collect,
                observation: partialObservation ?? p.observation,
                // La réponse du serveur fait foi : la recopie des seuls champs envoyés effaçait
                // par exemple le motif d'un report lors d'un simple changement de date.
                ...(reponseServeur && reponseServeur.id === p.id ? reponseServeur : {}),
              }
            : p
        )
      );

      closeModal();
    } catch (e: any) {
      const injoignable = e instanceof TypeError || /failed to fetch|networkerror/i.test(e?.message || "");
      setFeedbackMessage({
        type: "error",
        text: injoignable
          ? "Serveur injoignable (backend arrêté ?) : le pointage n'a pas été enregistré. Relancez le backend puis réessayez."
          : e.message || "Erreur lors du pointage.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const closeModal = () => {
    setActiveModal(null);
    setTargetParcel(null);
    setCustomRescheduleReason("");
    setCustomCancelReason("");
    setIsCreatingCancelReason(false);
    setIsCreatingRescheduleReason(false);
    setNewCancelReasonInput("");
    setNewRescheduleReasonInput("");
    setTestPhoneInput("");
    setPhoneUpdateSuccess(null);
    setPhoneUpdateError(null);
    setMobileMoneyPhone("");
    setPartnerReference("");
    setPaymentReference("");
    setIsPartialDelivery(false);
    setPartialMerchandiseAmount(0);
    setPartialReturnNotes("");
    setEncaissementLieu("LIVREUR");
    setRepartitionVendeur("COD_SEUL");
    setCancelFeeOption("NONE");
    setCancelCollectedFee(0);
  };

  // Pointage groupé : colis sélectionnés pouvant être marqués "Livré"
  const bulkDeliverable = parcels.filter(
    (p) => selectedTrackingParcelIds.includes(p.id) && (p.status === "ASSIGNE" || p.status === "EN_COURS") && !p.en_attente
  );
  // Encaissement groupé : colis sélectionnés encaissables d'un coup (l'encaissement réparti avec
  // l'expéditeur demande un choix de répartition par colis : il reste à faire un par un).
  const STATUTS_ENCAISSABLES = ["ASSIGNE", "EN_COURS", "LIVRE", "SOUS_TRAITE"];
  const bulkEncaissableTous = parcels.filter(
    (p) => selectedTrackingParcelIds.includes(p.id) && STATUTS_ENCAISSABLES.includes(p.status) && !p.en_attente
  );
  const bulkEncaissable = bulkEncaissableTous.filter((p) => p.encaissement_lieu !== "DIRECT_VENDEUR");
  const runBulkPointage = async () => {
    const list = bulkDeliverable;
    if (list.length === 0) return;
    if (!confirm(`Marquer ${list.length} colis comme LIVRÉS ?

L'encaissement reste à faire colis par colis.`)) return;

    setIsSubmitting(true);
    const done: number[] = [];
    const failed: string[] = [];
    for (const p of list) {
      try {
        await updateParcelStatus(p.id, { status: "LIVRE" });
        done.push(p.id);
      } catch (e: any) {
        failed.push(`BDR-${p.tracking_number} (${e?.message || "erreur"})`);
      }
    }
    setIsSubmitting(false);
    setSelectedTrackingParcelIds((prev) => prev.filter((id) => !done.includes(id)));
    setFeedbackMessage({
      type: failed.length ? "error" : "success",
      text: `${done.length} colis livrés.` + (failed.length ? ` Échec : ${failed.join(" ; ")}` : ""),
    });
    await loadData();
  };

  // Clôture d'un colis Annulé : remis physiquement à l'expéditeur, financièrement neutre.
  // Statut terminal : aucune suite possible ensuite (contrairement au refus, qui peut encore
  // repartir en dépôt ou aller en Retour Boutique).
  const handleRetourExpediteur = async (parcel: Parcel) => {
    if (!confirm(`Confirmer le retour à l'expéditeur du colis ${parcel.tracking_number} ?\n\nAucun montant n'est facturé ni recouvré. Cette action est définitive.`)) return;
    setIsSubmitting(true);
    try {
      await updateParcelStatus(parcel.id, { status: "RETOUR_EXPEDITEUR" });
      setFeedbackMessage({ type: "success", text: `Colis ${parcel.tracking_number} retourné à l'expéditeur.` });
      await loadData();
    } catch (e: any) {
      setFeedbackMessage({ type: "error", text: e?.message || "Erreur lors du retour à l'expéditeur." });
    }
    setIsSubmitting(false);
  };

  // Clôture d'un colis Refusé vers la boutique : réutilise la règle de facturation déjà écrite
  // côté serveur (frais non perçus réclamés à l'expéditeur). Alternative à « Remis au bureau »,
  // qui laisse une chance de relivrer le colis.
  const handleRetourBoutique = async (parcel: Parcel) => {
    if (!confirm(`Confirmer le retour boutique du colis ${parcel.tracking_number} ?\n\nLes frais non perçus seront facturés à l'expéditeur. Cette action est définitive.`)) return;
    setIsSubmitting(true);
    try {
      await updateParcelStatus(parcel.id, { status: "RETOUR_BOUTIQUE" });
      setFeedbackMessage({ type: "success", text: `Colis ${parcel.tracking_number} retourné boutique.` });
      await loadData();
    } catch (e: any) {
      setFeedbackMessage({ type: "error", text: e?.message || "Erreur lors du retour boutique." });
    }
    setIsSubmitting(false);
  };

  // Réouverture d'un colis Annulé ou Retour Expéditeur vers EN_DEPOT (ex. erreur ou demande de relivraison).
  const handleReopenToDepot = async (parcel: Parcel) => {
    if (!confirm(`Remettre le colis ${parcel.tracking_number} en dépôt (EN_DEPOT) pour pouvoir le redispatcher ?`)) return;
    setIsSubmitting(true);
    try {
      await updateParcelStatus(parcel.id, { status: "EN_DEPOT" });
      setFeedbackMessage({ type: "success", text: `Colis ${parcel.tracking_number} remis en dépôt.` });
      await loadData();
    } catch (e: any) {
      setFeedbackMessage({ type: "error", text: e?.message || "Erreur lors de la remise en dépôt." });
    }
    setIsSubmitting(false);
  };

  const handleBulkReturnToHub = async () => {
    const eligibleParcels = parcels.filter(
      (p) => selectedTrackingParcelIds.includes(p.id) && (p.status === "REPORTE" || p.status === "ANNULE_RETOUR")
    );

    if (eligibleParcels.length === 0) {
      alert("Aucun colis sélectionné n'est au statut Reporté ou Annulé/Retour.");
      return;
    }

    if (
      !confirm(
        `Confirmer la réintégration physique de ${eligibleParcels.length} colis rapportés au bureau par les livreurs ?\n\nCes colis redeviendront 'En Dépôt' au Hub Tsiazotafo.`
      )
    ) {
      return;
    }

    try {
      const activeUserNom =
        typeof window !== "undefined"
          ? localStorage.getItem("tms_user_nom") || "Superviseur Hub"
          : "Superviseur Hub";

      for (const p of eligibleParcels) {
        await updateParcelStatus(p.id, {
          status: "EN_DEPOT",
          incident_reason: `Colis physique rapporté et remis au bureau (lot validé par ${activeUserNom})`,
        });
      }

      setFeedbackMessage({
        type: "success",
        text: `${eligibleParcels.length} colis réintégrés au stock Bureau (En Dépôt) avec succès !`,
      });

      setParcels((prev) =>
        prev.map((p) =>
          selectedTrackingParcelIds.includes(p.id) && (p.status === "REPORTE" || p.status === "ANNULE_RETOUR")
            ? {
                ...p,
                status: "EN_DEPOT",
                courier_id: undefined,
                tour_id: undefined,
                dernier_agent_nom: activeUserNom,
                derniere_action: "Remis au bureau (Retour Hub)",
              }
            : p
        )
      );
      setSelectedTrackingParcelIds([]);
    } catch (err: any) {
      setFeedbackMessage({
        type: "error",
        text: err.message || "Erreur lors de la remise au bureau groupée.",
      });
    }
  };

  // Handlers for modifying address & fee according to status (Priorité 9)
  // Détection automatique de l'axe à partir du lieu saisi (province -> gare/coopérative, ville -> axe urbain)
  const detectEditAxis = (addr: string, fallbackAxis: string) => {
    const t = addr.trim();
    if (!t) return { mode: "URBAIN" as const, axis: fallbackAxis, gare: "" };
    const g = trouverGareOuVille(t);
    if (g) return { mode: "PROVINCE" as const, axis: g.axis, gare: g.name };
    if (isProvinceDestination(t)) return { mode: "PROVINCE" as const, axis: fallbackAxis, gare: "" };
    return { mode: "URBAIN" as const, axis: detectAxisClient(t).axis, gare: "" };
  };

  const handleOpenEditModal = (parcel: Parcel) => {
    setEditLocationModal({ isOpen: true, parcel });
    setEditAddressInput(parcel.delivery_address || "");
    setEditAxisInfo({ ...detectEditAxis(parcel.delivery_address || "", parcel.axis), manual: false });
    setEditFeeInput(parcel.delivery_fee ?? 3000);
    setEditMemoInput(parcel.observation || "");
    setEditError(null);
  };

  const handleCloseEditModal = () => {
    setEditLocationModal({ isOpen: false, parcel: null });
    setEditError(null);
  };

  const handleSaveEdit = async () => {
    const parcel = editLocationModal.parcel;
    if (!parcel) return;

    const trimmedAddress = editAddressInput.trim();
    if (!trimmedAddress) {
      setEditError("Le lieu de livraison ne peut pas être vide.");
      return;
    }

    const isEnCours = parcel.status === "EN_COURS";
    const payload: any = {
      delivery_address: trimmedAddress,
      observation: editMemoInput.trim() || undefined,
    };
    if (editAxisInfo.axis && editAxisInfo.axis !== parcel.axis) {
      payload.axis = editAxisInfo.axis;
    }

    if (isEnCours) {
      const feeNum = Number(editFeeInput);
      if (isNaN(feeNum) || feeNum < 0) {
        setEditError("Le montant des frais de livraison est invalide.");
        return;
      }
      payload.delivery_fee = feeNum;
    }

    try {
      setIsSubmittingEdit(true);
      setEditError(null);

      const updated = await updateParcelContact(parcel.id, payload);

      setParcels((prev) =>
        prev.map((p) =>
          p.id === parcel.id
            ? {
                ...p,
                delivery_address: updated.delivery_address || trimmedAddress,
                delivery_fee: updated.delivery_fee ?? (isEnCours ? Number(editFeeInput) : p.delivery_fee),
                axis: updated.axis || p.axis,
                observation: editMemoInput.trim() || undefined,
                total_to_collect: (p.merchandise_amount || 0) + (isEnCours ? Number(editFeeInput) : p.delivery_fee),
              }
            : p
        )
      );

      setFeedbackMessage({
        type: "success",
        text: isEnCours
          ? `Colis BDR-${parcel.tracking_number} : Lieu et tarif (${Number(editFeeInput).toLocaleString()} Ar) mis à jour avec succès !`
          : `Colis BDR-${parcel.tracking_number} : Lieu de livraison mis à jour (axe : ${updated.axis || parcel.axis}). Frais verrouillés à ${(parcel.delivery_fee ?? 3000).toLocaleString()} Ar.`,
      });

      handleCloseEditModal();
      // Recharge la liste depuis le serveur pour afficher l'axe et les frais réellement enregistrés
      await loadData();
    } catch (err: any) {
      setEditError(err.message || "Erreur lors de la mise à jour du colis.");
    } finally {
      setIsSubmittingEdit(false);
    }
  };

  // Status badge renderer according to CDC section 9
  const renderStatusBadge = (status: string) => {
    const map: Record<string, { bg: string; text: string; label: string }> = {
      EN_DEPOT: { bg: "bg-[#fef3c7]", text: "text-[#78350f]", label: "En Dépôt" },
      ASSIGNE: { bg: "bg-[#e0e7ff]", text: "text-[#1e40af]", label: "Assigné" },
      EN_COURS: { bg: "bg-[#dbeafe]", text: "text-[#0369a1]", label: "En Cours" },
      LIVRE: { bg: "bg-[#ccfbf1]", text: "text-[#0f766e]", label: "Livré" },
      ENCAISSE: { bg: "bg-[#dcfce7]", text: "text-[#065f46]", label: "Encaissé" },
      LIVRE_ENCAISSE: { bg: "bg-[#dcfce7]", text: "text-[#065f46]", label: "Livré & Encaissé" },
      REPORTE: { bg: "bg-[#ffedd5]", text: "text-[#92400e]", label: "Reporté" },
      ANNULE_RETOUR: { bg: "bg-[#ffe4e6]", text: "text-[#991b1b]", label: "Refusé / Retour" },
      ANNULE: { bg: "bg-[#f4f4f5]", text: "text-[#3f3f46]", label: "Annulé (au quai)" },
      SOUS_TRAITE: { bg: "bg-[#f3e8ff]", text: "text-[#6b21a8]", label: "Sous-traité Gare" },
      RETOUR_BOUTIQUE: { bg: "bg-[#f1f5f9]", text: "text-[#334155]", label: "Retour Boutique" },
      RETOUR_EXPEDITEUR: { bg: "bg-[#f4f4f5]", text: "text-[#3f3f46]", label: "Retour Expéditeur" },
      CLOTURE_CAISSE: { bg: "bg-[#ecfdf5]", text: "text-[#047857]", label: "Clôturé Caisse" },
    };

    const s = map[status] || { bg: "bg-slate-100", text: "text-slate-700", label: status };
    return (
      <span
        data-cy={`status-badge-${status.toLowerCase()}`}
        className={`px-2.5 py-1 text-xs font-black rounded-lg border border-black/5 uppercase tracking-wider inline-flex items-center gap-1.5 ${s.bg} ${s.text}`}
      >
        <span className="w-1.5 h-1.5 rounded-full bg-current opacity-70" />
        {s.label}
      </span>
    );
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Title & Date Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-slate-200/90 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 bg-emerald-100 text-emerald-800 rounded-lg">
              <CheckCircle2 className="w-4 h-4" />
            </span>
            <h2 className="text-base sm:text-lg font-bold text-slate-800 tracking-tight">
              Écran 05 : Pointage Terrain & Suivi en Direct
            </h2>
          </div>
          <p className="text-slate-500 text-xs mt-1">
            Qualification instantanée de l'issue des livraisons, validation des encaissements COD et contrôle FSM strict.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            data-cy="btn-refresh-tracking"
            onClick={loadData}
            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-medium text-xs rounded-lg transition shadow-xs flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Actualiser
          </button>
        </div>
      </div>

      {/* Alert / Feedback message */}
      {feedbackMessage && (
        <div
          data-cy="feedback-banner"
          role="alert"
          className={`p-3 rounded-xl flex items-center justify-between gap-3 text-xs font-semibold ${
            // Modal ouvert : le bandeau passe au premier plan, sinon l'erreur restait cachée derrière le voile
            activeModal ? "fixed top-4 left-1/2 -translate-x-1/2 z-[70] w-[92vw] max-w-lg shadow-2xl " : ""
          }${
            feedbackMessage.type === "success"
              ? "bg-emerald-50 text-emerald-800 border border-emerald-300"
              : "bg-rose-50 text-rose-800 border border-rose-300"
          }`}
        >
          <div className="flex items-center gap-2">
            {feedbackMessage.type === "success" ? (
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600" />
            )}
            <span>{feedbackMessage.text}</span>
          </div>
          <button
            onClick={() => setFeedbackMessage(null)}
            className="text-xs underline hover:opacity-80"
          >
            Fermer
          </button>
        </div>
      )}

      {/* Session Livreur Active Banner */}
      {currentUserRole === "LIVREUR" && (
        <div
          data-cy="courier-session-banner"
          className="p-4 rounded-xl bg-gradient-to-r from-emerald-700 via-teal-700 to-cyan-800 text-white shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-3 border border-emerald-500/40"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/20 backdrop-blur flex items-center justify-center text-xl shadow-inner">
              🛵
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider bg-white/20 px-2 py-0.5 rounded-full">
                  Session Livreur Connecté
                </span>
                <span className="text-[10px] bg-emerald-950/40 text-emerald-200 px-2 py-0.5 rounded-full font-bold">
                  Pointage Terrain Dédié
                </span>
              </div>
              <p className="text-sm font-extrabold mt-0.5">
                {activeCourier ? `${activeCourier.name} (${activeCourier.vehicle_type})` : activeUserNom || "Livreur Terrain"}
              </p>
              <p className="text-xs text-emerald-100 opacity-90">
                Vous visualisez exclusivement vos colis assignés et vos encaissements COD sur le terrain.
              </p>
            </div>
          </div>
          <div className="text-right sm:border-l sm:border-white/20 sm:pl-4">
            <span className="text-[11px] uppercase tracking-wider text-emerald-200 block font-semibold">Colis à livrer</span>
            <span className="text-2xl font-black">{scopedParcels.length}</span>
          </div>
        </div>
      )}

      {/* Courier & Tour Selection and Summary Card */}
      <div className="bg-white border border-slate-200 text-slate-800 rounded-xl p-4 shadow-xs space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex flex-wrap items-center gap-4">
            {/* Courier Filter */}
            <div className="flex items-center gap-3">
              <div className="p-2 bg-emerald-50 text-emerald-600 rounded-lg border border-emerald-200">
                <User className="w-4 h-4" />
              </div>
              <div>
                <p className="text-[11px] uppercase font-bold text-slate-500 tracking-wider">
                  Livreur Assigné
                </p>
                <div className="flex items-center gap-2 mt-1">
                  <select
                    data-cy="courier-filter"
                    value={selectedCourierId}
                    onChange={(e) => {
                      const val = e.target.value === "ALL" ? "ALL" : Number(e.target.value);
                      setSelectedCourierId(val);
                      setSelectedTourId("ALL");
                    }}
                    className="bg-white border border-slate-300 text-slate-800 font-bold text-xs rounded-lg px-2.5 py-1 focus:outline-none focus:border-blue-500 cursor-pointer shadow-2xs"
                  >
                    <option value="ALL">🌐 Tous les Livreurs ({couriers.length} livreurs)</option>
                    {couriers.map((c) => (
                      <option key={c.id} value={c.id}>
                        🛵 {c.name} ({c.vehicle_type})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Sender Filter */}
            <div className="flex items-center gap-3">
              <div className="p-2 bg-purple-50 text-purple-600 rounded-lg border border-purple-200">
                <Building2 className="w-4 h-4" />
              </div>
              <div>
                <p className="text-[11px] uppercase font-bold text-slate-500 tracking-wider">Expéditeur</p>
                <div className="flex items-center gap-2 mt-1">
                  <select
                    data-cy="sender-filter"
                    value={senderFilter}
                    onChange={(e) => setSenderFilter(e.target.value)}
                    className="bg-white border border-slate-300 text-slate-800 font-medium text-xs rounded-lg px-2.5 py-1 focus:outline-none focus:border-blue-500 cursor-pointer"
                  >
                    <option value="ALL">🌐 Tous les expéditeurs ({senderOptions.length})</option>
                    {senderOptions.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Récapitulatif expéditeur */}
            <div className="flex items-center">
              <button
                type="button"
                data-cy="btn-recap-expediteur"
                onClick={() => {
                  const sender = senderFilter !== "ALL" ? senderFilter : senderOptions[0] || "";
                  ouvrirRecap(sender, closedIdsOf(sender));
                }}
                disabled={senderOptions.length === 0}
                className="px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm disabled:opacity-40"
              >
                📋 Récap expéditeur
              </button>
            </div>

            {/* Tour Selection */}
            <div className="flex items-center gap-3">
              <div className="p-2 bg-blue-50 text-blue-600 rounded-lg border border-blue-200">
                <Truck className="w-4 h-4" />
              </div>
              <div>
                <p className="text-[11px] uppercase font-bold text-slate-500 tracking-wider">
                  Tournée Opérationnelle
                </p>
                <div className="flex items-center gap-2 mt-1">
                  <select
                    data-cy="tour-selector"
                    value={selectedTourId}
                    onChange={(e) =>
                      setSelectedTourId(e.target.value === "ALL" ? "ALL" : Number(e.target.value))
                    }
                    className="bg-white border border-slate-300 text-slate-800 font-medium text-xs rounded-lg px-2.5 py-1 focus:outline-none focus:border-blue-500 cursor-pointer shadow-xs"
                  >
                    <option value="ALL">
                      {selectedCourierId !== "ALL"
                        ? `Toutes les tournées du livreur (${availableTours.length})`
                        : `🌐 Toutes les Tournées (${tours.length} tournées)`}
                    </option>
                    {availableTours.map((t) => (
                      <option key={t.id} value={t.id}>
                        Tournée #{t.id} — {t.courier_name || `Livreur ${t.courier_id}`} (
                        {t.status === "ASSIGNE" ? "Assignée (En quai)" : t.status === "EN_COURS" ? "En Course" : t.status})
                      </option>
                    ))}
                  </select>

                  {currentTour && currentTour.status === "ASSIGNE" && (
                    peut("tournees.demarrer") ? (<button
                      data-cy="btn-start-tour"
                      onClick={() => handleStartTour(currentTour.id)}
                      disabled={isSubmitting}
                      className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-lg transition shadow-xs flex items-center gap-1.5"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      Lancer la Tournée (Départ Quai)
                    </button>) : null
                  )}
                </div>
              </div>
            </div>
          </div>

          {(activeCourier || currentTour) && (
            <div className="flex items-center gap-3 text-xs text-slate-600 bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-200 font-mono">
              <div className="flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-blue-600" />
                <span className="font-semibold text-slate-900 font-sans">
                  {activeCourier ? activeCourier.name : currentTour?.courier_name}
                </span>
              </div>
              <span className="text-slate-300">•</span>
              <div className="flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 text-emerald-600" />
                <span>
                  {activeCourier
                    ? activeCourier.phone_formatted || activeCourier.phone
                    : currentTour?.courier_phone_formatted || currentTour?.courier_phone}
                </span>
              </div>
              <span className="text-slate-300">•</span>
              <span className="px-1.5 py-0.5 rounded bg-slate-200 text-[11px] font-sans text-slate-700 font-bold">
                {activeCourier ? activeCourier.vehicle_type : currentTour?.courier_vehicle}
              </span>
            </div>
          )}
        </div>

        {/* Live Metrics Row */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="bg-white p-3 rounded-lg border border-slate-200 border-l-4 border-l-blue-500 shadow-xs">
            <p className="text-[11px] font-semibold text-slate-500">Total Colis</p>
            <p className="text-base sm:text-lg font-bold text-slate-900 mt-0.5 tabular-nums">{stats.total}</p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {stats.inProgress} en cours de livraison
            </p>
          </div>

          <div className="bg-white p-3 rounded-lg border border-slate-200 border-l-4 border-l-emerald-500 shadow-xs">
            <p className="text-[11px] font-semibold text-slate-500">Taux d'Achèvement</p>
            <p className="text-base sm:text-lg font-bold text-emerald-700 mt-0.5 tabular-nums">{stats.completionRate} %</p>
            <div className="w-full bg-slate-100 h-1.5 rounded-full mt-1.5 overflow-hidden">
              <div
                className="bg-emerald-500 h-full rounded-full transition-all duration-500"
                style={{ width: `${stats.completionRate}%` }}
              />
            </div>
          </div>

          <div className="bg-white p-3 rounded-lg border border-slate-200 border-l-4 border-l-amber-500 shadow-xs">
            <p className="text-[11px] font-semibold text-slate-500">Montant Encaissé</p>
            <p className="text-base sm:text-lg font-bold text-amber-700 mt-0.5 font-mono tabular-nums">
              {stats.collectedCash.toLocaleString()} Ar
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              sur {stats.theoreticalCash.toLocaleString()} Ar attendus
            </p>
          </div>

          <div className="bg-white p-3 rounded-lg border border-slate-200 border-l-4 border-l-purple-500 shadow-xs">
            <p className="text-[11px] font-semibold text-slate-500">Répartition Statuts</p>
            <div className="flex items-center gap-2 mt-1.5 text-xs font-semibold">
              <span className="text-teal-700" title="Colis Livrés">📦 {stats.delivered}</span>
              <span className="text-emerald-700" title="Colis Encaissés">💰 {stats.cashed}</span>
              <span className="text-amber-700" title="Reportés">⏳ {stats.rescheduled}</span>
              <span className="text-rose-700" title="Refus">✕ {stats.canceled}</span>
              <span className="text-zinc-600" title="Annulés (au quai, non comptés)">🚫 {stats.annulled}</span>
              <span className="text-purple-700" title="Sous-traités">🚚 {stats.outsourced}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Agents Réceptionnistes Quai & Flux Filter Bar */}
      <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {currentUserRole === "RECEPTIONNISTE" && (
            <span className="text-xs font-bold text-blue-800 bg-blue-50 px-2.5 py-1 rounded-lg border border-blue-200 flex items-center gap-1.5 shadow-2xs">
              <User className="w-3.5 h-3.5 text-blue-600" />
              Session : <span className="font-black text-slate-900">{activeUserNom || "Agent"}</span>
            </span>
          )}
          <>
              <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5 shrink-0">
                <User className="w-3.5 h-3.5 text-blue-600" /> Agent Réception Quai :
              </span>
              <div className="flex flex-wrap items-center gap-1.5" data-cy="receptionist-filters">
                <button
                  type="button"
                  data-cy="filter-agent-all"
                  aria-pressed={receptionistFilter === "ALL"}
                  onClick={() => setReceptionistFilter("ALL")}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 border ${
                    receptionistFilter === "ALL"
                      ? "bg-slate-900 text-white border-slate-900 shadow-xs"
                      : "bg-white hover:bg-slate-50 text-slate-700 border-slate-200 shadow-xs"
                  }`}
                >
                  <span>👥 Tous les Agents</span>
                  <span className={`px-1.5 py-0.2 rounded-full text-[10px] tabular-nums font-mono ${
                    receptionistFilter === "ALL" ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                  }`}>
                    {receptionistFilterParcels.length}
                  </span>
                </button>
                {agentsQuai.map((agent) => (
                  <button
                    key={agent.id}
                    type="button"
                    data-cy={`filter-agent-${agent.id}`}
                    aria-pressed={receptionistFilter === agent.id}
                    onClick={() => setReceptionistFilter(agent.id)}
                    title={agent.username ? `${agent.nom_complet} (${agent.username})` : agent.nom_complet}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 border cursor-pointer ${
                      receptionistFilter === agent.id
                        ? "bg-slate-900 text-white border-slate-900 shadow-xs font-semibold"
                        : "bg-white hover:bg-slate-50 text-slate-700 border-slate-200 shadow-xs"
                    }`}
                  >
                    <span>{iconeAgent(agent.role)} {agent.nom_complet}</span>
                    <span className={`px-1.5 py-0.2 rounded-full text-[10px] tabular-nums font-mono ${
                      receptionistFilter === agent.id
                        ? "bg-white/20 text-white"
                        : "bg-slate-100 text-slate-600"
                    }`}>
                      {receptionistFilterParcels.filter((p) => p.receptionniste_id === agent.id).length}
                    </span>
                  </button>
                ))}
              </div>
          </>

          {/* Raccourci « Mes Réceptions » : tous les profils */}
          {activeUserId && (
            <button
              type="button"
              data-cy="filter-my-parcels"
              onClick={() => {
                if (receptionistFilter === activeUserId) {
                  setReceptionistFilter("ALL");
                } else {
                  setReceptionistFilter(activeUserId);
                }
              }}
              className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all flex items-center gap-1.5 ${
                receptionistFilter === activeUserId
                  ? "bg-blue-600 text-white shadow-xs"
                  : "bg-white text-blue-700 hover:bg-blue-50 border border-blue-200"
              }`}
            >
              <span>🎯</span>
              <span>
                {receptionistFilter === activeUserId
                  ? `Filtre actif : ${activeUserNom}`
                  : `Mes Réceptions (${activeUserNom || "Mon Compte"})`}
              </span>
            </button>
          )}
        </div>

        {/* Flux Type Pill Filter */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-bold text-slate-500 uppercase tracking-wider mr-1">
            Flux :
          </span>
          {[
            { id: "ALL", label: "Tous Flux" },
            { id: "COD", label: "COD Urbain", icon: "📦" },
            { id: "SIMPLE", label: "Port Payé", icon: "✉️" },
            { id: "PROVINCE", label: "Province", icon: "🚌" },
            { id: "ENTREPRISE", label: "Entreprise", icon: "🏢" },
          ].map((flx) => {
            const isFlxActive = fluxFilter === flx.id;
            return (
              <button
                key={flx.id}
                type="button"
                data-cy={`flux-tab-${flx.id.toLowerCase()}`}
                onClick={() => setFluxFilter(flx.id)}
                className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all flex items-center gap-1 ${
                  isFlxActive
                    ? "bg-slate-900 text-white shadow-xs font-extrabold"
                    : "bg-white text-slate-700 hover:bg-slate-100 border border-slate-200"
                }`}
              >
                {flx.icon && <span>{flx.icon}</span>}
                <span>{flx.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs flex flex-col md:flex-row items-center justify-between gap-3">
        {/* Status Tabs with Dynamic Parcel Counts (reactive to selected courier) */}
        <div className="flex flex-wrap items-center gap-1.5 w-full md:w-auto">
          {[
            { id: "ALL", label: "Tous les Colis" },
            { id: "IN_PROGRESS", label: "En Distribution" },
            { id: "LIVRE", label: "Livrés" },
            { id: "ENCAISSE", label: "Encaissés" },
            { id: "REPORTE", label: "Reportés" },
            { id: "ANNULE_RETOUR", label: "Refus" },
            { id: "ANNULE", label: "Annulés (au quai)" },
            { id: "SOUS_TRAITE", label: "Sous-traités Gare" },
            { id: "EN_ATTENTE", label: "⏸ En attente" },
          ].map((tab) => {
            const count = tabCounts[tab.id as keyof typeof tabCounts] ?? 0;
            const isActive = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                data-cy={`tab-${tab.id.toLowerCase()}`}
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition inline-flex items-center gap-1.5 ${
                  isActive
                    ? "bg-blue-600 text-white shadow-xs"
                    : "bg-white hover:bg-slate-50 text-slate-700 border border-slate-200"
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                    isActive
                      ? "bg-white/20 text-white"
                      : "bg-slate-100 text-slate-600 border border-slate-200"
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Search Input */}
        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            data-cy="search-parcels"
            type="text"
            placeholder="N° BDR, Destinataire, Tél..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500 bg-slate-50 focus:bg-white transition"
          />
        </div>
      </div>

      {/* Parcels List with Structured Cards & Rapid Pointage Controls */}
      <div className="space-y-3">
        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <Package className="w-4 h-4 text-blue-600" />
            <h3 className="font-bold text-xs sm:text-sm text-slate-800">
              Colis de la tournée ({filteredParcels.length} affichés)
            </h3>
            {selectedTourId !== "ALL" && currentTour && (
              <span className="text-[11px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                Livreur : {currentTour.courier_name}
              </span>
            )}
            <div className="inline-flex rounded-lg border border-slate-300 overflow-hidden ml-1" role="group" aria-label="Présentation de la liste">
              {([
                { id: "CARTES", label: "Cartes", Icone: LayoutGrid },
                { id: "TABLEAU", label: "Tableau", Icone: Rows3 },
              ] as const).map(({ id, label, Icone }) => (
                <button
                  key={id}
                  type="button"
                  data-cy={`vue-${id.toLowerCase()}`}
                  aria-pressed={vueListe === id}
                  onClick={() => choisirVue(id)}
                  className={`px-2.5 py-1 text-xs font-semibold flex items-center gap-1 cursor-pointer transition ${
                    vueListe === id ? "bg-slate-800 text-white" : "bg-white text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <Icone className="w-3.5 h-3.5" />
                  {label}
                </button>
              ))}
            </div>
            {filteredParcels.length > 0 && (
              <button
                type="button"
                onClick={handleSelectAllFiltered}
                data-cy="btn-select-all-filtered-tracking"
                className="ml-2 text-xs font-semibold px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 transition cursor-pointer"
              >
                {filteredParcels.length > 0 && filteredParcels.every((p) => selectedTrackingParcelIds.includes(p.id))
                  ? "Désélectionner tout"
                  : `Tout sélectionner (${filteredParcels.length})`}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {selectedTrackingParcelIds.length > 0 && (
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-700 bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200">
                  {selectedTrackingParcelIds.length} sélectionné(s)
                </span>
                {peut("colis.statut") && bulkEncaissable.length > 0 && (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => setBulkEncaissementOuvert(true)}
                    data-cy="btn-bulk-encaisser"
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs rounded-lg transition shadow-xs flex items-center gap-1.5 cursor-pointer"
                    title="Encaisser en une fois tous les colis sélectionnés"
                  >
                    <Coins className="w-3.5 h-3.5" />
                    <span>Encaisser ({bulkEncaissable.length})</span>
                  </button>
                )}
                {bulkDeliverable.length > 0 && (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => runBulkPointage()}
                    data-cy="btn-bulk-deliver"
                    className="px-3 py-1.5 bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white font-bold text-xs rounded-lg transition shadow-xs flex items-center gap-1.5 cursor-pointer"
                    title="Marquer tous les colis sélectionnés comme livrés"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Livré ({bulkDeliverable.length})</span>
                  </button>
                )}
                {parcels.some(
                  (p) =>
                    selectedTrackingParcelIds.includes(p.id) &&
                    (p.status === "REPORTE" || p.status === "ANNULE_RETOUR")
                ) && (
                  <button
                    type="button"
                    onClick={handleBulkReturnToHub}
                    data-cy="btn-bulk-return-hub"
                    className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-lg transition shadow-xs flex items-center gap-1.5 cursor-pointer"
                    title="Confirmer la remise physique au bureau pour tous les colis sélectionnés reportés ou refusés"
                  >
                    <Building2 className="w-3.5 h-3.5 text-amber-200" />
                    <span>Remis au bureau ({
                      parcels.filter(
                        (p) =>
                          selectedTrackingParcelIds.includes(p.id) &&
                          (p.status === "REPORTE" || p.status === "ANNULE_RETOUR")
                      ).length
                    })</span>
                  </button>
                )}
                {isPrivileged && (
                <button
                  type="button"
                  onClick={() => setDeleteConfirmModal({ isOpen: true, isBulk: true })}
                  data-cy="btn-bulk-delete-tracking"
                  className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-lg transition shadow-xs flex items-center gap-1.5 cursor-pointer"
                  title="Supprimer définitivement les colis sélectionnés (Superviseur / Super Admin)"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Supprimer ({selectedTrackingParcelIds.length})</span>
                </button>
                )}
              </div>
            )}
            <p className="text-[11px] text-slate-500 hidden sm:block">
              Actions rapides disponibles pour les colis au statut <span className="font-semibold text-blue-700">Assigné</span> ou <span className="font-semibold text-sky-700">En Cours</span>
            </p>
          </div>
        </div>

        {filteredParcels.length === 0 ? (
          <div className="p-12 text-center text-slate-400 bg-white rounded-xl border border-slate-200 shadow-xs">
            <Package className="w-10 h-10 mx-auto mb-2 opacity-30 text-slate-300" />
            <p className="font-bold text-sm text-slate-600">Aucun colis ne correspond à ce filtre.</p>
          </div>
        ) : (
          <div className="space-y-3">
            <style>{`.pc-card{--bg-page:#f3f5f9;--bg-card:#ffffff;--bg-subtle:#f8fafc;--border:#e5e7eb;--text-main:#111827;--text-muted:#6b7280;--warning-bg:#fef3c7;--warning-text:#92400e;background:var(--bg-card);border:2px solid #111827;border-radius:10px;box-shadow:0 2px 8px rgba(15,23,42,.10);overflow:hidden;font-size:13px;line-height:1.35;color:var(--text-main)}
.pc-card{background:var(--tint,#ffffff);border-left:10px solid var(--accent,#111827)}
.pc-card .pc-header,.pc-card .pc-footer{background:var(--tint-fort,#fcfcfd)}
.pc-card[data-status="EN_DEPOT"]{--tint:#fffbeb;--tint-fort:#fef3c7;--accent:#f59e0b}
.pc-card[data-status="ASSIGNE"]{--tint:#eef2ff;--tint-fort:#e0e7ff;--accent:#6366f1}
.pc-card[data-status="EN_COURS"]{--tint:#f0f9ff;--tint-fort:#e0f2fe;--accent:#0ea5e9}
.pc-card[data-status="SOUS_TRAITE"]{--tint:#faf5ff;--tint-fort:#f3e8ff;--accent:#a855f7}
.pc-card[data-status="LIVRE"]{--tint:#ecfeff;--tint-fort:#cffafe;--accent:#06b6d4}
.pc-card[data-status="ENCAISSE"]{--tint:#f0fdfa;--tint-fort:#ccfbf1;--accent:#14b8a6}
.pc-card[data-status="LIVRE_ENCAISSE"]{--tint:#ecfdf5;--tint-fort:#d1fae5;--accent:#10b981}
.pc-card[data-status="CLOTURE_CAISSE"]{--tint:#d1fae5;--tint-fort:#a7f3d0;--accent:#047857}
.pc-card[data-status="REPORTE"]{--tint:#fff7ed;--tint-fort:#ffedd5;--accent:#f97316}
.pc-card[data-status="ANNULE_RETOUR"]{--tint:#fff1f2;--tint-fort:#ffe4e6;--accent:#f43f5e}
.pc-card[data-status="ANNULE"],.pc-card[data-status="RETOUR_EXPEDITEUR"]{--tint:#f4f4f5;--tint-fort:#e4e4e7;--accent:#71717a}
.pc-card[data-status="RETOUR_BOUTIQUE"]{--tint:#f1f5f9;--tint-fort:#e2e8f0;--accent:#64748b}
.pc-small,.pc-small *{font-size:10px!important;line-height:1.25!important}
.pc-header{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:8px 14px;border-bottom:1px solid var(--border);background:#fcfcfd}
.pc-header-left,.pc-header-right{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.pc-ref{font-weight:700;font-size:13px;color:var(--text-main);background:#eef2ff;border:1px solid #c7d2fe;padding:2px 8px;border-radius:6px}
.pc-badge{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600;border:1px solid transparent;white-space:nowrap}
.pc-badge-depot{background:#fef3c7;color:#92400e;border-color:#fde68a}
.pc-badge-province{background:#f3e8ff;color:#6b21a8;border-color:#e9d5ff}
.pc-badge-axe{background:#f1f5f9;color:#334155;border-color:#cbd5e1}
.pc-badge-paid{background:#dcfce7;color:#166534;border-color:#bbf7d0}
.pc-badge-info{background:#eff6ff;color:#1d4ed8;border-color:#bfdbfe}
.pc-amount{font-weight:700}
.pc-btn{display:inline-flex;align-items:center;gap:5px;padding:4px 9px;border-radius:6px;font-size:11.5px;font-weight:600;border:1px solid var(--border);background:#fff;color:#374151;cursor:pointer;transition:background .15s,border-color .15s}
.pc-btn:hover{background:#f9fafb;border-color:#cbd5e1}
.pc-btn:disabled{opacity:.45;cursor:not-allowed}
.pc-btn-sm{padding:3px 7px;font-size:11px}
.pc-btn-success{background:#ecfdf5;color:#047857;border-color:#a7f3d0}
.pc-btn-warning{background:#fffbeb;color:#b45309;border-color:#fde68a}
.pc-btn-danger-outline{background:#fef2f2;color:#b91c1c;border-color:#fecaca}
.pc-btn-purple{background:#faf5ff;color:#7e22ce;border-color:#e9d5ff}
.pc-btn-blue{background:#eff6ff;color:#1d4ed8;border-color:#bfdbfe}
.pc-btn-memo{background:#dc2626;color:#fff;border-color:#dc2626;font-weight:700}
.pc-btn-memo:hover{background:#b91c1c}
.pc-body{display:grid;grid-template-columns:1.1fr 1.35fr 1.2fr .9fr;gap:10px;padding:10px 14px;align-items:stretch}
.pc-col{background:var(--bg-subtle);border:1px solid #edf0f4;border-radius:8px;padding:8px 10px;display:flex;flex-direction:column;justify-content:center;gap:4px;min-width:0}
.pc-col-label{font-size:10px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--text-muted)}
.pc-entity{font-size:13.5px;font-weight:700;color:var(--text-main)}
.pc-meta{font-size:12px;color:#374151;display:flex;align-items:center;flex-wrap:wrap;gap:5px}
.pc-recipient-top{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
.pc-recipient-actions{display:inline-flex;align-items:center;gap:5px}
.pc-phones{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:2px}
.pc-phone{display:inline-flex;align-items:center;gap:5px;background:#fff;border:1px solid #d1d5db;border-radius:6px;padding:2px 7px;font-size:12px;font-weight:600;color:#111827}
.pc-note{background:#fffbeb;border:1px solid #fde68a;color:#78350f;border-radius:6px;padding:5px 8px;font-size:11.5px;font-weight:500}
.pc-memo{font-size:11px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pc-footer{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:7px 14px;border-top:1px solid var(--border);background:#fcfcfd}
.pc-group{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
@media (max-width:1024px){.pc-body{grid-template-columns:repeat(2,1fr)}}
@media (max-width:640px){.pc-body{grid-template-columns:1fr}}`}</style>
            {vueListe === "TABLEAU" && (
              <TrackingParcelTable
                parcels={filteredParcels}
                selectedIds={selectedTrackingParcelIds}
                onToggle={toggleSelectParcel}
                onToggleAll={handleSelectAllFiltered}
                peutPointer={peut("colis.statut")}
                disabled={isSubmitting}
                onMarkDelivered={(p) => openModal("MARK_DELIVERED", p)}
                onEncaisser={(p) => openModal("DELIVER", p)}
                peutAnnuler={peut("colis.annuler")}
                onAnnuler={(p) => openModal("ANNULER", p)}
                onHistory={(p) => setHistoryModalParcel(p)}
              />
            )}
            {(vueListe === "TABLEAU" ? [] : filteredParcels).map((parcel, index) => {
              const isActionable = ["EN_DEPOT", "ASSIGNE", "EN_COURS", "REPORTE"].includes(parcel.status);
              // Boutons alignés sur la FSM backend (parcel_fsm.py) :
              //  - EN_DEPOT : seulement réassigner ou envoyer en gare
              //  - REPORTE  : changer la date, remettre au bureau ou réassigner (pas de livraison directe)
              const peutPointer = peut("colis.statut");
              const canDeliver = peutPointer && (parcel.status === "ASSIGNE" || parcel.status === "EN_COURS");
              const canReschedule = peutPointer && (canDeliver || parcel.status === "REPORTE");
              const canOutsource = peutPointer && (canDeliver || parcel.status === "EN_DEPOT");
              const isCompleted = ["LIVRE_ENCAISSE", "CLOTURE_CAISSE", "SOUS_TRAITE", "ANNULE_RETOUR", "ANNULE"].includes(parcel.status);
              // Annulation possible tant que le colis n'est ni livré, ni encaissé, ni refusé (FSM backend)
              const canAnnuler = peut("colis.annuler") && ["EN_DEPOT", "ASSIGNE", "EN_COURS", "REPORTE", "SOUS_TRAITE"].includes(parcel.status);

              return (
                <div
                  key={parcel.id}
                  data-cy={`parcel-row-${parcel.id}`}
                  data-status={parcel.status}
                  className="pc-card"
                >
                  {/* Top Tier: Identifiers, Status Badges and Montant COD */}
                  <div className="pc-header">
                    <div className="pc-header-left">
                      

                      {(
                        <input
                          type="checkbox"
                          data-cy={`select-tracking-parcel-${parcel.id}`}
                          checked={selectedTrackingParcelIds.includes(parcel.id)}
                          onChange={() => toggleSelectParcel(parcel.id)}
                          className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500 cursor-pointer mr-0.5"
                          title="Sélectionner pour action groupée"
                        />
                      )}
                      <span className="pc-ref">
                        BDR-{parcel.tracking_number}
                      </span>
                      {renderStatusBadge(parcel.status)}
                      <span className="px-2 py-0.5 text-[11px] font-semibold rounded bg-slate-100 text-slate-700 border border-slate-200">
                        {parcel.axis_label?.split("(")[0]?.trim() || parcel.axis}
                      </span>
                      <span
                        className={`px-2 py-0.5 text-[11px] font-semibold rounded border ${
                          parcel.flux_type === "PROVINCE"
                            ? "bg-purple-50 text-purple-700 border-purple-200"
                            : "bg-indigo-50 text-indigo-700 border-indigo-200"
                        }`}
                      >
                        {parcel.flux_type}
                      </span>
                      {(parcel.flux_type === "PROVINCE" ||
                        parcel.status === "SOUS_TRAITE" ||
                        parcel.encaissement_lieu === "DIRECT_VENDEUR") && (
                        <span
                          data-cy={`encaissement-lieu-badge-${parcel.id}`}
                          className={`px-2 py-0.5 text-[11px] font-bold rounded border inline-flex items-center gap-1 ${
                            parcel.encaissement_lieu === "SIEGE"
                              ? "bg-blue-50 text-blue-700 border-blue-200"
                              : parcel.encaissement_lieu === "DIRECT_VENDEUR"
                                ? "bg-indigo-50 text-indigo-700 border-indigo-200"
                                : "bg-emerald-50 text-emerald-700 border-emerald-200"
                          }`}
                        >
                          {parcel.encaissement_lieu === "SIEGE"
                            ? "🏢 COD Quai"
                            : parcel.encaissement_lieu === "DIRECT_VENDEUR"
                              ? `🏪 COD Expéditeur (${parcel.repartition_vendeur || "COD_SEUL"})`
                              : parcel.flux_type === "PROVINCE" ? "📋 Frais à récupérer expéditeur" : "🛵 COD Livreur"}
                        </span>
                      )}
                      <ChauffeurBadge parcel={parcel} />
                      {parcel.courier_id && (
                        <span
                          data-cy={`courier-badge-${parcel.id}`}
                          className="px-2 py-0.5 text-[11px] font-bold rounded bg-emerald-50 text-emerald-800 border border-emerald-200 inline-flex items-center gap-1"
                        >
                          <Truck className="w-3 h-3 text-emerald-600" />
                          {couriers.find((c) => c.id === parcel.courier_id)?.name || `Livreur #${parcel.courier_id}`}
                        </span>
                      )}
                      {parcel.receptionniste_nom && (
                        <span
                          data-cy={`receptionist-badge-${parcel.id}`}
                          className="px-2 py-0.5 text-[11px] font-bold rounded bg-blue-50 text-blue-800 border border-blue-200 inline-flex items-center gap-1"
                          title="Agent de réception quai ayant enregistré ce colis à l'Inbound"
                        >
                          <User className="w-3 h-3 text-blue-600" />
                          Agent Réception : {parcel.receptionniste_nom}
                        </span>
                      )}
                      {parcel.dernier_agent_nom && (
                        <span
                          data-cy={`last-agent-badge-${parcel.id}`}
                          className="px-2 py-0.5 text-[11px] font-bold rounded bg-indigo-50 text-indigo-800 border border-indigo-200 inline-flex items-center gap-1"
                          title={`Dernière action : ${parcel.derniere_action || 'Mise à jour'} (${parcel.derniere_action_at || ''})`}
                        >
                          <Clock className="w-3 h-3 text-indigo-600" />
                          Dernier intervenant : <strong className="font-semibold">{parcel.dernier_agent_nom}</strong>
                        </span>
                      )}
                    </div>
                    <div className="pc-header-right">
{peut("colis.edition_admin") && parcel.status !== "CLOTURE_CAISSE" && (
                        <>
                          <button
                            type="button"
                            data-cy={`btn-admin-edit-${parcel.id}`}
                            onClick={() => openAdminEdit(parcel)}
                            className="pc-btn pc-btn-sm pc-btn-warning"
                          >
                            ✏️ Édition admin
                          </button>
                          {adminEdit?.parcel.id === parcel.id && renderAdminEditModal()}
                        </>
                      )}
                      {(parcel.status === "EN_DEPOT" || parcel.status === "ASSIGNE" || parcel.status === "EN_COURS" || parcel.status === "REPORTE") && (
                        peut("colis.modifier_axe") ? (<button
                          data-cy={`btn-edit-parcel-${parcel.id}`}
                          onClick={() => handleOpenEditModal(parcel)}
                          className="pc-btn pc-btn-sm pc-btn-blue"
                          title={
                            parcel.status === "EN_COURS"
                              ? "Modifier le lieu et ajuster les frais de livraison (En cours)"
                              : "Modifier le lieu de livraison (En dépôt - frais verrouillés)"
                          }
                        >
                          <MapPin className="w-3.5 h-3.5 text-indigo-600" />
                          <span>{parcel.status === "EN_COURS" ? "Lieu / Tarif" : "Modifier Lieu"}</span>
                        </button>) : null
                      )}

                      <button
                        data-cy={`btn-history-${parcel.id}`}
                        onClick={() => setHistoryModalParcel(parcel)}
                        className="pc-btn pc-btn-sm"
                        title="Consulter l'historique de traçabilité (qui a fait quoi sur ce colis)"
                      >
                        <History className="w-3.5 h-3.5 text-slate-600" />
                        Historique
                      </button>
                    </div>
                    

                    {/* Financial Block (COD) */}
                    <div className="pc-amount">
                      {parcel.status === "ANNULE" ? (
                        // Colis annulé : remis au quai, rien à percevoir ; montants rappelés pour le rapprochement
                        <div data-cy={`annulled-amount-${parcel.id}`} className="flex flex-col items-end">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-100 text-zinc-700 border border-zinc-300 text-xs font-bold">
                            <Ban className="w-3.5 h-3.5 text-zinc-500" />
                            Annulé : colis au quai, rien à percevoir
                          </span>
                          <span className="text-[10px] text-zinc-500 font-semibold mt-0.5">
                            Pour information (non compté) : {montantsPourInfo(parcel)}
                          </span>
                        </div>
                      ) : parcel.status === "ANNULE_RETOUR" || parcel.status === "RETOUR_BOUTIQUE" ? (
                        // Colis refusé : rien n'a été perçu ; seuls des frais éventuels restent dus par l'expéditeur
                        <div data-cy={`refused-amount-${parcel.id}`} className="flex flex-col items-end">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-800 border border-rose-200 text-xs font-bold">
                            <XCircle className="w-3.5 h-3.5 text-rose-600" />
                            Refusé : marchandise non perçue
                          </span>
                          <span className="text-[10px] text-slate-500 font-semibold mt-0.5">
                            Pour information : {montantsPourInfo(parcel)}
                          </span>
                          {calculateVendorPayoutBreakdown(parcel).feeToRecover > 0 && (
                            <span className="text-[10px] text-rose-700 font-semibold mt-0.5">
                              Frais à réclamer à l&apos;expéditeur : {calculateVendorPayoutBreakdown(parcel).feeToRecover.toLocaleString("fr-FR")} Ar
                            </span>
                          )}
                        </div>
                      ) : parcel.flux_type === "PROVINCE" ? (
                        // Province : aucun COD ; les frais sont réglés par l'expéditeur (retenus sur son reversement)
                        <div data-cy={`province-amount-${parcel.id}`} className="flex flex-col items-end">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200 text-xs font-bold">
                            <Truck className="w-3.5 h-3.5 text-indigo-600" />
                            Province : 0 Ar à percevoir
                          </span>
                          <span className="text-[10px] text-indigo-700 font-semibold mt-0.5">
                            Frais {parcel.frais_prepayes_vendeur && !parcel.frais_chez_vendeur ? "prépayés par" : "à récupérer chez"} l&apos;expéditeur : {(parcel.delivery_fee || 0).toLocaleString("fr-FR")} Ar
                          </span>
                        </div>
                      ) : parcel.total_to_collect === 0 ? (
                        <span
                          data-cy={`prepaid-zero-badge-${parcel.id}`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-bold"
                          title="Paiement déjà effectué (0 Ar à percevoir par le livreur)"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          0 Ar (Déjà Réglé)
                        </span>
                      ) : (
                        <div className="flex flex-col items-end">
                          <div className="flex items-baseline gap-1.5">
                            <span className="text-[10px] font-bold uppercase text-slate-400">
                              {["ENCAISSE", "LIVRE_ENCAISSE", "CLOTURE_CAISSE"].includes(parcel.status) ? "Montant encaissé :" : "Montant à recouvrer :"}
                            </span>
                            <span className="text-sm sm:text-base font-black text-slate-900 font-mono tabular-nums">
                              {parcel.total_to_collect?.toLocaleString()} Ar
                            </span>
                          </div>
                          <span className="text-[10px] text-slate-500 font-medium">
                            Marchandise : {parcel.merchandise_amount?.toLocaleString()} Ar • Port : {parcel.delivery_fee?.toLocaleString()} Ar
                            {parcel.frais_prepayes_vendeur && (parcel.frais_chez_vendeur ? " (gardés par la boutique)" : " (prépayés à TMS)")}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Bande de progression du statut : En dépôt ▶ Assigné ▶ En cours ▶ Livré ▶ Encaissé */}
                  <ParcelStatusStepper
                    status={parcel.status}
                    fluxType={parcel.flux_type}
                    aTournee={Boolean(parcel.tour_id || parcel.courier_id)}
                    className="border-b border-slate-100 bg-slate-50/60"
                  />

                  {/* Middle Tier: Customer Info, Phone, Address & Merchandise */}
                  <div className="pc-body">
                    {/* Customer & Phone (4 cols) */}
                    <div className="pc-col">
                      <div className="pc-meta">
                        <Building2 className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                        <span>Expéditeur : <strong className="text-purple-900">{parcel.sender_name || "N/A"}</strong></span>
                      </div>
                      </div>
                      <div className="pc-col pc-small">
                      <div className="pc-recipient-top">
                        <div className="flex items-center gap-2 min-w-0 flex-wrap">
                          <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="pc-entity">{parcel.recipient_name}</span>
                          <a href={`tel:${parcel.recipient_phone}`} className="font-mono text-xs text-slate-600 hover:underline whitespace-nowrap">
                            📞 {parcel.recipient_phone}
                          </a>
                        </div>
                        <div className="pc-recipient-actions">
                          {parcel.en_attente && (
                            <span
                              data-cy={`badge-attente-${parcel.id}`}
                              className="px-2 py-0.5 text-[10px] font-bold rounded border bg-orange-100 text-orange-800 border-orange-300 whitespace-nowrap"
                            >
                              ⏸ En attente
                            </span>
                          )}
                          {!["LIVRE", "LIVRE_ENCAISSE", "ENCAISSE", "CLOTURE_CAISSE", "ANNULE_RETOUR", "ANNULE", "RETOUR_BOUTIQUE"].includes(parcel.status) && (
                            peut("colis.modifier_contact") ? (<button
                              type="button"
                              data-cy={`btn-phone-colis-${parcel.id}`}
                              title="Vérifier ou corriger le numéro du destinataire"
                              onClick={() => {
                                setTargetParcel(parcel);
                                setTestPhoneInput(parcel.recipient_phone || "");
                                setPhoneUpdateSuccess(null);
                                setPhoneUpdateError(null);
                                setActiveModal("PHONE");
                              }}
                              className="pc-btn pc-btn-blue"
                            >
                              📞 Tél.
                            </button>) : null
                          )}
                          {STATUTS_RECAP.includes(parcel.status) && (
                            <button
                              type="button"
                              data-cy={`btn-recap-colis-${parcel.id}`}
                              title="Récapitulatif pour l'expéditeur"
                              onClick={() => ouvrirRecap(parcel.sender_name || "", [parcel.id])}
                              className="pc-btn pc-btn-blue"
                            >
                              📋 Récap
                            </button>
                          )}
                          {(parcel.en_attente || !["LIVRE", "LIVRE_ENCAISSE", "ENCAISSE", "CLOTURE_CAISSE", "ANNULE_RETOUR", "ANNULE", "RETOUR_BOUTIQUE"].includes(parcel.status)) && (
                            peut("colis.note_pointage") ? (<button
                              type="button"
                              data-cy={`btn-pointage-note-${parcel.id}`}
                              title="Mémo pointage / mise en attente"
                              onClick={() => {
                                setPointageForm({ note: parcel.note_pointage || "", attente: !!parcel.en_attente });
                                setPointageModal({ parcel });
                              }}
                              className="pc-btn pc-btn-memo"
                            >
                              <StickyNote className="w-4 h-4" />
                              Mémo / Attente
                              {parcel.note_pointage && (
                                <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-white ring-2 ring-red-600" />
                              )}
                            </button>) : null
                          )}
                        </div>
                      </div>
                      {(() => {
                        const phoneInfo = detectMalagasyPhone(parcel.recipient_phone);
                        const op = phoneInfo.operator || parcel.operator;
                        const opColors: Record<string, string> = {
                          TELMA: "bg-emerald-50 text-emerald-700 border-emerald-300",
                          ORANGE: "bg-orange-50 text-orange-700 border-orange-300",
                          AIRTEL: "bg-rose-50 text-rose-700 border-rose-300",
                        };
                        const badgeStyle = opColors[op] || "bg-slate-100 text-slate-600 border-slate-200";

                        return (
                          <div className="pc-phone">
                            <Phone className="w-3 h-3 text-slate-400" />
                            <span className="font-semibold text-xs">{phoneInfo.formatted || parcel.recipient_phone}</span>
                            <span className={`px-1.5 py-0.2 rounded text-[10px] font-black border uppercase tracking-wider ${badgeStyle}`}>
                              {op || "INCONNU"}
                            </span>
                            {phoneInfo.isValid ? (
                              <span
                                title="Format Malgache Certifié 10 chiffres (CDC 7.1)"
                                className="inline-flex items-center text-emerald-600"
                              >
                                <ShieldCheck className="w-3.5 h-3.5" />
                              </span>
                            ) : (
                              <span
                                title={`Format Invalide : ${phoneInfo.errorMessage}`}
                                className="inline-flex items-center text-rose-500 font-bold text-[10px] bg-rose-50 px-1 rounded border border-rose-200"
                              >
                                <AlertCircle className="w-3 h-3 mr-0.5" /> Non conforme
                              </span>
                            )}
                          </div>
                        );
                      })()}
                    </div>

                    {/* Address & Items (8 cols) */}
                    <div className="pc-col">
                      <div className="flex items-start gap-1.5 text-slate-700">
                        <MapPin className="w-3.5 h-3.5 text-blue-500 mt-0.5 shrink-0" />
                        <span className="font-medium text-slate-800 break-words leading-relaxed">{parcel.delivery_address}</span>
                      </div>
                      {parcel.designation && (
                        <p className="text-[11px] text-slate-500 pl-5">
                          <span className="font-semibold text-slate-600">Marchandise :</span> {parcel.designation}
                        </p>
                      )}
                    </div>

                  <div className="pc-col pc-small">
                  <span className="col-label">Note &amp; consigne</span>

                  {/* Mémo « pour mémoire » du pointage, en petit tableau */}
                  {parcel.note_pointage && (
                    <ColumnChooser storageKey="tracking-1"><table data-cy={`memo-pointage-${parcel.id}`} className="pc-note">
                      <tbody>
                        <tr>
                          <td className="w-24 bg-slate-50 px-2 py-1 font-bold text-slate-600 border-r border-slate-200">📝 Pour mémoire</td>
                          <td className="px-2 py-1 text-slate-800 break-words">{parcel.note_pointage}</td>
                        </tr>
                      </tbody>
                    </table></ColumnChooser>
                  )}
                  {/* Ergonomic Memo / Note Sticky Box if present */}
                  {parcel.observation && (
                    <div className="pc-note">
                      <StickyNote className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div className="flex-1 min-w-0">
                        <span className="font-black uppercase tracking-wider text-[10px] text-amber-900 block mb-0.5">📝 Note / Mémo Interne :</span>
                        <p className="font-semibold text-slate-800 break-words leading-snug">{parcel.observation}</p>
                      </div>
                    </div>
                  )}

                  </div>
                  </div>

                  {/* Operational Event Alerts / Notes if any */}
                  {(parcel.reschedule_date || (parcel.status === "ANNULE_RETOUR" && parcel.incident_reason) || parcel.status === "SOUS_TRAITE" || parcel.payment_method || parcel.observation) && (
                    <div className="flex flex-wrap gap-1.5 pt-1 text-xs">
                      {/* La consigne est déjà affichée dans l'encadré « Note / Mémo interne » ci-dessus :
                          on ne la répète ici que pour l'alerte URGENT (clignotante). */}
                      {parcel.observation && parcel.observation.toUpperCase().includes("URGENT") && (
                        <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-semibold text-[11px] ${
                          parcel.observation.toUpperCase().includes("URGENT")
                            ? "bg-rose-50 text-rose-800 border-rose-300 font-extrabold animate-pulse"
                            : "bg-blue-50 text-blue-800 border-blue-200"
                        }`}>
                          {parcel.observation.toUpperCase().includes("URGENT") ? "⚡" : "⏰"} Consigne / Plage : {parcel.observation}
                        </span>
                      )}
                      {/* reschedule_date porte aussi la date de livraison planifiée à la réception :
                          « Reporté au » seulement pour un colis réellement reporté. */}
                      {parcel.reschedule_date && parcel.status === "REPORTE" && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 font-semibold text-[11px]">
                          🗓️ Reporté au {parcel.reschedule_date}
                          {parcel.incident_reason ? ` • Motif : ${parcel.incident_reason}` : ""}
                        </span>
                      )}
                      {parcel.status === "ANNULE_RETOUR" && parcel.incident_reason && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-800 border border-rose-200 font-semibold text-[11px]">
                          ✕ Motif annulation : {parcel.incident_reason}
                        </span>
                      )}
                      {parcel.status === "SOUS_TRAITE" && (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-purple-50 text-purple-800 border border-purple-200 font-semibold text-[11px] flex-wrap">
                          <span>🚌 Gare / Coopérative : {parcel.partner_name} • Récépissé : {parcel.partner_reference} ({parcel.partner_fee?.toLocaleString()} Ar frais)</span>
                          {parcel.vehicle_plate && <span>• 🚗 {parcel.vehicle_plate}</span>}
                          {parcel.driver_contact && <span>• 📞 {parcel.driver_contact}</span>}
                          <span className={`px-1.5 py-0.2 rounded text-[10px] font-bold border ${
                            parcel.encaissement_lieu === "SIEGE"
                              ? "bg-blue-100 text-blue-900 border-blue-300"
                              : "bg-emerald-100 text-emerald-900 border-emerald-300"
                          }`}>
                            {parcel.encaissement_lieu === "SIEGE"
                              ? "🏢 COD au Quai"
                              : parcel.encaissement_lieu === "DIRECT_VENDEUR"
                                ? `🏪 COD Expéditeur (${parcel.repartition_vendeur || "COD_SEUL"})`
                                : parcel.flux_type === "PROVINCE" ? "📋 Frais à récupérer expéditeur" : "🛵 COD Livreur"}
                          </span>
                        </span>
                      )}
                      {/* « Encaissé » seulement si le colis est réellement encaissé : un règlement anticipé partiel
                          pose aussi payment_method alors qu'il reste de l'argent à percevoir. */}
                      {parcel.payment_method && ["ENCAISSE", "LIVRE_ENCAISSE", "CLOTURE_CAISSE"].includes(parcel.status) && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold text-[11px]">
                          {/* Tout payé au cybermarchand : TMS n'a rien encaissé, la boutique a tout reçu */}
                          {(parcel.total_to_collect || 0) === 0 && getVendorPrepaidAmount(parcel) > 0
                            ? `✓ Réglé directement à la boutique via ${parcel.payment_method}`
                            : `✓ Encaissé via ${parcel.payment_method}`}{" "}
                          {parcel.partner_reference ? `(Réf: ${parcel.partner_reference})` : ""}
                        </span>
                      )}
                      {parcel.payment_method && !["ENCAISSE", "LIVRE_ENCAISSE", "CLOTURE_CAISSE"].includes(parcel.status) && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-50 text-sky-800 border border-sky-200 font-semibold text-[11px]">
                          ⏳ Règlement anticipé via {parcel.payment_method} • reste à percevoir : {(parcel.total_to_collect || 0).toLocaleString("fr-FR")} Ar
                        </span>
                      )}
                    </div>
                  )}

                  {/* Bottom Tier: Rapid Pointage Action Bar */}
                  <div className="pc-footer">
                    <div className="text-[11px] text-slate-500 font-medium">
                      {isActionable && !canDeliver ? (
                        <span className="inline-flex items-center gap-1.5 text-amber-800 font-semibold bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                          <Clock className="w-3 h-3 text-amber-600" />
                          {parcel.status === "REPORTE"
                            ? "Reporté — réassigner pour livrer / encaisser"
                            : "Au dépôt — assigner à un livreur pour pointer"}
                        </span>
                      ) : isActionable ? (
                        <span className="inline-flex items-center gap-1.5 text-blue-700 font-semibold bg-blue-50/80 px-2 py-0.5 rounded border border-blue-100">
                          <span className="w-1.5 h-1.5 rounded-full bg-blue-600 animate-pulse" />
                          Prêt pour pointage terrain
                        </span>
                      ) : parcel.status === "LIVRE" ? (
                        <span className="inline-flex items-center gap-1 text-teal-700 font-semibold bg-teal-50 px-2 py-0.5 rounded border border-teal-200">
                          <CheckCircle2 className="w-3 h-3 text-teal-600" />
                          Colis remis au destinataire (en attente d'encaissement)
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-slate-400 italic">
                          <CheckCircle2 className="w-3 h-3 text-slate-400" />
                          Pointage clôturé
                        </span>
                      )}
                    </div>

                    <div className="pc-group">
                      {isActionable ? (
                        <>
                          {canDeliver && (
                          <button
                            data-cy={`btn-deliver-only-${parcel.id}`}
                          disabled={!!parcel.en_attente}
                            onClick={() => openModal("MARK_DELIVERED", parcel)}
                            className="pc-btn pc-btn-success"
                            title="Valider la remise physique au destinataire (Statut LIVRÉ)"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Livré
                          </button>
                          )}

                          {parcel.total_to_collect > 0 && (
                            <>
                              {canDeliver && (
                              peut("colis.statut") ? (<button
                                data-cy={`btn-deliver-${parcel.id}`}
                          disabled={!!parcel.en_attente}
                                onClick={() => openModal("DELIVER", parcel)}
                                className="pc-btn pc-btn-success"
                                title="Valider l'encaissement et marquer ENCAISSÉ"
                              >
                                <DollarSign className="w-3.5 h-3.5" />
                                Encaisser
                              </button>) : null
                              )}

                              {peut("colis.deja_regle") && (<button
                                data-cy={`btn-prepaid-${parcel.id}`}
                          disabled={!!parcel.en_attente}
                                onClick={() => openModal("PREPAID", parcel)}
                                className="pc-btn pc-btn-blue"
                                title="Le client a déjà payé à distance (Siège / Boutique) : neutraliser le COD à 0 Ar"
                              >
                                <CreditCard className="w-3.5 h-3.5 text-indigo-600" />
                                Déjà Réglé
                              </button>)}
                            </>
                          )}

                          {canReschedule && (
                          peut("colis.statut") ? (<button
                            data-cy={`btn-reschedule-${parcel.id}`}
                          disabled={!!parcel.en_attente}
                            onClick={() => openModal("RESCHEDULE", parcel)}
                            className="pc-btn pc-btn-warning"
                          >
                            <Clock className="w-3.5 h-3.5 text-amber-600" />
                            {parcel.status === "REPORTE" ? "Changer la date" : "Reporter"}
                          </button>) : null
                          )}

                          {/* Un colis reporté ne peut plus être refusé ; un colis au dépôt non plus */}
                          {canDeliver && (
                            <button
                              data-cy={`btn-cancel-${parcel.id}`}
                              disabled={!!parcel.en_attente}
                              onClick={() => openModal("CANCEL", parcel)}
                              className="pc-btn pc-btn-danger-outline"
                            >
                              <XCircle className="w-3.5 h-3.5 text-rose-600" />
                              Refus
                            </button>
                          )}

                          {/* Commande annulée : colis remis au quai, plus compté nulle part */}
                          {canAnnuler && (
                            peut("colis.annuler") ? (<button
                              data-cy={`btn-annuler-${parcel.id}`}
                              disabled={!!parcel.en_attente}
                              onClick={() => openModal("ANNULER", parcel)}
                              className="pc-btn pc-btn-danger-outline"
                              title="Commande annulée : le colis est remis au quai, son COD et ses frais ne sont plus comptés"
                            >
                              <Ban className="w-3.5 h-3.5 text-zinc-600" />
                              Commande annulée
                            </button>) : null
                          )}

                          {parcel.flux_type === "PROVINCE" && canOutsource && (
                            <button
                              data-cy={`btn-outsource-${parcel.id}`}
                          disabled={!!parcel.en_attente}
                              onClick={() => openModal("OUTSOURCE", parcel)}
                              className="pc-btn pc-btn-purple"
                            >
                              <Building2 className="w-3.5 h-3.5 text-purple-600" />
                              Gare
                            </button>
                          )}

                          {peut("colis.reassigner") && (<button
                            data-cy={`btn-reassign-${parcel.id}`}
                            onClick={() => handleOpenReassignModal(parcel)}
                            className="pc-btn pc-btn-blue"
                            title={
                              parcel.status === "EN_COURS"
                                ? peut("colis.reassigner_en_cours")
                                  ? "👑 Réassignation d'urgence (Super Admin)"
                                  : "🔒 Réservé au Super Admin pour les colis en cours"
                                : "Réassigner à un autre coursier"
                            }
                          >
                            <Truck className="w-3.5 h-3.5 text-blue-600" />
                            {parcel.status === "EN_COURS" && peut("colis.reassigner_en_cours") ? "👑 Urgence" : "Réassigner"}
                          </button>)}

                          {parcel.status === "REPORTE" && (
                            peut("colis.retour_depot") ? (<button
                              data-cy={`btn-return-depot-${parcel.id}`}
                              disabled={!!parcel.en_attente}
                              onClick={() => handleOpenReturnDepotModal(parcel)}
                              className="pc-btn pc-btn-warning"
                              title="Le livreur a rapporté le colis reporté : le remettre au bureau (En Dépôt) sans le réassigner"
                            >
                              <Building2 className="w-3.5 h-3.5" />
                              Remis au bureau
                            </button>) : null
                          )}
                        </>
                      ) : parcel.status === "LIVRE" ? (
                        parcel.total_to_collect > 0 ? (
                          parcel.encaissement_lieu === "SIEGE" ? (
                            <span className="text-xs font-bold text-blue-800 bg-blue-50 px-2.5 py-1 rounded-lg border border-blue-200 flex items-center gap-1">
                              <Building2 className="w-3.5 h-3.5 text-blue-600" />
                              Livré & Réglé au Siège ({parcel.total_to_collect?.toLocaleString()} Ar)
                            </span>
                          ) : (
                            peut("colis.statut") ? (<button
                              data-cy={`btn-deliver-${parcel.id}`}
                          disabled={!!parcel.en_attente}
                              onClick={() => openModal("DELIVER", parcel)}
                              className="pc-btn pc-btn-success"
                              title="Valider l'encaissement pour ce colis déjà livré"
                            >
                              <DollarSign className="w-3.5 h-3.5" />
                              Encaisser ({parcel.total_to_collect?.toLocaleString()} Ar)
                            </button>) : null
                          )
                        ) : (
                          <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200 flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            Livré & Réglé (0 Ar)
                          </span>
                        )
                      ) : parcel.status === "SOUS_TRAITE" && parcel.total_to_collect > 0 ? (
                        parcel.encaissement_lieu === "SIEGE" ? (
                          <span className="text-xs font-bold text-blue-800 bg-blue-50 px-2.5 py-1 rounded-lg border border-blue-200 flex items-center gap-1">
                            <Building2 className="w-3.5 h-3.5 text-blue-600" />
                            Sous-traité & Réglé au Siège ({parcel.total_to_collect?.toLocaleString()} Ar)
                          </span>
                        ) : (
                          peut("colis.statut") ? (<button
                            data-cy={`btn-collect-province-cod-${parcel.id}`}
                          disabled={!!parcel.en_attente}
                            onClick={() => openModal("DELIVER", parcel)}
                            className="pc-btn pc-btn-success"
                            title="Encaisser le COD Mobile Money versé par le client après réception des coordonnées chauffeur & n° voiture"
                          >
                            <DollarSign className="w-3.5 h-3.5" />
                            Encaisser COD ({parcel.total_to_collect?.toLocaleString()} Ar)
                          </button>) : null
                        )
                      ) : parcel.status === "ANNULE" ? (
                        <>
                        <span data-cy={`annulled-final-${parcel.id}`} className="text-xs font-semibold text-zinc-600 bg-zinc-100 px-2.5 py-1 rounded-lg border border-zinc-300 flex items-center gap-1">
                          <Ban className="w-3.5 h-3.5 text-zinc-500" />
                          Annulé — colis au quai
                        </span>
                        {peut("colis.retour_expediteur") && (<button
                          data-cy={`btn-retour-expediteur-${parcel.id}`}
                          disabled={isSubmitting}
                          onClick={() => handleRetourExpediteur(parcel)}
                          className="pc-btn pc-btn-warning"
                          title="Clore le colis : remis physiquement à l'expéditeur, rien n'est facturé"
                        >
                          <Archive className="w-3.5 h-3.5" />
                          Retour Expéditeur
                        </button>)}
                        {currentUserRole === "SUPER_ADMIN" && (<button
                          data-cy={`btn-reopen-depot-${parcel.id}`}
                          disabled={isSubmitting}
                          onClick={() => handleReopenToDepot(parcel)}
                          className="pc-btn pc-btn-primary"
                          title="Remettre le colis en dépôt pour le redispatcher (SUPER_ADMIN)"
                        >
                          <Building2 className="w-3.5 h-3.5" />
                          Remettre en dépôt
                        </button>)}
                        </>
                      ) : parcel.status === "RETOUR_EXPEDITEUR" ? (
                        <>
                        {currentUserRole === "SUPER_ADMIN" && (<button
                          data-cy={`btn-reopen-depot-${parcel.id}`}
                          disabled={isSubmitting}
                          onClick={() => handleReopenToDepot(parcel)}
                          className="pc-btn pc-btn-primary"
                          title="Remettre le colis en dépôt pour le redispatcher (SUPER_ADMIN)"
                        >
                          <Building2 className="w-3.5 h-3.5" />
                          Remettre en dépôt
                        </button>)}
                        </>
                      ) : parcel.status === "ANNULE_RETOUR" ? (
                        <>
                        {/* Un colis refusé peut encore être reporté (mais jamais refusé une 2e fois) */}
                        {peut("colis.statut") && (<button
                          data-cy={`btn-reschedule-${parcel.id}`}
                          disabled={!!parcel.en_attente}
                          onClick={() => openModal("RESCHEDULE", parcel)}
                          className="pc-btn pc-btn-warning"
                        >
                          <Clock className="w-3.5 h-3.5 text-amber-600" />
                          Reporter
                        </button>)}
                        {peut("colis.retour_depot") && (<button
                          data-cy={`btn-return-depot-${parcel.id}`}
                          disabled={!!parcel.en_attente}
                          onClick={() => handleOpenReturnDepotModal(parcel)}
                          className="pc-btn pc-btn-warning"
                          title="Le livreur a rapporté le colis refusé : le remettre au bureau (En Dépôt) sans le réassigner"
                        >
                          <Building2 className="w-3.5 h-3.5" />
                          Remis au bureau
                        </button>)}
                        {peut("colis.retour_expediteur") && (<button
                          data-cy={`btn-retour-boutique-${parcel.id}`}
                          disabled={isSubmitting}
                          onClick={() => handleRetourBoutique(parcel)}
                          className="pc-btn pc-btn-danger-outline"
                          title="Clore définitivement vers la boutique : les frais non perçus sont facturés à l'expéditeur"
                        >
                          <Archive className="w-3.5 h-3.5" />
                          Retour Boutique
                        </button>)}
                        </>
                      ) : (
                        <span className="text-xs font-semibold text-slate-400 italic px-2 py-1">
                          Pointage clôturé
                        </span>
                      )}

                      {parcel.status === "SOUS_TRAITE" && canAnnuler && (
                        peut("colis.annuler") ? (<button
                          data-cy={`btn-annuler-${parcel.id}`}
                          disabled={!!parcel.en_attente}
                          onClick={() => openModal("ANNULER", parcel)}
                          className="pc-btn pc-btn-danger-outline"
                          title="Commande annulée : le colis est remis au quai, son COD et ses frais ne sont plus comptés"
                        >
                          <Ban className="w-3.5 h-3.5 text-zinc-600" />
                          Commande annulée
                        </button>) : null
                      )}

                      {peut("colis.edition_admin") && parcel.status !== "CLOTURE_CAISSE" && (
                        <>
                          <button
                            type="button"
                            data-cy={`btn-admin-edit-${parcel.id}`}
                            onClick={() => openAdminEdit(parcel)}
                            className="pc-btn pc-btn-sm pc-btn-warning"
                          >
                            ✏️ Édition admin
                          </button>
                          {adminEdit?.parcel.id === parcel.id && renderAdminEditModal()}
                        </>
                      )}
                      {(parcel.status === "EN_DEPOT" || parcel.status === "ASSIGNE" || parcel.status === "EN_COURS" || parcel.status === "REPORTE") && (
                        peut("colis.modifier_axe") ? (<button
                          data-cy={`btn-edit-parcel-${parcel.id}`}
                          onClick={() => handleOpenEditModal(parcel)}
                          className="pc-btn pc-btn-sm pc-btn-blue"
                          title={
                            parcel.status === "EN_COURS"
                              ? "Modifier le lieu et ajuster les frais de livraison (En cours)"
                              : "Modifier le lieu de livraison (En dépôt - frais verrouillés)"
                          }
                        >
                          <MapPin className="w-3.5 h-3.5 text-indigo-600" />
                          <span>{parcel.status === "EN_COURS" ? "Lieu / Tarif" : "Modifier Lieu"}</span>
                        </button>) : null
                      )}

                      <button
                        data-cy={`btn-history-${parcel.id}`}
                        onClick={() => setHistoryModalParcel(parcel)}
                        className="pc-btn pc-btn-sm"
                        title="Consulter l'historique de traçabilité (qui a fait quoi sur ce colis)"
                      >
                        <History className="w-3.5 h-3.5 text-slate-600" />
                        Historique
                      </button>

                      {isPrivileged && (
                        <button
                          data-cy={`btn-delete-parcel-${parcel.id}`}
                          onClick={() => setDeleteConfirmModal({ isOpen: true, parcel, isBulk: false })}
                          className="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 hover:border-rose-300 font-bold text-xs rounded-lg transition flex items-center gap-1 shadow-2xs cursor-pointer ml-1"
                          title="Supprimer définitivement ce colis (Superviseur / Super Admin)"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                          Supprimer
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ================= MODAL 0: CONFIRMATION LIVRAISON PHYSIQUE ================= */}
      {activeModal === "MARK_DELIVERED" && targetParcel && (
        <div
          data-cy="modal-mark-delivered"
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl border border-slate-200 space-y-5 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3">
              <div className="p-3 bg-teal-100 text-teal-700 rounded-xl">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-black text-lg text-slate-800">Confirmation de Livraison Physique</h3>
                <p className="text-xs text-slate-500">
                  Colis BDR-{targetParcel.tracking_number} • {targetParcel.recipient_name}
                </p>
              </div>
            </div>

            <div className="bg-teal-50/60 p-4 rounded-xl border border-teal-100 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500 font-medium">Destinataire :</span>
                <span className="font-bold text-slate-800">{targetParcel.recipient_name}</span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500 font-medium">Contact :</span>
                <span className="font-bold text-slate-800">{targetParcel.recipient_phone}</span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500 font-medium">Adresse :</span>
                <span className="font-bold text-slate-800 text-right">{targetParcel.delivery_address}</span>
              </div>
              <div className="pt-2 border-t border-teal-200/60 flex items-center justify-between">
                <span className="text-xs font-semibold text-teal-900">Montant à encaisser :</span>
                {targetParcel.total_to_collect === 0 ? (
                  <span className="text-sm font-black text-emerald-700 flex items-center gap-1">
                    <CheckCircle2 className="w-4 h-4" />
                    {targetParcel.flux_type === "PROVINCE" ? "0 Ar (Province : frais chez l'expéditeur)" : "0 Ar (Déjà Réglé)"}
                  </span>
                ) : (
                  <span className="text-sm font-black text-teal-700">
                    {targetParcel.total_to_collect?.toLocaleString()} Ar
                  </span>
                )}
              </div>
            </div>

            <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-600 space-y-1">
              <p className="font-bold text-slate-700 flex items-center gap-1.5">
                {targetParcel.total_to_collect === 0 ? "ℹ️ Colis payé d'avance (0 Ar à percevoir) :" : "ℹ️ Remise sans encaissement immédiat :"}
              </p>
              <p>
                {targetParcel.total_to_collect === 0
                  ? "Ce colis a déjà été réglé par le client (en ligne ou au siège). Aucune somme n'est à réclamer au destinataire."
                  : "Cette action enregistre que le colis a été physiquement remis au client. Le statut passera à LIVRÉ. L'encaissement financier pourra être validé séparément."}
              </p>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={closeModal}
                className="px-4 py-2 font-bold text-xs text-slate-600 hover:bg-slate-100 rounded-xl transition"
              >
                Annuler
              </button>
              <button
                data-cy="btn-confirm-mark-delivered"
                type="button"
                onClick={submitPointage}
                disabled={isSubmitting}
                className="px-5 py-2.5 bg-teal-600 hover:bg-teal-700 text-white font-black text-xs rounded-xl shadow-lg transition flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                Confirmer la Remise (LIVRÉ)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL MÉMO POINTAGE / MISE EN ATTENTE ================= */}
      {pointageModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4" data-cy="modal-pointage-note">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-5 space-y-4">
            <div>
              <h3 className="font-black text-slate-900">Mémo pointage</h3>
              <p className="text-xs text-slate-500">
                Colis BDR-{pointageModal.parcel.tracking_number} • {pointageModal.parcel.recipient_name}
              </p>
            </div>
            <label className="block text-xs font-bold text-slate-700">
              Pour mémoire
              <textarea
                data-cy="input-pointage-note"
                rows={3}
                value={pointageForm.note}
                onChange={(e) => setPointageForm((prev) => ({ ...prev, note: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="flex items-center gap-2 text-sm font-bold text-slate-700">
              <input
                type="checkbox"
                data-cy="check-pointage-attente"
                checked={pointageForm.attente}
                onChange={(e) => setPointageForm((prev) => ({ ...prev, attente: e.target.checked }))}
              />
              Mis en attente
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPointageModal(null)}
                className="px-3 py-2 text-sm rounded-lg border border-slate-300"
              >
                Annuler
              </button>
              <button
                type="button"
                data-cy="btn-pointage-save"
                disabled={pointageSaving}
                onClick={async () => {
                  const p = pointageModal.parcel;
                  setPointageSaving(true);
                  try {
                    await updateParcelPointageNote(p.id, {
                      note_pointage: pointageForm.note,
                      en_attente: pointageForm.attente,
                    });
                    setFeedbackMessage({ type: "success", text: `Colis BDR-${p.tracking_number} : mémo et attente enregistrés.` });
                    setPointageModal(null);
                    await loadData();
                  } catch (e: any) {
                    setFeedbackMessage({ type: "error", text: e.message || "Erreur lors de l'enregistrement du mémo." });
                  } finally {
                    setPointageSaving(false);
                  }
                }}
                className="px-3 py-2 text-sm rounded-lg bg-slate-900 text-white disabled:opacity-50"
              >
                {pointageSaving ? "Enregistrement…" : "Enregistrer"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL RÉCAP EXPÉDITEUR ================= */}
      {recapOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4" data-cy="modal-recap-expediteur">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-3xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-black text-slate-900">Récapitulatif pour l&apos;expéditeur</h3>
                <p className="text-xs text-slate-500">Colis livrés, refusés ou reportés, avec les notes détaillées.</p>
              </div>
              <button type="button" onClick={() => setRecapOpen(false)} className="text-slate-400 hover:text-slate-700 text-lg leading-none">✕</button>
            </div>
            <label className="block text-xs font-bold text-slate-700">
              Expéditeur
              <select
                data-cy="recap-sender-select"
                value={recapSender}
                onChange={(e) => {
                  setRecapSender(e.target.value);
                  setRecapSelectedIds(closedIdsOf(e.target.value));
                  setRecapCopied(false);
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm bg-white"
              >
                {senderOptions.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </label>
            <div className="space-y-1" data-cy="recap-colis-list">
              <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                <span>Colis à inclure ({recapSelectedIds.length}/{closedIdsOf(recapSender).length})</span>
                <button
                  type="button"
                  data-cy="btn-recap-tout"
                  onClick={() => {
                    const tous = closedIdsOf(recapSender);
                    setRecapSelectedIds(recapSelectedIds.length === tous.length ? [] : tous);
                    setRecapCopied(false);
                  }}
                  className="text-indigo-700 hover:underline"
                >
                  {recapSelectedIds.length === closedIdsOf(recapSender).length ? "Tout décocher" : "Tout cocher"}
                </button>
              </div>
              <div className="max-h-64 overflow-auto rounded-lg border border-slate-200">
                <ColumnChooser storageKey="tracking-2"><table className="w-full text-[11px] border-collapse" data-cy="recap-table">
                  <thead className="sticky top-0 bg-slate-800 text-white">
                    <tr className="text-left">
                      <th className="px-2 py-1.5 w-6"></th>
                      <th className="px-2 py-1.5">BDR</th>
                      <th className="px-2 py-1.5">Destinataire</th>
                      <th className="px-2 py-1.5">Statut</th>
                      <th className="px-2 py-1.5 text-right">COD</th>
                      <th className="px-2 py-1.5 text-right">Frais</th>
                      <th className="px-2 py-1.5 text-right">Total</th>
                      <th className="px-2 py-1.5">Motif / Note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {closedIdsOf(recapSender).length === 0 && (
                      <tr>
                        <td colSpan={8} className="px-3 py-3 text-center text-slate-500">
                          Aucun colis livré, refusé ou reporté pour cet expéditeur.
                        </td>
                      </tr>
                    )}
                    {closedIdsOf(recapSender).map((id, idx) => {
                      const p = scopedParcels.find((x) => x.id === id);
                      if (!p) return null;
                      const statut = ["LIVRE", "ENCAISSE", "LIVRE_ENCAISSE"].includes(p.status)
                        ? { txt: "Livré", cls: "text-emerald-700" }
                        : p.status === "ANNULE_RETOUR"
                        ? { txt: "Refusé", cls: "text-rose-700" }
                        : p.status === "ANNULE"
                        ? { txt: "Annulé (au quai)", cls: "text-zinc-600" }
                        : p.status === "REPORTE"
                        ? { txt: p.reschedule_date ? `Reporté au ${dateReportFr(p.reschedule_date)}` : "Reporté", cls: "text-amber-700" }
                        : { txt: "Sous-traité", cls: "text-indigo-700" };
                      const motifs = [p.incident_reason, p.note_pointage].filter(Boolean).join(" | ");
                      const coche = recapSelectedIds.includes(id);
                      return (
                        <tr
                          key={id}
                          className={`${idx % 2 === 1 ? "bg-slate-50" : "bg-white"} ${coche ? "" : "opacity-50"} border-t border-slate-200`}
                        >
                          <td className="px-2 py-1.5 align-top">
                            <input
                              type="checkbox"
                              data-cy={`recap-check-${id}`}
                              checked={coche}
                              onChange={() => {
                                toggleRecapId(id);
                                setRecapCopied(false);
                              }}
                            />
                          </td>
                          <td className="px-2 py-1.5 align-top font-mono font-bold text-blue-700 whitespace-nowrap">{p.tracking_number}</td>
                          <td className="px-2 py-1.5 align-top">
                            <div className="font-semibold text-slate-900">{p.recipient_name}</div>
                            <div className="font-mono text-slate-500">{p.recipient_phone}</div>
                          </td>
                          <td className={`px-2 py-1.5 align-top font-bold whitespace-nowrap ${statut.cls}`}>{statut.txt}</td>
                          <td className="px-2 py-1.5 align-top text-right font-mono whitespace-nowrap">{montantAr(p.merchandise_amount)}</td>
                          <td className="px-2 py-1.5 align-top text-right font-mono whitespace-nowrap">{montantAr(p.delivery_fee)}</td>
                          <td className="px-2 py-1.5 align-top text-right font-mono font-bold whitespace-nowrap">{montantAr(p.total_to_collect)}</td>
                          <td className="px-2 py-1.5 align-top text-slate-600 max-w-[180px] break-words">{motifs || "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table></ColumnChooser>
              </div>
              <p className="text-[10px] text-slate-500">Texte envoyé (copie / WhatsApp) :</p>
            </div>
            {(() => {
              const province = scopedParcels.filter(
                (p) => p.flux_type === "PROVINCE" && recapSelectedIds.includes(p.id) && (p.sender_name || "") === recapSender,
              );
              if (province.length === 0) return null;
              const aEnvoyer = province.filter((p) => !p.chauffeur_envoye_at);
              return (
                <div
                  data-cy="recap-chauffeurs"
                  className={`rounded-lg border p-3 space-y-2 text-xs ${
                    aEnvoyer.length ? "border-red-300 bg-red-50 text-red-900" : "border-emerald-200 bg-emerald-50 text-emerald-900"
                  }`}
                >
                  <p className="font-bold">
                    Coordonnées des chauffeurs (colis province) —{" "}
                    {aEnvoyer.length ? `⚠ ${aEnvoyer.length} pas encore envoyée(s) à l'expéditeur` : "✓ toutes envoyées"}
                  </p>
                  <div className="flex flex-wrap gap-3">
                    {province.map((p) => (
                      <div key={p.id} className="rounded-lg border border-slate-200 bg-white p-2 space-y-1 text-slate-800 max-w-[220px]">
                        <div className="font-mono font-bold">{p.tracking_number}</div>
                        <div>{p.driver_contact || "—"} · {p.vehicle_plate || "—"}</div>
                        {recapPhotos[p.id] ? (
                          <>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={recapPhotos[p.id]} alt={`Coordonnées chauffeur ${p.tracking_number}`} className="max-h-28 rounded border border-slate-300" />
                            <a
                              href={recapPhotos[p.id]}
                              download={`chauffeur-${p.tracking_number}.jpg`}
                              className="block text-indigo-700 font-bold hover:underline"
                            >
                              ⬇ Télécharger la photo (à joindre dans WhatsApp)
                            </a>
                          </>
                        ) : (
                          <span className="block text-amber-700 font-semibold">
                            {p.photo_chauffeur_prise ? "Chargement de la photo…" : "⚠ Pas de photo des coordonnées"}
                          </span>
                        )}
                        {p.chauffeur_envoye_at && <span className="block text-emerald-700 font-semibold">✔ Envoyé le {p.chauffeur_envoye_at}</span>}
                      </div>
                    ))}
                  </div>
                  {aEnvoyer.length > 0 && (
                    <button
                      type="button"
                      data-cy="btn-recap-chauffeurs-envoyes"
                      onClick={async () => {
                        setRecapChauffeurErreur(null);
                        const erreurs: string[] = [];
                        for (const p of aEnvoyer) {
                          try {
                            await markDriverSent(p.id);
                          } catch (e) {
                            erreurs.push(`${p.tracking_number} : ${e instanceof Error ? e.message : "échec"}`);
                          }
                        }
                        if (erreurs.length) setRecapChauffeurErreur(erreurs.join(" | "));
                        await loadData();
                      }}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold hover:bg-emerald-700"
                    >
                      ✓ J&apos;ai envoyé le récap et les photos : marquer les coordonnées comme envoyées
                    </button>
                  )}
                  {recapChauffeurErreur && <p className="text-red-700 font-semibold">{recapChauffeurErreur}</p>}
                </div>
              );
            })()}
            <textarea
              data-cy="recap-text"
              readOnly
              rows={12}
              value={buildRecap(recapSender)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono bg-slate-50"
            />
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                data-cy="btn-recap-copier"
                onClick={async () => {
                  setRecapCopied(await copierTexte(buildRecap(recapSender)));
                }}
                className="px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white hover:bg-slate-50"
              >
                {recapCopied ? "✓ Copié" : "Copier le texte"}
              </button>
              {(() => {
                const tel = telephoneWhatsApp(recapSender);
                return tel ? (
                  <a
                    data-cy="btn-recap-whatsapp"
                    href={`https://wa.me/${tel}?text=${encodeURIComponent(buildRecap(recapSender))}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-2 text-sm rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                  >
                    💬 Envoyer par WhatsApp
                  </a>
                ) : (
                  <span className="text-[11px] text-slate-500">Pas de téléphone enregistré pour cet expéditeur : copiez le texte.</span>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL PREPAID: RÈGLEMENT ANTICIPÉ (COD NEUTRALISÉ) ================= */}
      {activeModal === "PREPAID" && targetParcel && (
        <div
          data-cy="modal-prepaid"
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in"
        >
          <div className="bg-white rounded-2xl max-w-5xl w-full grid grid-cols-1 md:grid-cols-2 gap-4 p-6 shadow-2xl border border-slate-200 animate-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3">
              <div className="p-3 bg-indigo-100 text-indigo-700 rounded-xl">
                <CreditCard className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-black text-lg text-slate-800">Règlement Anticipé Reçu</h3>
                <p className="text-xs text-slate-500">
                  Colis BDR-{targetParcel.tracking_number} • {targetParcel.recipient_name}
                </p>
              </div>
            </div>

            {/* Current Financial Summary */}
            <div className="md:col-start-2 bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500">Montant COD Initial :</span>
                <span className="font-black text-slate-900">
                  {targetParcel.total_to_collect?.toLocaleString()} Ar
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                Marchandise COD : {targetParcel.merchandise_amount?.toLocaleString()} Ar • Port : {targetParcel.delivery_fee?.toLocaleString()} Ar
              </p>
            </div>

            {/* Prepayment Option Selector */}
            <div className="md:col-start-1 space-y-2">
              <label className="text-xs font-bold text-slate-700 block uppercase tracking-wider">
                Portée du Règlement Anticipé
              </label>
              <div className="grid grid-cols-1 gap-2">
                <button
                  type="button"
                  data-cy="btn-prepaid-all"
                  onClick={() => setPrepaidType("ALL")}
                  className={`p-3 text-xs font-bold rounded-xl border transition text-left flex items-start gap-2.5 ${
                    prepaidType === "ALL"
                      ? "bg-indigo-50 border-indigo-500 text-indigo-900 ring-2 ring-indigo-500/20"
                      : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <CheckCircle2 className={`w-4 h-4 shrink-0 mt-0.5 ${prepaidType === "ALL" ? "text-indigo-600" : "text-slate-400"}`} />
                  <div>
                    <p className="font-black">Paiement Intégral (0 Ar restant à percevoir)</p>
                    <p className="text-[11px] font-normal text-slate-500">
                      Marchandise et livraison réglées d'avance au siège ou par virement. Le livreur remet le colis sans demander d'argent.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  data-cy="btn-prepaid-merch-only"
                  onClick={() => setPrepaidType("MERCHANDISE_ONLY")}
                  className={`p-3 text-xs font-bold rounded-xl border transition text-left flex items-start gap-2.5 ${
                    prepaidType === "MERCHANDISE_ONLY"
                      ? "bg-indigo-50 border-indigo-500 text-indigo-900 ring-2 ring-indigo-500/20"
                      : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <CheckCircle2 className={`w-4 h-4 shrink-0 mt-0.5 ${prepaidType === "MERCHANDISE_ONLY" ? "text-indigo-600" : "text-slate-400"}`} />
                  <div>
                    <p className="font-black">Marchandise Seule Réglée ({targetParcel.delivery_fee?.toLocaleString()} Ar restants)</p>
                    <p className="text-[11px] font-normal text-slate-500">
                      Le client a payé le cybermarchand directement. Le livreur ne perçoit que les frais de livraison.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  data-cy="btn-prepaid-all-vendor"
                  onClick={() => setPrepaidType("ALL_TO_VENDOR")}
                  className={`p-3 text-xs font-bold rounded-xl border transition text-left flex items-start gap-2.5 ${
                    prepaidType === "ALL_TO_VENDOR"
                      ? "bg-amber-50 border-amber-500 text-amber-900 ring-2 ring-amber-500/20"
                      : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <CheckCircle2 className={`w-4 h-4 shrink-0 mt-0.5 ${prepaidType === "ALL_TO_VENDOR" ? "text-amber-600" : "text-slate-400"}`} />
                  <div>
                    <p className="font-black">Tout payé au cybermarchand (0 Ar restant)</p>
                    <p className="text-[11px] font-normal text-slate-500">
                      Le client a tout payé au cybermarchand. Le livreur ne perçoit rien; les frais TMS seront récupérés auprès de l'expéditeur au reversement.
                    </p>
                  </div>
                </button>

              </div>
            </div>

            {/* Payment Channel */}
            <div className="md:col-start-2 space-y-2">
              <label className="text-xs font-bold text-slate-700 block uppercase tracking-wider">
                Canal de Paiement Utilisé
              </label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: "MVOLA", label: "📱 Telma MVola" },
                  { id: "ORANGE_MONEY", label: "📱 Orange Money" },
                  { id: "AIRTEL", label: "📱 Airtel Money" },
                  { id: "VIREMENT", label: "🏦 Virement" },
                  { id: "ESPECES", label: "💵 Espèces Siège" },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    data-cy={`prepaid-channel-${m.id.toLowerCase()}`}
                    onClick={() => setPrepaidPaymentMethod(m.id)}
                    className={`p-2.5 text-[11px] font-bold rounded-xl border transition text-center ${
                      prepaidPaymentMethod === m.id
                        ? "bg-indigo-50 border-indigo-500 text-indigo-900 ring-2 ring-indigo-500/20"
                        : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Transaction Reference */}
            <div className="md:col-start-1 space-y-1.5">
              <label className="text-xs font-bold text-slate-700 block uppercase tracking-wider">
                Référence Transaction / Reçu (Optionnel)
              </label>
              <input
                type="text"
                data-cy="prepaid-reference-input"
                value={prepaidReference}
                onChange={(e) => setPrepaidReference(e.target.value)}
                placeholder="Ex: REF-MVOLA-49204 ou N° BORDEREAU"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-xl focus:outline-none focus:border-indigo-500 bg-white"
              />
            </div>

            {/* Notice */}
            <div className="md:col-start-2 p-3 bg-indigo-50/70 rounded-xl border border-indigo-200 text-xs text-indigo-950 space-y-1">
              <p className="font-bold flex items-center gap-1.5">
                💡 Décharge financière du livreur protégée :
              </p>
              <p className="text-[11px] leading-relaxed">
                Le montant neutralisé est immédiatement retiré du total théorique attendu du coursier lors de la clôture de caisse du soir. Aucune dette ne lui sera imputée.
              </p>
            </div>

            <div className="md:col-span-2 flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={closeModal}
                className="px-4 py-2 font-bold text-xs text-slate-600 hover:bg-slate-100 rounded-xl transition"
              >
                Annuler
              </button>
              <button
                data-cy="btn-confirm-prepaid"
                type="button"
                onClick={submitPointage}
                disabled={isSubmitting}
                className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs rounded-xl shadow-lg transition flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                Valider le Règlement Anticipé
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL 1: LIVRAISON & ENCAISSEMENT ================= */}
      {activeModal === "DELIVER" && targetParcel && (
        <div
          data-cy="modal-deliver"
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl border border-slate-200 space-y-5 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3">
              <div className="p-3 bg-emerald-100 text-emerald-700 rounded-xl">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-black text-lg text-slate-800">
                  {targetParcel.status === "LIVRE" || targetParcel.status === "SOUS_TRAITE"
                    ? "Validation d'Encaissement"
                    : "Validation de Livraison & Encaissement"}
                </h3>
                <p className="text-xs text-slate-500">
                  Colis BDR-{targetParcel.tracking_number} • {targetParcel.recipient_name}
                </p>
              </div>
            </div>

            <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-1 text-center">
              <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                Montant Total Réel à Encaisser
              </p>
              <p className="text-3xl font-black text-emerald-600">
                {isPartialDelivery
                  ? (partialMerchandiseAmount + (targetParcel.frais_prepayes_vendeur ? 0 : targetParcel.delivery_fee || 0)).toLocaleString("fr-FR")
                  : targetParcel.total_to_collect?.toLocaleString("fr-FR")}{" "}
                Ar
              </p>
              <p className="text-[11px] text-slate-500">
                {isPartialDelivery
                  ? `(Marchandise achetée : ${partialMerchandiseAmount.toLocaleString("fr-FR")} Ar + Frais à percevoir : ${(targetParcel.frais_prepayes_vendeur ? 0 : targetParcel.delivery_fee || 0).toLocaleString("fr-FR")} Ar)`
                  : `(Marchandise COD : ${targetParcel.merchandise_amount?.toLocaleString("fr-FR")} Ar + Frais à percevoir : ${(targetParcel.frais_prepayes_vendeur ? 0 : targetParcel.delivery_fee || 0).toLocaleString("fr-FR")} Ar)`}
              </p>
            </div>

            {/* Toggle Vente Partielle & Retour d'Articles (ex: 2 chaussures gardées sur 3) */}
            <div className="p-3.5 bg-blue-50/70 border border-blue-200 rounded-xl space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-black text-blue-900 flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={isPartialDelivery}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setIsPartialDelivery(checked);
                      if (checked && partialMerchandiseAmount === 0) {
                        setPartialMerchandiseAmount(targetParcel.merchandise_amount);
                      }
                    }}
                    className="rounded text-blue-600 focus:ring-0 w-4 h-4 cursor-pointer"
                  />
                  <span>👟 Vente Partielle (ex: 2 articles gardés sur 3)</span>
                </label>
                {isPartialDelivery && (
                  <span className="text-[10px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full border border-amber-300">
                    Reste retourné au Hub
                  </span>
                )}
              </div>

              {isPartialDelivery && (
                <div className="pt-2.5 border-t border-blue-200/80 space-y-2.5 text-xs animate-in fade-in duration-150">
                  <div>
                    <label className="text-[11px] font-bold text-slate-800 block mb-1">
                      Prix des articles réellement achetés (Marchandise Ar) *
                    </label>
                    <input
                      type="number"
                      value={partialMerchandiseAmount === 0 ? "" : partialMerchandiseAmount}
                      onChange={(e) => setPartialMerchandiseAmount(Number(e.target.value) || 0)}
                      placeholder={`Ex: 100000 (au lieu de ${targetParcel.merchandise_amount})`}
                      className="w-full px-3 py-2 text-xs font-mono font-bold border border-blue-300 rounded-xl bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <div className="flex items-center justify-between text-[11px] text-slate-600 mt-1">
                      <span>Marchandise : <strong>{partialMerchandiseAmount.toLocaleString("fr-FR")} Ar</strong></span>
                      <span>+ Frais à percevoir : <strong>{(targetParcel.frais_prepayes_vendeur ? 0 : targetParcel.delivery_fee || 0).toLocaleString("fr-FR")} Ar</strong></span>
                      <span className="text-blue-900 font-black">
                        = Total Perçu : {(partialMerchandiseAmount + (targetParcel.frais_prepayes_vendeur ? 0 : targetParcel.delivery_fee || 0)).toLocaleString("fr-FR")} Ar
                      </span>
                    </div>
                    {partialMerchandiseAmount > 0 && partialMerchandiseAmount <= (targetParcel.montant_marchandise_initial ?? targetParcel.merchandise_amount) && (
                      <p className="mt-1 text-[11px] font-bold text-amber-800">
                        Marchandise non prise à retourner à l'expéditeur :{" "}
                        {((targetParcel.montant_marchandise_initial ?? targetParcel.merchandise_amount) - partialMerchandiseAmount).toLocaleString("fr-FR")} Ar
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-slate-800 block mb-1">
                      Article(s) retourné(s) / Motif restitution Hub *
                    </label>
                    <input
                      type="text"
                      value={partialReturnNotes}
                      onChange={(e) => setPartialReturnNotes(e.target.value)}
                      placeholder="Ex: Pris 2 paires, retourné 1 paire pointure 39 non retenue"
                      className="w-full px-3 py-2 text-xs border border-blue-300 rounded-xl bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <p className="text-[10px] text-slate-500 mt-0.5 italic">
                      ℹ️ Cette note figurera sur le relevé de l'expéditeur et les articles non pris seront déchargés au Hub le soir pour restitution.
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Choix Lieu Recouvrement COD / Port */}
            {targetParcel.total_to_collect > 0 && (
              <div className="p-3 bg-purple-50/70 border border-purple-200 rounded-xl space-y-1.5">
                <label className="text-xs font-bold text-purple-950 block uppercase tracking-wider">
                  Qui encaisse les fonds ?
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    data-cy="collection-location-siege"
                    onClick={() => setEncaissementLieu("SIEGE")}
                    className={`p-2 text-xs font-bold rounded-lg border transition text-left cursor-pointer ${
                      encaissementLieu === "SIEGE"
                        ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                        : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    🏢 Au Quai
                  </button>
                  <button
                    type="button"
                    data-cy="collection-location-vendor"
                    onClick={() => setEncaissementLieu("DIRECT_VENDEUR")}
                    className={`p-2 text-xs font-bold rounded-lg border transition text-left cursor-pointer ${
                      encaissementLieu === "DIRECT_VENDEUR"
                        ? "bg-indigo-600 text-white border-indigo-600 shadow-sm"
                        : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    🏪 Par l'expéditeur
                  </button>
                  <button
                    type="button"
                    data-cy="collection-location-courier"
                    onClick={() => setEncaissementLieu("LIVREUR")}
                    className={`p-2 text-xs font-bold rounded-lg border transition text-left cursor-pointer ${
                      encaissementLieu === "LIVREUR"
                        ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
                        : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    🛵 Par le Livreur
                  </button>
                </div>
                {encaissementLieu === "DIRECT_VENDEUR" && (
                  <div className="mt-2 space-y-1.5" data-cy="vendor-collection-split">
                    <label className="text-[10px] font-bold text-indigo-900 block uppercase tracking-wider">
                      Répartition COD / frais
                    </label>
                    {[
                      {
                        value: "COD_SEUL",
                        title: "Expéditeur encaisse le COD",
                        detail: "Le livreur remet les frais au quai.",
                      },
                      {
                        value: "FRAIS_SEUL",
                        title: "Expéditeur encaisse les frais",
                        detail: "Le livreur remet le COD au quai.",
                      },
                      {
                        value: "TOUT_VENDEUR",
                        title: "Expéditeur encaisse tout",
                        detail: "Aucun montant à remettre par le livreur.",
                      },
                    ].map((split) => (
                      <button
                        key={split.value}
                        type="button"
                        data-cy={`vendor-split-${split.value.toLowerCase()}`}
                        onClick={() => setRepartitionVendeur(split.value as typeof repartitionVendeur)}
                        className={`w-full px-2.5 py-2 rounded-lg border text-left transition ${
                          repartitionVendeur === split.value
                            ? "bg-indigo-100 border-indigo-400 text-indigo-950"
                            : "bg-white border-indigo-100 text-slate-700 hover:bg-indigo-50"
                        }`}
                      >
                        <span className="block text-[11px] font-bold">{split.title}</span>
                        <span className="block text-[10px]">{split.detail}</span>
                      </button>
                    ))}
                    {targetParcel.frais_prepayes_vendeur && (
                      <p className="text-[10px] text-amber-800">
                        {targetParcel.frais_chez_vendeur
                          ? "Les frais ont été payés à la boutique : ils ne sont pas réclamés au client, ils seront retenus sur le reversement."
                          : "Les frais ont déjà été prépayés à TMS par l'expéditeur : ils ne sont pas réclamés une seconde fois."}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {encaissementLieu !== "LIVREUR" && (
              <div className="space-y-3">
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-700 block uppercase tracking-wider">
                    Mode de Règlement Virtuel (Quai / Expéditeur - Pas d'espèces)
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {[
                      { id: "MVOLA", label: "📱 Telma MVola" },
                      { id: "AIRTEL", label: "📱 Airtel Money" },
                      { id: "ORANGE_MONEY", label: "📱 Orange Money" },
                      { id: "VIREMENT", label: "🏦 Virement / Bancaire" },
                    ].map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        data-cy={`payment-method-${m.id.toLowerCase()}`}
                        onClick={() => setSelectedPaymentMethod(m.id)}
                        className={`p-3 text-xs font-bold rounded-xl border transition text-left ${
                          selectedPaymentMethod === m.id
                            ? "bg-indigo-50 border-indigo-500 text-indigo-800 ring-2 ring-indigo-500/20"
                            : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 block uppercase tracking-wider">
                    Référence de Paiement / Transaction (Obligatoire)
                  </label>
                  <input
                    type="text"
                    value={paymentReference}
                    onChange={(e) => setPaymentReference(e.target.value)}
                    placeholder="Ex: Ref MVola TRK2026..., Virement n°..."
                    className="w-full px-3 py-2 text-xs font-mono font-bold border border-slate-300 rounded-xl bg-white focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>
            )}

            {/* Mobile Money live phone regex verification (CDC 7.1) */}
            {["MVOLA", "AIRTEL", "ORANGE_MONEY"].includes(selectedPaymentMethod) && (
              <div
                data-cy="mobile-money-verification-box"
                className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-blue-600" />
                    Numéro Mobile Money (Vérification Regex)
                  </label>
                  <span className="text-[11px] font-medium text-slate-500">
                    Attendu :{" "}
                    <strong>
                      {selectedPaymentMethod === "MVOLA"
                        ? "Telma (034, 036, 038)"
                        : selectedPaymentMethod === "ORANGE_MONEY"
                        ? "Orange (032, 037)"
                        : "Airtel (033, 035)"}
                    </strong>
                  </span>
                </div>

                <div className="relative">
                  <input
                    data-cy="mobile-money-phone-input"
                    type="text"
                    value={mobileMoneyPhone}
                    onChange={(e) => setMobileMoneyPhone(e.target.value)}
                    placeholder="Ex: 034 12 345 67 ou 032 ..."
                    className="w-full px-3 py-2 text-xs font-mono font-bold border border-slate-300 rounded-xl focus:outline-none focus:border-blue-500 bg-white"
                  />
                  {mobileMoneyPhone && (
                    <span className="absolute right-2.5 top-2">
                      {detectMalagasyPhone(mobileMoneyPhone).isValid ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-rose-500" />
                      )}
                    </span>
                  )}
                </div>

                {mobileMoneyPhone && (
                  <div className="text-xs">
                    {(() => {
                      const detect = detectMalagasyPhone(mobileMoneyPhone);
                      const expectedOp =
                        selectedPaymentMethod === "MVOLA"
                          ? "TELMA"
                          : selectedPaymentMethod === "ORANGE_MONEY"
                          ? "ORANGE"
                          : "AIRTEL";

                      if (!detect.isValid) {
                        return (
                          <p data-cy="mm-phone-error" className="text-rose-600 text-[11px] font-semibold flex items-center gap-1">
                            <XCircle className="w-3.5 h-3.5 shrink-0" />
                            {detect.errorMessage || "Format invalide"}
                          </p>
                        );
                      }

                      const opMatch = detect.operator === expectedOp;
                      return (
                        <div
                          data-cy="mm-phone-success"
                          className={`flex items-center justify-between text-[11px] p-2 rounded-lg border font-bold ${
                            opMatch
                              ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                              : "bg-amber-50 text-amber-800 border-amber-200"
                          }`}
                        >
                          <span className="flex items-center gap-1.5">
                            {opMatch ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
                            )}
                            Format : {detect.formatted} ({detect.operator})
                            {!opMatch && ` • Attention: portefeuille ${expectedOp} mais numéro ${detect.operator}`}
                          </span>
                          <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-white/80 border border-current">
                            {detect.operator}
                          </span>
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={closeModal}
                className="px-4 py-2 font-bold text-xs text-slate-600 hover:bg-slate-100 rounded-xl transition"
              >
                Annuler
              </button>
              <button
                data-cy="btn-confirm-deliver"
                type="button"
                onClick={submitPointage}
                disabled={isSubmitting}
                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs rounded-xl shadow-lg transition flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                Confirmer l'Encaissement
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL 2: REPORT ================= */}
      {activeModal === "RESCHEDULE" && targetParcel && (
        <div
          data-cy="modal-reschedule"
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-5 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3">
              <div className="p-3 bg-amber-100 text-amber-700 rounded-xl">
                <Clock className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-black text-lg text-slate-800">
                  {targetParcel.status === "REPORTE" ? "Changer la date du report" : "Signaler un Report de Livraison"}
                </h3>
                <p className="text-xs text-slate-500">
                  Colis BDR-{targetParcel.tracking_number} • {targetParcel.recipient_name}
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-700 block uppercase tracking-wider mb-1">
                  Date de Reprogrammation (Obligatoire YYYY-MM-DD)
                </label>
                <input
                  data-cy="reschedule-date-input"
                  type="date"
                  value={rescheduleDate}
                  min={selectedDate}
                  onChange={(e) => setRescheduleDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-bold border border-slate-300 rounded-xl focus:outline-none focus:border-amber-500"
                />
              </div>

              {targetParcel.status === "REPORTE" ? (
                <div className="text-xs bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-1 text-amber-900">
                  <p>
                    <strong>Date actuelle :</strong> {targetParcel.reschedule_date ? targetParcel.reschedule_date.slice(0, 10) : "—"}
                  </p>
                  <p>
                    <strong>Motif (conservé) :</strong> {targetParcel.incident_reason || "—"}
                  </p>
                </div>
              ) : (
              <>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-700 block uppercase tracking-wider">
                    Motif Circonstancié (Obligatoire)
                  </label>
                  {!isCreatingRescheduleReason && (
                    <button
                      type="button"
                      data-cy="btn-toggle-create-reschedule-reason"
                      onClick={() => setIsCreatingRescheduleReason(true)}
                      className="text-xs font-bold text-amber-700 hover:text-amber-900 hover:underline flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Créer un motif</span>
                    </button>
                  )}
                </div>

                {isCreatingRescheduleReason ? (
                  <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-xl space-y-2">
                    <p className="text-[11px] font-bold text-amber-900">
                      Nouveau motif de report personnalisé (enregistré automatiquement) :
                    </p>
                    <div className="flex gap-2">
                      <input
                        data-cy="input-new-reschedule-reason"
                        type="text"
                        placeholder="Ex: Client en réunion jusqu'à 17h..."
                        value={newRescheduleReasonInput}
                        onChange={(e) => setNewRescheduleReasonInput(e.target.value)}
                        className="flex-1 px-3 py-1.5 text-xs border border-amber-300 rounded-lg focus:outline-none focus:border-amber-600 bg-white"
                      />
                      <button
                        type="button"
                        data-cy="btn-save-new-reschedule-reason"
                        onClick={() => handleAddRescheduleReason()}
                        className="px-3 py-1.5 bg-amber-600 text-white font-bold text-xs rounded-lg hover:bg-amber-700 transition"
                      >
                        Enregistrer
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsCreatingRescheduleReason(false)}
                        className="px-2 py-1.5 bg-slate-200 text-slate-700 font-bold text-xs rounded-lg hover:bg-slate-300"
                      >
                        Annuler
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <select
                      data-cy="reschedule-reason-select"
                      value={rescheduleReason}
                      onChange={(e) => {
                        if (e.target.value === "__NEW__") {
                          setIsCreatingRescheduleReason(true);
                        } else {
                          setRescheduleReason(e.target.value);
                        }
                      }}
                      className="w-full px-3 py-2 text-xs font-medium border border-slate-300 rounded-xl focus:outline-none focus:border-amber-500 bg-white"
                    >
                      {rescheduleReasonsList.map((reason) => (
                        <option key={reason} value={reason}>
                          {reason}
                        </option>
                      ))}
                      <option value="__NEW__">➕ Créer un nouveau motif personnalisé...</option>
                      <option value="Autre">Autre motif circonstancié...</option>
                    </select>

                    {rescheduleReason === "Autre" && (
                      <div className="mt-2 space-y-1.5">
                        <input
                          data-cy="reschedule-custom-reason"
                          type="text"
                          placeholder="Précisez le motif du report..."
                          value={customRescheduleReason}
                          onChange={(e) => setCustomRescheduleReason(e.target.value)}
                          className="w-full px-3 py-2 text-xs border border-amber-300 rounded-xl focus:outline-none focus:border-amber-500"
                        />
                        {customRescheduleReason.trim().length > 3 && (
                          <button
                            type="button"
                            onClick={() => handleAddRescheduleReason(customRescheduleReason)}
                            className="text-[11px] font-bold text-amber-700 hover:text-amber-900 underline flex items-center gap-1"
                          >
                            💾 Enregistrer ce motif dans la liste permanente pour les prochaines fois
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Phone Verification Box when customer cannot be reached */}
              {rescheduleReason === "Client injoignable après 3 appels" && (
                <div
                  data-cy="reschedule-phone-verification"
                  className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 text-blue-600" />
                      Vérification du Numéro Injoignable (Regex CDC 7.1)
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-xs bg-white p-2.5 rounded-lg border border-slate-200">
                    <div>
                      <span className="text-slate-500 block text-[10px] uppercase font-bold">Numéro actuel</span>
                      <span className="font-mono font-bold text-slate-800">
                        {targetParcel.recipient_phone}
                      </span>
                    </div>
                    <div>
                      {detectMalagasyPhone(targetParcel.recipient_phone).isValid ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-100 text-emerald-800">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                          Regex Valide ({targetParcel.operator})
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold bg-rose-100 text-rose-800">
                          <AlertCircle className="w-3 h-3 text-rose-600" />
                          Format Invalide
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-slate-600 block">
                      Tester / corriger le numéro pour la reprogrammation :
                    </label>
                    <div className="flex gap-2">
                      <input
                        data-cy="reschedule-test-phone-input"
                        type="text"
                        placeholder="Ex: 034 12 345 67"
                        value={testPhoneInput}
                        onChange={(e) => {
                          setTestPhoneInput(e.target.value);
                          setPhoneUpdateSuccess(null);
                          setPhoneUpdateError(null);
                        }}
                        className="flex-1 px-3 py-1.5 text-xs font-mono font-bold border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500 bg-white"
                      />
                      <button
                        type="button"
                        data-cy="btn-update-reschedule-phone"
                        onClick={handleUpdateParcelPhone}
                        disabled={isUpdatingPhone || !detectMalagasyPhone(testPhoneInput).isValid}
                        className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white font-bold text-xs rounded-lg transition shrink-0"
                      >
                        {isUpdatingPhone ? "Mise à jour..." : "Mettre à jour"}
                      </button>
                    </div>

                    {testPhoneInput && (
                      <div className="text-xs pt-1">
                        {(() => {
                          const check = detectMalagasyPhone(testPhoneInput);
                          if (!check.isValid) {
                            return (
                              <p className="text-rose-600 text-[11px] font-semibold flex items-center gap-1">
                                <XCircle className="w-3.5 h-3.5 shrink-0" />
                                {check.errorMessage || "Format invalide"}
                              </p>
                            );
                          }
                          return (
                            <div className="flex items-center justify-between text-[11px] text-emerald-700 font-bold bg-emerald-50 p-2 rounded-lg border border-emerald-200">
                              <span className="flex items-center gap-1.5">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                Format certifié : {check.formatted}
                              </span>
                              <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-emerald-600 text-white">
                                {check.operator}
                              </span>
                            </div>
                          );
                        })()}
                      </div>
                    )}

                    {phoneUpdateSuccess && (
                      <p className="text-emerald-700 text-xs font-bold bg-emerald-50 p-2 rounded-lg border border-emerald-200">
                        ✅ {phoneUpdateSuccess}
                      </p>
                    )}
                  </div>
                </div>
              )}
              </>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={closeModal}
                className="px-4 py-2 font-bold text-xs text-slate-600 hover:bg-slate-100 rounded-xl transition"
              >
                Annuler
              </button>
              <button
                data-cy="btn-confirm-reschedule"
                type="button"
                onClick={submitPointage}
                disabled={isSubmitting}
                className="px-5 py-2.5 bg-amber-600 hover:bg-amber-700 text-white font-black text-xs rounded-xl shadow-lg transition flex items-center gap-1.5"
              >
                <Clock className="w-4 h-4" />
                {targetParcel.status === "REPORTE" ? "Valider la nouvelle date" : "Valider le Report"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL 3: REFUS / ANNULATION ================= */}
      {activeModal === "PHONE" && targetParcel && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4" data-cy="modal-phone-colis" onClick={() => setActiveModal(null)}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-black text-slate-900">Numéro du destinataire</h3>
                <p className="text-xs text-slate-500">BDR-{targetParcel.tracking_number} • {targetParcel.recipient_name}</p>
              </div>
              <button type="button" onClick={() => setActiveModal(null)} className="text-slate-400 hover:text-slate-700 text-lg leading-none">✕</button>
            </div>
            <div className="flex gap-2">
              <input
                data-cy="phone-colis-input"
                type="text"
                placeholder="Ex: 034 12 345 67"
                value={testPhoneInput}
                onChange={(e) => {
                  setTestPhoneInput(e.target.value);
                  setPhoneUpdateSuccess(null);
                  setPhoneUpdateError(null);
                }}
                className="flex-1 px-3 py-1.5 text-xs font-mono font-bold border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500 bg-white"
              />
              <button
                type="button"
                data-cy="btn-phone-colis-appliquer"
                onClick={handleUpdateParcelPhone}
                disabled={isUpdatingPhone || !detectMalagasyPhone(testPhoneInput).isValid}
                className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white font-bold text-xs rounded-lg shrink-0"
              >
                {isUpdatingPhone ? "Enregistrement..." : "Appliquer au Colis"}
              </button>
            </div>
            {testPhoneInput && (() => {
              const check = detectMalagasyPhone(testPhoneInput);
              return check.isValid ? (
                <p className="text-[11px] font-bold text-emerald-700">Format normalisé : {check.formatted} • {check.operator}</p>
              ) : (
                <p className="text-[11px] font-semibold text-rose-600">{check.errorMessage || "Format invalide"}</p>
              );
            })()}
            {phoneUpdateSuccess && (
              <p className="text-emerald-700 text-xs font-bold bg-emerald-50 p-2 rounded-lg border border-emerald-200">✅ {phoneUpdateSuccess}</p>
            )}
            {phoneUpdateError && (
              <p className="text-rose-700 text-xs font-bold bg-rose-50 p-2 rounded-lg border border-rose-200">❌ {phoneUpdateError}</p>
            )}
          </div>
        </div>
      )}

      {activeModal === "CANCEL" && targetParcel && (
        <div
          data-cy="modal-cancel"
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl max-w-5xl w-full max-h-[92vh] overflow-y-auto p-5 shadow-2xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3">
              <div className="p-3 bg-rose-100 text-rose-700 rounded-xl">
                <XCircle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-black text-lg text-slate-800">Signaler un Refus</h3>
                <p className="text-xs text-slate-500">
                  Colis BDR-{targetParcel.tracking_number} • {targetParcel.recipient_name}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
              {/* Colonne gauche : motif + frais */}
              <div className="space-y-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-slate-700 block uppercase tracking-wider">
                      Motif Circonstancié du Refus (Obligatoire)
                    </label>
                    {!isCreatingCancelReason && (
                      <button
                        type="button"
                        data-cy="btn-toggle-create-cancel-reason"
                        onClick={() => setIsCreatingCancelReason(true)}
                        className="text-xs font-bold text-rose-600 hover:text-rose-800 hover:underline flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Créer un motif</span>
                      </button>
                    )}
                  </div>

                  {isCreatingCancelReason ? (
                    <div className="p-3 bg-rose-50/70 border border-rose-200 rounded-xl space-y-2">
                      <p className="text-[11px] font-bold text-rose-900">
                        Nouveau motif de refus personnalisé (enregistré automatiquement) :
                      </p>
                      <div className="flex gap-2">
                        <input
                          data-cy="input-new-cancel-reason"
                          type="text"
                          placeholder="Ex: Client indisponible pour les 15 prochains jours..."
                          value={newCancelReasonInput}
                          onChange={(e) => setNewCancelReasonInput(e.target.value)}
                          className="flex-1 px-3 py-1.5 text-xs border border-rose-300 rounded-lg focus:outline-none focus:border-rose-600 bg-white"
                        />
                        <button
                          type="button"
                          data-cy="btn-save-new-cancel-reason"
                          onClick={() => handleAddCancelReason()}
                          className="px-3 py-1.5 bg-rose-600 text-white font-bold text-xs rounded-lg hover:bg-rose-700 transition"
                        >
                          Enregistrer
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsCreatingCancelReason(false)}
                          className="px-2 py-1.5 bg-slate-200 text-slate-700 font-bold text-xs rounded-lg hover:bg-slate-300"
                        >
                          Annuler
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <select
                        data-cy="cancel-reason-select"
                        value={cancelReason}
                        onChange={(e) => {
                          if (e.target.value === "__NEW__") {
                            setIsCreatingCancelReason(true);
                          } else {
                            setCancelReason(e.target.value);
                          }
                        }}
                        className="w-full px-3 py-2 text-xs font-medium border border-slate-300 rounded-xl focus:outline-none focus:border-rose-500 bg-white"
                      >
                        {cancelReasonsList.map((reason) => (
                          <option key={reason} value={reason}>
                            {reason}
                          </option>
                        ))}
                        <option value="__NEW__">➕ Créer un nouveau motif personnalisé...</option>
                        <option value="Autre">Autre motif explicite...</option>
                      </select>

                      {cancelReason === "Autre" && (
                        <div className="mt-2 space-y-1.5">
                          <input
                            data-cy="cancel-custom-reason"
                            type="text"
                            placeholder="Précisez le motif du refus..."
                            value={customCancelReason}
                            onChange={(e) => setCustomCancelReason(e.target.value)}
                            className="w-full px-3 py-2 text-xs border border-rose-300 rounded-xl focus:outline-none focus:border-rose-500"
                          />
                          {customCancelReason.trim().length > 3 && (
                            <button
                              type="button"
                              onClick={() => handleAddCancelReason(customCancelReason)}
                              className="text-[11px] font-bold text-rose-700 hover:text-rose-900 underline flex items-center gap-1"
                            >
                              💾 Enregistrer ce motif dans la liste permanente pour les prochaines fois
                            </button>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* Refused Parcel Fee Collection Options */}
                <div className="p-3.5 bg-amber-50/80 border border-amber-200 rounded-xl space-y-3">
                  <label className="text-xs font-bold text-amber-900 block uppercase tracking-wider">
                    Gestion des Frais de Livraison (Destinataire rencontré)
                  </label>
                
                  <div className="space-y-2 text-xs">
                    <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-800">
                      <input
                        type="radio"
                        name="cancelFeeOption"
                        checked={cancelFeeOption === "NONE"}
                        onChange={() => setCancelFeeOption("NONE")}
                        className="text-amber-600"
                      />
                      <span>
                        Destinataire n&apos;a rien payé — frais récupérés chez l&apos;expéditeur (
                        {(targetParcel.delivery_fee || 0).toLocaleString("fr-FR")} Ar)
                      </span>
                    </label>

                    <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-800">
                      <input
                        type="radio"
                        name="cancelFeeOption"
                        checked={cancelFeeOption === "FRAIS_ENCAISSES"}
                        onChange={() => {
                          setCancelFeeOption("FRAIS_ENCAISSES");
                          if (cancelCollectedFee === 0) setCancelCollectedFee(targetParcel.delivery_fee || 0);
                        }}
                        className="text-amber-600"
                      />
                      <span>Frais payés au livreur par le destinataire (montant éditable, le reste est récupéré chez l&apos;expéditeur)</span>
                    </label>

                    {cancelFeeOption === "FRAIS_ENCAISSES" && (
                      <div className="pl-6 pt-1 space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-slate-600 font-bold">Montant perçu (Ar) :</span>
                          <input
                            type="number"
                            step="500"
                            min={0}
                            value={cancelCollectedFee}
                            onChange={(e) => setCancelCollectedFee(Number(e.target.value) || 0)}
                            className="w-32 px-2.5 py-1 text-xs font-mono font-bold border border-amber-300 rounded-lg bg-white"
                          />
                        </div>
                        <p className="text-[10px] text-slate-500">
                          Prévu : {targetParcel.delivery_fee || 0} Ar • Reste à réclamer chez l&apos;expéditeur : {Math.max(0, (targetParcel.delivery_fee || 0) - cancelCollectedFee).toLocaleString("fr-FR")} Ar
                        </p>
                      </div>
                    )}

                  </div>
                </div>

              </div>

              {/* Colonne droite : vérification du numéro + rappel */}
              <div className="space-y-4">
                {/* Phone Regex Verification & Live Correction Widget (CDC 7.1) */}
                <div
                  data-cy="phone-verification-box"
                  className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 text-blue-600" />
                      Vérification Regex du Numéro Destinataire (CDC 7.1)
                    </span>
                    <span className="text-[10px] font-mono text-slate-500">
                      Format: 10 chiffres (Telma 034/036/038, Orange 032/037, Airtel 033/035)
                    </span>
                  </div>

                  {/* Current parcel number status */}
                  <div className="flex items-center justify-between text-xs bg-white p-2.5 rounded-lg border border-slate-200">
                    <div>
                      <span className="text-slate-500 block text-[10px] uppercase font-bold">Numéro actuel sur le colis</span>
                      <span className="font-mono font-bold text-slate-800">
                        {targetParcel.recipient_phone}
                      </span>
                    </div>
                    <div>
                      {detectMalagasyPhone(targetParcel.recipient_phone).isValid ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-100 text-emerald-800">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                          Regex Valide ({targetParcel.operator})
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold bg-rose-100 text-rose-800">
                          <AlertCircle className="w-3 h-3 text-rose-600" />
                          Format Invalide
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Tester / Corrector input */}
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-slate-600 block">
                      Tester ou corriger le numéro destinataire :
                    </label>
                    <div className="flex gap-2">
                      <input
                        data-cy="test-recipient-phone-input"
                        type="text"
                        placeholder="Ex: 034 12 345 67 ou +261 32 ..."
                        value={testPhoneInput}
                        onChange={(e) => {
                          setTestPhoneInput(e.target.value);
                          setPhoneUpdateSuccess(null);
                          setPhoneUpdateError(null);
                        }}
                        className="flex-1 px-3 py-1.5 text-xs font-mono font-bold border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500 bg-white"
                      />
                      <button
                        type="button"
                        data-cy="btn-update-parcel-phone"
                        onClick={handleUpdateParcelPhone}
                        disabled={isUpdatingPhone || !detectMalagasyPhone(testPhoneInput).isValid}
                        className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white font-bold text-xs rounded-lg transition shrink-0"
                      >
                        {isUpdatingPhone ? "Enregistrement..." : "Appliquer au Colis"}
                      </button>
                    </div>

                    {/* Live Regex Diagnostic Feedback */}
                    {testPhoneInput && (
                      <div className="text-xs pt-1">
                        {(() => {
                          const check = detectMalagasyPhone(testPhoneInput);
                          if (!check.isValid) {
                            return (
                              <p data-cy="phone-regex-error" className="text-rose-600 text-[11px] font-semibold flex items-center gap-1">
                                <XCircle className="w-3.5 h-3.5 shrink-0" />
                                {check.errorMessage || "Format invalide"}
                              </p>
                            );
                          }
                          return (
                            <div data-cy="phone-regex-success" className="flex items-center justify-between text-[11px] text-emerald-700 font-bold bg-emerald-50 p-2 rounded-lg border border-emerald-200">
                              <span className="flex items-center gap-1.5">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                Format normalisé : {check.formatted}
                              </span>
                              <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-emerald-600 text-white">
                                {check.operator}
                              </span>
                            </div>
                          );
                        })()}
                      </div>
                    )}

                    {phoneUpdateSuccess && (
                      <p data-cy="phone-update-success" className="text-emerald-700 text-xs font-bold bg-emerald-50 p-2 rounded-lg border border-emerald-200">
                        ✅ {phoneUpdateSuccess}
                      </p>
                    )}
                    {phoneUpdateError && (
                      <p className="text-rose-700 text-xs font-bold bg-rose-50 p-2 rounded-lg border border-rose-200">
                        ❌ {phoneUpdateError}
                      </p>
                    )}
                  </div>
                </div>

                <p className="text-xs text-slate-500 bg-slate-50 p-3 rounded-xl border border-slate-200">
                  Le colis passera au statut <strong>ANNULE_RETOUR</strong> et devra être restitué au quai
                  pour retour physique au donneur d'ordre.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={closeModal}
                className="px-4 py-2 font-bold text-xs text-slate-600 hover:bg-slate-100 rounded-xl transition"
              >
                Annuler
              </button>
              <button
                data-cy="btn-confirm-cancel"
                type="button"
                onClick={submitPointage}
                disabled={isSubmitting}
                className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-black text-xs rounded-xl shadow-lg transition flex items-center gap-1.5"
              >
                <XCircle className="w-4 h-4" />
                Confirmer le Refus
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL : ANNULATION (colis remis au quai) ================= */}
      {activeModal === "ANNULER" && targetParcel && (
        <div
          data-cy="modal-annuler"
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3">
              <div className="p-3 bg-zinc-100 text-zinc-700 rounded-xl">
                <Ban className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-black text-lg text-slate-800">Commande annulée par le client</h3>
                <p className="text-xs text-slate-500">
                  Colis BDR-{targetParcel.tracking_number} • {targetParcel.recipient_name}
                </p>
              </div>
            </div>

            <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-3 text-xs text-zinc-700 space-y-1">
              <p className="font-bold">Pour information (ne sera compté nulle part) :</p>
              <p className="font-mono">{montantsPourInfo(targetParcel)}</p>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block uppercase tracking-wider mb-1">
                Motif de l&apos;annulation (obligatoire)
              </label>
              <div className="flex flex-wrap gap-1.5 mb-2" data-cy="annul-motifs">
                {[
                  "Client a annulé la commande (appel du livreur)",
                  "Commande annulée par l'expéditeur",
                  "Doublon de commande",
                ].map((motif) => (
                  <button
                    key={motif}
                    type="button"
                    onClick={() => setAnnulReason(motif)}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border transition cursor-pointer ${
                      annulReason === motif
                        ? "bg-zinc-700 text-white border-zinc-700"
                        : "bg-white text-zinc-700 border-zinc-300 hover:bg-zinc-100"
                    }`}
                  >
                    {motif}
                  </button>
                ))}
              </div>
              <textarea
                data-cy="input-annul-reason"
                value={annulReason}
                onChange={(e) => setAnnulReason(e.target.value)}
                rows={3}
                placeholder="Ex. : commande annulée par l'expéditeur, doublon…"
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-zinc-400"
              />
            </div>

            <p className="text-xs text-slate-500 bg-slate-50 p-3 rounded-xl border border-slate-200">
              Le colis passera au statut <strong>Annulé</strong> et sera <strong>remis au quai</strong>. Il reste
              visible dans l&apos;historique, le relevé de la tournée et le relevé de l&apos;expéditeur, mais
              n&apos;entre ni dans la caisse, ni dans la décharge du livreur, ni dans le reversement.
              <strong> Statut final</strong> : seul un administrateur peut le remettre au dépôt.
            </p>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={closeModal}
                className="px-4 py-2 font-bold text-xs text-slate-600 hover:bg-slate-100 rounded-xl transition"
              >
                Fermer
              </button>
              <button
                data-cy="btn-confirm-annuler"
                type="button"
                onClick={submitPointage}
                disabled={isSubmitting || !annulReason.trim()}
                className="px-5 py-2.5 bg-zinc-700 hover:bg-zinc-800 disabled:opacity-50 text-white font-black text-xs rounded-xl shadow-lg transition flex items-center gap-1.5"
              >
                <Ban className="w-4 h-4" />
                Confirmer l&apos;annulation
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL 4: SOUS-TRAITANCE GARE ================= */}
      {activeModal === "OUTSOURCE" && targetParcel && (
        <div
          data-cy="modal-outsource"
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl border border-slate-200 space-y-5 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3">
              <div className="p-3 bg-purple-100 text-purple-700 rounded-xl">
                <Building2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-black text-lg text-slate-800">Dépôt en Gare Routière</h3>
                <p className="text-xs text-slate-500">
                  Colis BDR-{targetParcel.tracking_number} • Expédition Province
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-700 block uppercase tracking-wider mb-1">
                  Nom de la Coopérative de Transport
                </label>
                <select
                  data-cy="outsource-partner-select"
                  value={partnerName}
                  onChange={(e) => setPartnerName(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-medium border border-slate-300 rounded-xl focus:outline-none focus:border-purple-500 bg-white"
                >
                  {cooperatives.length === 0 && <option value="">Aucune coopérative dans le référentiel</option>}
                  {partnerName && !cooperatives.some((c) => c.nom === partnerName) && (
                    <option value={partnerName}>{partnerName}</option>
                  )}
                  {cooperatives.map((c) => (
                    <option key={c.id} value={c.nom}>
                      {c.nom}{c.gare_rattachement ? ` (Gare ${c.gare_rattachement})` : ""}
                    </option>
                  ))}
                </select>
                {cooperatives.length === 0 && (
                  <p className="text-[11px] text-amber-700 mt-1">
                    Ajoutez les coopératives dans Référentiel &gt; Partenaires (type Coopérative).
                  </p>
                )}
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block uppercase tracking-wider mb-1">
                  Numéro de Récépissé Officiel (Obligatoire)
                </label>
                <input
                  data-cy="outsource-ref-input"
                  type="text"
                  placeholder="Ex: COT-88291"
                  value={partnerReference}
                  onChange={(e) => setPartnerReference(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-bold border border-slate-300 rounded-xl focus:outline-none focus:border-purple-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-700 block uppercase tracking-wider mb-1">
                    N° de Voiture / Immatriculation
                  </label>
                  <input
                    data-cy="outsource-plate-input"
                    type="text"
                    placeholder="Ex: 1234 TAB / N° 14"
                    value={vehiclePlate}
                    onChange={(e) => setVehiclePlate(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-bold border border-slate-300 rounded-xl focus:outline-none focus:border-purple-500"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 block uppercase tracking-wider mb-1">
                    Coordonnées Chauffeur (Nom & Tél)
                  </label>
                  <input
                    data-cy="outsource-driver-input"
                    type="text"
                    placeholder="Ex: Rakoto 034 11 222 33"
                    value={driverContact}
                    onChange={(e) => setDriverContact(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-bold border border-slate-300 rounded-xl focus:outline-none focus:border-purple-500"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block uppercase tracking-wider mb-1">
                  Frais de Fret Payés en Gare (Ariary)
                </label>
                <input
                  data-cy="outsource-fee-input"
                  type="number"
                  step="500"
                  value={partnerFee}
                  onChange={(e) => setPartnerFee(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs font-bold border border-slate-300 rounded-xl focus:outline-none focus:border-purple-500"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block uppercase tracking-wider mb-1">
                  Lieu de Récupération du COD Province
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    data-cy="outsource-encaissement-siege"
                    onClick={() => setEncaissementLieu("SIEGE")}
                    className={`p-2.5 rounded-xl border text-xs font-bold text-left transition cursor-pointer ${
                      encaissementLieu === "SIEGE"
                        ? "bg-blue-50 border-blue-500 text-blue-800 ring-2 ring-blue-500/20"
                        : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    🏢 Au Siège (Caisse)
                    <span className="block text-[10px] font-normal text-slate-500 mt-0.5">
                      Paiement direct au Siège / Virement
                    </span>
                  </button>
                  <button
                    type="button"
                    data-cy="outsource-encaissement-vendeur"
                    onClick={() => setEncaissementLieu("DIRECT_VENDEUR")}
                    className={`p-2.5 rounded-xl border text-xs font-bold text-left transition cursor-pointer ${
                      encaissementLieu === "DIRECT_VENDEUR"
                        ? "bg-indigo-50 border-indigo-500 text-indigo-800 ring-2 ring-indigo-500/20"
                        : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    🏪 Par l'expéditeur
                    <span className="block text-[10px] font-normal text-slate-500 mt-0.5">
                      Répartition COD / frais définie ci-dessous
                    </span>
                  </button>
                  <button
                    type="button"
                    data-cy="outsource-encaissement-livreur"
                    onClick={() => setEncaissementLieu("LIVREUR")}
                    className={`p-2.5 rounded-xl border text-xs font-bold text-left transition cursor-pointer ${
                      encaissementLieu === "LIVREUR"
                        ? "bg-emerald-50 border-emerald-500 text-emerald-800 ring-2 ring-emerald-500/20"
                        : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    🛵 Par le Livreur
                    <span className="block text-[10px] font-normal text-slate-500 mt-0.5">
                      Le livreur / navette encaisse et décharge
                    </span>
                  </button>
                </div>
                {encaissementLieu === "DIRECT_VENDEUR" && (
                  <div className="mt-2 space-y-1.5" data-cy="outsource-vendor-collection-split">
                    {[
                      { value: "COD_SEUL", title: "Expéditeur encaisse le COD" },
                      { value: "FRAIS_SEUL", title: "Expéditeur encaisse les frais" },
                      { value: "TOUT_VENDEUR", title: "Expéditeur encaisse tout" },
                    ].map((split) => (
                      <button
                        key={split.value}
                        type="button"
                        onClick={() => setRepartitionVendeur(split.value as typeof repartitionVendeur)}
                        className={`w-full px-2.5 py-2 rounded-lg border text-left text-[11px] font-bold transition ${
                          repartitionVendeur === split.value
                            ? "bg-indigo-100 border-indigo-400 text-indigo-950"
                            : "bg-white border-indigo-100 text-slate-700 hover:bg-indigo-50"
                        }`}
                      >
                        {split.title}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-purple-50/80 p-3 rounded-xl border border-purple-200 text-purple-900 text-[11px] leading-relaxed">
                <strong>💡 Preuves d'Embarquement Province :</strong> Le numéro de récépissé, l'immatriculation du
                taxi-brousse et le contact du chauffeur constituent la preuve formelle transmise au client destinataire.
                Le lieu d'encaissement sélectionné détermine ensuite la part COD / frais à remettre au quai.
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={closeModal}
                className="px-4 py-2 font-bold text-xs text-slate-600 hover:bg-slate-100 rounded-xl transition"
              >
                Annuler
              </button>
              <button
                data-cy="btn-confirm-outsource"
                type="button"
                onClick={submitPointage}
                disabled={isSubmitting}
                className="px-5 py-2.5 bg-purple-600 hover:bg-purple-700 text-white font-black text-xs rounded-xl shadow-lg transition flex items-center gap-1.5"
              >
                <Building2 className="w-4 h-4" />
                Valider la Sous-Traitance
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL 5: RÉASSIGNATION ================= */}
      {activeModal === "REASSIGN" && targetParcel && (
        <div
          data-cy="modal-reassign"
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in"
        >
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-5 animate-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3">
              <div className="p-3 bg-blue-100 text-blue-700 rounded-xl">
                <Truck className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-black text-lg text-slate-800">
                  {targetParcel.status === "EN_COURS"
                    ? "👑 Réassignation d'Urgence Terrain (Super Admin)"
                    : isReturnToDepot
                    ? "Remise au bureau (retour au dépôt)"
                    : "Réassignation de Colis"}
                </h3>
                <p className="text-xs text-slate-500">
                  Colis BDR-{targetParcel.tracking_number} • {targetParcel.recipient_name}
                </p>
              </div>
            </div>

            <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-1 text-xs">
              <p className="text-slate-600">
                <strong>Destinataire :</strong> {targetParcel.recipient_name} (
                {targetParcel.recipient_phone_formatted || targetParcel.recipient_phone})
              </p>
              <p className="text-slate-600 truncate">
                <strong>Adresse :</strong> {targetParcel.delivery_address}
              </p>
              <p className="text-slate-600">
                <strong>Statut actuel :</strong>{" "}
                <span className="font-bold text-blue-700">{targetParcel.status}</span>
              </p>
            </div>

            {isReturnToDepot ? (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">
                Le colis sera retiré de sa tournée et repassera au statut <strong>EN_DEPOT</strong>. Il ne sera
                pas réassigné : il faudra le redispatcher plus tard.
              </p>
            ) : (
            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-700 block uppercase tracking-wider">
                Nouveau Coursier d'Affectation
              </label>
              <select
                data-cy="reassign-courier-select"
                value={reassignTargetCourierId}
                onChange={(e) => setReassignTargetCourierId(Number(e.target.value))}
                className="w-full px-3 py-2.5 text-xs font-bold border border-slate-300 rounded-xl focus:outline-none focus:border-blue-500 bg-white"
              >
                <option value="">-- Choisir un coursier --</option>
                {couriers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.vehicle_type})
                  </option>
                ))}
              </select>
            </div>
            )}

            {targetParcel.status === "EN_COURS" && !isReturnToDepot && (
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-amber-700 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5" />
                  Motif Circonstancié d'Urgence (Obligatoire)
                </label>
                <input
                  data-cy="reassign-reason-input"
                  type="text"
                  value={reassignReason}
                  onChange={(e) => setReassignReason(e.target.value)}
                  placeholder="Ex: Panne de moto, accident, renfort quai..."
                  className="w-full px-3 py-2 text-xs border border-amber-300 rounded-xl focus:outline-none focus:border-amber-500"
                />
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={closeModal}
                className="px-4 py-2 font-bold text-xs text-slate-600 hover:bg-slate-100 rounded-xl transition"
              >
                Annuler
              </button>
              <button
                data-cy="btn-confirm-reassign"
                type="button"
                onClick={submitPointage}
                disabled={isSubmitting || (!isReturnToDepot && !reassignTargetCourierId)}
                className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-black text-xs rounded-xl shadow-lg transition flex items-center gap-1.5"
              >
                <Truck className="w-4 h-4" />
                {isReturnToDepot ? "Confirmer la remise au bureau" : "Confirmer la Réassignation"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL 6: CONFIRMATION SUPPRESSION COLIS (SUPERVISEUR & SUPER ADMIN) ================= */}
      {deleteConfirmModal?.isOpen && (
        <div
          data-cy="modal-delete-confirm-tracking"
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in"
        >
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3">
              <div className="p-3 bg-rose-100 text-rose-700 rounded-xl">
                <Trash2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-black text-lg text-slate-800">
                  {deleteConfirmModal.isBulk
                    ? `Supprimer ${selectedTrackingParcelIds.length} colis ?`
                    : `Supprimer le colis ?`}
                </h3>
                <p className="text-xs text-slate-500">
                  Action réservée aux profils Superviseur et Super Admin
                </p>
              </div>
            </div>

            <div className="space-y-3">
              {deleteConfirmModal.isBulk ? (
                <div>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    Êtes-vous sûr de vouloir supprimer définitivement les{" "}
                    <strong className="text-rose-700 font-bold">{selectedTrackingParcelIds.length} colis sélectionnés</strong> ?
                  </p>
                  <p className="text-[11px] text-slate-500 mt-2 bg-slate-50 p-3 rounded-xl border border-slate-200">
                    Cette action est <strong>irréversible</strong>. Les colis, leurs encaissements et historiques associés seront définitivement effacés de la base de données.
                  </p>
                </div>
              ) : deleteConfirmModal.parcel ? (
                <div>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    Êtes-vous sûr de vouloir supprimer définitivement le colis{" "}
                    <strong className="font-mono text-blue-700 font-bold">
                      BDR-{deleteConfirmModal.parcel.tracking_number}
                    </strong>{" "}
                    destiné à <strong>{deleteConfirmModal.parcel.recipient_name}</strong> ?
                  </p>
                  <div className="text-[11px] text-slate-600 mt-2 bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-1">
                    <div><strong>Adresse :</strong> {deleteConfirmModal.parcel.delivery_address}</div>
                    <div><strong>Montant COD :</strong> {deleteConfirmModal.parcel.total_to_collect?.toLocaleString()} Ar</div>
                    <div><strong>Statut actuel :</strong> <span className="font-bold text-slate-800">{deleteConfirmModal.parcel.status}</span></div>
                    <div><strong>Axe :</strong> {deleteConfirmModal.parcel.axis}</div>
                  </div>
                  <p className="text-[11px] text-rose-600 font-bold mt-2">
                    ⚠️ Cette suppression est immédiate et irréversible.
                  </p>
                </div>
              ) : null}
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeleteConfirmModal(null)}
                className="px-4 py-2 font-bold text-xs text-slate-600 hover:bg-slate-100 rounded-xl transition disabled:opacity-50"
              >
                Annuler
              </button>
              <button
                data-cy="btn-confirm-delete-tracking"
                type="button"
                disabled={isDeleting}
                onClick={() => {
                  if (deleteConfirmModal.isBulk) {
                    handleConfirmBulkDelete();
                  } else if (deleteConfirmModal.parcel) {
                    handleConfirmDeleteSingle(deleteConfirmModal.parcel);
                  }
                }}
                className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-black text-xs rounded-xl shadow-lg transition flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                {isDeleting ? "Suppression en cours..." : "Supprimer définitivement"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL PRIORITÉ 9: MODIFICATION LIEU ET FRAIS SELON STATUT ================= */}
      {editLocationModal.isOpen && editLocationModal.parcel && (
        <div
          data-cy="modal-edit-location-fee"
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in"
        >
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-5 animate-in zoom-in-95 duration-150">
            {/* Header */}
            <div className="flex items-start justify-between border-b border-slate-100 pb-4">
              <div className="flex items-center gap-3">
                <div
                  className={`p-3 rounded-xl ${
                    editLocationModal.parcel.status === "EN_COURS"
                      ? "bg-blue-100 text-blue-700"
                      : "bg-amber-100 text-amber-700"
                  }`}
                >
                  <MapPin className="w-6 h-6" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-black text-lg text-slate-800">
                      {editLocationModal.parcel.status === "EN_COURS"
                        ? "Modifier Lieu & Tarif"
                        : "Modifier Lieu de Livraison"}
                    </h3>
                    <span
                      className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                        editLocationModal.parcel.status === "EN_COURS"
                          ? "bg-blue-100 text-blue-800 border border-blue-200"
                          : "bg-amber-100 text-amber-800 border border-amber-200"
                      }`}
                    >
                      {editLocationModal.parcel.status === "EN_COURS" ? "En cours de livraison" : "En dépôt"}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Colis <strong className="font-mono text-blue-700">BDR-{editLocationModal.parcel.tracking_number}</strong> • Destinataire : {editLocationModal.parcel.recipient_name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCloseEditModal}
                className="text-slate-400 hover:text-slate-600 transition p-1 rounded-lg hover:bg-slate-100"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            {/* Error banner */}
            {editError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs font-semibold flex items-center gap-2 animate-in fade-in">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{editError}</span>
              </div>
            )}

            {/* Form Fields */}
            <div className="space-y-4">
              {/* Field 1: Delivery Address */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5 flex items-center justify-between">
                  <span>Lieu / Adresse de livraison</span>
                  <span className="text-[11px] font-normal text-slate-400">
                    Axe actuel : <strong className="text-slate-700">{editLocationModal.parcel.axis}</strong>
                  </span>
                </label>
                <input
                  data-cy="input-edit-address"
                  type="text"
                  value={editAddressInput}
                  onChange={(e) => {
                    setEditAddressInput(e.target.value);
                    // Une fois l'axe choisi à la main, la détection ne le remplace plus
                    setEditAxisInfo((prev) =>
                      prev.manual ? prev : { ...detectEditAxis(e.target.value, prev.axis), manual: false }
                    );
                  }}
                  placeholder="Ex: Analakely, Itaosy Cité, Ankorondrano..."
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-800 transition"
                />
                {/* Axe : détecté automatiquement, modifiable */}
                <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="block text-[11px] font-bold text-slate-600">
                    Type de destination
                    <select
                      data-cy="select-edit-dest-mode"
                      value={editAxisInfo.mode}
                      onChange={(e) => {
                        const mode = e.target.value as "URBAIN" | "PROVINCE";
                        setEditAxisInfo((prev) => ({ ...prev, mode, gare: mode === "URBAIN" ? "" : prev.gare }));
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm bg-white"
                    >
                      <option value="URBAIN">Ville (9 axes)</option>
                      <option value="PROVINCE">Province (gare / coopérative)</option>
                    </select>
                  </label>
                  {editAxisInfo.mode === "PROVINCE" ? (
                    <label className="block text-[11px] font-bold text-slate-600">
                      Gare / coopérative (règle l&apos;axe : {editAxisInfo.axis || "—"})
                      <select
                        data-cy="select-edit-gare"
                        value={editAxisInfo.gare}
                        onChange={(e) => {
                          const g = adminGares.find((x) => x.nom === e.target.value);
                          setEditAxisInfo((prev) => ({ ...prev, gare: e.target.value, axis: g?.axe_code || prev.axis, manual: true }));
                        }}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm bg-white"
                      >
                        <option value="">-- Choisir une gare --</option>
                        <optgroup label="🏢 Gares Routières">
                          {adminGares.filter((g) => g.type === "gare").map((g) => (
                            <option key={g.id} value={g.nom}>{g.nom}</option>
                          ))}
                        </optgroup>
                        <optgroup label="🚌 Coopératives">
                          {adminGares.filter((g) => g.type === "cooperative").map((g) => (
                            <option key={g.id} value={g.nom}>{g.nom}</option>
                          ))}
                        </optgroup>
                      </select>
                    </label>
                  ) : (
                    <label className="block text-[11px] font-bold text-slate-600">
                      Axe de livraison
                      <select
                        data-cy="select-edit-axis"
                        value={editAxisInfo.axis}
                        onChange={(e) => setEditAxisInfo((prev) => ({ ...prev, axis: e.target.value, gare: "", manual: true }))}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm bg-white"
                      >
                        {adminAxes.filter((a) => !a.code.startsWith("AXE_PROV")).map((a) => (
                          <option key={a.code} value={a.code}>{a.libelle || a.code}</option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 mt-1 flex items-center gap-1">
                  💡 <span>L&apos;axe est détecté automatiquement selon le lieu saisi ; vous pouvez le changer dans la liste.</span>
                </p>
              </div>

              {/* Field 2: Delivery Fee */}
              <div className="pt-2 border-t border-slate-100">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    {editLocationModal.parcel.status === "EN_COURS" ? (
                      <span className="text-emerald-700">Frais de livraison (Ajustable)</span>
                    ) : (
                      <span className="text-slate-600 flex items-center gap-1">
                        <Lock className="w-3.5 h-3.5 text-amber-600" />
                        Frais de livraison (Verrouillés)
                      </span>
                    )}
                  </span>
                  <span className="text-xs font-black text-blue-700">
                    {editLocationModal.parcel.status === "EN_COURS"
                      ? `${Number(editFeeInput).toLocaleString()} Ar`
                      : `${(editLocationModal.parcel.delivery_fee ?? 3000).toLocaleString()} Ar`}
                  </span>
                </label>

                {editLocationModal.parcel.status === "EN_COURS" ? (
                  <div className="space-y-2">
                    <input
                      data-cy="input-edit-fee"
                      type="number"
                      step={500}
                      min={0}
                      value={editFeeInput}
                      onChange={(e) => setEditFeeInput(Number(e.target.value))}
                      className="w-full px-3.5 py-2.5 text-sm bg-emerald-50/50 border border-emerald-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 font-bold text-emerald-900 transition"
                    />

                    {/* Quick tariff pills */}
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-semibold text-slate-500">Tarifs rapides :</span>
                      {[
                        { label: "3 000 Ar (CUA)", val: 3000 },
                        { label: "4 000 Ar (Couronne)", val: 4000 },
                        { label: "5 000 Ar (Périphérie)", val: 5000 },
                      ].map((preset) => (
                        <button
                          key={preset.val}
                          type="button"
                          onClick={() => setEditFeeInput(preset.val)}
                          className={`px-2.5 py-1 text-xs rounded-lg font-bold transition border ${
                            editFeeInput === preset.val
                              ? "bg-emerald-600 text-white border-emerald-600 shadow-xs"
                              : "bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200"
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>

                    <div className="p-2.5 bg-blue-50 border border-blue-200 rounded-xl text-blue-800 text-[11px] leading-relaxed">
                      ⚡ <strong>En cours de livraison</strong> : Le client a changé d&apos;adresse pendant la course. Vous pouvez ajuster les frais selon la nouvelle zone convenue.
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between px-3.5 py-2.5 bg-slate-100 border border-slate-200 rounded-xl text-slate-500 text-sm font-semibold select-none">
                      <span className="flex items-center gap-2">
                        <Lock className="w-4 h-4 text-amber-600" />
                        <span>{(editLocationModal.parcel.delivery_fee ?? 3000).toLocaleString()} Ar</span>
                      </span>
                      <span className="text-[11px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
                        Verrouillé au dépôt
                      </span>
                    </div>

                    <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 text-[11px] leading-relaxed">
                      🔒 <strong>Règle métier (Priorité 9)</strong> : Tant que le colis est <em>En dépôt</em>, les frais restent verrouillés (3 000 Ar standard). Le tarif ne pourra être réajusté que si le colis passe <em>En cours de livraison</em>.
                    </div>
                  </div>
                )}
              </div>

              {/* Field 3: Memo / Note */}
              <div className="pt-2 border-t border-slate-100">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  📝 Note / Mémo interne (Optionnel)
                </label>
                <textarea
                  data-cy="input-edit-memo"
                  rows={2}
                  value={editMemoInput}
                  onChange={(e) => setEditMemoInput(e.target.value)}
                  placeholder="Ex: Instruction spécifique client, code porte, consigne fragile..."
                  className="w-full px-3.5 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500 font-medium text-slate-800 transition"
                />
              </div>

              {/* Summary box */}
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs space-y-1">
                <div className="flex items-center justify-between text-slate-600">
                  <span>Marchandise :</span>
                  <span className="font-bold">{(editLocationModal.parcel.merchandise_amount ?? 0).toLocaleString()} Ar</span>
                </div>
                <div className="flex items-center justify-between text-slate-600">
                  <span>Frais de livraison :</span>
                  <span className="font-bold">
                    {(editLocationModal.parcel.status === "EN_COURS"
                      ? Number(editFeeInput)
                      : (editLocationModal.parcel.delivery_fee ?? 3000)
                    ).toLocaleString()}{" "}
                    Ar
                  </span>
                </div>
                <div className="flex items-center justify-between pt-1 border-t border-slate-200 font-black text-slate-900 text-sm">
                  <span>Nouveau Total COD à encaisser :</span>
                  <span className="text-emerald-700">
                    {(
                      (editLocationModal.parcel.merchandise_amount ?? 0) +
                      (editLocationModal.parcel.status === "EN_COURS"
                        ? Number(editFeeInput)
                        : (editLocationModal.parcel.delivery_fee ?? 3000))
                    ).toLocaleString()}{" "}
                    Ar
                  </span>
                </div>
              </div>
            </div>

            {/* Actions */}
            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
              <button
                type="button"
                disabled={isSubmittingEdit}
                onClick={handleCloseEditModal}
                className="px-4 py-2 font-bold text-xs text-slate-600 hover:bg-slate-100 rounded-xl transition disabled:opacity-50"
              >
                Annuler
              </button>
              <button
                data-cy="btn-confirm-save-location-fee"
                type="button"
                disabled={isSubmittingEdit}
                onClick={handleSaveEdit}
                className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-black text-xs rounded-xl shadow-lg transition flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                {isSubmittingEdit ? "Enregistrement..." : "Enregistrer les modifications"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Audit & Traceability Modal */}
      {bulkEncaissementOuvert && (
        <BulkEncaissementModal
          parcels={bulkEncaissable}
          exclus={bulkEncaissableTous.length - bulkEncaissable.length}
          onClose={() => setBulkEncaissementOuvert(false)}
          onDone={async ({ ok, echecs }) => {
            setBulkEncaissementOuvert(false);
            setSelectedTrackingParcelIds((prev) => prev.filter((id) => !ok.includes(id)));
            setFeedbackMessage({
              type: echecs.length ? "error" : "success",
              text: `${ok.length} colis encaissés.` + (echecs.length ? ` Échec : ${echecs.join(" ; ")}` : ""),
            });
            await loadData();
          }}
        />
      )}

      <ParcelHistoryModal
        parcel={historyModalParcel}
        isOpen={Boolean(historyModalParcel)}
        onClose={() => setHistoryModalParcel(null)}
      />
    </div>
  );
}
