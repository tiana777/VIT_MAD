"""Domain Entity: Parcel (Colis) according to CDC sections 4, 7, 8 & 12."""

from dataclasses import dataclass, field
from datetime import datetime
from enum import Enum
from typing import Optional
from backend.app.domain.exceptions import BusinessRuleViolationException
from backend.app.domain.models.vendor import SenderType
from backend.app.domain.state_machine.parcel_fsm import (
    ParcelStateMachine,
    ParcelStatus,
    PaymentMethod,
    TransitionContext,
)
from backend.app.domain.value_objects.axis import LogisticAxis
from backend.app.domain.value_objects.money import Money
from backend.app.domain.value_objects.phone_number import PhoneNumber
from datetime import date


class FluxType(str, Enum):
    """Les 4 flux logistiques d'un colis (CDC)."""
    COD = "COD"            # Cash On Delivery: Merchandise + Delivery Fee
    SIMPLE = "SIMPLE"      # Port Payé: Delivery fee only (or 0)
    PROVINCE = "PROVINCE"  # Regional freight via cooperative
    ENTREPRISE = "ENTREPRISE"  # Flux Entreprises & B2B (grands comptes, facturation périodique)


def determiner_flux(*, province: bool, sender_type: SenderType, merchandise_amount: int) -> FluxType:
    """Règle unique de classement d'un colis : le flux n'est jamais choisi librement.

    Ordre de priorité :
    1. PROVINCE   : destination province (axe province ou gare routière choisie) ;
    2. ENTREPRISE : l'expéditeur est une entreprise (grand compte, facturation périodique) ;
    3. SIMPLE     : aucune marchandise à encaisser (0 Ar), seuls les frais de port ;
    4. COD        : marchandise à encaisser à la livraison.
    """
    if province:
        return FluxType.PROVINCE
    if sender_type == SenderType.ENTREPRISE:
        return FluxType.ENTREPRISE
    if merchandise_amount <= 0:
        return FluxType.SIMPLE
    return FluxType.COD


def axe_est_province(axis) -> bool:
    """Un axe province porte « PROV » dans son code (AXE_PROVINCE, AXE_PROV_...)."""
    code = getattr(axis, "value", axis)
    return "PROV" in str(code or "").upper()


@dataclass
class Parcel:
    """Rich Domain Entity for a parcel in TMS Express."""
    tracking_number: str
    reception_date: str
    vendor_id: int
    recipient_name: str
    recipient_phone: PhoneNumber
    delivery_address: str
    axis: LogisticAxis
    flux_type: FluxType
    merchandise_amount: Money
    delivery_fee: Money
    designation: Optional[str] = None
    sender_type: SenderType = SenderType.CYBERMARCHAND
    sender_name: Optional[str] = None
    sender_phone: Optional[PhoneNumber] = None
    sender_address: Optional[str] = None
    is_manual_axis: bool = False
    id: Optional[int] = None
    tour_id: Optional[int] = None
    courier_id: Optional[int] = None
    partner_id: Optional[int] = None
    zone_id: Optional[int] = None
    partner_fee: Money = field(default_factory=Money.zero)
    status: ParcelStatus = ParcelStatus.EN_DEPOT
    reschedule_date: Optional[str] = None
    incident_reason: Optional[str] = None
    payment_method: Optional[PaymentMethod] = None
    partner_reference: Optional[str] = None
    partner_name: Optional[str] = None
    driver_contact: Optional[str] = None
    vehicle_plate: Optional[str] = None
    encaissement_lieu: Optional[str] = "LIVREUR"
    frais_prepayes_vendeur: bool = False
    frais_chez_vendeur: bool = False
    repartition_vendeur: Optional[str] = None
    montant_encaisse_livreur: Optional[Money] = None
    montant_encaisse_vendeur: Optional[Money] = None
    remittance_id: Optional[int] = None
    remittance_status: str = "NON_REVERSE"
    receptionniste_id: Optional[int] = None
    receptionniste_nom: Optional[str] = None
    dernier_agent_id: Optional[int] = None
    dernier_agent_nom: Optional[str] = None
    derniere_action: Optional[str] = None
    derniere_action_at: Optional[datetime] = None
    observation: Optional[str] = None
    # Vente partielle : COD prévu avant la vente, montant de marchandise non prise à rendre, retour confirmé.
    montant_marchandise_initial: Optional[int] = None
    montant_a_retourner: int = 0
    retour_marchandise_confirme: bool = False
    marchandise_rendue_at: Optional[str] = None
    marchandise_rendue_par: Optional[str] = None
    # Colis PROVINCE : photo des coordonnées du chauffeur prise ? envoyée à l'expéditeur (quand, par qui) ?
    photo_chauffeur_prise: bool = False
    chauffeur_envoye_at: Optional[str] = None
    chauffeur_envoye_par: Optional[str] = None
    active: bool = True
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
    # A1: Date de réception modifiable (distincte de created_at)
    date_reception: Optional[date] = None
    # A4: Frais de retour livreur
    frais_retour: Money = field(default_factory=Money.zero)

    def __post_init__(self):
        # Validate business invariants
        if not self.tracking_number:
            raise BusinessRuleViolationException("Le numéro de bordereau (BDR) est obligatoire.")
        if not self.recipient_name or not self.recipient_name.strip():
            self.recipient_name = "Client"
        if not self.delivery_address or not self.delivery_address.strip():
            raise BusinessRuleViolationException("Le lieu / adresse de livraison est obligatoire.")

        # Invariant for flux types
        if self.flux_type == FluxType.SIMPLE and self.merchandise_amount.amount > 0:
            raise BusinessRuleViolationException(
                "Un flux 'Course Simple' (Port Payé) a une valeur marchandise de 0 Ar."
            )
        if self.flux_type == FluxType.ENTREPRISE and self.sender_type != SenderType.ENTREPRISE:
            raise BusinessRuleViolationException(
                "Le flux 'Entreprise' est réservé aux colis d'un expéditeur de type Entreprise."
            )

    def reclasser_flux(self, province: Optional[bool] = None) -> Optional[str]:
        """Recalcule le flux selon determiner_flux après toute modification qui le touche
        (axe, marchandise, paiement anticipé). province=None conserve l'état province actuel.
        Retourne une note d'historique si le flux a changé, sinon None."""
        if province is None:
            province = self.flux_type == FluxType.PROVINCE or axe_est_province(self.axis)
        nouveau = determiner_flux(
            province=province,
            sender_type=self.sender_type,
            merchandise_amount=self.merchandise_amount.amount,
        )
        if nouveau == self.flux_type:
            return None
        ancien = self.flux_type
        self.flux_type = nouveau
        return f"Flux : {ancien.value} ➔ {nouveau.value} (classement automatique)"

    @property
    def total_to_collect(self) -> Money:
        """Inviolable Total to Collect formula (CDC section 4 & 7.2).
        Priorité 6 : Si les frais de livraison ont été payés d'avance à l'expéditeur
        (frais_prepayes_vendeur=True), le livreur n'encaisse que la marchandise auprès du client.
        Les frais de port restent dus par l'expéditeur et sont automatiquement déduits lors du reversement.
        """
        if self.frais_prepayes_vendeur or self.flux_type == FluxType.PROVINCE:
            return self.merchandise_amount
        return self.merchandise_amount + self.delivery_fee

    def collection_split(self) -> dict[str, Money]:
        """Split the client payment by collection location and COD/fee component.
        Flux PROVINCE : le livreur n'encaisse jamais les frais (dus par l'expéditeur
        ou déjà payés au caisse)."""
        zero = Money.zero()
        merchandise = self.merchandise_amount
        fee = zero if (self.frais_prepayes_vendeur or self.flux_type == FluxType.PROVINCE) else self.delivery_fee
        location = self.encaissement_lieu or "LIVREUR"

        split = {
            "courier_merchandise": zero,
            "courier_fee": zero,
            "vendor_merchandise": zero,
            "vendor_fee": zero,
            "siege_merchandise": zero,
            "siege_fee": zero,
        }

        if location == "SIEGE":
            split["siege_merchandise"] = merchandise
            split["siege_fee"] = fee
        elif location == "DIRECT_VENDEUR":
            repartition = self.repartition_vendeur or "COD_SEUL"
            if repartition == "COD_SEUL":
                split["vendor_merchandise"] = merchandise
                split["courier_fee"] = fee
            elif repartition == "FRAIS_SEUL":
                split["courier_merchandise"] = merchandise
                split["vendor_fee"] = fee
            elif repartition == "TOUT_VENDEUR":
                split["vendor_merchandise"] = merchandise
                split["vendor_fee"] = fee
            else:
                raise BusinessRuleViolationException(
                    f"Répartition d'encaissement vendeur inconnue : {repartition}"
                )
        elif location == "LIVREUR":
            split["courier_merchandise"] = merchandise
            split["courier_fee"] = fee
        else:
            raise BusinessRuleViolationException(
                f"Lieu d'encaissement inconnu : {location}"
            )

        return split

    @property
    def courier_due_amount(self) -> Money:
        """Amount this courier must remit at the dock for this parcel."""
        if (self.encaissement_lieu or "LIVREUR") == "SIEGE":
            return Money.zero()
        if self.montant_encaisse_livreur is not None:
            return self.montant_encaisse_livreur

        split = self.collection_split()
        return split["courier_merchandise"] + split["courier_fee"]

    def override_axis(self, new_axis: LogisticAxis, new_delivery_fee: Money) -> None:
        """Allow manual override of logistic corridor if locality is new/custom (CDC Section 5.2).

        Changer d'axe change la zone desservie, donc le tarif : le nouveau frais de
        livraison est obligatoire et fait partie de la même opération. C'est la seule
        voie qui modifie le frais hors du statut EN_COURS (voir update_delivery_details).
        """
        if self.status not in (ParcelStatus.EN_DEPOT, ParcelStatus.ASSIGNE):
            raise BusinessRuleViolationException(
                f"Impossible de modifier l'axe d'un colis au statut '{self.status.value}'. Autorisé uniquement sous EN_DEPOT ou ASSIGNE."
            )
        if new_delivery_fee is None:
            raise BusinessRuleViolationException("Le nouveau frais de livraison est obligatoire lors d'un changement d'axe.")
        if new_delivery_fee.amount < 0:
            raise BusinessRuleViolationException("Les frais de livraison ne peuvent pas être négatifs.")
        self.delivery_fee = new_delivery_fee
        self.axis = new_axis
        self.is_manual_axis = True
        self.reclasser_flux(province=axe_est_province(new_axis))

    def update_delivery_details(
        self,
        delivery_address: Optional[str] = None,
        delivery_fee: Optional[Money] = None,
    ) -> None:
        """Allow modification of delivery address and fee depending on status (Priority 9):
        - Status EN_DEPOT (and ASSIGNE, REPORTE): delivery address modification allowed. Delivery fee modification forbidden.
        - Status EN_COURS: both delivery address AND delivery fee modifications allowed.
        - Terminal statuses (LIVRE, ENCAISSE, LIVRE_ENCAISSE, CLOTURE_CAISSE, RETOUR_BOUTIQUE): modifications forbidden.
        """
        terminal_statuses = (
            ParcelStatus.LIVRE,
            ParcelStatus.ENCAISSE,
            ParcelStatus.LIVRE_ENCAISSE,
            ParcelStatus.CLOTURE_CAISSE,
            ParcelStatus.RETOUR_BOUTIQUE,
        )
        if self.status in terminal_statuses:
            raise BusinessRuleViolationException(
                f"Modification impossible : le colis est déjà au statut final '{self.status.value}'."
            )

        # 1. Vérification et mise à jour des frais de livraison
        if delivery_fee is not None and delivery_fee.amount != self.delivery_fee.amount:
            if self.status != ParcelStatus.EN_COURS:
                raise BusinessRuleViolationException(
                    f"Les frais de livraison restent verrouillés. La modification des frais de livraison n'est autorisée que pour les colis 'En cours de livraison' (statut actuel : '{self.status.value}')."
                )
            if delivery_fee.amount < 0:
                raise BusinessRuleViolationException("Les frais de livraison ne peuvent pas être négatifs.")
            self.delivery_fee = delivery_fee

        # 2. Vérification et mise à jour du lieu de livraison
        if delivery_address is not None and delivery_address.strip():
            new_addr = delivery_address.strip()
            if new_addr != self.delivery_address:
                allowed_statuses = (
                    ParcelStatus.EN_DEPOT,
                    ParcelStatus.ASSIGNE,
                    ParcelStatus.EN_COURS,
                    ParcelStatus.REPORTE,
                )
                if self.status not in allowed_statuses:
                    raise BusinessRuleViolationException(
                        f"La modification du lieu de livraison n'est pas autorisée pour le statut '{self.status.value}'."
                    )
                self.delivery_address = new_addr

    def update_contact_info(
        self,
        recipient_phone: Optional[PhoneNumber] = None,
        recipient_name: Optional[str] = None,
        delivery_address: Optional[str] = None,
    ) -> None:
        """Allow correction of recipient contact info according to CDC section 3.2."""
        if recipient_phone is not None:
            self.recipient_phone = recipient_phone
        if recipient_name and recipient_name.strip():
            self.recipient_name = recipient_name.strip()
        if delivery_address and delivery_address.strip():
            self.update_delivery_details(delivery_address=delivery_address)

    def assign_to_courier(self, courier_id: int, tour_id: Optional[int] = None, reason: Optional[str] = None) -> None:
        """Assign or reassign parcel to a courier or transit shuttle."""
        ctx = TransitionContext(courier_id=courier_id, incident_reason=reason)
        ParcelStateMachine.validate_transition(self.status, ParcelStatus.ASSIGNE, ctx)
        self.courier_id = courier_id
        self.tour_id = tour_id
        self.status = ParcelStatus.ASSIGNE

    def unassign(self) -> None:
        """Cancel assignment and return to stock."""
        ParcelStateMachine.validate_transition(self.status, ParcelStatus.EN_DEPOT)
        self.courier_id = None
        self.tour_id = None
        self.status = ParcelStatus.EN_DEPOT

    def start_delivery(self) -> None:
        """Mark courier departure on delivery tour."""
        ParcelStateMachine.validate_transition(self.status, ParcelStatus.EN_COURS)
        self.status = ParcelStatus.EN_COURS

    def mark_as_delivered(self, payment_method: Optional[PaymentMethod] = None) -> None:
        """Confirm physical delivery. If payment_method is passed, also confirm cash collection (for backward compatibility)."""
        if payment_method:
            ctx = TransitionContext(payment_method=payment_method)
            ParcelStateMachine.validate_transition(self.status, ParcelStatus.LIVRE_ENCAISSE, ctx)
            self.payment_method = payment_method
            self.status = ParcelStatus.LIVRE_ENCAISSE
        else:
            ParcelStateMachine.validate_transition(self.status, ParcelStatus.LIVRE)
            self.status = ParcelStatus.LIVRE

    def mark_as_cashed(self, payment_method: PaymentMethod) -> None:
        """Confirm cash or mobile money collection and transition to ENCAISSE."""
        ctx = TransitionContext(payment_method=payment_method)
        ParcelStateMachine.validate_transition(self.status, ParcelStatus.ENCAISSE, ctx)
        self.payment_method = payment_method
        self.status = ParcelStatus.ENCAISSE

    def mark_as_prepaid(
        self,
        prepaid_type: str = "ALL",
        payment_method: Optional[PaymentMethod] = None,
        payment_reference: Optional[str] = None,
    ) -> None:
        """Handle case where customer paid in advance directly to headquarters/merchant.
        Cancels COD by setting merchandise and/or delivery fee to 0 Ar.
        """
        ref_str = f" - Réf: {payment_reference}" if payment_reference else ""
        method_name = payment_method.value if payment_method else "EN_LIGNE"

        if prepaid_type in ("ALL", "ALL_TO_VENDOR"):
            old_total = self.total_to_collect.amount
            self.merchandise_amount = Money.zero()
            self.reclasser_flux()
            self.payment_method = payment_method
            if prepaid_type == "ALL":
                self.delivery_fee = Money.zero()
                note = f"Paiement anticipé intégral {method_name}{ref_str} (COD initial {old_total} Ar neutralisé)"
            else:
                prepaid_delivery_fee = self.delivery_fee.amount
                self.frais_prepayes_vendeur = True
                self.frais_chez_vendeur = True
                note = (
                    f"Paiement intégral au cybermarchand {method_name}{ref_str} "
                    f"(COD initial {old_total} Ar neutralisé; frais TMS à récupérer au donneur d'ordre "
                    f"{prepaid_delivery_fee} Ar; 0 Ar à encaisser par le livreur)"
                )
            self.observation = f"{self.observation} | {note}" if self.observation else note
        elif prepaid_type == "MERCHANDISE_ONLY":
            old_merch = self.merchandise_amount.amount
            self.merchandise_amount = Money.zero()
            self.reclasser_flux()
            self.payment_method = payment_method
            note = f"Marchandise payée d'avance {method_name}{ref_str} ({old_merch} Ar). Frais de port restants: {self.delivery_fee.amount} Ar"
            self.observation = f"{self.observation} | {note}" if self.observation else note
        elif prepaid_type in ("DELIVERY_FEE_ONLY", "FRAIS_VENDEUR"):
            self.frais_prepayes_vendeur = True
            self.frais_chez_vendeur = True
            self.payment_method = payment_method
            note = f"Frais de livraison ({self.delivery_fee.amount} Ar) payés d'avance au vendeur {method_name}{ref_str}. Reste COD à encaisser: {self.merchandise_amount.amount} Ar. Frais déduits au reversement."
            self.observation = f"{self.observation} | {note}" if self.observation else note

    def reschedule(self, new_date: str, reason: str) -> None:
        """Customer postponed delivery to a specific date."""
        ctx = TransitionContext(reschedule_date=new_date, incident_reason=reason)
        ParcelStateMachine.validate_transition(self.status, ParcelStatus.REPORTE, ctx)
        self.reschedule_date = new_date
        self.incident_reason = reason
        self.status = ParcelStatus.REPORTE

    def cancel_and_return(self, reason: str) -> None:
        """Customer refused goods or cancelled order."""
        ctx = TransitionContext(incident_reason=reason)
        ParcelStateMachine.validate_transition(self.status, ParcelStatus.ANNULE_RETOUR, ctx)
        self.incident_reason = reason
        self.status = ParcelStatus.ANNULE_RETOUR

    def cancel_to_dock(self, reason: str) -> None:
        """Commande annulée : le colis est remis au quai et n'entre plus dans aucun calcul.

        Le livreur et la tournée restent mémorisés pour que le colis figure, pour information,
        sur le relevé de la tournée (comme un refus). Rien n'est encaissé ni réclamé.
        """
        ctx = TransitionContext(incident_reason=reason)
        ParcelStateMachine.validate_transition(self.status, ParcelStatus.ANNULE, ctx)
        self.incident_reason = reason
        self.status = ParcelStatus.ANNULE

    def return_to_sender_after_cancel(self) -> None:
        """Clôt un colis annulé : remis physiquement à l'expéditeur, financièrement neutre.

        Seule suite possible d'un colis ANNULE (jamais depuis un refus, qui a sa propre voie
        RETOUR_BOUTIQUE, facturée). Aucune donnée supplémentaire requise : le motif d'origine
        (incident_reason) reste celui de l'annulation.
        """
        ParcelStateMachine.validate_transition(self.status, ParcelStatus.RETOUR_EXPEDITEUR)
        self.status = ParcelStatus.RETOUR_EXPEDITEUR

    def outsource_to_province(
        self,
        partner_name: str,
        partner_reference: str,
        partner_fee: Money,
        driver_contact: Optional[str] = None,
        vehicle_plate: Optional[str] = None,
    ) -> None:
        """Handover to regional transport cooperative at bus station."""
        ctx = TransitionContext(
            partner_name=partner_name,
            partner_reference=partner_reference,
            partner_fee=partner_fee.amount,
        )
        ParcelStateMachine.validate_transition(self.status, ParcelStatus.SOUS_TRAITE, ctx)
        self.partner_name = partner_name
        self.partner_reference = partner_reference
        self.partner_fee = partner_fee
        self.driver_contact = driver_contact
        self.vehicle_plate = vehicle_plate
        self.status = ParcelStatus.SOUS_TRAITE

    def confirm_province_pickup(self) -> None:
        """Regional customer picked up parcel at destination branch."""
        ParcelStateMachine.validate_transition(self.status, ParcelStatus.LIVRE_ENCAISSE)
        self.status = ParcelStatus.LIVRE_ENCAISSE

    def reintegrate_to_hub(self) -> None:
        """Physically return parcel to Central Hub warehouse for subsequent action."""
        ParcelStateMachine.validate_transition(self.status, ParcelStatus.EN_DEPOT)
        self.status = ParcelStatus.EN_DEPOT
        self.courier_id = None
        self.tour_id = None

    def return_to_merchant(self) -> None:
        """Handover back to cybermerchant against receipt."""
        ParcelStateMachine.validate_transition(self.status, ParcelStatus.RETOUR_BOUTIQUE)
        self.status = ParcelStatus.RETOUR_BOUTIQUE

    def close_in_cash(self) -> None:
        """Accounting validation during cash register closure."""
        ParcelStateMachine.validate_transition(self.status, ParcelStatus.CLOTURE_CAISSE)
        self.status = ParcelStatus.CLOTURE_CAISSE
