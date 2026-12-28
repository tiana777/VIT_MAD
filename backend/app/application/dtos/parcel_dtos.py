"""Parcel DTOs."""

from typing import List, Optional
from pydantic import BaseModel, Field


class CreateParcelDTO(BaseModel):
    vendor_id: Optional[int] = None
    sender_type: str = "CYBERMARCHAND"  # CYBERMARCHAND, PARTICULIER, ENTREPRISE
    sender_name: Optional[str] = None
    sender_phone: Optional[str] = None
    sender_address: Optional[str] = None
    recipient_name: Optional[str] = "Client"
    recipient_phone: str
    delivery_address: str
    designation: Optional[str] = None
    flux_type: str = "COD"  # COD, SIMPLE, PROVINCE
    merchandise_amount: int = 0
    delivery_fee: Optional[int] = None
    tracking_number: Optional[str] = None
    reception_date: Optional[str] = None  # YYYY-MM-DD (legacy, mapped to created_at)
    date_reception: Optional[str] = None  # YYYY-MM-DD (A1: date de réception métier, défaut = aujourd'hui)
    reschedule_date: Optional[str] = None  # YYYY-MM-DD (date de livraison souhaitée / planifiée)
    axis: Optional[str] = None  # If None, auto-detected!
    is_manual_axis: bool = False
    receptionniste_id: Optional[int] = None
    receptionniste_nom: Optional[str] = None
    observation: Optional[str] = None
    encaissement_lieu: Optional[str] = "LIVREUR"
    frais_prepayes_vendeur: Optional[bool] = False
    # Gare / coopérative de départ choisie à l'import (colis PROVINCE) : une seule, enregistrée sur le colis
    partner_name: Optional[str] = None


class CreateBatchParcelDTO(BaseModel):
    parcels: List[CreateParcelDTO]


class UpdateParcelAxisDTO(BaseModel):
    axis: str
    # Obligatoire : un changement d'axe impose de fixer le nouveau frais de livraison.
    delivery_fee: int = Field(..., ge=0)


class AdminEditParcelDTO(BaseModel):
    """Édition administrateur : tous les champs sont optionnels, seul l'envoi des champs modifiés compte."""
    recipient_name: Optional[str] = None
    recipient_phone: Optional[str] = None
    delivery_address: Optional[str] = None
    designation: Optional[str] = None
    observation: Optional[str] = None
    merchandise_amount: Optional[int] = None
    delivery_fee: Optional[int] = None
    encaissement_lieu: Optional[str] = None
    frais_prepayes_vendeur: Optional[bool] = None
    # Avec frais_prepayes_vendeur=True : False = payés à TMS, True = gardés par la boutique.
    frais_chez_vendeur: Optional[bool] = None
    axis: Optional[str] = None


class UpdateParcelContactDTO(BaseModel):
    recipient_name: Optional[str] = None
    recipient_phone: Optional[str] = None
    delivery_address: Optional[str] = None
    axis: Optional[str] = None  # Axe choisi manuellement (prioritaire sur la détection automatique)
    designation: Optional[str] = None
    observation: Optional[str] = None
    merchandise_amount: Optional[int] = None
    delivery_fee: Optional[int] = None
    encaissement_lieu: Optional[str] = None
    frais_prepayes_vendeur: Optional[bool] = None
    # True : merchandise_amount est le montant réellement vendu ; le reste du COD initial devient
    # « marchandise à retourner à l'expéditeur » (montant en Ar, sans désignation d'article).
    vente_partielle: Optional[bool] = None


class DriverPhotoDTO(BaseModel):
    """Photo des coordonnées du chauffeur (colis province), en data-URL image/jpeg|png|webp."""
    image: str


class ReassignParcelDTO(BaseModel):
    courier_id: int
    tour_id: Optional[int] = None
    tour_date: Optional[str] = None  # YYYY-MM-DD
    reason: Optional[str] = None


class ReturnToDepotDTO(BaseModel):
    """Retour au dépôt simple : le colis repasse EN_DEPOT, sans réassignation."""
    reason: Optional[str] = None


class MarkPrepaidDTO(BaseModel):
    prepaid_type: str = "ALL"  # "ALL", "ALL_TO_VENDOR", "MERCHANDISE_ONLY", "DELIVERY_FEE_ONLY"
    payment_method: str = "MVOLA"  # ESPECES, MVOLA, AIRTEL, ORANGE_MONEY, VIREMENT
    payment_reference: Optional[str] = None
    observation: Optional[str] = None


class BulkCloseCashDTO(BaseModel):
    parcel_ids: List[int]


class BulkDeleteParcelsDTO(BaseModel):
    parcel_ids: List[int]



class UpdateParcelStatusDTO(BaseModel):
    status: str
    courier_id: Optional[int] = None
    tour_id: Optional[int] = None
    payment_method: Optional[str] = None  # ESPECES, MVOLA, AIRTEL, ORANGE_MONEY
    reschedule_date: Optional[str] = None  # YYYY-MM-DD
    incident_reason: Optional[str] = None
    partner_name: Optional[str] = None
    partner_reference: Optional[str] = None
    partner_fee: Optional[int] = None
    driver_contact: Optional[str] = None
    vehicle_plate: Optional[str] = None
    encaissement_lieu: Optional[str] = None
    frais_prepayes_vendeur: Optional[bool] = None
    repartition_vendeur: Optional[str] = None
    montant_encaisse_livreur: Optional[float] = None
    montant_encaisse_vendeur: Optional[float] = None


class ParcelHistoryItemDTO(BaseModel):
    id: int
    colis_id: int
    utilisateur_id: Optional[int] = None
    agent_nom: Optional[str] = None
    agent_role: Optional[str] = None
    action: Optional[str] = None
    statut_precedent: Optional[str] = None
    statut_nouveau: Optional[str] = None
    motif: Optional[str] = None
    details: Optional[str] = None
    horodatage: str


class ParcelResponseDTO(BaseModel):
    id: int
    tracking_number: str
    reception_date: str
    date_reception: str  # A1: date de réception métier
    vendor_id: int
    sender_type: str = "CYBERMARCHAND"
    sender_name: Optional[str] = None
    sender_phone: Optional[str] = None
    sender_phone_formatted: Optional[str] = None
    sender_operator: Optional[str] = None
    sender_address: Optional[str] = None
    recipient_name: str
    recipient_phone: str
    recipient_phone_formatted: str
    operator: str
    delivery_address: str
    designation: Optional[str] = None
    axis: str
    axis_label: str
    is_manual_axis: bool = False
    note_pointage: Optional[str] = None
    en_attente: bool = False
    flux_type: str
    merchandise_amount: int
    delivery_fee: int
    total_to_collect: int
    total_to_collect_formatted: str
    partner_fee: int
    status: str
    status_label: str
    courier_id: Optional[int] = None
    tour_id: Optional[int] = None
    payment_method: Optional[str] = None
    payment_reference: Optional[str] = None
    reschedule_date: Optional[str] = None
    incident_reason: Optional[str] = None
    partner_name: Optional[str] = None
    partner_reference: Optional[str] = None
    driver_contact: Optional[str] = None
    vehicle_plate: Optional[str] = None
    encaissement_lieu: Optional[str] = None
    frais_prepayes_vendeur: Optional[bool] = None
    frais_chez_vendeur: bool = False
    repartition_vendeur: Optional[str] = None
    montant_encaisse_livreur: Optional[float] = None
    montant_encaisse_vendeur: Optional[float] = None
    montant_marchandise_initial: Optional[int] = None
    montant_a_retourner: int = 0
    retour_marchandise_confirme: bool = False
    marchandise_rendue_at: Optional[str] = None
    marchandise_rendue_par: Optional[str] = None
    photo_chauffeur_prise: bool = False
    chauffeur_envoye_at: Optional[str] = None
    chauffeur_envoye_par: Optional[str] = None
    remittance_id: Optional[int] = None
    remittance_status: str = "NON_REVERSE"
    receptionniste_id: Optional[int] = None
    receptionniste_nom: Optional[str] = None
    dernier_agent_id: Optional[int] = None
    dernier_agent_nom: Optional[str] = None
    derniere_action: Optional[str] = None
    derniere_action_at: Optional[str] = None
    observation: Optional[str] = None
    active: bool
    historique: Optional[List[ParcelHistoryItemDTO]] = []


class PointageNoteDTO(BaseModel):
    """Mémo « pour mémoire » et mise en attente, saisis au pointage terrain."""
    note_pointage: Optional[str] = None
    en_attente: Optional[bool] = None
