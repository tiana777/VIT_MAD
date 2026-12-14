"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import * as XLSX from "xlsx";
import {
  UploadCloud,
  CheckCircle,
  AlertTriangle,
  FileSpreadsheet,
  RefreshCw,
  Sparkles,
  Camera,
  Image as ImageIcon,
  Key,
  Download,
  FileDown,
  Building2,
  AlertCircle,
  X,
  PlusCircle,
  Trash2,
} from "lucide-react";
import { detectMalagasyPhone } from "../../lib/phone";
import { detectAxisClient, isProvinceDestination, registerDynamicGare, syncMasterZones, appliquerConfigDetection, trouverGareProvince, trouverGareOuVille } from "../../lib/axis";
import {
  fetchVendors,
  fetchAxes,
  fetchMasterZones,
  createVendor,
  createMasterZone,
  createParcelBatch,
  recognizeManifestAI,
  parseManifestTextAI,
  AIRecognizedParcel,
  fetchDetectionConfig,
} from "../../lib/api";
import { OperatorBadge } from "../../components/OperatorBadge";
import { AxisBadge } from "../../components/AxisBadge";
import { getTodayDateString } from "../../lib/date";
import { choisirGare, GareCandidate } from "../../lib/provinceGares";
import { FluxType, LogisticAxis, Vendor } from "../../types";
import { useDateTravail } from "@/context/DateTravailContext";

interface ParsedParcelRow {
  index: number;
  trackingNumber?: string;
  recipientName: string;
  recipientPhone: string;
  phoneNormalized: string;
  operator: string | null;
  isValidPhone: boolean;
  deliveryAddress: string;
  designation?: string;
  axis: LogisticAxis;
  isFallbackAxis?: boolean;
  gareProvince?: string;
  /** Gares / coopératives qui desservent la ville : toutes proposées, une seule à choisir */
  gareCandidates?: GareCandidate[];
  photoId?: string;
  fluxType: FluxType;
  merchandiseAmount: number;
  deliveryFee: number;
  totalToCollect: number;
  observation?: string;
  hasErrors: boolean;
  errorDetail?: string;
}

export default function ImportPage() {
  const [activeMode, setActiveMode] = useState<"csv" | "ai_vision">("csv");
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [provinceGares, setProvinceGares] = useState<{ id: number; nom: string; type: string; axe_code?: string }[]>([]);
  const [axesList, setAxesList] = useState<
    { code: string; libelle: string; type_axe?: string; tarif_livraison?: number; zones_details?: { nom: string; type?: string; axe_code?: string; tarif_livraison?: number; destinations?: string }[] }[]
  >([]);
  const [selectedVendorId, setSelectedVendorId] = useState<number>(0);
  const [customSenderName, setCustomSenderName] = useState<string>("");
  // Date de travail (barre du haut) : date de réception des colis importés
  const { dateTravail } = useDateTravail();
  const [deliveryDate, setDeliveryDate] = useState<string>(() => getTodayDateString());
  useEffect(() => {
    setDeliveryDate((d) => (d < dateTravail ? dateTravail : d));
  }, [dateTravail]);
  const [parsedRows, setParsedRows] = useState<ParsedParcelRow[]>([]);
  const [isImporting, setIsImporting] = useState(false);
  const [importSuccess, setImportSuccess] = useState<any[] | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Aperçu : 5 colis visibles, les suivants défilent dans la liste (la photo reste fixe)
  const NB_COLIS_VISIBLES = 5;
  const previewScrollRef = useRef<HTMLDivElement>(null);
  const [previewMaxHeight, setPreviewMaxHeight] = useState<number | null>(null);
  const aiFileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const isSenderSpecified = customSenderName.trim().length > 0;
  const [isCreateSenderModalOpen, setIsCreateSenderModalOpen] = useState(false);
  const [newSenderPhone, setNewSenderPhone] = useState("");
  const [newSenderAddress, setNewSenderAddress] = useState("");
  const [isCreatingSender, setIsCreatingSender] = useState(false);
  const [isCreateZoneModalOpen, setIsCreateZoneModalOpen] = useState(false);
  const [zoneTargetRowIndex, setZoneTargetRowIndex] = useState<number | null>(null);
  const [newZoneName, setNewZoneName] = useState("");
  const [newZoneType, setNewZoneType] = useState<"quartier" | "gare" | "cooperative">("quartier");
  const [newZoneAxis, setNewZoneAxis] = useState<string>("AXE_CENTRE_1");
  const [newZoneFee, setNewZoneFee] = useState(3000);
  const [newZoneDestinations, setNewZoneDestinations] = useState("");
  const [isCreatingZone, setIsCreatingZone] = useState(false);
  const [unknownGares, setUnknownGares] = useState<{ name: string; axis: string; type: string }[]>([]);
  const [isCreateGareModalOpen, setIsCreateGareModalOpen] = useState(false);
  const [isCreatingGare, setIsCreatingGare] = useState(false);
  const isKnownSender = vendors.some(
    (v) => v.nom.toLowerCase().trim() === customSenderName.trim().toLowerCase()
  );

  // Detect unknown gares/cooperatives in parsed rows
  const detectUnknownGares = async (rows: ParsedParcelRow[]) => {
    const garePattern = /gare\s+([a-zà-ÿ\-]+)/i;
    const coopPattern = /(?:coop|coopérative|cooperative)\s+([a-zà-ÿ\-]+)/i;
    const detected: { name: string; axis: string; type: string }[] = [];
    const existingNames = new Set<string>();

    for (const row of rows) {
      const addr = row.deliveryAddress || "";
      const gareMatch = addr.match(garePattern);
      const coopMatch = addr.match(coopPattern);
      const name = gareMatch?.[1] || coopMatch?.[1];
      if (name) {
        const fullName = (gareMatch ? "Gare " : "Coopérative ") + name.charAt(0).toUpperCase() + name.slice(1);
        if (!existingNames.has(fullName.toLowerCase())) {
          existingNames.add(fullName.toLowerCase());
          detected.push({
            name: fullName,
            axis: row.axis,
            type: gareMatch ? "GARE" : "COOPERATIVE",
          });
        }
      }
    }

    if (detected.length > 0) {
      // Check which ones don't exist in referential
      const { fetchPartners } = await import("../../lib/api");
      const partners = await fetchPartners();
      const existingPartnerNames = new Set(partners.map((p: any) => p.nom.toLowerCase()));
      const unknown = detected.filter((g) => !existingPartnerNames.has(g.name.toLowerCase()));
      if (unknown.length > 0) {
        setUnknownGares(unknown);
        setIsCreateGareModalOpen(true);
        return false; // Block import until gares are created
      }
    }
    return true;
  };

  // AI Vision states (support multi-photos)
  interface AIImageItem {
    id: string;
    base64: string;
    name: string;
  }
  const [aiImages, setAiImages] = useState<AIImageItem[]>([]);
  const [selectedPhotoId, setSelectedPhotoId] = useState<string | null>(null);
  const [isAnalyzingAI, setIsAnalyzingAI] = useState(false);
  const [aiStatusMessage, setAiStatusMessage] = useState<{
    type: "success" | "error" | "info";
    engine?: string;
    model?: string;
    text: string;
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
    estimated_cost_usd?: number;
  } | null>(null);

  // Mots-clés et gares de détection d'axe, lus depuis la base
  useEffect(() => {
    fetchDetectionConfig().then((cfg) => {
      if (cfg) appliquerConfigDetection(cfg);
    });
  }, []);

  useEffect(() => {
    fetchVendors().then((data) => {
      setVendors(data);
    });
    fetchAxes().then((data) => {
      if (Array.isArray(data)) {
        setAxesList(data);
        syncMasterZones((data as typeof axesList).flatMap((axis) =>
          (axis.zones_details || []).map((zone) => ({
            ...zone,
            axe_code: zone.axe_code || axis.code,
          }))
        ));
      }
    });
    // Liste complète des zones avec les villes desservies par chaque gare / coopérative
    fetchMasterZones().then((zones) => {
      if (Array.isArray(zones)) {
        syncMasterZones(zones);
        setProvinceGares(zones.filter((z: any) => z.type === "gare" || z.type === "cooperative"));
      }
    });
  }, []);

  const getAxisTarif = (axisCode: string): number => {
    const found = axesList.find((a) => a.code === axisCode);
    if (!found) return 0;
    if (typeof found.tarif_livraison === "number" && found.tarif_livraison > 0) {
      return found.tarif_livraison;
    }
    const zoneTarif = found.zones_details?.find((z) => typeof z.tarif_livraison === "number" && z.tarif_livraison > 0)?.tarif_livraison;
    return zoneTarif || 0;
  };

  const isProvinceAxis = (axisCode: string): boolean => {
    const axis = axesList.find((a) => a.code === axisCode);
    return axis?.type_axe?.toUpperCase() === "PROVINCE" || axisCode.toUpperCase().includes("PROV");
  };

  const handleSenderBlur = () => {
    const name = customSenderName.trim();
    if (!name) return;
    const match = vendors.find((v) => v.nom.toLowerCase().trim() === name.toLowerCase());
    if (match) {
      setSelectedVendorId(match.id);
    } else {
      setSelectedVendorId(0);
      setIsCreateSenderModalOpen(true);
    }
  };

  const handleCreateSender = async () => {
    const name = customSenderName.trim();
    if (!name) return;
    setIsCreatingSender(true);
    try {
      const created = await createVendor({
        nom: name,
        type_expediteur: "CYBERMARCHAND",
        telephone: newSenderPhone.trim() || undefined,
        adresse: newSenderAddress.trim() || undefined,
        modalite_paiement: "COMPTANT",
      });
      setVendors((prev) => [...prev, created]);
      setSelectedVendorId(created.id);
      setCustomSenderName(created.nom);
      setIsCreateSenderModalOpen(false);
      setNewSenderPhone("");
      setNewSenderAddress("");
    } catch (err: any) {
      alert(err.message || "Erreur lors de la création de l'expéditeur.");
    } finally {
      setIsCreatingSender(false);
    }
  };

  // Gare / coopérative d'un colis PROVINCE : gare citée -> choisie ; ville desservie par plusieurs -> toutes proposées
  const infosGare = (adresse: string, axeParDefaut: LogisticAxis, estProvince: boolean) => {
    if (!estProvince) return { axis: axeParDefaut, gareProvince: undefined, gareCandidates: [] as GareCandidate[] };
    const choix = choisirGare(adresse, provinceGares as any);
    const zone = choix.choisie ? provinceGares.find((g) => g.nom === choix.choisie) : undefined;
    return {
      axis: (zone?.axe_code as LogisticAxis) || axeParDefaut,
      gareProvince: choix.choisie ?? undefined,
      gareCandidates: choix.candidates,
    };
  };

  // Changement de gare / coopérative sur une ligne : le colis reste de type PROVINCE
  const updateRowGare = (rowIndex: number, gareNom: string) => {
    const gare = provinceGares.find((g) => g.nom === gareNom);
    if (!gare || !gare.axe_code) return;
    setParsedRows((prev) =>
      prev.map((r) =>
        r.index === rowIndex
          ? {
              ...r,
              axis: gare.axe_code as LogisticAxis,
              isFallbackAxis: false,
              gareProvince: gare.nom,
              fluxType: "PROVINCE",
              deliveryFee: 0,
              merchandiseAmount: 0,
              totalToCollect: 0,
            }
          : r
      )
    );
  };

  // Affectation en lot d'une gare / coopérative de Tana à des colis province (même liste que la réception)
  const applyGareToIndexes = (indexes: number[], gareNom: string) => {
    const gare = provinceGares.find((g) => g.nom === gareNom);
    if (!gare || !gare.axe_code) return;
    const axe = gare.axe_code as LogisticAxis;
    applyAxisToIndexes(indexes, axe);
    const cibles = new Set(indexes);
    setParsedRows((prev) =>
      prev.map((r) => (cibles.has(r.index) ? { ...r, gareProvince: gare.nom } : r))
    );
  };

  // Changement d'axe en lot pour un groupe de colis (ex. tous les colis province)
  const applyAxisToIndexes = (indexes: number[], newAxis: LogisticAxis) => {
    const newFee = getAxisTarif(newAxis);
    const cibles = new Set(indexes);
    setParsedRows((prev) =>
      prev.map((r) =>
        cibles.has(r.index)
          ? {
              ...r,
              axis: newAxis,
              isFallbackAxis: false,
              fluxType: "PROVINCE",
              deliveryFee: newFee,
              totalToCollect: r.merchandiseAmount + newFee,
            }
          : r
      )
    );
  };

  const updateRowAxis = (rowIndex: number, newAxis: LogisticAxis) => {
    const newFee = getAxisTarif(newAxis);
    setParsedRows((prev) =>
      prev.map((r) =>
        r.index === rowIndex
          ? {
              ...r,
              axis: newAxis,
              isFallbackAxis: false,
              fluxType: (isProvinceAxis(newAxis) || isProvinceDestination(r.deliveryAddress)) ? "PROVINCE" : "COD",
              deliveryFee: newFee,
              totalToCollect: r.merchandiseAmount + newFee,
            }
          : r
      )
    );
  };

  const handleOpenAddZoneModal = (row: ParsedParcelRow) => {
    setZoneTargetRowIndex(row.index);
    setNewZoneName(row.deliveryAddress.trim());
    setNewZoneType("quartier");
    setNewZoneAxis(row.axis || "AXE_CENTRE_1");
    setNewZoneFee(row.deliveryFee || getAxisTarif(row.axis) || 3000);
    setNewZoneDestinations("");
    setIsCreateZoneModalOpen(true);
  };

  // Ajout d'une nouvelle gare / coopérative depuis une ligne province
  const handleOpenAddGareModal = (row: ParsedParcelRow) => {
    handleOpenAddZoneModal(row);
    setNewZoneType("gare");
  };

  const handleCreateZone = async () => {
    const cleanName = newZoneName.trim();
    if (!cleanName || !newZoneAxis) return;
    setIsCreatingZone(true);
    try {
      const created = await createMasterZone({
        nom: cleanName,
        axe_code: newZoneAxis,
        type: newZoneType,
        tarif_livraison: newZoneFee,
        destinations: newZoneDestinations.trim() || undefined,
      });

      registerDynamicGare({
        name: created.nom || cleanName,
        axis: newZoneAxis as LogisticAxis,
        type: newZoneType,
        fee: created.tarif_livraison || newZoneFee,
        destinations: newZoneDestinations.trim() || undefined,
      });

      const estGareProvince = newZoneType === "gare" || newZoneType === "cooperative";
      if (estGareProvince) {
        setProvinceGares((prev) => [
          ...prev.filter((g) => g.nom !== (created.nom || cleanName)),
          { id: created.id, nom: created.nom || cleanName, type: newZoneType, axe_code: newZoneAxis },
        ]);
      }

      setParsedRows((prev) =>
        prev.map((row) => {
          const addressMatches = row.deliveryAddress.trim().toLowerCase() === cleanName.toLowerCase();
          if (estGareProvince && row.index === zoneTargetRowIndex) {
            return {
              ...row,
              axis: newZoneAxis as LogisticAxis,
              isFallbackAxis: false,
              gareProvince: created.nom || cleanName,
              fluxType: "PROVINCE" as FluxType,
              merchandiseAmount: 0,
              deliveryFee: 0,
              totalToCollect: 0,
            };
          }
          if (addressMatches || row.index === zoneTargetRowIndex) {
            const isProvince = isProvinceAxis(newZoneAxis) || isProvinceDestination(row.deliveryAddress);
            const fluxType: FluxType = isProvince ? "PROVINCE" : "COD";
            const mAmount = isProvince ? 0 : row.merchandiseAmount;
            const fee = isProvince ? 0 : (created.tarif_livraison || newZoneFee);
            return {
              ...row,
              axis: newZoneAxis as LogisticAxis,
              isFallbackAxis: false,
              fluxType,
              merchandiseAmount: mAmount,
              deliveryFee: fee,
              totalToCollect: mAmount + fee,
            };
          }
          return row;
        })
      );
      setIsCreateZoneModalOpen(false);
      alert(`Quartier « ${cleanName} » ajouté à l'axe ${newZoneAxis}.`);
    } catch (err: any) {
      alert(err.message || "Erreur lors de l'ajout du quartier à l'axe.");
    } finally {
      setIsCreatingZone(false);
    }
  };

  const updateRowMerchandise = (rowIndex: number, amount: number) => {
    const safeAmount = Math.max(0, Number.isFinite(amount) ? amount : 0);
    setParsedRows((prev) =>
      prev.map((r) =>
        r.index === rowIndex
          ? {
              ...r,
              merchandiseAmount: safeAmount,
              totalToCollect: safeAmount + r.deliveryFee,
            }
          : r
      )
    );
  };

  const updateRowFee = (rowIndex: number, fee: number) => {
    const safeFee = Math.max(0, Number.isFinite(fee) ? fee : 0);
    setParsedRows((prev) =>
      prev.map((r) =>
        r.index === rowIndex
          ? {
              ...r,
              deliveryFee: safeFee,
              totalToCollect: r.merchandiseAmount + safeFee,
            }
          : r
      )
    );
  };

  const deleteRow = (rowIndex: number) => {
    setParsedRows((prev) =>
      prev
        .filter((r) => r.index !== rowIndex)
        .map((r, idx) => ({ ...r, index: idx + 1 }))
    );
  };

  const updateRowTrackingNumber = (rowIndex: number, trackingNumber: string) => {
    setParsedRows((prev) =>
      prev.map((r) => (r.index === rowIndex ? { ...r, trackingNumber } : r))
    );
  };

  const updateRowRecipientName = (rowIndex: number, recipientName: string) => {
    setParsedRows((prev) =>
      prev.map((r) => (r.index === rowIndex ? { ...r, recipientName } : r))
    );
  };

  const updateRowRecipientPhone = (rowIndex: number, rawPhone: string) => {
    const phoneDetect = detectMalagasyPhone(rawPhone);
    setParsedRows((prev) =>
      prev.map((r) => {
        if (r.index !== rowIndex) return r;
        const hasErrors = !phoneDetect.isValid;
        const errorDetail = phoneDetect.errorMessage || (hasErrors ? "Numéro malgache invalide" : undefined);
        return {
          ...r,
          recipientPhone: rawPhone,
          phoneNormalized: phoneDetect.cleaned,
          operator: phoneDetect.operator,
          isValidPhone: phoneDetect.isValid,
          hasErrors,
          errorDetail,
        };
      })
    );
  };

  const updateRowDeliveryAddress = (rowIndex: number, deliveryAddress: string) => {
    const axisDetect = detectAxisClient(deliveryAddress || "Antananarivo");
    setParsedRows((prev) =>
      prev.map((r) => {
        if (r.index !== rowIndex) return r;
        const gareA = trouverGareOuVille(deliveryAddress || "");
        const prov = gareA !== null || isProvinceAxis(axisDetect.axis) || isProvinceDestination(deliveryAddress || "");
        const mAmount = prov ? 0 : r.merchandiseAmount;
        const fee = prov ? 0 : (r.deliveryFee > 0 ? r.deliveryFee : axisDetect.fee);
        return {
          ...r,
          deliveryAddress,
          isFallbackAxis: axisDetect.isFallback,
          ...infosGare(deliveryAddress || "", gareA ? gareA.axis : axisDetect.axis, prov),
          fluxType: prov ? "PROVINCE" : "COD",
          merchandiseAmount: mAmount,
          deliveryFee: fee,
          totalToCollect: mAmount + fee,
        };
      })
    );
  };

  const updateRowDesignation = (rowIndex: number, designation: string) => {
    setParsedRows((prev) =>
      prev.map((r) => (r.index === rowIndex ? { ...r, designation } : r))
    );
  };

  const updateRowObservation = (rowIndex: number, observation: string) => {
    setParsedRows((prev) =>
      prev.map((r) => (r.index === rowIndex ? { ...r, observation } : r))
    );
  };

  // Convert extracted AI parcels into ParsedParcelRow
  // Saisie par texte collé : le texte, même désordonné, est analysé par Claude puis traité comme une photo
  const [texteIAImport, setTexteIAImport] = useState("");
  const [isAnalysingTexte, setIsAnalysingTexte] = useState(false);

  const analyserTexteImport = async () => {
    if (!texteIAImport.trim()) return;
    setIsAnalysingTexte(true);
    setAiStatusMessage(null);
    setImportSuccess(null);
    setImportError(null);
    try {
      const res = await parseManifestTextAI(texteIAImport);
      if (res.parcels && res.parcels.length > 0) {
        processExtractedItems(res.parcels);
        setAiStatusMessage({
          type: "success",
          engine: res.engine,
          model: res.model,
          text: res.message || `${res.count} colis extraits du texte.`,
          prompt_tokens: res.prompt_tokens,
          completion_tokens: res.completion_tokens,
          total_tokens: res.total_tokens,
          estimated_cost_usd: res.estimated_cost_usd,
        });
        setTexteIAImport("");
      } else {
        setAiStatusMessage({ type: "error", text: "Claude n'a trouvé aucun colis dans ce texte." });
      }
    } catch (e: any) {
      setAiStatusMessage({ type: "error", text: e.message || "Erreur lors de l'analyse du texte" });
    } finally {
      setIsAnalysingTexte(false);
    }
  };

  const processExtractedItems = (items: (AIRecognizedParcel & { photoId?: string })[]) => {
    const rows: ParsedParcelRow[] = items.map((item, idx) => {
      const rawPhone = item.recipient_phone || "";
      const phoneDetect = detectMalagasyPhone(rawPhone);
      const axisDetect = detectAxisClient(item.delivery_address || "Antananarivo");
      // Type de colis : axe / mots-clés de la base, ou classement de Claude (PROVINCE) si la ville n'est pas connue
      const gareAi = trouverGareOuVille(item.delivery_address || "");
      const isProvince =
        gareAi !== null ||
        isProvinceAxis(axisDetect.axis) ||
        isProvinceDestination(item.delivery_address || "") ||
        (item.zone || "").toUpperCase() === "PROVINCE";
      const fluxType: FluxType = isProvince ? "PROVINCE" : "COD";
      // Province: COD=0 et frais=0 (à récupérer auprès de l'expéditeur)
      const merchandiseAmount = isProvince ? 0 : (item.merchandise_amount || 0);
      const fee = isProvince ? 0 : (item.delivery_fee && item.delivery_fee > 0 ? item.delivery_fee : axisDetect.fee);

      let hasErrors = false;
      let errorDetail: string | undefined;

      if (!phoneDetect.isValid) {
        hasErrors = true;
        errorDetail = phoneDetect.errorMessage || "Numéro malgache invalide";
      }

      return {
        index: idx + 1,
        trackingNumber: item.tracking_number,
        recipientName: item.recipient_name || "Client",
        recipientPhone: rawPhone,
        phoneNormalized: phoneDetect.cleaned,
        operator: phoneDetect.operator,
        isValidPhone: phoneDetect.isValid,
        deliveryAddress: item.delivery_address || "Antananarivo",
        photoId: item.photoId,
        isFallbackAxis: axisDetect.isFallback,
        ...infosGare(item.delivery_address || "", gareAi ? gareAi.axis : axisDetect.axis, isProvince),
        fluxType,
        merchandiseAmount,
        deliveryFee: fee,
        totalToCollect: merchandiseAmount + fee,
        observation: item.observation || "Reconnaissance IA Manifeste",
        hasErrors,
        errorDetail,
      };
    });

    setParsedRows(rows);
  };

  // Traitement Multi-Images IA
  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!isSenderSpecified) return;
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const filesArray = Array.from(files);
    filesArray.forEach((file) => {
      const reader = new FileReader();
      reader.onload = (event) => {
        const base64 = event.target?.result as string;
        if (base64) {
          setAiImages((prev) => [
            ...prev,
            {
              id: `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
              base64,
              name: file.name,
            },
          ]);
          setAiStatusMessage(null);
        }
      };
      reader.readAsDataURL(file);
    });
    // Réinitialiser le champ pour permettre de ré-uploader le même fichier si besoin
    e.target.value = "";
  };

  const handleRemoveImage = (id: string) => {
    setAiImages((prev) => prev.filter((img) => img.id !== id));
  };

  const handleClearAllImages = () => {
    setAiImages([]);
  };

  const handleRunAIRecognition = async () => {
    if (aiImages.length === 0) {
      alert("Veuillez d'abord sélectionner une ou plusieurs photos / scans de bordereau.");
      return;
    }

    setIsAnalyzingAI(true);
    setAiStatusMessage(null);
    setImportSuccess(null);
    setImportError(null);
    try {
      // Une photo après l'autre : chaque colis reçoit l'identifiant de sa photo
      const tousLesColis: (AIRecognizedParcel & { photoId?: string })[] = [];
      const erreurs: string[] = [];
      let dernierRes: any = null;
      let tokensTotal = 0;
      let coutTotal = 0;
      for (let i = 0; i < aiImages.length; i++) {
        const img = aiImages[i];
        setAiStatusMessage({ type: "info", text: `Analyse de la photo ${i + 1}/${aiImages.length}...` });
        try {
          const res = await recognizeManifestAI({ imagesBase64: [img.base64] });
          dernierRes = res;
          tokensTotal += res.total_tokens || 0;
          coutTotal += res.estimated_cost_usd || 0;
          (res.parcels || []).forEach((p) => tousLesColis.push({ ...p, photoId: img.id }));
        } catch (err: any) {
          erreurs.push(`photo ${i + 1} : ${err.message || "erreur"}`);
        }
      }

      if (tousLesColis.length > 0) {
        processExtractedItems(tousLesColis);
        setAiStatusMessage({
          type: erreurs.length > 0 ? "error" : "success",
          engine: dernierRes?.engine,
          model: dernierRes?.model,
          text:
            `${tousLesColis.length} colis extraits depuis ${aiImages.length} photo(s).` +
            (erreurs.length > 0 ? ` À relancer : ${erreurs.join(" ; ")}` : ""),
          total_tokens: tokensTotal,
          estimated_cost_usd: coutTotal,
        });
      } else {
        setAiStatusMessage({
          type: erreurs.length > 0 ? "error" : "info",
          text: erreurs.length > 0
            ? `Échec : ${erreurs.join(" ; ")}`
            : "Aucun colis n'a pu être extrait des documents fournis.",
        });
      }
    } catch (e: any) {
      setAiStatusMessage({
        type: "error",
        text: e.message || "Erreur lors de la reconnaissance IA.",
      });
    } finally {
      setIsAnalyzingAI(false);
    }
  };

  // Parsing 2D Array from Excel (xlsx/xls) or CSV
  const parseRowsFrom2DArray = (data: any[][]) => {
    if (!data || data.length === 0) return;

    // Filter out rows where all cells are empty
    const cleaned = data.filter(
      (r) => r && r.some((c) => c !== undefined && c !== null && String(c).trim() !== "")
    );
    if (cleaned.length === 0) return;

    // Detect header row keywords
    const firstRow = cleaned[0].map((c) => String(c || "").trim().toLowerCase());
    let hasHeader = false;
    let colName = 0;
    let colPhone = 1;
    let colAddress = 2;
    let colMerch = 3;
    let colFee = 4;
    let colObs = -1;
    let colDesignation = -1;

    const keywords = [
      "nom", "destinataire", "client", "contact", "tel", "telephone",
      "phone", "lieu", "adresse", "prix", "montant", "marchandise", "cod",
      "frais", "tarif", "fee", "designation", "désignation", "observation", "remarque", "note"
    ];

    if (firstRow.some((cell) => keywords.some((k) => cell.includes(k)))) {
      hasHeader = true;
      firstRow.forEach((cell, idx) => {
        if (cell.includes("tel") || cell.includes("contact") || cell.includes("phone")) colPhone = idx;
        else if (cell.includes("lieu") || cell.includes("adresse") || cell.includes("quartier") || cell.includes("repere") || cell.includes("destination")) colAddress = idx;
        else if (cell.includes("designation") || cell.includes("désignation")) colDesignation = idx;
        else if (cell === "cod" || cell.includes("cod") || cell.includes("prix") || cell.includes("marchandise") || cell.includes("montant") || cell.includes("article") || cell.includes("valeur")) colMerch = idx;
        else if (cell === "fee" || cell.includes("fee") || cell.includes("frais") || cell.includes("tarif") || cell.includes("port") || cell.includes("livraison")) colFee = idx;
        else if (cell.includes("remarque") || cell.includes("obs") || cell.includes("note") || cell.includes("instruction")) colObs = idx;
        else if (cell.includes("nom") || cell.includes("destinataire") || cell.includes("client")) colName = idx;
      });
    }

    const parseNumber = (val: any) => {
      if (typeof val === "number") return val;
      if (!val) return 0;
      return parseInt(String(val).replace(/[^\d]/g, ""), 10) || 0;
    };

    const startIndex = hasHeader ? 1 : 0;
    const parsed: ParsedParcelRow[] = [];

    for (let i = startIndex; i < cleaned.length; i++) {
      const row = cleaned[i];
      if (row.length < 2) continue;

      const recipientName = String(row[colName] || "Client").trim();
      const rawPhone = String(row[colPhone] || "").trim();
      const address = String(row[colAddress] || "Antananarivo").trim();

      const rawMerch = colMerch >= 0 ? parseNumber(row[colMerch]) : 0;
      const phoneDetect = detectMalagasyPhone(rawPhone);
      const axisDetect = detectAxisClient(address);
      const parsedFee = colFee >= 0 ? parseNumber(row[colFee]) : 0;
      const rawFee = parsedFee > 0 ? parsedFee : getAxisTarif(axisDetect.axis);
      const gareEx = trouverGareOuVille(address);
      const isProvinceRow = gareEx !== null || isProvinceAxis(axisDetect.axis) || isProvinceDestination(address);
      const fluxType: FluxType = isProvinceRow ? "PROVINCE" : "COD";

      let hasErrors = false;
      let errorDetail: string | undefined;

      if (!phoneDetect.isValid) {
        hasErrors = true;
        errorDetail = phoneDetect.errorMessage || "Numéro malgache invalide";
      }

      parsed.push({
        index: parsed.length + 1,
        recipientName: recipientName || "Client",
        recipientPhone: rawPhone,
        phoneNormalized: phoneDetect.cleaned,
        operator: phoneDetect.operator,
        isValidPhone: phoneDetect.isValid,
        deliveryAddress: address,
        designation: colDesignation >= 0 && row[colDesignation] ? String(row[colDesignation]).trim() : undefined,
        isFallbackAxis: axisDetect.isFallback,
        ...infosGare(address, gareEx ? gareEx.axis : axisDetect.axis, isProvinceRow),
        fluxType,
        merchandiseAmount: rawMerch,
        deliveryFee: rawFee,
        totalToCollect: rawMerch + rawFee,
        observation: colObs >= 0 && row[colObs] ? String(row[colObs]).trim() : undefined,
        hasErrors,
        errorDetail,
      });
    }

    setParsedRows(parsed);
  };

  // Traitement universel de fichier Excel (.xlsx, .xls) et texte (.csv, .tsv, .txt)
  const processUploadedFile = (file: File) => {
    if (!isSenderSpecified) {
      alert("Veuillez renseigner le nom de l'expéditeur avant de charger un fichier.");
      return;
    }
    setFileName(file.name);
    setImportSuccess(null);
    setImportError(null);

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const buffer = event.target?.result as ArrayBuffer;
        // XLSX.read handles both binary xlsx/xls and csv text seamlessly!
        const workbook = XLSX.read(buffer, { type: "array" });
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        const data = XLSX.utils.sheet_to_json<any[]>(worksheet, { header: 1 });
        parseRowsFrom2DArray(data);
      } catch (err: any) {
        alert(`Erreur de lecture du fichier : ${err.message}`);
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processUploadedFile(file);
    }
  };

  // Drag & drop handlers
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!isSenderSpecified) return;
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (!isSenderSpecified) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      processUploadedFile(file);
    }
  };

  // Génération et téléchargement d'un modèle Excel .xlsx prêt à l'emploi
  const downloadExcelTemplate = () => {
    const templateData = [
      {
        "Destinataire": "Rasoa Nirina",
        "Telephone": "034 12 345 67",
        "Adresse": "Itaosy Cité Seimad",
        "Designation": "Robe de soirée en soie",
        "Marchandise": 45000,
        "Frais": 5000,
        "Observation": "Appeler avant de livrer - Matin",
      },
      {
        "Destinataire": "Rakoto Jean",
        "Telephone": "032 11 223 34",
        "Adresse": "Besarety près pharmacie",
        "Designation": "Chaussures et accessoires",
        "Marchandise": 65000,
        "Frais": 4000,
        "Observation": "Boutique cosmétique au RDC",
      },
      {
        "Destinataire": "Randria Paul",
        "Telephone": "033 44 556 67",
        "Adresse": "Gare Routière Ambodivona vers Tamatave",
        "Designation": "Panier artisanal",
        "Marchandise": 120000,
        "Frais": 10000,
        "Observation": "Expédition province Cotisse",
      },
      {
        "Destinataire": "Mme Voahangy",
        "Telephone": "038 99 887 76",
        "Adresse": "Antanimena carrefour Batpro",
        "Designation": "Colis fragile",
        "Marchandise": 30000,
        "Frais": 4000,
        "Observation": "Colis fragile",
      },
      {
        "Destinataire": "Société Alpha Tech",
        "Telephone": "034 77 889 90",
        "Adresse": "Ankorondrano Immeuble FIT",
        "Designation": "Matériel informatique",
        "Marchandise": 85000,
        "Frais": 5000,
        "Observation": "Paiement chèque ou espèces",
      },
    ];

    const ws = XLSX.utils.json_to_sheet(templateData);
    ws["!cols"] = [
      { wch: 22 },
      { wch: 18 },
      { wch: 40 },
      { wch: 32 },
      { wch: 14 },
      { wch: 10 },
      { wch: 32 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Modèle Colis TMS");
    XLSX.writeFile(wb, "modele_import_colis_tms_express.xlsx");
  };

  const validRows = parsedRows.filter((r) => !r.hasErrors);
  const errorRows = parsedRows.filter((r) => r.hasErrors);

  const handleResetImport = () => {
    setImportSuccess(null);
    setImportError(null);
    setParsedRows([]);
    setFileName(null);
    setAiImages([]);
    setAiStatusMessage(null);
    setCustomSenderName("");
    setSelectedVendorId(0);
    setIsDragging(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
    if (aiFileInputRef.current) {
      aiFileInputRef.current.value = "";
    }
  };

  const handleCancelImport = () => {
    setParsedRows([]);
    setFileName(null);
    setImportSuccess(null);
    setImportError(null);
    setAiImages([]);
    setAiStatusMessage(null);
    setIsDragging(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
    if (aiFileInputRef.current) {
      aiFileInputRef.current.value = "";
    }
  };

  // Hauteur de la liste = en-tête + 5 premiers colis (les lignes n'ont pas toutes la même hauteur)
  useEffect(() => {
    const mesurer = () => {
      const zone = previewScrollRef.current;
      if (!zone) return;
      const entete = zone.querySelector("thead")?.getBoundingClientRect().height ?? 0;
      const lignes = Array.from(zone.querySelectorAll("tbody > tr")).slice(0, NB_COLIS_VISIBLES);
      const hauteur = lignes.reduce((total, tr) => total + tr.getBoundingClientRect().height, entete);
      setPreviewMaxHeight(lignes.length > 0 ? Math.ceil(hauteur) + 2 : null);
    };
    const frame = requestAnimationFrame(mesurer);
    window.addEventListener("resize", mesurer);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", mesurer);
    };
  }, [parsedRows, activeMode]);

  const handleConfirmImport = async () => {
    if (!isSenderSpecified || validRows.length === 0) return;

    // Colis province desservi par plusieurs gares / coopératives : un choix est obligatoire
    const sansChoix = validRows.filter(
      (r) => r.fluxType === "PROVINCE" && !r.gareProvince && (r.gareCandidates?.length ?? 0) > 1
    );
    if (sansChoix.length > 0) {
      setImportError(
        `Choisissez la gare ou la coopérative pour ${sansChoix.length} colis province (lignes ${sansChoix.map((r) => r.index).join(", ")}).`
      );
      return;
    }

    // Check for unknown gares/cooperatives first
    const canProceed = await detectUnknownGares(validRows);
    if (!canProceed) return;

    setIsImporting(true);
    setImportError(null);
    try {
      const activeVendor = vendors.find((v) => v.id === selectedVendorId);
      const senderName =
        (selectedVendorId > 0 && activeVendor ? activeVendor.nom : null) ||
        customSenderName.trim() ||
        "Cybermarchand Import Excel";

      const payload = validRows.map((r) => ({
        vendor_id: selectedVendorId > 0 ? selectedVendorId : undefined,
        sender_name: senderName,
        recipient_name: r.recipientName,
        recipient_phone: r.phoneNormalized,
        designation: r.designation,
        delivery_address: r.deliveryAddress,
        axis: r.axis,
        flux_type: r.fluxType,
        merchandise_amount: r.merchandiseAmount,
        delivery_fee: r.deliveryFee,
        // « delivery_date » n'existe pas côté serveur : la date choisie était ignorée sans erreur.
        date_reception: dateTravail,
        reschedule_date: deliveryDate || dateTravail,
        observation: r.observation || "Import Excel / CSV",
        // Gare / coopérative de départ (une seule), enregistrée sur le colis
        partner_name: r.fluxType === "PROVINCE" ? r.gareProvince || undefined : undefined,
      }));

      const results = await createParcelBatch(payload);
      setImportSuccess(results);
      setImportError(null);

      // Vider complètement la page d'import :
      setParsedRows([]);
      setFileName(null);
      setAiImages([]);
      setAiStatusMessage(null);
      setCustomSenderName("");
      setSelectedVendorId(0);
      setIsDragging(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      if (aiFileInputRef.current) {
        aiFileInputRef.current.value = "";
      }
    } catch (e: any) {
      setImportError(e.message || "Erreur lors de l'enregistrement des colis.");
      setImportSuccess(null);

      // Vider la page d'import en cas d'échec :
      setParsedRows([]);
      setFileName(null);
      setAiImages([]);
      setAiStatusMessage(null);
      setCustomSenderName("");
      setSelectedVendorId(0);
      setIsDragging(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      if (aiFileInputRef.current) {
        aiFileInputRef.current.value = "";
      }
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {importSuccess ? (
        <div
          data-testid="import-success-alert"
          className="bg-white p-8 sm:p-10 rounded-2xl border-2 border-emerald-500 shadow-xl space-y-6 text-center max-w-2xl mx-auto my-8"
        >
          <div className="w-16 h-16 mx-auto rounded-2xl bg-emerald-100 text-emerald-600 flex items-center justify-center shadow-xs">
            <CheckCircle className="w-10 h-10" />
          </div>

          <div className="space-y-2">
            <span className="px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 inline-block">
              Statut : EN_DEPOT
            </span>
            <h2 className="text-2xl font-black text-slate-900">
              Importation réussie : {importSuccess.length} colis créé{importSuccess.length > 1 ? "s" : ""} avec succès !
            </h2>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Tous les colis ont été intégrés en base au statut <strong className="text-slate-800">EN_DEPOT</strong> avec leurs numéros de BDR séquentiels.
            </p>
          </div>

          {importSuccess.length > 0 && (
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 text-left space-y-2">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                Bordereaux générés ({importSuccess.length}) :
              </span>
              <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
                {importSuccess.map((p, idx) => (
                  <span
                    key={p.id || idx}
                    className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg font-mono text-xs font-bold text-slate-800 shadow-2xs"
                  >
                    {p.tracking_number || `Colis #${p.id || idx + 1}`}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={handleResetImport}
              data-testid="new-import-btn"
              className="inline-flex items-center gap-2 px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-bold text-sm rounded-xl shadow-md transition-all cursor-pointer"
            >
              <PlusCircle className="w-4 h-4" /> Nouvelle importation
            </button>
            <Link
              href="/dispatch"
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-sm rounded-xl border border-slate-300 transition-all"
            >
              Aller au Dispatching →
            </Link>
          </div>
        </div>
      ) : importError ? (
        <div
          data-testid="import-error-alert"
          className="bg-white p-8 sm:p-10 rounded-2xl border-2 border-rose-500 shadow-xl space-y-6 text-center max-w-2xl mx-auto my-8"
        >
          <div className="w-16 h-16 mx-auto rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center shadow-xs">
            <AlertCircle className="w-10 h-10" />
          </div>

          <div className="space-y-2">
            <span className="px-3 py-1 rounded-full text-xs font-bold bg-rose-100 text-rose-800 border border-rose-300 inline-block">
              Erreur d&apos;importation
            </span>
            <h2 className="text-2xl font-black text-slate-900">
              Échec de l&apos;importation
            </h2>
            <div className="p-4 bg-rose-50 rounded-xl border border-rose-200 text-rose-800 text-xs font-semibold text-left max-w-md mx-auto">
              <p className="font-bold mb-1">Détail de l&apos;erreur :</p>
              <p>{importError}</p>
            </div>
          </div>

          <div className="flex items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={handleResetImport}
              data-testid="retry-import-btn"
              className="inline-flex items-center gap-2 px-6 py-2.5 bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white font-bold text-sm rounded-xl shadow-md transition-all cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" /> Réessayer / Nouvelle importation
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
        <div>
          <span className="text-xs font-bold text-emerald-600 uppercase tracking-wider">
            Écran 02 • Ingestion & Reconnaissance
          </span>
          <h2 className="text-2xl font-black text-slate-900 mt-1">
            Importation & Reconnaissance de Colis
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Support natif des fichiers Excel (.xlsx, .xls), CSV, ou photos/scans par IA multimodale, avec normalisation téléphonique et routage automatique par axe.
          </p>
        </div>

        {/* Sender / Cybermarchand Selector & Creator */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-700 whitespace-nowrap">
            <Building2 className="w-4 h-4 text-emerald-600" />
            Expéditeur :
          </div>
          <input
            type="text"
            list="import-sender-suggestions"
            placeholder="Nom du Donneur d'ordre (ex: Boutique Chic, Cyber Vente...)"
            value={customSenderName}
            onBlur={handleSenderBlur}
            onChange={(e) => {
              const value = e.target.value;
              setCustomSenderName(value);
              const match = vendors.find((v) => v.nom.toLowerCase() === value.trim().toLowerCase());
              setSelectedVendorId(match?.id || 0);
            }}
            className="px-3 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-emerald-500 focus:outline-none min-w-[240px] sm:min-w-[280px]"
          />
          <datalist id="import-sender-suggestions">
            {[...vendors]
              .sort((a, b) => a.nom.localeCompare(b.nom, "fr"))
              .map((v) => <option key={v.id} value={v.nom} />)}
          </datalist>
          {isSenderSpecified && !isKnownSender && (
            <button
              type="button"
              onClick={() => setIsCreateSenderModalOpen(true)}
              aria-label="Ajouter un nouvel expéditeur"
              title="Créer cet expéditeur dans le répertoire"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2 whitespace-nowrap"
            >
              <PlusCircle className="h-4 w-4" />
              <span>Ajouter l&apos;expéditeur</span>
            </button>
          )}
          <div className="flex items-center gap-2 sm:ml-2 sm:border-l sm:border-slate-200 sm:pl-3">
            <label htmlFor="import-delivery-date" className="text-xs font-bold text-slate-700 whitespace-nowrap">
              Date de livraison :
            </label>
            <input
              id="import-delivery-date"
              type="date"
              value={deliveryDate}
              onChange={(e) => setDeliveryDate(e.target.value)}
              className="px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-800 focus:ring-2 focus:ring-emerald-500 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {!isSenderSpecified && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-800">
          Renseignez d&apos;abord l&apos;expéditeur pour activer l&apos;importation.
        </div>
      )}

      {/* Mode Switcher Tabs */}
      <div className="flex bg-slate-200/60 p-1.5 rounded-2xl max-w-lg border border-slate-300">
        <button
          onClick={() => setActiveMode("csv")}
          className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer ${
            activeMode === "csv"
              ? "bg-white text-emerald-800 shadow-sm border border-slate-200"
              : "text-slate-600 hover:text-slate-900"
          }`}
          data-cy="tab-mode-csv"
        >
          <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
          Fichier Excel (.xlsx, .xls) / CSV
        </button>
        <button
          onClick={() => setActiveMode("ai_vision")}
          className={`flex-1 py-2.5 px-4 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer ${
            activeMode === "ai_vision"
              ? "bg-white text-emerald-800 shadow-sm border border-slate-200"
              : "text-slate-600 hover:text-slate-900"
          }`}
          data-cy="tab-mode-ai"
        >
          <Sparkles className="w-4 h-4 text-emerald-600" />
          Mode IA (Scan / Photo)
        </button>
      </div>

      {/* MODE CSV / EXCEL CLASSIQUE */}
      {activeMode === "csv" && (
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`bg-white p-8 rounded-2xl border-2 border-dashed transition-all text-center space-y-4 ${!isSenderSpecified ? "opacity-40 grayscale pointer-events-none" : ""} ${
            isDragging
              ? "border-emerald-500 bg-emerald-50/30 scale-[1.01]"
              : "border-slate-300 hover:border-emerald-500"
          }`}
        >
          <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center shadow-xs">
            <UploadCloud className="w-8 h-8" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-800">
              Glissez et déposez votre fichier Excel ou CSV ici
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              Formats compatibles : <strong>.xlsx</strong>, <strong>.xls</strong>, <strong>.csv</strong>, <strong>.txt</strong> (colonnes : Destinataire, Téléphone, Adresse, Marchandise, Frais).
            </p>
            {fileName && (
              <p className="text-xs font-bold text-emerald-700 mt-2 bg-emerald-50 inline-block px-3 py-1 rounded-full border border-emerald-200">
                📄 Fichier chargé : {fileName}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <label className={`cursor-pointer px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-bold text-xs rounded-xl shadow-xs transition-all flex items-center gap-2 ${!isSenderSpecified ? "pointer-events-none opacity-50" : ""}`}>
              <FileSpreadsheet className="w-4 h-4" />
              Parcourir un Fichier Excel / CSV
              <input
                ref={fileInputRef}
                type="file"
                data-testid="file-upload-input"
                accept=".xlsx,.xls,.csv,.txt,.tsv"
                onChange={handleFileInputChange}
                className="hidden"
              />
            </label>

            <button
              type="button"
              onClick={downloadExcelTemplate}
              disabled={!isSenderSpecified}
              className="px-4 py-2.5 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs rounded-xl border border-slate-300 shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <FileDown className="w-4 h-4 text-emerald-600" />
              Télécharger Modèle Excel (.xlsx)
            </button>
          </div>
        </div>
      )}

      {/* MODE B : RECONNAISSANCE IA VISION */}
      {activeMode === "ai_vision" && (
        <div className="space-y-4">
          {/* Saisie par texte collé (liste, message, tableau, même désordonné) */}
          <div className="rounded-2xl border border-violet-200 bg-violet-50/40 p-5 space-y-2">
            <div className="text-sm font-bold text-violet-800">
              ✨ Ou collez le texte de vos colis (liste, message WhatsApp, tableau copié)
            </div>
            <p className="text-xs text-slate-500">
              Le texte peut être désordonné : Claude repère chaque destinataire, même sans mise en forme.
            </p>
            <textarea
              value={texteIAImport}
              onChange={(e) => setTexteIAImport(e.target.value)}
              disabled={isAnalysingTexte || !isSenderSpecified}
              rows={6}
              placeholder={"Ex. Rasoa 034 12 345 67 Analakely 45000 Ar\nRakoto - 032 45 678 90 - Ankorondrano en face Total, COD 30000"}
              className="w-full px-3 py-2 text-xs border border-violet-200 rounded-xl bg-white focus:outline-none focus:border-violet-500 disabled:opacity-60"
              data-testid="import-ai-text-input"
            />
            <button
              type="button"
              onClick={analyserTexteImport}
              disabled={isAnalysingTexte || !texteIAImport.trim() || !isSenderSpecified}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-violet-600 hover:bg-violet-700 text-white rounded-xl text-xs font-bold transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isAnalysingTexte ? "Analyse en cours…" : "Extraire les colis du texte"}
            </button>
          </div>

          <div className={`bg-white p-8 rounded-2xl border-2 border-dashed border-emerald-400 bg-emerald-50/20 text-center space-y-4 transition-all ${!isSenderSpecified ? "opacity-40 grayscale pointer-events-none" : ""}`}>
            <div className="w-16 h-16 mx-auto rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center shadow-xs">
              <Camera className="w-8 h-8" />
            </div>
            <div className="max-w-md mx-auto">
              <h3 className="text-base font-bold text-slate-800">
                Déposez une Photo ou un Scan Numérisé de votre Liste
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Formats acceptés : JPG, PNG, WEBP, PDF. L'IA Claude Vision analyse les colonnes, extrait les noms, téléphones malgaches (032/033/034/038), adresses et montants COD.
              </p>
            </div>

            {/* Preview images gallery if uploaded */}
            {aiImages.length > 0 && (
              <div className="max-w-2xl mx-auto space-y-2">
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-semibold text-slate-700">
                    📷 {aiImages.length} photo{aiImages.length > 1 ? "s" : ""} prête{aiImages.length > 1 ? "s" : ""} pour l'analyse
                  </span>
                  {aiImages.length > 1 && (
                    <button
                      type="button"
                      onClick={handleClearAllImages}
                      className="text-[11px] text-rose-600 hover:text-rose-800 font-medium underline cursor-pointer"
                    >
                      Tout retirer
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 p-3 bg-white rounded-xl border border-slate-300 shadow-xs max-h-64 overflow-y-auto">
                  {aiImages.map((img, idx) => (
                    <div
                      key={img.id}
                      className="group relative rounded-lg border border-slate-200 overflow-hidden bg-slate-50 flex flex-col"
                    >
                      <div className="h-24 w-full bg-slate-100 flex items-center justify-center overflow-hidden">
                        <img
                          src={img.base64}
                          alt={img.name}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                        />
                      </div>
                      <div className="p-1.5 bg-white border-t border-slate-100 flex items-center justify-between">
                        <span
                          className="text-[10px] text-slate-600 truncate max-w-[80px]"
                          title={img.name}
                        >
                          #{idx + 1} {img.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveImage(img.id)}
                          className="p-1 text-slate-400 hover:text-rose-600 rounded-full hover:bg-rose-50 transition-colors"
                          title="Supprimer cette photo"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <label className="cursor-pointer px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-bold text-xs rounded-xl shadow-xs transition-all flex items-center gap-2">
                <ImageIcon className="w-4 h-4" />
                {aiImages.length > 0 ? "Ajouter d'autres Photos / Scans" : "Sélectionner une ou plusieurs Photos"}
                <input
                  ref={aiFileInputRef}
                  type="file"
                  multiple
                  accept="image/*,application/pdf"
                  onChange={handleImageUpload}
                  className="hidden"
                  data-cy="input-ai-manifest-file"
                />
              </label>

              {aiImages.length > 0 && (
                <button
                  type="button"
                  onClick={handleRunAIRecognition}
                  disabled={isAnalyzingAI}
                  className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-sm transition-all flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                  data-cy="btn-analyze-ai"
                >
                  {isAnalyzingAI ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin text-emerald-400" />
                      Analyse de {aiImages.length} photo(s)...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4 text-emerald-400" />
                      Lancer l'Extraction IA ({aiImages.length} photo{aiImages.length > 1 ? "s" : ""})
                    </>
                  )}
                </button>
              )}
            </div>

            <div className="pt-2 text-[11px] text-slate-500">
              🔐 La clé et le modèle Claude sont configurés par l'administrateur dans « Clé API &amp; Consommation IA ».
            </div>
          </div>

          {/* AI Result notification banner */}
          {aiStatusMessage && (
            <div
              className={`p-4 rounded-xl border flex flex-col sm:flex-row items-start gap-3 text-left transition-all ${
                aiStatusMessage.type === "success"
                  ? "bg-emerald-50 border-emerald-300 text-emerald-900"
                  : aiStatusMessage.type === "error"
                  ? "bg-rose-50 border-rose-300 text-rose-900"
                  : "bg-blue-50 border-blue-300 text-blue-900"
              }`}
            >
              {aiStatusMessage.type === "error" ? (
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-rose-600" />
              ) : (
                <Sparkles className="w-5 h-5 shrink-0 mt-0.5 text-emerald-600" />
              )}
              <div className="flex-1 space-y-2">
                <div>
                  <p className="font-bold text-xs">{aiStatusMessage.text}</p>
                  {aiStatusMessage.engine && (
                    <p className="text-[11px] opacity-80 mt-0.5">
                      Moteur : <span className="font-mono font-bold">{aiStatusMessage.engine}</span> ({aiStatusMessage.model})
                    </p>
                  )}
                </div>

                {/* Tokens & Coût consommé en USD */}
                {aiStatusMessage.type === "success" &&
                  aiStatusMessage.total_tokens !== undefined &&
                  aiStatusMessage.total_tokens > 0 && (
                    <div className="mt-2.5 p-2.5 bg-slate-900 text-white rounded-xl text-xs flex flex-wrap items-center justify-between gap-3 shadow-xs">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                          ⚡ Tokens consommés
                        </span>
                        <span className="font-mono font-bold text-white text-sm">
                          {aiStatusMessage.total_tokens.toLocaleString()}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          (Prompt : {aiStatusMessage.prompt_tokens?.toLocaleString() || 0} • Sortie :{" "}
                          {aiStatusMessage.completion_tokens?.toLocaleString() || 0})
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-slate-400">Coût estimé :</span>
                        <span className="font-mono font-bold text-emerald-400 bg-slate-800 px-2.5 py-1 rounded-lg border border-slate-700">
                          ${aiStatusMessage.estimated_cost_usd?.toFixed(5) || "0.00000"} USD
                        </span>
                      </div>
                    </div>
                  )}

                {/* Si l'erreur est liée à la clé API Claude, afficher une aide guidée immédiate */}
                {aiStatusMessage.type === "error" &&
                  (aiStatusMessage.text.includes("Clé API") ||
                    aiStatusMessage.text.includes("API key") ||
                    aiStatusMessage.text.includes("400") ||
                    aiStatusMessage.text.includes("INVALID_ARGUMENT")) && (
                    <div className="bg-white/90 p-3 rounded-lg border border-rose-200 text-xs text-slate-700 space-y-2 mt-2">
                      <div className="font-bold text-slate-800 flex items-center gap-1.5">
                        <Key className="w-3.5 h-3.5 text-emerald-600" />
                        Erreur de clé API Claude
                      </div>
                      <ol className="list-decimal list-inside space-y-1 text-[11px] text-slate-600">
                        <li>
                          La clé Claude est gérée par l&apos;administrateur (menu « Clé API &amp; Consommation IA »).
                        </li>
                        <li>
                          Si l&apos;erreur persiste, prévenez l&apos;administrateur : la clé est peut-être expirée ou révoquée.
                        </li>
                      </ol>
                    </div>
                  )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Preview Table */}
      {parsedRows.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden space-y-4 p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-slate-900 text-lg">
                  Prévisualisation des Données Ingestées ({parsedRows.length} lignes)
                </h3>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                  {activeMode === "ai_vision" ? "✨ Extrait par IA" : "📊 Données Excel / CSV"}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                <span className="text-emerald-600 font-bold">{validRows.length} valides</span> •{" "}
                <span className="text-rose-600 font-bold">{errorRows.length} anomalies détectées</span>
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCancelImport}
                data-testid="cancel-import-btn"
                className="inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-bold text-rose-700 transition hover:bg-rose-100"
              >
                Annuler l&apos;import
              </button>
              <button
                onClick={handleConfirmImport}
                data-testid="confirm-import-btn"
                disabled={isImporting || validRows.length === 0}
                className="inline-flex items-center gap-2 px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-bold text-sm rounded-xl shadow-md transition-all disabled:opacity-50 cursor-pointer"
              >
                {isImporting ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" /> Importation en cours...
                  </>
                ) : (
                  <>
                    <CheckCircle className="w-4 h-4" /> Valider l&apos;Importation ({validRows.length} Colis)
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Groupe PROVINCE : compteur et changement d'axe en lot */}
          {parsedRows.some((r) => r.fluxType === "PROVINCE") && (
            <div className="flex flex-wrap items-center justify-between gap-3 bg-violet-50 border-2 border-violet-300 border-l-8 border-l-violet-600 rounded-xl px-4 py-3">
              <div className="text-sm font-black text-violet-900">
                🚌 Colis PROVINCE : {parsedRows.filter((r) => r.fluxType === "PROVINCE").length}
              </div>
              <label className="flex items-center gap-2 text-xs font-bold text-violet-900">
                Appliquer un axe à tous les colis PROVINCE :
                <select
                  defaultValue=""
                  onChange={(e) => {
                    if (!e.target.value) return;
                    applyGareToIndexes(
                      parsedRows.filter((r) => r.fluxType === "PROVINCE").map((r) => r.index),
                      e.target.value
                    );
                    e.target.value = "";
                  }}
                  className="px-2 py-1 text-xs font-semibold rounded-lg border border-violet-300 bg-white text-slate-800"
                >
                  <option value="">-- Sélectionner la Gare --</option>
                  <optgroup label="🏢 Gares Routières (➔ Axes)">
                    {provinceGares.filter((g) => g.type === "gare").map((g) => (
                      <option key={g.id} value={g.nom}>{g.nom}</option>
                    ))}
                  </optgroup>
                  <optgroup label="🚌 Coopératives (➔ Axes)">
                    {provinceGares.filter((g) => g.type === "cooperative").map((g) => (
                      <option key={g.id} value={g.nom}>{g.nom}</option>
                    ))}
                  </optgroup>
                </select>
              </label>
            </div>
          )}

          <div className="flex gap-4 items-start">
          {/* Photo du colis sélectionné (à gauche du tableau) */}
          {activeMode === "ai_vision" && (
          <div className="w-64 shrink-0 self-start">
            {(() => {
              const photo = aiImages.find((img) => img.id === selectedPhotoId);
              return photo ? (
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold text-slate-600">Photo du colis sélectionné</div>
                  <img src={photo.base64} alt={photo.name} className="w-full max-h-[68vh] object-contain rounded-lg border border-slate-300 bg-white" />
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-[11px] text-slate-500">
                  Cliquez sur une ligne pour voir sa photo.
                </div>
              );
            })()}
          </div>
          )}
          <div
            ref={previewScrollRef}
            style={{ maxHeight: previewMaxHeight ?? undefined }}
            className="flex-1 min-w-0 overflow-auto max-h-[72vh] rounded-lg border border-slate-200"
          >
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 z-10 shadow-sm">
                <tr className="bg-slate-100 text-slate-600 font-bold border-b border-slate-200">
                  <th className="py-2.5 px-3">#</th>
                  <th className="py-2.5 px-3">Statut</th>
                  <th className="py-2.5 px-3">Réf / BDR (Éditable)</th>
                  <th className="py-2.5 px-3">Destinataire (Éditable)</th>
                  <th className="py-2.5 px-3">Téléphone Brut (Éditable)</th>
                  <th className="py-2.5 px-3">Normalisé</th>
                  <th className="py-2.5 px-3">Opérateur</th>
                  <th className="py-2.5 px-3">Adresse (Éditable)</th>
                  <th className="py-2.5 px-3">Axe</th>
                  <th className="py-2.5 px-3">Désignation (Éditable)</th>
                  <th className="py-2.5 px-3">Observation (Éditable)</th>
                  <th className="py-2.5 px-3 text-right">COD (Marchandise)</th>
                  <th className="py-2.5 px-3 text-right">Fee (Frais)</th>
                  <th className="py-2.5 px-3 text-right">Total Dû</th>
                  <th className="py-2.5 px-3 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-medium">
                {parsedRows.map((row) => (
                  <tr
                    key={row.index}
                    onClick={() => setSelectedPhotoId(row.photoId ?? null)}
                    className={
                      row.hasErrors
                        ? "bg-rose-50/70"
                        : row.fluxType === "PROVINCE"
                        ? "bg-violet-50 hover:bg-violet-100 border-l-4 border-violet-600"
                        : "hover:bg-slate-50"
                    }
                  >
                    <td className="py-2.5 px-3 font-bold text-slate-400">
                      {row.index}
                      {row.fluxType === "PROVINCE" && (
                        <span className="ml-1.5 text-[10px] font-black text-violet-800 bg-violet-200 px-1.5 py-0.5 rounded">PROVINCE</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      {row.hasErrors ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-700 bg-rose-100 px-2 py-0.5 rounded border border-rose-300">
                          <AlertTriangle className="w-3 h-3" /> {row.errorDetail}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded border border-emerald-300">
                          <CheckCircle className="w-3 h-3" /> Valide
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <input
                        type="text"
                        value={row.trackingNumber || ""}
                        onChange={(e) => updateRowTrackingNumber(row.index, e.target.value)}
                        placeholder="BDR-auto"
                        className="w-28 px-2 py-1 text-xs font-mono font-bold rounded-lg border border-slate-300 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </td>
                    <td className="py-2.5 px-3">
                      <input
                        type="text"
                        value={row.recipientName || ""}
                        onChange={(e) => updateRowRecipientName(row.index, e.target.value)}
                        placeholder="Nom destinataire"
                        className="w-32 px-2 py-1 text-xs font-bold rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </td>
                    <td className="py-2.5 px-3">
                      <input
                        type="text"
                        value={row.recipientPhone || ""}
                        onChange={(e) => updateRowRecipientPhone(row.index, e.target.value)}
                        placeholder="034..."
                        className="w-28 px-2 py-1 text-xs font-mono rounded-lg border border-slate-300 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </td>
                    <td className="py-2.5 px-3 font-mono font-bold text-slate-700">
                      {row.phoneNormalized || "---"}
                    </td>
                    <td className="py-2.5 px-3">
                      <OperatorBadge operator={row.operator as any} />
                    </td>
                    <td className="py-2.5 px-3">
                      <input
                        type="text"
                        value={row.deliveryAddress || ""}
                        onChange={(e) => updateRowDeliveryAddress(row.index, e.target.value)}
                        placeholder="Quartier / Adresse"
                        className="w-32 px-2 py-1 text-xs rounded-lg border border-slate-300 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </td>
                    <td className="py-2.5 px-3">
                      {row.isFallbackAxis && (
                        <div className="mb-1 space-y-1">
                          <div className="text-[10px] font-bold text-amber-700">Quartier non reconnu</div>
                          <button
                            type="button"
                            data-cy="add-unknown-zone-btn"
                            onClick={() => handleOpenAddZoneModal(row)}
                            className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-[10px] font-bold text-amber-800 hover:bg-amber-100"
                          >
                            <PlusCircle className="h-3 w-3" /> Ajouter à l&apos;axe
                          </button>
                        </div>
                      )}
                      {row.fluxType === "PROVINCE" ? (
                        <>
                          <div className="mb-1 text-[10px] font-bold text-violet-700">
                            🚌 {row.gareProvince
                              ? row.gareProvince
                              : (row.gareCandidates?.length ?? 0) > 1
                                ? `⚠ Choisir le transporteur (${row.gareCandidates!.length} proposés)`
                                : "Gare / coopérative à préciser"} · {row.axis}
                          </div>
                          {(row.gareCandidates?.length ?? 0) > 1 && (
                            <div className="mb-1 flex flex-wrap gap-1" data-testid={`gare-candidates-${row.index}`}>
                              {row.gareCandidates!.map((c) => {
                                const actif = row.gareProvince === c.nom;
                                return (
                                  <button
                                    key={c.nom}
                                    type="button"
                                    onClick={() => updateRowGare(row.index, c.nom)}
                                    title={c.ville ? `Dessert ${c.ville}` : undefined}
                                    className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold transition ${
                                      actif
                                        ? "border-violet-700 bg-violet-700 text-white"
                                        : "border-violet-300 bg-white text-violet-800 hover:bg-violet-50"
                                    }`}
                                  >
                                    {c.type === "gare" ? "🏢" : "🚌"} {c.nom}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                          <select
                            value={provinceGares.find((g) => g.nom === row.gareProvince)?.nom || ""}
                            onChange={(e) => updateRowGare(row.index, e.target.value)}
                            className="px-2 py-1 text-xs font-semibold rounded-lg border border-violet-300 bg-white text-slate-800"
                          >
                            <option value="">-- Gare / coopérative --</option>
                            <optgroup label="🏢 Gares Routières">
                              {provinceGares.filter((g) => g.type === "gare").map((g) => (
                                <option key={g.id} value={g.nom}>{g.nom}</option>
                              ))}
                            </optgroup>
                            <optgroup label="🚌 Coopératives">
                              {provinceGares.filter((g) => g.type === "cooperative").map((g) => (
                                <option key={g.id} value={g.nom}>{g.nom}</option>
                              ))}
                            </optgroup>
                          </select>
                          <button
                            type="button"
                            onClick={() => handleOpenAddGareModal(row)}
                            title="Ajouter une nouvelle gare ou coopérative"
                            className="mt-1 inline-flex items-center gap-1 rounded-md border border-violet-300 bg-violet-50 px-2 py-1 text-[10px] font-bold text-violet-800 hover:bg-violet-100"
                          >
                            <PlusCircle className="h-3 w-3" /> Nouvelle gare
                          </button>
                        </>
                      ) : (
                      <select
                        value={row.axis}
                        onChange={(e) => updateRowAxis(row.index, e.target.value as LogisticAxis)}
                        className="px-2 py-1 text-xs font-semibold rounded-lg border border-slate-300 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      >
                        {axesList.length > 0 ? (
                          axesList.map((a) => (
                            <option key={a.code} value={a.code}>
                              {a.libelle || a.code}
                            </option>
                          ))
                        ) : (
                          <option value={row.axis}>{row.axis}</option>
                        )}
                      </select>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <input
                        type="text"
                        value={row.designation || ""}
                        onChange={(e) => updateRowDesignation(row.index, e.target.value)}
                        placeholder="Désignation"
                        className="w-32 px-2 py-1 text-xs rounded-lg border border-slate-300 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </td>
                    <td className="py-2.5 px-3">
                      <input
                        type="text"
                        value={row.observation || ""}
                        onChange={(e) => updateRowObservation(row.index, e.target.value)}
                        placeholder="Observation"
                        className="w-36 px-2 py-1 text-xs rounded-lg border border-slate-300 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono">
                      <input
                        type="number"
                        min={0}
                        step={500}
                        value={row.merchandiseAmount}
                        onChange={(e) => updateRowMerchandise(row.index, parseInt(e.target.value, 10) || 0)}
                        className="w-24 px-2 py-1 text-right font-mono text-xs rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono">
                      <input
                        type="number"
                        min={0}
                        step={500}
                        value={row.deliveryFee}
                        onChange={(e) => updateRowFee(row.index, parseInt(e.target.value, 10) || 0)}
                        className="w-24 px-2 py-1 text-right font-mono text-xs rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-blue-700">
                      {row.totalToCollect.toLocaleString("fr-FR")} Ar
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <button
                        type="button"
                        onClick={() => deleteRow(row.index)}
                        title="Supprimer cette ligne"
                        className="p-1.5 text-rose-600 hover:bg-rose-100 rounded-lg transition"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </div>
        </div>
      )}

        </>
      )}

      {isCreateSenderModalOpen && (
        <div data-cy="create-sender-modal" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-bold text-slate-900">Créer l&apos;expéditeur</h3>
                <p className="mt-1 text-xs text-slate-500">Cet expéditeur n&apos;est pas encore enregistré.</p>
              </div>
              <button type="button" onClick={() => setIsCreateSenderModalOpen(false)} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-3 py-4">
              <label className="block text-xs font-semibold text-slate-700">
                Nom / raison sociale
                <input value={customSenderName} readOnly className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm" />
              </label>
              <label className="block text-xs font-semibold text-slate-700">
                Téléphone (facultatif)
                <input value={newSenderPhone} onChange={(e) => setNewSenderPhone(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              </label>
              <label className="block text-xs font-semibold text-slate-700">
                Adresse (facultatif)
                <input value={newSenderAddress} onChange={(e) => setNewSenderAddress(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setIsCreateSenderModalOpen(false)} className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-600">Annuler</button>
              <button type="button" onClick={handleCreateSender} disabled={isCreatingSender} className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">
                {isCreatingSender ? "Création..." : "Créer et sélectionner"}
              </button>
            </div>
          </div>
        </div>
      )}

      {isCreateZoneModalOpen && (
        <div data-cy="create-zone-modal" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-bold text-slate-900">Ajouter le quartier au référentiel</h3>
                <p className="mt-1 text-xs text-slate-500">
                  Il sera reconnu automatiquement lors des prochains imports.
                </p>
              </div>
              <button type="button" onClick={() => setIsCreateZoneModalOpen(false)} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3 py-4">
              <label className="block text-xs font-semibold text-slate-700">
                Nom du quartier / destination
                <input
                  data-cy="new-zone-name"
                  value={newZoneName}
                  onChange={(e) => setNewZoneName(e.target.value)}
                  placeholder="Ex : Ambodimita"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Axe logistique
                  <select data-cy="new-zone-axis" value={newZoneAxis} onChange={(e) => { setNewZoneAxis(e.target.value); setNewZoneFee(getAxisTarif(e.target.value) || newZoneFee); }} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm">
                    {axesList.map((axis) => (
                      <option key={axis.code} value={axis.code}>{axis.libelle || axis.code}</option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs font-semibold text-slate-700">
                  Type
                  <select data-cy="new-zone-type" value={newZoneType} onChange={(e) => setNewZoneType(e.target.value as typeof newZoneType)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm">
                    <option value="quartier">Quartier</option>
                    <option value="gare">Gare routière</option>
                    <option value="cooperative">Coopérative</option>
                  </select>
                </label>
              </div>
              <label className="block text-xs font-semibold text-slate-700">
                Frais de livraison (Ar)
                <input type="number" min={0} value={newZoneFee} onChange={(e) => setNewZoneFee(Number(e.target.value) || 0)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              </label>
              {isProvinceAxis(newZoneAxis) && (
                <label className="block text-xs font-semibold text-slate-700">
                  Villes / destinations desservies (facultatif)
                    <input
                    data-cy="new-zone-destinations"
                    value={newZoneDestinations}
                    onChange={(e) => setNewZoneDestinations(e.target.value)}
                    placeholder="Ex : Toamasina, Moramanga, Brickaville"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                  <span className="mt-1 block text-[10px] font-normal text-slate-500">Sépare les destinations par des virgules.</span>
                </label>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setIsCreateZoneModalOpen(false)} className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-600">Annuler</button>
              <button data-cy="confirm-create-zone" type="button" onClick={handleCreateZone} disabled={isCreatingZone || !newZoneName.trim() || !newZoneAxis} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">
                <PlusCircle className="h-4 w-4" />
                {isCreatingZone ? "Ajout..." : "Ajouter à l&apos;axe"}
              </button>
            </div>
          </div>
        </div>
)}

      {/* MODAL: NOUVELLES GARES/COOPERATIVES DETECTEES */}
      {isCreateGareModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Gares/Coopératives non répertoriées</h3>
                <p className="text-xs text-slate-500">Créez-les avant de continuer l'import.</p>
              </div>
            </div>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {unknownGares.map((g, idx) => (
                <div key={idx} className="flex items-center gap-3 rounded-xl border border-slate-200 p-3">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600 text-xs font-bold">
                    {g.type === "GARE" ? "🚌" : "🏢"}
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-bold text-slate-800">{g.name}</p>
                    <p className="text-[10px] text-slate-500">Axe: {g.axis}</p>
                  </div>
                  <span className="rounded-lg bg-amber-100 px-2 py-1 text-[10px] font-bold text-amber-700">
                    {g.type}
                  </span>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => { setIsCreateGareModalOpen(false); setUnknownGares([]); }} className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-600">
                Annuler
              </button>
              <button
                type="button"
                disabled={isCreatingGare}
                onClick={async () => {
                  setIsCreatingGare(true);
                  try {
                    const { createPartner } = await import("../../lib/api");
                    for (const g of unknownGares) {
                      await createPartner({ nom: g.name, type: g.type, gare_rattachement: g.name });
                    }
                    setIsCreateGareModalOpen(false);
                    setUnknownGares([]);
                    handleConfirmImport();
                  } catch (e: any) {
                    alert(`Erreur: ${e.message}`);
                  } finally {
                    setIsCreatingGare(false);
                  }
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                <PlusCircle className="h-4 w-4" />
                {isCreatingGare ? "Création..." : "Créer et continuer"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
