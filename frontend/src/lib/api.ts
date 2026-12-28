import { CompanySettings, Parcel, ParcelHistoryItem, UserItem } from "@/types";

export const getApiBaseUrl = (): string => {
  // NEXT_PUBLIC_API_URL (écrit par l'installeur dans frontend/.env.local) est prioritaire,
  // y compris dans le navigateur : Next l'intègre au build.
  const configuree = process.env.NEXT_PUBLIC_API_URL;
  if (configuree) {
    return configuree;
  }
  if (typeof window !== "undefined") {
    const host = window.location.hostname || "localhost";
    return `http://${host}:8000/api/v1`;
  }
  return "http://localhost:8000/api/v1";
};

export const API_BASE_URL = getApiBaseUrl();

export interface LoginResponse {
  access_token: string;
  token_type: string;
  role: string;
  username: string;
  nom_complet: string;
  id: number;
  assigned_flux?: string | null;
  permissions?: string[];
}

export interface CreateUserPayload {
  username: string;
  email: string;
  role: string;
  nom_complet: string;
  password: string;
  assigned_flux?: string | null;
}

export interface UpdateUserPayload {
  nom_complet?: string;
  email?: string;
  role?: string;
  password?: string;
  assigned_flux?: string | null;
  actif?: boolean;
}

export async function loginApi(username: string, password: string): Promise<LoginResponse> {
  const res = await fetch(`${getApiBaseUrl()}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.detail || "Identifiants incorrects (login ou mot de passe invalide).");
  }
  return await res.json();
}

export async function fetchCurrentUser(): Promise<UserItem | null> {
  try {
    const headers = getAuthHeaders();
    const res = await fetch(`${getApiBaseUrl()}/auth/me`, { headers });
    if (!res.ok) return null;
    return await res.json();
  } catch (e) {
    console.warn("API offline or error loading current user", e);
    return null;
  }
}

export async function fetchUsers(role?: string, includeInactive: boolean = true): Promise<UserItem[]> {
  try {
    let url = `${getApiBaseUrl()}/auth/users`;
    const params = new URLSearchParams();
    if (role && role !== "ALL") params.append("role", role);
    if (!includeInactive) params.append("include_inactive", "false");
    const qs = params.toString();
    if (qs) url += `?${qs}`;

    const headers = getAuthHeaders();
    const res = await fetch(url, { headers });
    if (!res.ok) throw new Error("Erreur lors du chargement des utilisateurs.");
    return await res.json();
  } catch (e) {
    console.warn("API offline or error loading users", e);
    return [];
  }
}

export async function createUser(payload: CreateUserPayload): Promise<UserItem> {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/auth/users`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la création de l'utilisateur.");
  }
  return await res.json();
}

export async function toggleUserStatus(userId: number): Promise<UserItem> {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/auth/users/${userId}/toggle-status`, {
    method: "PATCH",
    headers,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la modification du statut du compte.");
  }
  return await res.json();
}

export async function updateUser(userId: number, payload: UpdateUserPayload): Promise<UserItem> {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/auth/users/${userId}`, {
    method: "PATCH",
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la mise à jour de l'utilisateur.");
  }
  return await res.json();
}

export async function deleteUser(userId: number) {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/auth/users/${userId}`, {
    method: "DELETE",
    headers,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la suppression du compte.");
  }
  return await res.json();
}


export async function fetchVendors(typeExpediteur?: string) {
  try {
    const url = typeExpediteur
      ? `${getApiBaseUrl()}/master/vendors?type_expediteur=${encodeURIComponent(typeExpediteur)}`
      : `${getApiBaseUrl()}/master/vendors`;
    const res = await fetch(url, { headers: getAuthHeaders() });
    if (!res.ok) throw new Error("Erreur chargement donneurs d'ordre");
    return await res.json();
  } catch (e) {
    console.warn("API offline, using fallback vendors", e);
    const fallbacks = [
      {
        id: 1,
        nom: "Mod'Tanà Boutique",
        type_expediteur: "CYBERMARCHAND",
        telephone: "0345566778",
        contact_responsable: "Madame Voahirana",
        adresse: "Box 14, Pavillon Analakely",
        modalite_paiement: "COMPTANT",
      },
      {
        id: 2,
        nom: "Cabinet Juridique & Audit Tanà",
        type_expediteur: "ENTREPRISE",
        telephone: "0329988776",
        contact_responsable: "Maître Andry Rabemananjara",
        adresse: "Immeuble ARO, Antsakaviro",
        nif_stat: "4001234567 / 2021",
        modalite_paiement: "FACTURE_MENSUELLE",
      },
      {
        id: 3,
        nom: "Rasoamalala Hanta (Particulier)",
        type_expediteur: "PARTICULIER",
        telephone: "0331234599",
        contact_responsable: "Hanta Rasoamalala",
        adresse: "Lot IVG 34 Ambohimanarina",
        modalite_paiement: "COMPTANT",
      },
    ];
    return typeExpediteur
      ? fallbacks.filter((v) => v.type_expediteur === typeExpediteur)
      : fallbacks;
  }
}

/** Mots-clés et gares de détection d'axe et de tarif, lus depuis la base (aucune liste côté client). */
export async function fetchDetectionConfig() {
  try {
    const res = await fetch(`${getApiBaseUrl()}/master/detection-config`, { headers: getAuthHeaders() });
    if (!res.ok) throw new Error("Erreur chargement configuration de détection");
    return await res.json();
  } catch (e) {
    console.warn("Configuration de détection indisponible", e);
    return null;
  }
}

export async function fetchAxes(type_axe?: string) {
  try {
    const url = type_axe ? `${getApiBaseUrl()}/master/axes?type_axe=${encodeURIComponent(type_axe)}` : `${getApiBaseUrl()}/master/axes`;
    const res = await fetch(url, { headers: getAuthHeaders() });
    if (!res.ok) throw new Error("Erreur chargement axes");
    return await res.json();
  } catch (e) {
    console.warn("API offline, using fallback axes", e);
    return [];
  }
}

export const DEFAULT_FALLBACK_COURIERS = [
  {
    id: 1,
    name: "ANDOMOTO",
    phone: "0343375637",
    phone_formatted: "034 33 756 37",
    vehicle_type: "MOTO",
    security_deposit: 0,
    security_deposit_formatted: "0 Ar",
    max_parcels: 30,
    assigned_axis: null,
    active: true,
    today_parcels_count: 0,
    disputes_count: 0,
  },
  {
    id: 2,
    name: "ELIEMOTO",
    phone: "0346807864",
    phone_formatted: "034 68 078 64",
    vehicle_type: "MOTO",
    security_deposit: 0,
    security_deposit_formatted: "0 Ar",
    max_parcels: 30,
    assigned_axis: null,
    active: true,
    today_parcels_count: 0,
    disputes_count: 0,
  },
  {
    id: 3,
    name: "JUVENCEMOTO",
    phone: "0388597465",
    phone_formatted: "038 85 974 65",
    vehicle_type: "MOTO",
    security_deposit: 0,
    security_deposit_formatted: "0 Ar",
    max_parcels: 30,
    assigned_axis: null,
    active: true,
    today_parcels_count: 0,
    disputes_count: 0,
  },
  {
    id: 4,
    name: "ANDRYVELO",
    phone: "0344076355",
    phone_formatted: "034 40 763 55",
    vehicle_type: "VELO",
    security_deposit: 0,
    security_deposit_formatted: "0 Ar",
    max_parcels: 20,
    assigned_axis: null,
    active: true,
    today_parcels_count: 0,
    disputes_count: 0,
  },
  {
    id: 5,
    name: "TOKYVELO",
    phone: "0388432845",
    phone_formatted: "038 84 328 45",
    vehicle_type: "VELO",
    security_deposit: 0,
    security_deposit_formatted: "0 Ar",
    max_parcels: 20,
    assigned_axis: null,
    active: true,
    today_parcels_count: 0,
    disputes_count: 0,
  },
  {
    id: 6,
    name: "JULIENVELO",
    phone: "0388240514",
    phone_formatted: "038 82 405 14",
    vehicle_type: "VELO",
    security_deposit: 0,
    security_deposit_formatted: "0 Ar",
    max_parcels: 20,
    assigned_axis: null,
    active: true,
    today_parcels_count: 0,
    disputes_count: 0,
  },
  {
    id: 7,
    name: "SAFIDY 2,0VELO",
    phone: "0345122346",
    phone_formatted: "034 51 223 46",
    vehicle_type: "VELO",
    security_deposit: 0,
    security_deposit_formatted: "0 Ar",
    max_parcels: 20,
    assigned_axis: null,
    active: true,
    today_parcels_count: 0,
    disputes_count: 0,
  },
  {
    id: 8,
    name: "ELOIVELO",
    phone: "0349385277",
    phone_formatted: "034 93 852 77",
    vehicle_type: "VELO",
    security_deposit: 0,
    security_deposit_formatted: "0 Ar",
    max_parcels: 20,
    assigned_axis: null,
    active: true,
    today_parcels_count: 0,
    disputes_count: 0,
  },
  {
    id: 9,
    name: "JEAN PAVELO",
    phone: "0385578475",
    phone_formatted: "038 55 784 75",
    vehicle_type: "VELO",
    security_deposit: 0,
    security_deposit_formatted: "0 Ar",
    max_parcels: 20,
    assigned_axis: null,
    active: true,
    today_parcels_count: 0,
    disputes_count: 0,
  },
  {
    id: 10,
    name: "ALEXVELO",
    phone: "0389407368",
    phone_formatted: "038 94 073 68",
    vehicle_type: "VELO",
    security_deposit: 0,
    security_deposit_formatted: "0 Ar",
    max_parcels: 20,
    assigned_axis: null,
    active: true,
    today_parcels_count: 0,
    disputes_count: 0,
  },
  {
    id: 11,
    name: "SAFIDYMOTO",
    phone: "0349790943",
    phone_formatted: "034 97 909 43",
    vehicle_type: "MOTO",
    security_deposit: 0,
    security_deposit_formatted: "0 Ar",
    max_parcels: 30,
    assigned_axis: null,
    active: true,
    today_parcels_count: 0,
    disputes_count: 0,
  },
  {
    id: 12,
    name: "FITAHIANTSOAVELO",
    phone: "0387171829",
    phone_formatted: "038 71 718 29",
    vehicle_type: "VELO",
    security_deposit: 0,
    security_deposit_formatted: "0 Ar",
    max_parcels: 20,
    assigned_axis: null,
    active: true,
    today_parcels_count: 0,
    disputes_count: 0,
  },
  {
    id: 13,
    name: "ZIDA",
    phone: "0386083182",
    phone_formatted: "038 60 831 82",
    vehicle_type: "VELO",
    security_deposit: 0,
    security_deposit_formatted: "0 Ar",
    max_parcels: 20,
    assigned_axis: null,
    active: true,
    today_parcels_count: 0,
    disputes_count: 0,
  },
  {
    id: 14,
    name: "ROLLAND",
    phone: "0389368078",
    phone_formatted: "038 93 680 78",
    vehicle_type: "VELO",
    security_deposit: 0,
    security_deposit_formatted: "0 Ar",
    max_parcels: 20,
    assigned_axis: null,
    active: true,
    today_parcels_count: 0,
    disputes_count: 0,
  },
  {
    id: 15,
    name: "AINA",
    phone: "0332919675",
    phone_formatted: "033 29 196 75",
    vehicle_type: "VELO",
    security_deposit: 0,
    security_deposit_formatted: "0 Ar",
    max_parcels: 20,
    assigned_axis: null,
    active: true,
    today_parcels_count: 0,
    disputes_count: 0,
  },
  {
    id: 16,
    name: "ELIE 2,0",
    phone: "0350519087",
    phone_formatted: "035 05 190 87",
    vehicle_type: "VELO",
    security_deposit: 0,
    security_deposit_formatted: "0 Ar",
    max_parcels: 20,
    assigned_axis: null,
    active: true,
    today_parcels_count: 0,
    disputes_count: 0,
  },
];

export async function fetchCouriers(axis?: string, includeInactive: boolean = false) {
  try {
    let url = `${getApiBaseUrl()}/couriers`;
    const params = new URLSearchParams();
    if (axis && axis !== "ALL") params.append("axis", axis);
    if (includeInactive) params.append("include_inactive", "true");
    const qs = params.toString();
    if (qs) url += `?${qs}`;

    const headers = getAuthHeaders();
    const res = await fetch(url, { headers });
    if (!res.ok) throw new Error("Erreur chargement livreurs");
    const data = await res.json();
    return Array.isArray(data) && data.length > 0 ? data : DEFAULT_FALLBACK_COURIERS;
  } catch (e) {
    console.warn("API offline or error loading couriers, using fallback couriers", e);
    return DEFAULT_FALLBACK_COURIERS;
  }
}

export async function createCourier(payload: {
  name: string;
  phone: string;
  vehicle_type: string;
  security_deposit?: number;
  max_parcels?: number;
  assigned_axis?: string | null;
}) {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/couriers`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la création du livreur.");
  }
  return await res.json();
}

export async function updateCourierProfile(
  courierId: number,
  payload: {
    name?: string;
    phone?: string;
    vehicle_type?: string;
    security_deposit?: number;
    max_parcels?: number;
    assigned_axis?: string | null;
    active?: boolean;
  }
) {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/couriers/${courierId}`, {
    method: "PATCH",
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la mise à jour du profil du livreur.");
  }
  return await res.json();
}

export async function toggleCourierStatus(courierId: number) {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/couriers/${courierId}/toggle-status`, {
    method: "PATCH",
    headers,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la modification du statut du livreur.");
  }
  return await res.json();
}

export async function deleteCourier(courierId: number) {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/couriers/${courierId}`, {
    method: "DELETE",
    headers,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de l'archivage du livreur.");
  }
  return await res.json();
}

export async function updateCourierAxis(courierId: number, axis: string | null) {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/couriers/${courierId}/axis`, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ assigned_axis: axis }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la mise à jour de l'axe du livreur.");
  }
  return await res.json();
}

export async function updateCourierCapacity(courierId: number, maxParcels: number) {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/couriers/${courierId}/capacity`, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ max_parcels: maxParcels }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la mise à jour de la capacité du livreur.");
  }
  return await res.json();
}

export async function fetchParcels(filters?: {
  status?: string;
  axis?: string;
  date?: string;
  tour_id?: number;
  courier_id?: number;
  flux_type?: string;
  receptionniste_id?: number;
}) {
  try {
    const params = new URLSearchParams();
    if (filters?.status) params.append("status", filters.status);
    if (filters?.axis) params.append("axis", filters.axis);
    if (filters?.date) params.append("date", filters.date);
    if (filters?.tour_id !== undefined) params.append("tour_id", filters.tour_id.toString());
    if (filters?.courier_id !== undefined) params.append("courier_id", filters.courier_id.toString());
    if (filters?.flux_type) params.append("flux_type", filters.flux_type);
    if (filters?.receptionniste_id !== undefined) params.append("receptionniste_id", filters.receptionniste_id.toString());

    const url = `${getApiBaseUrl()}/parcels${params.toString() ? `?${params.toString()}` : ""}`;
    const headers = getAuthHeaders();
    const res = await fetch(url, { headers });
    if (!res.ok) throw new Error("Erreur chargement colis");
    return await res.json();
  } catch (e) {
    console.warn("API offline or error loading parcels", e);
    return [];
  }
}

export async function fetchTours(date?: string) {
  try {
    const url = date ? `${getApiBaseUrl()}/tours?date=${encodeURIComponent(date)}` : `${getApiBaseUrl()}/tours`;
    const res = await fetch(url, { headers: getAuthHeaders() });
    if (!res.ok) throw new Error("Erreur chargement tournées");
    return await res.json();
  } catch (e) {
    console.warn("API offline, using fallback tours", e);
    return [];
  }
}

export async function fetchTourDetail(tourId: number) {
  try {
    const res = await fetch(`${getApiBaseUrl()}/tours/${tourId}`, { headers: getAuthHeaders() });
    if (!res.ok) throw new Error("Erreur chargement détail de la tournée");
    return await res.json();
  } catch (e) {
    console.warn("API offline, using fallback tour detail", e);
    return null;
  }
}

function getAuthHeaders(): Record<string, string> {
  let token = typeof window !== "undefined" ? localStorage.getItem("tms_token") : null;
  const userRole = typeof window !== "undefined" ? localStorage.getItem("tms_user_role") || "SUPERVISEUR" : "SUPERVISEUR";
  const userId = typeof window !== "undefined" ? localStorage.getItem("tms_user_id") : null;
  const username = typeof window !== "undefined" ? localStorage.getItem("tms_username") : null;

  // Check if JWT token is expired, clean up automatically to avoid 401 cascade
  if (token) {
    try {
      const parts = token.split(".");
      if (parts.length === 3) {
        let payloadB64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
        const rem = payloadB64.length % 4;
        if (rem) payloadB64 += "=".repeat(4 - rem);
        const payload = JSON.parse(atob(payloadB64));
        if (payload.exp && payload.exp < Date.now() / 1000) {
          localStorage.removeItem("tms_token");
          token = null;
        }
      }
    } catch {
      localStorage.removeItem("tms_token");
      token = null;
    }
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-User-Role": userRole,
  };
  if (userId) headers["X-User-Id"] = userId;
  if (username) headers["X-Username"] = username;
  if (token) headers["Authorization"] = `Bearer ${token}`;
  return headers;
}

export async function createOrAssignTour(courierId: number, tourDate: string, parcelIds: number[]) {
  const headers = getAuthHeaders();

  const res = await fetch(`${getApiBaseUrl()}/tours`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      courier_id: courierId,
      tour_date: tourDate,
      parcel_ids: parcelIds,
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de l'assignation de la tournée.");
  }

  return await res.json();
}

export async function returnParcelToDepot(parcelId: number, options?: { reason?: string }) {
  const headers = getAuthHeaders();

  const res = await fetch(`${getApiBaseUrl()}/parcels/${parcelId}/return-depot`, {
    method: "POST",
    headers,
    body: JSON.stringify({ reason: options?.reason }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors du retour au dépôt du colis.");
  }

  return res.json();
}

export async function reassignParcel(
  parcelId: number,
  courierId: number,
  options?: { tourId?: number; tourDate?: string; reason?: string }
) {
  const headers = getAuthHeaders();

  const res = await fetch(`${getApiBaseUrl()}/parcels/${parcelId}/reassign`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      courier_id: courierId,
      tour_id: options?.tourId,
      tour_date: options?.tourDate,
      reason: options?.reason,
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la réassignation du colis.");
  }

  return await res.json();
}

export async function unassignParcelFromTour(tourId: number, parcelId: number) {
  const headers = getAuthHeaders();

  const res = await fetch(`${getApiBaseUrl()}/tours/${tourId}/unassign/${parcelId}`, {
    method: "POST",
    headers,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors du retrait du colis de la tournée.");
  }

  return await res.json();
}

export async function createParcelBatch(parcels: any[]) {
  const headers = getAuthHeaders();

  const res = await fetch(`${getApiBaseUrl()}/parcels/batch`, {
    method: "POST",
    headers,
    body: JSON.stringify({ parcels }),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.detail || "Erreur lors de l'enregistrement du lot.");
  }

  return await res.json();
}

export async function startTour(tourId: number) {
  const headers = getAuthHeaders();

  const res = await fetch(`${getApiBaseUrl()}/tours/${tourId}/start`, {
    method: "POST",
    headers,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors du démarrage de la tournée.");
  }

  return await res.json();
}

export interface UpdateParcelStatusPayload {
  status: string;
  payment_method?: string; // ESPECES, MVOLA, AIRTEL, ORANGE_MONEY
  reschedule_date?: string; // YYYY-MM-DD
  incident_reason?: string;
  partner_name?: string;
  partner_reference?: string;
  partner_fee?: number;
  driver_contact?: string;
  vehicle_plate?: string;
  encaissement_lieu?: string;
  repartition_vendeur?: string;
  montant_encaisse_livreur?: number;
  montant_encaisse_vendeur?: number;
}

export async function updateParcelStatus(parcelId: number, payload: UpdateParcelStatusPayload) {
  const headers = getAuthHeaders();

  const res = await fetch(`${getApiBaseUrl()}/parcels/${parcelId}/status`, {
    method: "PATCH",
    headers,
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la mise à jour du statut du colis.");
  }

  return await res.json();
}

export async function updateParcelContact(
  parcelId: number,
  payload: {
    recipient_phone?: string;
    recipient_name?: string;
    delivery_address?: string;
    designation?: string;
    observation?: string;
    merchandise_amount?: number;
    delivery_fee?: number;
    encaissement_lieu?: string;
    frais_prepayes_vendeur?: boolean;
    /** merchandise_amount = montant réellement vendu ; le reste du COD initial est à retourner à l'expéditeur. */
    vente_partielle?: boolean;
  }
) {
  const headers = getAuthHeaders();

  const res = await fetch(`${getApiBaseUrl()}/parcels/${parcelId}/contact`, {
    method: "PATCH",
    headers,
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la mise à jour des coordonnées.");
  }

  return await res.json();
}

/** Colis province : enregistre la photo des coordonnées du chauffeur (data-URL image). */
export async function saveDriverPhoto(parcelId: number, image: string) {
  const res = await fetch(`${getApiBaseUrl()}/parcels/${parcelId}/driver-photo`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify({ image }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de l'enregistrement de la photo.");
  }
  return res.json();
}

/** Photo des coordonnées du chauffeur (data-URL) ou null. */
export async function fetchDriverPhoto(parcelId: number): Promise<string | null> {
  const res = await fetch(`${getApiBaseUrl()}/parcels/${parcelId}/driver-photo`, { headers: getAuthHeaders() });
  if (!res.ok) return null;
  const data = await res.json();
  return data.image ?? null;
}

/** Colis province : note que les coordonnées du chauffeur ont été envoyées à l'expéditeur. */
export async function markDriverSent(parcelId: number) {
  const res = await fetch(`${getApiBaseUrl()}/parcels/${parcelId}/driver-sent`, {
    method: "POST",
    headers: getAuthHeaders(),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de l'enregistrement de l'envoi.");
  }
  return res.json();
}

/** Vente partielle : confirme (au quai) que la marchandise non prise est revenue. Aucun mouvement d'argent. */
export async function confirmReturnAmount(parcelId: number) {
  const res = await fetch(`${getApiBaseUrl()}/parcels/${parcelId}/confirm-return-amount`, {
    method: "POST",
    headers: getAuthHeaders(),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la confirmation du retour de marchandise.");
  }

  return res.json();
}

/** Vente partielle : la marchandise non prise, revenue au bureau, est remise à l'expéditeur. */
export async function handBackToSender(parcelId: number) {
  const res = await fetch(`${getApiBaseUrl()}/parcels/${parcelId}/hand-back-to-sender`, {
    method: "POST",
    headers: getAuthHeaders(),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la remise à l'expéditeur.");
  }

  return res.json();
}

export interface MarkPrepaidPayload {
  prepaid_type: "ALL" | "ALL_TO_VENDOR" | "MERCHANDISE_ONLY";
  payment_method: string;
  payment_reference?: string;
}

// Édition administrateur : tous statuts sauf clôturé ; seuls les champs envoyés sont modifiés
export async function adminEditParcel(parcelId: number, payload: Record<string, any>) {
  const res = await fetch(`${getApiBaseUrl()}/parcels/${parcelId}/admin-edit`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...(getAuthHeaders() as Record<string, string>) },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la modification administrateur");
  }
  return res.json();
}

export async function updateParcelPointageNote(
  parcelId: number,
  payload: { note_pointage?: string; en_attente?: boolean }
) {
  const res = await fetch(`${getApiBaseUrl()}/parcels/${parcelId}/pointage-note`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...(getAuthHeaders() as Record<string, string>) },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de l'enregistrement du mémo de pointage");
  }
  return res.json();
}

export async function markParcelPrepaid(parcelId: number, payload: MarkPrepaidPayload) {
  const headers = getAuthHeaders();

  const res = await fetch(`${getApiBaseUrl()}/parcels/${parcelId}/prepaid`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de l'enregistrement du paiement anticipé.");
  }

  return await res.json();
}

/** Change l'axe d'un colis. Le nouveau frais de livraison est obligatoire : changer d'axe change le tarif. */
export async function overrideParcelAxis(parcelId: number, axis: string, deliveryFee: number) {
  const headers = getAuthHeaders();

  const res = await fetch(`${getApiBaseUrl()}/parcels/${parcelId}/axis`, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ axis, delivery_fee: deliveryFee }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la modification de l'axe logistique.");
  }

  return await res.json();
}

export async function deleteParcel(parcelId: number): Promise<{ success: boolean; message: string }> {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/parcels/${parcelId}`, {
    method: "DELETE",
    headers,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la suppression du colis.");
  }

  return await res.json();
}

export async function bulkDeleteParcels(parcelIds: number[]): Promise<{
  success: boolean;
  deleted_count: number;
  deleted_ids: number[];
  errors: string[];
}> {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/parcels/bulk-delete`, {
    method: "POST",
    headers,
    body: JSON.stringify({ parcel_ids: parcelIds }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la suppression groupée des colis.");
  }

  return await res.json();
}

export async function fetchParcelDetail(parcelId: number): Promise<Parcel> {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/parcels/${parcelId}`, { headers });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors du chargement du colis.");
  }
  return await res.json();
}

export async function fetchParcelHistory(parcelId: number): Promise<ParcelHistoryItem[]> {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/parcels/${parcelId}/history`, { headers });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors du chargement de l'historique.");
  }
  return await res.json();
}

export async function closeTour(
  tourId: number,
  cashAndMobileRemitted: number,
  options?: {
    cashAmount?: number;
    mobileAmount?: number;
    mobileChannel?: string;
    mobileReference?: string;
    expensesAmount?: number;
    expensesReason?: string;
  }
) {
  const headers = getAuthHeaders();
  const payload: any = {
    cash_and_mobile_remitted: cashAndMobileRemitted,
  };
  if (options) {
    if (options.cashAmount !== undefined) payload.cash_amount = options.cashAmount;
    if (options.mobileAmount !== undefined) payload.mobile_amount = options.mobileAmount;
    if (options.mobileChannel) payload.mobile_channel = options.mobileChannel;
    if (options.mobileReference) payload.mobile_reference = options.mobileReference;
    if (options.expensesAmount !== undefined) payload.expenses_amount = options.expensesAmount;
    if (options.expensesReason !== undefined) payload.expenses_reason = options.expensesReason;
  }

  const res = await fetch(`${getApiBaseUrl()}/tours/${tourId}/close`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la clôture de la tournée.");
  }

  return await res.json();
}

export async function bulkCloseCash(parcelIds: number[]) {
  const headers = getAuthHeaders();

  const res = await fetch(`${getApiBaseUrl()}/parcels/bulk-close-cash`, {
    method: "POST",
    headers,
    body: JSON.stringify({ parcel_ids: parcelIds }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la validation groupée en caisse.");
  }

  return await res.json();
}

export async function fetchDisputes(courierId?: number) {
  try {
    const headers = getAuthHeaders();
    const url = `${getApiBaseUrl()}/disputes${courierId ? `?courier_id=${courierId}` : ""}`;
    const res = await fetch(url, { headers });
    if (!res.ok) throw new Error("Erreur chargement des litiges");
    return await res.json();
  } catch (e) {
    console.warn("API offline or error loading disputes", e);
    return [];
  }
}

export async function createDispute(payload: {
  livreur_id: number;
  incident_type: string;
  initial_amount: number;
  reason: string;
  incident_date: string;
  colis_id?: number;
  tournee_id?: number;
}) {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/disputes`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la création du dossier de litige.");
  }
  return await res.json();
}

export async function repayDebt(
  debtId: number,
  amount: number,
  mode: string = "COMPTANT",
  closureDate?: string
) {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/disputes/${debtId}/repay`, {
    method: "POST",
    headers,
    body: JSON.stringify({ amount, mode, closure_date: closureDate }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de l'enregistrement de l'apurement.");
  }
  return await res.json();
}

export async function cancelDebtForceMajeure(debtId: number, policeReport: string) {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/disputes/${debtId}/force-majeure`, {
    method: "POST",
    headers,
    body: JSON.stringify({ police_report: policeReport }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de l'annulation pour force majeure.");
  }
  return await res.json();
}

export async function fetchFleetLeaderboard(period: string) {
  try {
    const headers = getAuthHeaders();
    const res = await fetch(`${getApiBaseUrl()}/couriers/scorecards/leaderboard?period=${period}`, { headers });
    if (!res.ok) throw new Error("Erreur chargement du leaderboard");
    return await res.json();
  } catch (e) {
    console.warn("API offline or error loading fleet leaderboard", e);
    return [];
  }
}

export async function createVendor(payload: {
  nom: string;
  type_expediteur: string;
  telephone?: string;
  adresse?: string;
  email?: string;
  contact_responsable?: string;
  nif_stat?: string;
  modalite_paiement: string;
}) {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/master/vendors`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la création de l'expéditeur.");
  }
  return await res.json();
}

export async function updateVendor(
  vendorId: number,
  payload: {
    nom?: string;
    type_expediteur?: string;
    telephone?: string;
    adresse?: string;
    email?: string;
    contact_responsable?: string;
    nif_stat?: string;
    modalite_paiement?: string;
    actif?: number;
  }
) {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/master/vendors/${vendorId}`, {
    method: "PATCH",
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la mise à jour de l'expéditeur.");
  }
  return await res.json();
}

export async function fetchPartners(type?: string) {
  try {
    const url = type
      ? `${getApiBaseUrl()}/master/partners?type=${encodeURIComponent(type)}`
      : `${getApiBaseUrl()}/master/partners`;
    const res = await fetch(url, { headers: getAuthHeaders() });
    if (!res.ok) throw new Error("Erreur chargement des partenaires");
    return await res.json();
  } catch (e) {
    // Pas de liste de secours : sans API, aucun partenaire n'est inventé.
    console.warn("Partenaires indisponibles (API hors ligne ?)", e);
    return [];
  }
}

export async function createPartner(payload: {
  nom: string;
  contact?: string;
  type: string;
  gare_rattachement?: string;
}) {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/master/partners`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la création du partenaire.");
  }
  return await res.json();
}

export async function updatePartner(
  partnerId: number,
  payload: {
    nom: string;
    contact?: string;
    type: string;
    gare_rattachement?: string;
  }
) {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/master/partners/${partnerId}`, {
    method: "PUT",
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la mise à jour du partenaire.");
  }
  return await res.json();
}

export async function deletePartner(partnerId: number) {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/master/partners/${partnerId}`, {
    method: "DELETE",
    headers,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la suppression du partenaire.");
  }
  return await res.json();
}

export async function createAxis(data: { code: string; libelle: string; type_axe?: string; zones?: string[] }) {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/master/axes`, {
    method: "POST",
    headers,
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la création de l'axe.");
  }
  return await res.json();
}

export async function updateAxis(
  axisId: number,
  data: { code?: string; libelle?: string; type_axe?: string; actif?: number }
) {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/master/axes/${axisId}`, {
    method: "PATCH",
    headers,
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la modification de l'axe.");
  }
  return await res.json();
}

export async function deleteAxis(axisId: number) {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/master/axes/${axisId}`, {
    method: "DELETE",
    headers,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la suppression de l'axe.");
  }
  return await res.json();
}

export async function fetchMasterZones(params?: { axe_code?: string; type?: string; search?: string }) {
  try {
    const q = new URLSearchParams();
    if (params?.axe_code) q.append("axe_code", params.axe_code);
    if (params?.type) q.append("type", params.type);
    if (params?.search) q.append("search", params.search);
    const qs = q.toString() ? `?${q.toString()}` : "";
    const res = await fetch(`${getApiBaseUrl()}/master/zones${qs}`, { headers: getAuthHeaders() });
    if (!res.ok) throw new Error("Erreur chargement zones");
    return await res.json();
  } catch (err) {
    console.warn("fetchMasterZones warning:", err);
    return [];
  }
}

export async function createMasterZone(data: {
  nom: string;
  axe_code?: string;
  axe_id?: number;
  type?: "quartier" | "gare" | "cooperative";
  tarif_livraison?: number;
  destinations?: string;
}) {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/master/zones`, {
    method: "POST",
    headers,
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de l'enregistrement de la gare/zone.");
  }
  return await res.json();
}

export async function updateMasterZone(
  zoneId: number,
  data: {
    nom: string;
    axe_code?: string;
    axe_id?: number;
    type?: "quartier" | "gare" | "cooperative";
    tarif_livraison?: number;
    destinations?: string;
  }
) {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/master/zones/${zoneId}`, {
    method: "PUT",
    headers,
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la mise à jour de la gare/zone.");
  }
  return await res.json();
}

export async function deleteMasterZone(zoneId: number) {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/master/zones/${zoneId}`, {
    method: "DELETE",
    headers,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la suppression de la gare/zone.");
  }
}

export async function addZoneToAxis(axisId: number, nom: string) {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/master/axes/${axisId}/zones`, {
    method: "POST",
    headers,
    body: JSON.stringify({ nom }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de l'ajout de la zone.");
  }
  return await res.json();
}

export async function removeZoneFromAxis(axisId: number, zoneId: number) {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/master/axes/${axisId}/zones/${zoneId}`, {
    method: "DELETE",
    headers,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors du retrait de la zone.");
  }
  return await res.json();
}

export async function fetchScorecard(courierId: number, period: string) {
  try {
    const headers = getAuthHeaders();
    const res = await fetch(`${getApiBaseUrl()}/couriers/${courierId}/scorecard?period=${period}`, { headers });
    if (!res.ok) throw new Error("Erreur chargement du scorecard");
    return await res.json();
  } catch (e) {
    console.warn("API offline or error loading scorecard", e);
    return null;
  }
}

export async function fetchPendingPayouts(vendorId?: number) {
  const headers = getAuthHeaders();
  const url = vendorId
    ? `${getApiBaseUrl()}/payouts/pending?vendor_id=${vendorId}`
    : `${getApiBaseUrl()}/payouts/pending`;
  const res = await fetch(url, { headers });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors du chargement des reversements en attente.");
  }
  return await res.json();
}

export async function fetchPendingPayoutByVendor(vendorId: number) {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/payouts/pending/${vendorId}`, { headers });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors du chargement du reversement.");
  }
  return await res.json();
}

export async function createPayout(payload: {
  vendor_id: number;
  parcel_ids: number[];
  payment_mode?: string;
  payment_reference?: string;
  notes?: string;
  indemnisation_litiges?: number;
}) {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/payouts`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la validation du reversement.");
  }
  return await res.json();
}

export async function fetchPayouts(vendorId?: number) {
  const headers = getAuthHeaders();
  const url = vendorId
    ? `${getApiBaseUrl()}/payouts?vendor_id=${vendorId}`
    : `${getApiBaseUrl()}/payouts`;
  const res = await fetch(url, { headers });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors du chargement de l'historique des reversements.");
  }
  return await res.json();
}

export async function fetchPayoutById(payoutId: number) {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/payouts/${payoutId}`, { headers });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Bordereau de reversement introuvable.");
  }
  return await res.json();
}

export async function fetchCompanySettings(): Promise<CompanySettings> {
  try {
    const res = await fetch(`${getApiBaseUrl()}/master/company-settings`, { headers: getAuthHeaders() });
    if (!res.ok) throw new Error("Erreur chargement paramètres entreprise");
    return await res.json();
  } catch (e) {
    return {
      id: 1,
      app_name: process.env.NEXT_PUBLIC_APP_NAME || "TMS EXPRESS 5.0",
      company_name: process.env.NEXT_PUBLIC_COMPANY_NAME || "VIT MAD",
      nif: process.env.NEXT_PUBLIC_COMPANY_NIF || "4001234567",
      stat: process.env.NEXT_PUBLIC_COMPANY_STAT || "52291 11 2021 0 10245",
      rcs: "RCS Antananarivo 2021 B 00123",
      cif: "0123456/DGI-J",
      address: "Tsiazotafo / Analakely, Antananarivo 101",
      phone: "+261 34 00 000 00",
      email: "contact@tmsexpress.mg",
      website: "www.tmsexpress.mg",
      currency: "MGA",
      footer_text: "Merci pour votre confiance. Envois garantis et tracés.",
    };
  }
}

export async function updateCompanySettings(data: Partial<CompanySettings>): Promise<CompanySettings> {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/master/company-settings`, {
    method: "PATCH",
    headers,
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la mise à jour des paramètres entreprise");
  }
  return await res.json();
}

export interface AIRecognizedParcel {
  tracking_number?: string;
  recipient_name: string;
  recipient_phone: string;
  delivery_address: string;
  merchandise_amount: number;
  delivery_fee: number;
  observation?: string;
  /** 'PROVINCE' ou 'TANA' selon Claude (null si inconnu) */
  zone?: string | null;
}

export interface AIRecognitionResult {
  status: string;
  engine: string;
  model: string;
  parcels: AIRecognizedParcel[];
  count: number;
  message: string;
  has_api_key: boolean;
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  estimated_cost_usd?: number;
}

export interface AIConsumptionLog {
  id: number;
  timestamp: string;
  model_name: string;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  estimated_cost_usd: number;
  status: string;
  details?: string;
}

export interface AIConsumptionData {
  status: string;
  summary: {
    total_calls: number;
    total_prompt_tokens: number;
    total_completion_tokens: number;
    total_tokens: number;
    total_cost_usd: number;
  };
  logs: AIConsumptionLog[];
}

export interface AIConfigResult {
  has_saved_key: boolean;
  masked_key: string;
  api_key: string;
  model: string;
  modeles_disponibles: string[];
  workspace_id: string;
}

export async function fetchAIConfig(): Promise<AIConfigResult> {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/manifests/ai-config`, {
    headers,
  });
  if (!res.ok) {
    return { has_saved_key: false, masked_key: "", api_key: "", model: "", modeles_disponibles: [], workspace_id: "" };
  }
  return await res.json();
}

export async function fetchAIConsumption(): Promise<AIConsumptionData> {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/manifests/ai-consumption`, {
    headers,
  });
  if (!res.ok) {
    return {
      status: "ERROR",
      summary: { total_calls: 0, total_prompt_tokens: 0, total_completion_tokens: 0, total_tokens: 0, total_cost_usd: 0 },
      logs: [],
    };
  }
  return await res.json();
}

export async function saveAIConfig(params: { apiKey?: string; model?: string; workspaceId?: string }): Promise<{
  status: string;
  message: string;
  has_saved_key: boolean;
}> {
  const headers = getAuthHeaders();
  const res = await fetch(`${getApiBaseUrl()}/manifests/ai-config`, {
    method: "POST",
    headers,
    body: JSON.stringify({ api_key: params.apiKey, model: params.model, workspace_id: params.workspaceId }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de l'enregistrement de la clé API");
  }
  return await res.json();
}

/** Extrait les colis d'un texte copié-collé (liste, message, tableau) avec Claude. */
export async function parseManifestTextAI(texte: string): Promise<AIRecognitionResult> {
  const res = await fetch(`${getApiBaseUrl()}/manifests/parse-text`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify({ texte }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de l'analyse du texte par l'IA");
  }
  return await res.json();
}

export async function recognizeManifestAI(params: {
  imageBase64?: string;
  imagesBase64?: string[];
}): Promise<AIRecognitionResult> {
  const headers = getAuthHeaders();
  const primaryImage =
    params.imageBase64 ||
    (params.imagesBase64 && params.imagesBase64.length > 0 ? params.imagesBase64[0] : undefined);

  const res = await fetch(`${getApiBaseUrl()}/manifests/recognize-ai-json`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      image_base64: primaryImage,
      images_base64: params.imagesBase64,
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Erreur lors de la reconnaissance IA du bordereau");
  }

  return await res.json();
}

// ---------------------------------------------------------------------------
// Motifs de refus / report (stockés en base, partagés par tous les postes)
// ---------------------------------------------------------------------------
export type MotifType = "refus" | "report";

async function lireMotifsReponse(res: Response, messageErreur: string): Promise<string[]> {
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || messageErreur);
  }
  return res.json();
}

export async function fetchMotifs(type: MotifType): Promise<string[]> {
  const res = await fetch(`${getApiBaseUrl()}/master/motifs/${type}`, { headers: getAuthHeaders() });
  return lireMotifsReponse(res, "Erreur lors du chargement des motifs.");
}

export async function addMotif(type: MotifType, motif: string): Promise<string[]> {
  const res = await fetch(`${getApiBaseUrl()}/master/motifs/${type}`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify({ motif }),
  });
  return lireMotifsReponse(res, "Erreur lors de l'enregistrement du motif.");
}

export async function deleteMotif(type: MotifType, motif: string): Promise<string[]> {
  const res = await fetch(
    `${getApiBaseUrl()}/master/motifs/${type}?motif=${encodeURIComponent(motif)}`,
    { method: "DELETE", headers: getAuthHeaders() }
  );
  return lireMotifsReponse(res, "Erreur lors de la suppression du motif.");
}

// ── Gestionnaire de rôles et permissions ─────────────────────────────────────

export interface PermissionCatalogue {
  code: string;
  module: string;
  libelle: string;
}

export interface RoleDetail {
  code: string;
  libelle: string;
  systeme: boolean;
  modifiable: boolean;
  nb_utilisateurs: number;
  permissions: string[];
}

async function lireReponseRole<T>(res: Response, message: string): Promise<T> {
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((typeof err.detail === "string" && err.detail) || message);
  }
  return res.json();
}

export async function fetchCataloguePermissions(): Promise<PermissionCatalogue[]> {
  const res = await fetch(`${getApiBaseUrl()}/roles/catalogue`, { headers: getAuthHeaders() });
  return lireReponseRole(res, "Impossible de charger le catalogue des permissions.");
}

export async function fetchRoles(): Promise<RoleDetail[]> {
  const res = await fetch(`${getApiBaseUrl()}/roles`, { headers: getAuthHeaders() });
  return lireReponseRole(res, "Impossible de charger les rôles.");
}

export async function creerRole(payload: { code: string; libelle: string; copier_de?: string | null }): Promise<RoleDetail> {
  const res = await fetch(`${getApiBaseUrl()}/roles`, {
    method: "POST",
    headers: { ...getAuthHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return lireReponseRole(res, "Erreur lors de la création du rôle.");
}

export async function modifierRole(code: string, payload: { libelle?: string; permissions?: string[] }): Promise<RoleDetail> {
  const res = await fetch(`${getApiBaseUrl()}/roles/${encodeURIComponent(code)}`, {
    method: "PATCH",
    headers: { ...getAuthHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return lireReponseRole(res, "Erreur lors de la modification du rôle.");
}

export async function supprimerRole(code: string): Promise<void> {
  const res = await fetch(`${getApiBaseUrl()}/roles/${encodeURIComponent(code)}`, {
    method: "DELETE",
    headers: getAuthHeaders(),
  });
  await lireReponseRole(res, "Erreur lors de la suppression du rôle.");
}

// ── Sauvegardes de la base (réservé au sysadmin) ─────────────────────────────

export interface SauvegardeItem {
  nom: string;
  taille_ko: number;
  cree_le: string;
}

export async function fetchSauvegardes(): Promise<SauvegardeItem[]> {
  const res = await fetch(`${getApiBaseUrl()}/sysadmin/backups`, { headers: getAuthHeaders() });
  return lireReponseRole(res, "Impossible de charger les sauvegardes.");
}

export async function creerSauvegarde(): Promise<SauvegardeItem> {
  const res = await fetch(`${getApiBaseUrl()}/sysadmin/backups`, {
    method: "POST",
    headers: getAuthHeaders(),
  });
  return lireReponseRole(res, "Erreur lors de la création de la sauvegarde.");
}

export async function supprimerSauvegarde(nom: string): Promise<void> {
  const res = await fetch(`${getApiBaseUrl()}/sysadmin/backups/${encodeURIComponent(nom)}`, {
    method: "DELETE",
    headers: getAuthHeaders(),
  });
  await lireReponseRole(res, "Erreur lors de la suppression de la sauvegarde.");
}

export async function telechargerSauvegarde(nom: string): Promise<void> {
  const res = await fetch(`${getApiBaseUrl()}/sysadmin/backups/${encodeURIComponent(nom)}`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error("Téléchargement impossible.");
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nom;
  a.click();
  URL.revokeObjectURL(url);
}
