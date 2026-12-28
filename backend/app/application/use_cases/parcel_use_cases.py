"""Parcel Application Use Cases according to Clean Architecture."""

from datetime import datetime, date, timezone
import re
from typing import List, Optional
from sqlalchemy import or_
from sqlalchemy.orm import Session
from backend.app.application.dtos.parcel_dtos import (
    CreateBatchParcelDTO,
    CreateParcelDTO,
    MarkPrepaidDTO,
    ParcelHistoryItemDTO,
    ParcelResponseDTO,
    UpdateParcelStatusDTO,
)
from backend.app.domain.exceptions import (
    BusinessRuleViolationException,
    DomainException,
)
from backend.app.domain.models.parcel import FluxType, Parcel, axe_est_province, determiner_flux
from backend.app.domain.models.vendor import SenderType
from backend.app.domain.services.axis_detector import AxisAutoDetector, get_axis_for_gare
from backend.app.domain.state_machine.parcel_fsm import (
    ParcelStateMachine,
    ParcelStatus,
    PaymentMethod,
    TransitionContext,
)
from backend.app.domain.value_objects.axis import LogisticAxis
from backend.app.domain.value_objects.money import Money
from backend.app.domain.value_objects.phone_number import PhoneNumber
from backend.app.infrastructure.persistence.models import ParcelORM, ParcelStatusHistoryORM, AxisORM, TourORM, UserORM
from backend.app.infrastructure.security.rbac import acteur_fantome
from backend.app.infrastructure.persistence.repositories import PostgresParcelRepository


def _est_vrai(valeur) -> bool:
    """Drapeau en base (0/1 ou booléen) ; toute autre valeur (absente, inconnue) vaut « non »."""
    return isinstance(valeur, (bool, int)) and bool(valeur)


class ParcelUseCases:
    def __init__(self, db: Session):
        self.db = db
        self.repo = PostgresParcelRepository(db)

    def _get_param(self, code: str, default: str = "") -> str:
        """Get parameter from parametres_systeme table."""
        from backend.app.infrastructure.persistence.models import ParametreSystemeORM
        param = self.db.query(ParametreSystemeORM).filter(ParametreSystemeORM.code == code).first()
        return param.valeur if param else default

    # Plafond de saisie d'un montant (marchandise ou frais) : au-delà, c'est une faute de frappe
    MONTANT_MAX = 100_000_000

    @staticmethod
    def _verifier_date_future(valeur: str, libelle: str) -> None:
        """Date réelle (pas 2026-02-30) et pas dans le passé."""
        try:
            d = date.fromisoformat(str(valeur)[:10])
        except ValueError:
            raise BusinessRuleViolationException(f"Date {libelle} invalide : '{valeur}' (attendu AAAA-MM-JJ).")
        if d < date.today():
            raise BusinessRuleViolationException(
                f"Date {libelle} dans le passé ({d.strftime('%d/%m/%Y')}) : choisissez aujourd'hui ou une date future."
            )

    def _validate_date_reception(self, date_reception_str: Optional[str]) -> date:
        """Validate date_reception per A1: >= today, <= today + max_future_days."""
        today = date.today()
        max_future_days = int(self._get_param("max_future_days", "30"))

        if date_reception_str:
            try:
                parsed_date = date.fromisoformat(date_reception_str)
            except ValueError:
                raise BusinessRuleViolationException("Format date_reception invalide (attendu YYYY-MM-DD)")
        else:
            parsed_date = today

        if parsed_date < today:
            raise BusinessRuleViolationException("Date de réception ne peut pas être dans le passé")
        if parsed_date > date(today.year, today.month, today.day) + __import__('datetime').timedelta(days=max_future_days):
            raise BusinessRuleViolationException(f"Date de réception trop lointaine (max {max_future_days} jours dans le futur)")

        return parsed_date

    @staticmethod
    def _extract_payment_reference(observation: Optional[str]) -> Optional[str]:
        if not observation:
            return None
        references = re.findall(
            r"\bRéf\s*:\s*(.*?)(?=\s+\(|[;|\r\n]|$)",
            observation,
            flags=re.IGNORECASE,
        )
        if not references:
            return None
        return references[-1].strip() or None

    def _to_response_dto(self, p: Parcel, include_history: bool = False) -> ParcelResponseDTO:
        sender_phone_digits = p.sender_phone.raw_digits if p.sender_phone else None
        sender_phone_fmt = p.sender_phone.formatted if p.sender_phone else None
        sender_operator = p.sender_phone.operator.value if p.sender_phone else None

        historique_items = []
        if include_history and p.id:
            historique_items = self.get_parcel_history(p.id)

        return ParcelResponseDTO(
            id=p.id,
            tracking_number=p.tracking_number,
            reception_date=p.reception_date,
            date_reception=p.date_reception.isoformat() if p.date_reception else p.reception_date,
            vendor_id=p.vendor_id,
            sender_type=p.sender_type.value if hasattr(p.sender_type, "value") else str(p.sender_type),
            sender_name=p.sender_name,
            sender_phone=sender_phone_digits,
            sender_phone_formatted=sender_phone_fmt,
            sender_operator=sender_operator,
            sender_address=p.sender_address,
            recipient_name=p.recipient_name,
            recipient_phone=p.recipient_phone.raw_digits,
            recipient_phone_formatted=p.recipient_phone.formatted,
            operator=p.recipient_phone.operator.value,
            delivery_address=p.delivery_address,
            designation=p.designation,
            axis=p.axis.value,
            axis_label=p.axis.label,
            is_manual_axis=p.is_manual_axis,
            flux_type=p.flux_type.value,
            merchandise_amount=p.merchandise_amount.amount,
            delivery_fee=p.delivery_fee.amount,
            total_to_collect=p.total_to_collect.amount,
            total_to_collect_formatted=p.total_to_collect.formatted,
            partner_fee=p.partner_fee.amount,
            status=p.status.value,
            status_label=p.status.label,
            courier_id=p.courier_id,
            tour_id=p.tour_id,
            payment_method=p.payment_method.value if p.payment_method else None,
            payment_reference=self._extract_payment_reference(p.observation),
            reschedule_date=p.reschedule_date,
            incident_reason=p.incident_reason,
            partner_name=p.partner_name,
            partner_reference=p.partner_reference,
            driver_contact=p.driver_contact,
            vehicle_plate=p.vehicle_plate,
            encaissement_lieu=p.encaissement_lieu or "LIVREUR",
            frais_prepayes_vendeur=bool(getattr(p, "frais_prepayes_vendeur", False)),
            frais_chez_vendeur=bool(getattr(p, "frais_chez_vendeur", False)),
            note_pointage=self._pointage_fields(p)[0],
            en_attente=self._pointage_fields(p)[1],
            repartition_vendeur=p.repartition_vendeur,
            montant_encaisse_livreur=p.montant_encaisse_livreur.amount if p.montant_encaisse_livreur else None,
            montant_encaisse_vendeur=p.montant_encaisse_vendeur.amount if p.montant_encaisse_vendeur else None,
            montant_marchandise_initial=p.montant_marchandise_initial,
            montant_a_retourner=int(p.montant_a_retourner or 0),
            retour_marchandise_confirme=bool(p.retour_marchandise_confirme),
            marchandise_rendue_at=p.marchandise_rendue_at,
            marchandise_rendue_par=p.marchandise_rendue_par,
            photo_chauffeur_prise=bool(p.photo_chauffeur_prise),
            chauffeur_envoye_at=p.chauffeur_envoye_at,
            chauffeur_envoye_par=p.chauffeur_envoye_par,
            remittance_id=p.remittance_id,
            remittance_status=p.remittance_status,
            receptionniste_id=p.receptionniste_id,
            receptionniste_nom=p.receptionniste_nom,
            dernier_agent_id=p.dernier_agent_id,
            dernier_agent_nom=p.dernier_agent_nom,
            derniere_action=p.derniere_action,
            derniere_action_at=p.derniere_action_at.strftime("%d/%m/%Y %H:%M:%S") if p.derniere_action_at else None,
            observation=p.observation,
            active=p.active,
            historique=historique_items,
        )

    @staticmethod
    def _frais_percus_au_refus(parcel: Parcel, dto) -> int:
        """Frais encaissés par le livreur lors d'un refus : montant envoyé par le pointage,
        sinon relu dans le motif (« Frais encaissés par le livreur : X Ar »), plafonné aux frais."""
        import re

        if parcel.frais_prepayes_vendeur:
            return 0
        frais = int(parcel.delivery_fee.amount if parcel.delivery_fee else 0)
        if dto.montant_encaisse_livreur is not None:
            percu = int(dto.montant_encaisse_livreur)
        else:
            m = re.search(
                r"Frais encaissés par le livreur\s*[:=]\s*([\d\s  ,.]+)\s*Ar",
                dto.incident_reason or "",
                re.IGNORECASE,
            )
            percu = int(float(re.sub(r"[\s  ]", "", m.group(1)).replace(",", "."))) if m else 0
        return max(0, min(percu, frais))

    @staticmethod
    def _garder_reference_paiement(parcel: Parcel, dto) -> None:
        """Référence MVola / Airtel / Orange / virement saisie à l'encaissement (obligatoire à l'écran).

        Elle n'était pas enregistrée : impossible ensuite de rapprocher le paiement en caisse.
        Une référence de gare déjà présente (colis province sous-traité) n'est jamais écrasée.
        """
        reference = (getattr(dto, "partner_reference", None) or "").strip()
        if reference and not parcel.partner_reference:
            parcel.partner_reference = reference

    def record_history(
        self,
        colis_id: int,
        action: str,
        user_id: Optional[int] = None,
        user_nom: Optional[str] = None,
        user_role: Optional[str] = None,
        statut_precedent: Optional[str] = None,
        statut_nouveau: Optional[str] = None,
        motif: Optional[str] = None,
        details: Optional[str] = None,
        parcel_domain: Optional[Parcel] = None,
    ):
        # Compte fantôme (sysadmin) : aucune trace. On enregistre quand même la modification
        # déjà portée sur le colis par l'appelant (le fantôme peut tout modifier), mais sans
        # ligne d'historique ni mise à jour du « dernier agent » : le colis garde le dernier
        # vrai intervenant. record_history étant le seul point de commit, on committe ici.
        if acteur_fantome(self.db, user_id, user_role):
            self.db.commit()
            return

        if not user_nom and user_id:
            u = self.db.query(UserORM).filter(UserORM.id == user_id).first()
            if u:
                user_nom = u.nom_complet
                if not user_role:
                    user_role = u.role

        now = datetime.now(timezone.utc)
        history = ParcelStatusHistoryORM(
            colis_id=colis_id,
            utilisateur_id=user_id,
            action=action,
            agent_nom=user_nom,
            agent_role=user_role,
            statut_precedent=statut_precedent,
            statut_nouveau=statut_nouveau,
            motif=motif,
            details=details,
            horodatage=now,
        )
        self.db.add(history)

        orm = self.db.query(ParcelORM).filter(ParcelORM.id == colis_id).first()
        if orm:
            if user_id:
                orm.dernier_agent_id = user_id
            if user_nom:
                orm.dernier_agent_nom = user_nom
            orm.derniere_action = details or action
            orm.derniere_action_at = now

        if parcel_domain:
            if user_id:
                parcel_domain.dernier_agent_id = user_id
            if user_nom:
                parcel_domain.dernier_agent_nom = user_nom
            parcel_domain.derniere_action = details or action
            parcel_domain.derniere_action_at = now

        self.db.commit()

    # Statuts où l'attente n'est plus affichée (colis livré, encaissé, clôturé ou retourné)
    _STATUTS_SANS_ATTENTE = (
        "LIVRE", "LIVRE_ENCAISSE", "ENCAISSE", "CLOTURE_CAISSE", "RETOUR_BOUTIQUE", "ANNULE_RETOUR", "ANNULE",
    )

    def _pointage_fields(self, p: Parcel):
        """Retourne (note_pointage, en_attente) lus en base pour un colis."""
        if not p.id:
            return None, False
        orm = self.db.query(ParcelORM).filter(ParcelORM.id == p.id).first()
        if not orm:
            return None, False
        # Valeur réelle : l'attente reste visible et levable même si le colis est déjà livré
        note = orm.note_pointage if isinstance(orm.note_pointage, str) else None
        return note, _est_vrai(orm.en_attente)

    def update_pointage_note(
        self,
        parcel_id: int,
        note: Optional[str] = None,
        en_attente: Optional[bool] = None,
        user_id: Optional[int] = None,
        user_nom: Optional[str] = None,
        user_role: Optional[str] = None,
    ) -> ParcelResponseDTO:
        """Mémo « pour mémoire » et mise en attente au pointage. Ne modifie pas le statut du colis."""
        orm = self.db.query(ParcelORM).filter(ParcelORM.id == parcel_id).first()
        if not orm:
            raise BusinessRuleViolationException(f"Colis introuvable (ID: {parcel_id})")
        if orm.statut == "CLOTURE_CAISSE":
            raise BusinessRuleViolationException("Colis clôturé en caisse : modification impossible.")

        statut = orm.statut
        notes = []
        attente_changee = None
        if note is not None:
            nouvelle = note.strip() or None
            if nouvelle != orm.note_pointage:
                orm.note_pointage = nouvelle
                notes.append(f"Mémo : {nouvelle}" if nouvelle else "Mémo supprimé")
        if en_attente is not None and bool(en_attente) != bool(orm.en_attente):
            orm.en_attente = 1 if en_attente else 0
            attente_changee = bool(en_attente)
            notes.append("Mis en attente" if en_attente else "Attente levée")

        if notes:
            if attente_changee is True:
                action_name = "MISE_EN_ATTENTE"
            elif attente_changee is False:
                action_name = "REPRISE_POINTAGE"
            else:
                action_name = "NOTE_POINTAGE"
            self.record_history(
                colis_id=orm.id,
                action=action_name,
                user_id=user_id,
                user_nom=user_nom,
                user_role=user_role,
                statut_precedent=statut,
                statut_nouveau=statut,
                motif=" • ".join(notes),
                details=f"Pointage : {' • '.join(notes)}",
            )
        else:
            self.db.commit()

        return self._to_response_dto(self.repo.get_by_id(parcel_id), include_history=True)

    def get_parcel_history(self, parcel_id: int) -> List[ParcelHistoryItemDTO]:
        items = (
            self.db.query(ParcelStatusHistoryORM)
            .filter(ParcelStatusHistoryORM.colis_id == parcel_id)
            .order_by(ParcelStatusHistoryORM.horodatage.desc(), ParcelStatusHistoryORM.id.desc())
            .all()
        )
        result = []
        for h in items:
            agent_nom = h.agent_nom
            agent_role = h.agent_role
            if not agent_nom and h.utilisateur_id:
                u = self.db.query(UserORM).filter(UserORM.id == h.utilisateur_id).first()
                if u:
                    agent_nom = u.nom_complet
                    agent_role = u.role
            result.append(
                ParcelHistoryItemDTO(
                    id=h.id,
                    colis_id=h.colis_id,
                    utilisateur_id=h.utilisateur_id,
                    agent_nom=agent_nom or "Agent Quai",
                    agent_role=agent_role or "RECEPTIONNISTE",
                    action=h.action or "CHANGEMENT_STATUT",
                    statut_precedent=h.statut_precedent,
                    statut_nouveau=h.statut_nouveau,
                    motif=h.motif,
                    details=h.details or h.motif or "Action effectuée sur le flux",
                    horodatage=h.horodatage.strftime("%d/%m/%Y %H:%M:%S") if h.horodatage else datetime.now(timezone.utc).strftime("%d/%m/%Y %H:%M:%S"),
                )
            )
        return result

    def create_parcel(
        self,
        dto: CreateParcelDTO,
        user_id: Optional[int] = None,
        user_nom: Optional[str] = None,
    ) -> ParcelResponseDTO:
        # 1. Phone validation & parsing
        phone = PhoneNumber(dto.recipient_phone)

        # 2. Axis auto-detection or manual assignment
        if dto.axis:
            axis_code = dto.axis.strip()
            gare_axis = get_axis_for_gare(axis_code, db=self.db)
            axis = gare_axis if gare_axis else LogisticAxis(axis_code)
            # L'écran de réception envoie toujours l'axe, même détecté automatiquement :
            # seul l'indicateur dit si l'agent l'a réellement choisi (badge « Manuel »).
            is_manual_axis = bool(dto.is_manual_axis)
        else:
            detection = AxisAutoDetector.detect(dto.delivery_address, db=self.db)
            axis = detection.axis
            is_manual_axis = False

        # Montants : jamais négatifs (un frais négatif était remplacé en silence par le tarif détecté),
        # jamais absurdes (faute de frappe : zéros en trop)
        if dto.delivery_fee is not None and dto.delivery_fee < 0:
            raise BusinessRuleViolationException(f"Les frais de livraison ne peuvent pas être négatifs ({dto.delivery_fee} Ar).")
        for libelle, montant in (("marchandise", dto.merchandise_amount), ("frais de livraison", dto.delivery_fee)):
            if montant is not None and montant > self.MONTANT_MAX:
                raise BusinessRuleViolationException(
                    f"Montant de {libelle} invalide ({montant:,} Ar) : plafond {self.MONTANT_MAX:,} Ar. "
                    "Vérifiez les zéros saisis.".replace(",", " ")
                )
        # Date de livraison souhaitée : une vraie date, pas dans le passé
        if dto.reschedule_date:
            self._verifier_date_future(dto.reschedule_date, "de livraison souhaitée")

        # 3. Next sequential BDR generation
        if dto.tracking_number and self.repo.get_by_tracking_number(dto.tracking_number):
            raise BusinessRuleViolationException(
                f"Le n° de bordereau {dto.tracking_number} existe déjà : chaque colis doit avoir un n° unique."
            )
        tracking_number = dto.tracking_number or self.repo.generate_next_bdr()
        reception_date = dto.reception_date or datetime.now().strftime("%Y-%m-%d")
        date_reception = self._validate_date_reception(dto.date_reception)

        # 4. Sender validation
        sender_phone_vo = PhoneNumber(dto.sender_phone) if dto.sender_phone else None
        try:
            sender_type_enum = SenderType(dto.sender_type) if dto.sender_type else SenderType.CYBERMARCHAND
        except ValueError:
            sender_type_enum = SenderType.CYBERMARCHAND

        # 5. Destination province : choix explicite (gare routière) ou axe province.
        # Le flux définitif est calculé plus bas par determiner_flux, une fois l'expéditeur connu :
        # la valeur envoyée par l'écran ou le fichier n'est qu'une indication.
        if dto.merchandise_amount is not None and dto.merchandise_amount < 0:
            raise BusinessRuleViolationException(
                f"Le montant de marchandise ne peut pas être négatif ({dto.merchandise_amount} Ar)."
            )
        flux_demande = (dto.flux_type or "").strip().upper()
        if flux_demande and flux_demande not in [f.value for f in FluxType]:
            raise BusinessRuleViolationException(
                f"Type de flux inconnu : '{dto.flux_type}'. Valeurs admises : "
                + ", ".join(f.value for f in FluxType) + "."
            )
        is_province = flux_demande == FluxType.PROVINCE.value or axe_est_province(axis)
        if is_province and flux_demande != FluxType.PROVINCE.value and (dto.merchandise_amount or 0) > 0:
            # Un colis province n'a pas de COD : on refuse plutôt que d'effacer un montant en silence.
            raise BusinessRuleViolationException(
                f"Axe province ({axis.value}) incompatible avec une marchandise à encaisser "
                f"({dto.merchandise_amount} Ar) : un colis province n'a pas de COD."
            )

        # Frais de livraison : tarif saisi, sinon tarif détecté (zone / mot-clé / défaut)
        final_fee = (
            dto.delivery_fee
            if (dto.delivery_fee is not None and dto.delivery_fee > 0)
            else AxisAutoDetector.detect_fee(dto.delivery_address, db=self.db)
        )
        if is_province:
            # Province : pas de COD (marchandise = 0). Les frais sont dus par l'expéditeur
            # (déduits au reversement) ou déjà encaissés au caisse : le livreur n'encaisse rien.
            merchandise_amount = 0
        else:
            merchandise_amount = dto.merchandise_amount

        rec_id = dto.receptionniste_id if dto.receptionniste_id is not None else user_id
        rec_nom = dto.receptionniste_nom if dto.receptionniste_nom is not None else user_nom

        # Dynamic vendor auto-resolution / creation
        from backend.app.infrastructure.persistence.models import VendorORM
        effective_vendor_id = dto.vendor_id
        vendor = None
        if effective_vendor_id:
            vendor = self.db.query(VendorORM).filter(VendorORM.id == effective_vendor_id).first()
        if not vendor and dto.sender_name and dto.sender_name.strip():
            vendor = self.db.query(VendorORM).filter(VendorORM.nom == dto.sender_name.strip()).first()
        if not vendor:
            clean_name = (dto.sender_name or "Expéditeur Standard").strip()
            # Double check if vendor with clean_name exists
            vendor = self.db.query(VendorORM).filter(VendorORM.nom == clean_name).first()
            if not vendor:
                vendor = VendorORM(
                    nom=clean_name,
                    type_expediteur=sender_type_enum.value if hasattr(sender_type_enum, "value") else str(sender_type_enum),
                    telephone=dto.sender_phone,
                    adresse=dto.sender_address,
                    actif=1,
                )
                self.db.add(vendor)
                self.db.flush()
        effective_vendor_id = vendor.id

        # La fiche de l'expéditeur fait foi pour sa catégorie (un import n'en envoie pas).
        if vendor.type_expediteur in [s.value for s in SenderType]:
            sender_type_enum = SenderType(vendor.type_expediteur)

        flux_type = determiner_flux(
            province=is_province,
            sender_type=sender_type_enum,
            merchandise_amount=merchandise_amount or 0,
        )
        note_flux = (
            f" (indiqué {flux_demande}, classé {flux_type.value})"
            if flux_demande and flux_demande != flux_type.value
            else ""
        )

        # Auto-register unknown gare/cooperative in the referential
        from backend.app.infrastructure.persistence.models import PartnerORM
        from backend.app.domain.services.axis_detector import normalize_text
        from backend.app.infrastructure.persistence.models import ZoneORM
        addr_lower = (dto.delivery_address or "").lower()
        if "gare" in addr_lower or "cooperative" in addr_lower or "coop" in addr_lower:
            # Extract potential gare name (simple heuristic: after "gare" keyword)
            import re
            gare_match = re.search(r'gare\s+([a-zà-ÿ\-]+)', addr_lower)
            if gare_match:
                gare_name = gare_match.group(1).title()
                existing = self.db.query(PartnerORM).filter(PartnerORM.nom.ilike(f"%{gare_name}%")).first()
                if not existing:
                    # Determine axis from gare name or use detected axis
                    gare_axis = None
                    # Gares connues : zones de type « gare » du référentiel (base, pas de liste en dur)
                    for known_zone in self.db.query(ZoneORM).filter(ZoneORM.type == "gare").all():
                        known_gare = known_zone.nom
                        if normalize_text(gare_name) in normalize_text(known_gare) or normalize_text(known_gare) in normalize_text(gare_name):
                            gare_axis = known_zone.axe.code if known_zone.axe else None
                            break
                    if not gare_axis:
                        gare_axis = axis.value
                    new_partner = PartnerORM(
                        nom=gare_name,
                        type="GARE",
                        gare_rattachement=gare_name,
                        actif=1,
                    )
                    self.db.add(new_partner)
                    self.db.flush()

        parcel = Parcel(
            tracking_number=tracking_number,
            reception_date=reception_date,
            date_reception=date_reception,
            reschedule_date=dto.reschedule_date,
            vendor_id=effective_vendor_id,
            sender_type=sender_type_enum,
            # Nom de l'expéditeur repris de sa fiche s'il n'est pas saisi (import, API) :
            # sinon les écrans affichaient « Expéditeur #42 ».
            sender_name=(dto.sender_name or "").strip() or vendor.nom,
            sender_phone=sender_phone_vo,
            sender_address=dto.sender_address,
            recipient_name=dto.recipient_name.strip() if dto.recipient_name and dto.recipient_name.strip() else "Client",
            recipient_phone=phone,
            delivery_address=dto.delivery_address,
            designation=dto.designation,
            axis=axis,
            is_manual_axis=is_manual_axis,
            flux_type=flux_type,
            merchandise_amount=Money(merchandise_amount),
            delivery_fee=Money(final_fee),
            receptionniste_id=rec_id,
            receptionniste_nom=rec_nom,
            observation=dto.observation,
            encaissement_lieu=dto.encaissement_lieu or "LIVREUR",
            # True = frais déjà payés au caisse (non déduits au reversement). False = à récupérer à l'expéditeur.
            frais_prepayes_vendeur=bool(dto.frais_prepayes_vendeur),
            partner_name=(dto.partner_name or "").strip() or None,
        )

        saved = self.repo.save(parcel)
        self.record_history(
            colis_id=saved.id,
            action="RECEPTION_QUAI",
            user_id=rec_id,
            user_nom=rec_nom,
            statut_nouveau=saved.status.value,
            details=f"Colis réceptionné au Quai par {rec_nom or 'Agent Quai'} • Flux: {saved.flux_type.value}{note_flux} • Axe: {saved.axis.label}",
            parcel_domain=saved,
        )
        return self._to_response_dto(saved, include_history=True)

    def create_batch(
        self,
        dto: CreateBatchParcelDTO,
        user_id: Optional[int] = None,
        user_nom: Optional[str] = None,
    ) -> List[ParcelResponseDTO]:
        return [self.create_parcel(item, user_id=user_id, user_nom=user_nom) for item in dto.parcels]

    def update_status(
        self,
        parcel_id: int,
        dto: UpdateParcelStatusDTO,
        user_id: Optional[int] = None,
        user_nom: Optional[str] = None,
        user_role: Optional[str] = None,
    ) -> ParcelResponseDTO:
        parcel = self.repo.get_by_id(parcel_id)
        if not parcel:
            raise BusinessRuleViolationException(f"Colis introuvable (ID: {parcel_id})")

        old_status = parcel.status
        try:
            target_status = ParcelStatus(dto.status)
        except ValueError:
            raise BusinessRuleViolationException(f"Statut inconnu : '{dto.status}'.")
        self._verifier_non_reverse(self.db, parcel_id, target_status.value)

        # Colis mis en attente au pointage : impossible de le livrer, refuser, reporter ou sous-traiter
        # tant que l'attente n'est pas levée (l'indicateur est lu directement en base)
        statuts_bloques = (
            ParcelStatus.LIVRE,
            ParcelStatus.LIVRE_ENCAISSE,
            ParcelStatus.ENCAISSE,
            ParcelStatus.ANNULE_RETOUR,
            ParcelStatus.ANNULE,
            ParcelStatus.REPORTE,
            ParcelStatus.SOUS_TRAITE,
            ParcelStatus.RETOUR_BOUTIQUE,
        )
        if target_status in statuts_bloques:
            en_attente = self.db.query(ParcelORM.en_attente).filter(ParcelORM.id == parcel_id).scalar()
            if _est_vrai(en_attente):
                raise BusinessRuleViolationException(
                    "Colis mis en attente : levez la mise en attente (Mémo / Attente) avant de le livrer, refuser, reporter ou sous-traiter."
                )

        # Execute domain method according to target status
        if target_status == ParcelStatus.ASSIGNE:
            if not dto.courier_id:
                raise BusinessRuleViolationException("Coursier obligatoire pour l'assignation.")
            parcel.assign_to_courier(dto.courier_id, dto.tour_id)

        elif target_status == ParcelStatus.EN_COURS:
            parcel.start_delivery()

        elif target_status == ParcelStatus.LIVRE:
            if parcel.status == ParcelStatus.ASSIGNE:
                parcel.start_delivery()
            parcel.mark_as_delivered()

        elif target_status == ParcelStatus.ENCAISSE:
            if parcel.status == ParcelStatus.ASSIGNE:
                parcel.start_delivery()
            if not dto.payment_method:
                raise BusinessRuleViolationException("Mode de paiement obligatoire pour validation de l'encaissement.")
            parcel.mark_as_cashed(PaymentMethod(dto.payment_method))
            self._garder_reference_paiement(parcel, dto)

        elif target_status == ParcelStatus.LIVRE_ENCAISSE:
            if parcel.status == ParcelStatus.ASSIGNE:
                parcel.start_delivery()
            if parcel.status == ParcelStatus.SOUS_TRAITE:
                parcel.confirm_province_pickup()
            else:
                if not dto.payment_method:
                    raise BusinessRuleViolationException("Mode de paiement obligatoire pour validation de livraison.")
                parcel.mark_as_delivered(PaymentMethod(dto.payment_method))
            self._garder_reference_paiement(parcel, dto)

        elif target_status == ParcelStatus.REPORTE and old_status == ParcelStatus.REPORTE:
            # Colis déjà reporté : seul le changement de date est permis, le motif initial est conservé
            if not dto.reschedule_date:
                raise BusinessRuleViolationException("Nouvelle date de report (YYYY-MM-DD) obligatoire.")
            self._verifier_date_future(dto.reschedule_date, "de report")
            if parcel.reschedule_date and str(parcel.reschedule_date)[:10] == dto.reschedule_date[:10]:
                raise BusinessRuleViolationException("La nouvelle date de report est identique à la date actuelle.")
            ancienne_date = parcel.reschedule_date
            parcel.reschedule(dto.reschedule_date, parcel.incident_reason or "Report")
            dto.incident_reason = f"Changement de date du report : {ancienne_date or '?'} -> {dto.reschedule_date}"

        elif target_status == ParcelStatus.REPORTE:
            if parcel.status == ParcelStatus.ASSIGNE:
                parcel.start_delivery()
            if not dto.reschedule_date or not dto.incident_reason:
                raise BusinessRuleViolationException("Date de report (YYYY-MM-DD) et motif obligatoires.")
            self._verifier_date_future(dto.reschedule_date, "de report")
            parcel.reschedule(dto.reschedule_date, dto.incident_reason)

        elif target_status == ParcelStatus.ANNULE_RETOUR:
            if parcel.status == ParcelStatus.ASSIGNE:
                parcel.start_delivery()
            if not dto.incident_reason:
                raise BusinessRuleViolationException("Motif d'annulation ou refus obligatoire.")
            parcel.cancel_and_return(dto.incident_reason)

        elif target_status == ParcelStatus.ANNULE:
            if not dto.incident_reason or not dto.incident_reason.strip():
                raise BusinessRuleViolationException("Motif d'annulation obligatoire.")
            parcel.cancel_to_dock(dto.incident_reason.strip())

        elif target_status == ParcelStatus.SOUS_TRAITE:
            if not dto.partner_name or not dto.partner_reference:
                raise BusinessRuleViolationException("Nom de la coopérative et récépissé obligatoires.")
            partner_fee = Money(dto.partner_fee or 0)
            parcel.outsource_to_province(
                dto.partner_name,
                dto.partner_reference,
                partner_fee,
                dto.driver_contact,
                dto.vehicle_plate,
            )

        elif target_status == ParcelStatus.EN_DEPOT:
            if old_status == ParcelStatus.ASSIGNE:
                parcel.unassign()
            elif old_status in [ParcelStatus.REPORTE, ParcelStatus.ANNULE_RETOUR]:
                parcel.reintegrate_to_hub()
            else:
                if old_status in (ParcelStatus.ANNULE, ParcelStatus.RETOUR_EXPEDITEUR) and user_role != "SUPER_ADMIN":
                    raise DomainException("Seul le SUPER_ADMIN peut remettre en dépôt un colis annulé ou retourné à l'expéditeur.")
                ParcelStateMachine.validate_transition(old_status, ParcelStatus.EN_DEPOT)
                parcel.status = ParcelStatus.EN_DEPOT
                parcel.courier_id = None
                parcel.tour_id = None

        elif target_status == ParcelStatus.RETOUR_BOUTIQUE:
            parcel.return_to_merchant()

        elif target_status == ParcelStatus.RETOUR_EXPEDITEUR:
            parcel.return_to_sender_after_cancel()

        elif target_status == ParcelStatus.CLOTURE_CAISSE:
            parcel.close_in_cash()

        if dto.encaissement_lieu:
            parcel.encaissement_lieu = dto.encaissement_lieu
        if dto.frais_prepayes_vendeur is not None:
            if dto.frais_prepayes_vendeur != parcel.frais_prepayes_vendeur:
                parcel.frais_chez_vendeur = False
            parcel.frais_prepayes_vendeur = dto.frais_prepayes_vendeur
        if dto.repartition_vendeur:
            parcel.repartition_vendeur = dto.repartition_vendeur
        if dto.montant_encaisse_livreur is not None:
            parcel.montant_encaisse_livreur = Money(dto.montant_encaisse_livreur)
        if dto.montant_encaisse_vendeur is not None:
            parcel.montant_encaisse_vendeur = Money(dto.montant_encaisse_vendeur)

        if target_status in (ParcelStatus.ENCAISSE, ParcelStatus.LIVRE_ENCAISSE):
            split = parcel.collection_split()
            courier_amount = split["courier_merchandise"] + split["courier_fee"]
            vendor_amount = split["vendor_merchandise"] + split["vendor_fee"]

            if (
                dto.montant_encaisse_livreur is not None
                and Money(dto.montant_encaisse_livreur) != courier_amount
            ):
                raise BusinessRuleViolationException(
                    "Le montant attribué au livreur ne correspond pas au lieu et à la répartition COD/frais."
                )
            if (
                dto.montant_encaisse_vendeur is not None
                and Money(dto.montant_encaisse_vendeur) != vendor_amount
            ):
                raise BusinessRuleViolationException(
                    "Le montant attribué à l'expéditeur ne correspond pas au lieu et à la répartition COD/frais."
                )

            parcel.montant_encaisse_livreur = courier_amount
            parcel.montant_encaisse_vendeur = vendor_amount

        if target_status == ParcelStatus.ANNULE_RETOUR:
            # Refus : seuls les frais éventuellement perçus par le livreur restent dus au quai.
            # Sans ce montant, la décharge du soir oubliait l'argent que le livreur a en poche.
            parcel.montant_encaisse_livreur = Money(self._frais_percus_au_refus(parcel, dto))
            parcel.montant_encaisse_vendeur = Money.zero()

        if target_status in (ParcelStatus.ANNULE, ParcelStatus.RETOUR_EXPEDITEUR):
            # Annulé, puis Retour Expéditeur : rien n'est encaissé, ni par le livreur ni par
            # l'expéditeur ; rien n'est réclamé, quel que soit le moment de la transition.
            parcel.montant_encaisse_livreur = Money.zero()
            parcel.montant_encaisse_vendeur = Money.zero()

        # Persist updated parcel
        saved = self.repo.save(parcel)

        action_desc = f"Statut modifié de {old_status.value} vers {saved.status.value}"
        if dto.incident_reason:
            action_desc += f" (Motif: {dto.incident_reason})"
        if saved.status in (ParcelStatus.ANNULE, ParcelStatus.ANNULE_RETOUR):
            # Montants gardés dans l'historique pour le rapprochement (affichés, jamais comptés)
            action_desc += (
                f" — pour information : COD {int(saved.merchandise_amount.amount)} Ar, "
                f"frais {int(saved.delivery_fee.amount)} Ar"
            )
            if saved.status == ParcelStatus.ANNULE:
                action_desc += " (non comptés : colis annulé, remis au quai)"

        self.record_history(
            colis_id=saved.id,
            action="CHANGEMENT_STATUT",
            user_id=user_id,
            user_nom=user_nom,
            user_role=user_role,
            statut_precedent=old_status.value,
            statut_nouveau=saved.status.value,
            motif=dto.incident_reason,
            details=f"{action_desc} par {user_nom or 'Agent'}",
            parcel_domain=saved,
        )

        return self._to_response_dto(saved, include_history=True)

    def override_parcel_axis(
        self,
        parcel_id: int,
        new_axis: str,
        new_delivery_fee: int,
        user_id: Optional[int] = None,
        user_nom: Optional[str] = None,
        user_role: Optional[str] = None,
    ) -> ParcelResponseDTO:
        parcel = self.repo.get_by_id(parcel_id)
        if not parcel:
            raise BusinessRuleViolationException(f"Colis introuvable (ID: {parcel_id})")
        if new_delivery_fee is None:
            raise BusinessRuleViolationException("Le nouveau frais de livraison est obligatoire lors d'un changement d'axe.")

        old_axis = parcel.axis.value
        old_fee = parcel.delivery_fee.amount
        axis_code = new_axis.strip()
        gare_axis = get_axis_for_gare(axis_code, db=self.db)
        target_axis = gare_axis if gare_axis else LogisticAxis(axis_code)
        parcel.override_axis(target_axis, Money(new_delivery_fee))

        saved = self.repo.save(parcel)
        self.record_history(
            colis_id=saved.id,
            action="MODIFICATION_AXE",
            user_id=user_id,
            user_nom=user_nom,
            user_role=user_role,
            statut_precedent=saved.status.value,
            statut_nouveau=saved.status.value,
            motif=f"Frais de livraison : {old_fee} Ar ➔ {new_delivery_fee} Ar",
            details=(
                f"Axe logistique modifié manuellement de {old_axis} à {target_axis.value} par {user_nom or 'Agent'}"
                f" • Frais de livraison : {old_fee} Ar ➔ {new_delivery_fee} Ar"
            ),
            parcel_domain=saved,
        )
        return self._to_response_dto(saved, include_history=True)

    def update_parcel_contact(
        self,
        parcel_id: int,
        recipient_phone: Optional[str] = None,
        recipient_name: Optional[str] = None,
        delivery_address: Optional[str] = None,
        designation: Optional[str] = None,
        observation: Optional[str] = None,
        merchandise_amount: Optional[int] = None,
        delivery_fee: Optional[int] = None,
        encaissement_lieu: Optional[str] = None,
        frais_prepayes_vendeur: Optional[bool] = None,
        user_id: Optional[int] = None,
        user_nom: Optional[str] = None,
        user_role: Optional[str] = None,
        axis: Optional[str] = None,
        vente_partielle: Optional[bool] = None,
    ) -> ParcelResponseDTO:
        parcel = self.repo.get_by_id(parcel_id)
        if not parcel:
            raise BusinessRuleViolationException(f"Colis introuvable (ID: {parcel_id})")
        axe_avant = parcel.axis.value

        # Après le pointage de livraison, l'écran de suivi peut encore
        # enregistrer une vente partielle (montant réellement acheté et note
        # de restitution). Cette correction financière est la seule exception
        # autorisée sur un colis LIVRE : les coordonnées, l'adresse et les
        # tarifs restent verrouillés.
        is_partial_sale_adjustment = (
            parcel.status == ParcelStatus.LIVRE
            and merchandise_amount is not None
            and observation is not None
            and recipient_phone is None
            and recipient_name is None
            and delivery_address is None
            and designation is None
            and delivery_fee is None
            and encaissement_lieu is None
            and frais_prepayes_vendeur is None
        )
        if parcel.status == ParcelStatus.ANNULE_RETOUR or (
            parcel.status == ParcelStatus.LIVRE and not is_partial_sale_adjustment
        ):
            raise BusinessRuleViolationException(f"Impossible de modifier les informations d'un colis déjà {parcel.status.value}.")

        validated_phone = None
        notes = []
        if encaissement_lieu is not None:
            parcel.encaissement_lieu = encaissement_lieu
            notes.append(f"Lieu d'encaissement : {encaissement_lieu}")
        if frais_prepayes_vendeur is not None and frais_prepayes_vendeur != parcel.frais_prepayes_vendeur:
            parcel.frais_prepayes_vendeur = frais_prepayes_vendeur
            # « Prépayés au vendeur » : la boutique garde les frais, ils sont retenus au reversement.
            parcel.frais_chez_vendeur = bool(frais_prepayes_vendeur)
            notes.append("Frais de livraison prépayés au vendeur (déduits au reversement)" if frais_prepayes_vendeur else "Frais de livraison à encaisser par le livreur")
        if recipient_phone:
            validated_phone = PhoneNumber(recipient_phone)
            notes.append(f"Téléphone destinataire corrigé : {validated_phone.formatted}")
        if recipient_name and recipient_name.strip():
            notes.append(f"Nom destinataire : {recipient_name.strip()}")

        # Règle Métier 9 : Modification d'adresse et de tarif selon le statut
        new_fee_obj = Money(delivery_fee) if delivery_fee is not None else None
        old_fee = parcel.delivery_fee.amount
        old_addr = parcel.delivery_address

        # N'appeler la règle adresse/tarif que si l'un des deux change : elle refuse tout statut
        # final, ce qui bloquait la vente partielle sur un colis LIVRE (exception autorisée ci-dessus).
        if delivery_address is not None or new_fee_obj is not None:
            parcel.update_delivery_details(
                delivery_address=delivery_address,
                delivery_fee=new_fee_obj,
            )

        if delivery_address and delivery_address.strip() and delivery_address.strip() != old_addr:
            new_addr = delivery_address.strip()
            notes.append(f"Adresse modifiée : {new_addr}")
            # Réaffectation automatique de l'axe si le colis est en dépôt ou assigné
            if parcel.status in (ParcelStatus.EN_DEPOT, ParcelStatus.ASSIGNE):
                detection = AxisAutoDetector.detect(new_addr, db=self.db)
                if detection.axis != parcel.axis:
                    old_axis_val = parcel.axis.value
                    parcel.axis = detection.axis
                    parcel.is_manual_axis = False
                    notes.append(f"Axe réaffecté : {old_axis_val} ➔ {detection.axis.value}")
                    if parcel.status == ParcelStatus.ASSIGNE:
                        parcel.unassign()
                        notes.append("Désassigné de l'ancienne tournée suite à changement d'axe")

        # Axe choisi manuellement dans le formulaire : prioritaire sur la détection automatique
        if axis and axis.strip() and axis.strip() != parcel.axis.value:
            new_axis = LogisticAxis(axis.strip())
            old_axis_val = parcel.axis.value
            parcel.axis = new_axis
            parcel.is_manual_axis = True
            notes.append(f"Axe modifié manuellement : {old_axis_val} ➔ {new_axis.value}")
            if parcel.status == ParcelStatus.ASSIGNE:
                parcel.unassign()
                notes.append("Désassigné de l'ancienne tournée suite à changement d'axe")

        if delivery_fee is not None and delivery_fee != old_fee:
            notes.append(f"Frais de livraison ajustés : {delivery_fee} Ar (Nouveau total COD : {parcel.total_to_collect.amount} Ar)")

        if designation is not None:
            parcel.designation = designation.strip() if designation.strip() else None
            notes.append("Désignation mise à jour")
        if observation is not None:
            parcel.observation = observation.strip() if observation.strip() else None
            notes.append("Remarque / plage horaire mise à jour")
        if merchandise_amount is not None:
            if merchandise_amount < 0:
                raise BusinessRuleViolationException("Le montant de marchandise ne peut pas être négatif.")
            if vente_partielle:
                # Le COD prévu est conservé la première fois ; en cas de nouvelle correction on repart de lui.
                initial = int(parcel.montant_marchandise_initial or parcel.merchandise_amount.amount)
                if merchandise_amount > initial:
                    raise BusinessRuleViolationException(
                        f"Le montant vendu ({merchandise_amount} Ar) ne peut pas dépasser le COD initial ({initial} Ar)."
                    )
                reste = initial - merchandise_amount
                parcel.montant_marchandise_initial = initial
                parcel.montant_a_retourner = reste
                parcel.retour_marchandise_confirme = False
                parcel.marchandise_rendue_at = None
                parcel.marchandise_rendue_par = None
                notes.append(
                    f"Vente partielle : {merchandise_amount} Ar vendus sur {initial} Ar"
                    + (f" • {reste} Ar de marchandise à retourner à l'expéditeur" if reste else "")
                )
            parcel.merchandise_amount = Money(merchandise_amount)
            notes.append(f"Montant marchandise : {merchandise_amount} Ar")
        # Flux recalculé : un nouvel axe province fait passer le colis en PROVINCE ; sinon l'état
        # province est conservé (les axes de gare n'ont pas « PROV » dans leur code), et la
        # marchandise décide de COD ⇄ SIMPLE.
        axe_change = parcel.axis.value != axe_avant
        note = parcel.reclasser_flux(province=True if axe_change and axe_est_province(parcel.axis) else None)
        if note:
            notes.append(note)

        parcel.update_contact_info(
            recipient_phone=validated_phone,
            recipient_name=recipient_name,
        )
        saved = self.repo.save(parcel)

        if notes:
            action_name = "MODIFICATION_ADRESSE_TARIF" if (delivery_fee is not None or (delivery_address and delivery_address.strip() != old_addr)) else "MODIFICATION_INFOS"
            self.record_history(
                colis_id=saved.id,
                action=action_name,
                user_id=user_id,
                user_nom=user_nom,
                user_role=user_role,
                statut_precedent=saved.status.value,
                statut_nouveau=saved.status.value,
                motif=" • ".join(notes),
                details=f"Informations colis modifiées par {user_nom or 'Agent'} • {', '.join(notes)}",
                parcel_domain=saved,
            )

        return self._to_response_dto(saved, include_history=True)

    _PREFIXES_PHOTO = ("data:image/jpeg;base64,", "data:image/png;base64,", "data:image/webp;base64,")
    _TAILLE_MAX_PHOTO = 4_000_000  # caractères de la data-URL (~3 Mo d'image)

    def _colis_province_orm(self, parcel_id: int):
        from backend.app.infrastructure.persistence.models import ParcelORM

        orm = self.db.query(ParcelORM).filter(ParcelORM.id == parcel_id).first()
        if not orm:
            raise BusinessRuleViolationException(f"Colis introuvable (ID: {parcel_id})")
        if orm.type_flux != "PROVINCE":
            raise BusinessRuleViolationException("Les coordonnées du chauffeur ne concernent que les colis province.")
        return orm

    def save_driver_photo(
        self,
        parcel_id: int,
        image: str,
        user_id: Optional[int] = None,
        user_nom: Optional[str] = None,
        user_role: Optional[str] = None,
    ) -> ParcelResponseDTO:
        """Enregistre la photo des coordonnées du chauffeur (colis province). Une nouvelle photo remet
        « envoyé à l'expéditeur » à zéro : la photo à jour doit être renvoyée."""
        import base64

        orm = self._colis_province_orm(parcel_id)
        if not image.startswith(self._PREFIXES_PHOTO):
            raise BusinessRuleViolationException("Format de photo non pris en charge (JPEG, PNG ou WebP).")
        if len(image) > self._TAILLE_MAX_PHOTO:
            raise BusinessRuleViolationException("Photo trop lourde : réduisez-la (maximum environ 3 Mo).")
        try:
            base64.b64decode(image.split(",", 1)[1], validate=True)
        except Exception:
            raise BusinessRuleViolationException("Photo illisible : réessayez la prise de vue.")
        orm.photo_chauffeur = image
        orm.photo_chauffeur_prise = True
        orm.chauffeur_envoye_at = None
        orm.chauffeur_envoye_par = None
        self.db.flush()
        saved = self.repo.get_by_id(parcel_id)
        self.record_history(
            colis_id=parcel_id,
            action="PHOTO_CHAUFFEUR",
            user_id=user_id,
            user_nom=user_nom,
            user_role=user_role,
            statut_precedent=saved.status.value,
            statut_nouveau=saved.status.value,
            motif="Photo des coordonnées du chauffeur enregistrée",
            details=f"Photo des coordonnées du chauffeur enregistrée par {user_nom or 'Agent'}",
            parcel_domain=saved,
        )
        return self._to_response_dto(self.repo.get_by_id(parcel_id), include_history=True)

    def get_driver_photo(self, parcel_id: int) -> Optional[str]:
        from backend.app.infrastructure.persistence.models import ParcelORM

        orm = self.db.query(ParcelORM).filter(ParcelORM.id == parcel_id).first()
        if not orm:
            raise BusinessRuleViolationException(f"Colis introuvable (ID: {parcel_id})")
        return orm.photo_chauffeur if orm.photo_chauffeur_prise else None

    def mark_driver_sent(
        self,
        parcel_id: int,
        user_id: Optional[int] = None,
        user_nom: Optional[str] = None,
        user_role: Optional[str] = None,
    ) -> ParcelResponseDTO:
        """Note que les coordonnées du chauffeur ont été envoyées à l'expéditeur (trace anti-oubli)."""
        orm = self._colis_province_orm(parcel_id)
        if not (orm.photo_chauffeur_prise or orm.driver_contact or orm.vehicle_plate):
            raise BusinessRuleViolationException(
                "Rien à envoyer : renseignez le contact/la plaque du chauffeur ou ajoutez sa photo."
            )
        if orm.chauffeur_envoye_at:
            raise BusinessRuleViolationException("Les coordonnées du chauffeur sont déjà marquées comme envoyées.")
        orm.chauffeur_envoye_at = datetime.now().strftime("%Y-%m-%d %H:%M")
        orm.chauffeur_envoye_par = user_nom or "Agent"
        self.db.flush()
        saved = self.repo.get_by_id(parcel_id)
        self.record_history(
            colis_id=parcel_id,
            action="CHAUFFEUR_ENVOYE_EXPEDITEUR",
            user_id=user_id,
            user_nom=user_nom,
            user_role=user_role,
            statut_precedent=saved.status.value,
            statut_nouveau=saved.status.value,
            motif="Coordonnées du chauffeur envoyées à l'expéditeur",
            details=f"Coordonnées du chauffeur envoyées à l'expéditeur — noté par {user_nom or 'Agent'}",
            parcel_domain=saved,
        )
        return self._to_response_dto(self.repo.get_by_id(parcel_id), include_history=True)

    def confirm_return_amount(
        self,
        parcel_id: int,
        user_id: Optional[int] = None,
        user_nom: Optional[str] = None,
        user_role: Optional[str] = None,
    ) -> ParcelResponseDTO:
        """Confirme (au quai) que la marchandise non prise d'une vente partielle est bien revenue.

        Aucun mouvement d'argent : seul le suivi du montant à rendre à l'expéditeur est levé.
        """
        parcel = self.repo.get_by_id(parcel_id)
        if not parcel:
            raise BusinessRuleViolationException(f"Colis introuvable (ID: {parcel_id})")
        if not parcel.montant_a_retourner:
            raise BusinessRuleViolationException("Ce colis n'a aucune marchandise à retourner.")
        if parcel.retour_marchandise_confirme:
            raise BusinessRuleViolationException("Le retour de cette marchandise est déjà confirmé.")
        parcel.retour_marchandise_confirme = True
        saved = self.repo.save(parcel)
        motif = f"Retour confirmé : {int(saved.montant_a_retourner)} Ar de marchandise non prise"
        self.record_history(
            colis_id=saved.id,
            action="RETOUR_MARCHANDISE_CONFIRME",
            user_id=user_id,
            user_nom=user_nom,
            user_role=user_role,
            statut_precedent=saved.status.value,
            statut_nouveau=saved.status.value,
            motif=motif,
            details=f"{motif} • confirmé par {user_nom or 'Agent'}",
            parcel_domain=saved,
        )
        return self._to_response_dto(saved, include_history=True)

    def hand_back_to_sender(
        self,
        parcel_id: int,
        user_id: Optional[int] = None,
        user_nom: Optional[str] = None,
        user_role: Optional[str] = None,
    ) -> ParcelResponseDTO:
        """Trace la remise à l'expéditeur de la marchandise non prise, une fois revenue au bureau.

        Aucun mouvement d'argent.
        """
        parcel = self.repo.get_by_id(parcel_id)
        if not parcel:
            raise BusinessRuleViolationException(f"Colis introuvable (ID: {parcel_id})")
        if not parcel.montant_a_retourner:
            raise BusinessRuleViolationException("Ce colis n'a aucune marchandise à retourner.")
        if not parcel.retour_marchandise_confirme:
            raise BusinessRuleViolationException("La marchandise doit d'abord être revenue au bureau.")
        if parcel.marchandise_rendue_at:
            raise BusinessRuleViolationException("Cette marchandise a déjà été rendue à l'expéditeur.")
        parcel.marchandise_rendue_at = datetime.now().strftime("%Y-%m-%d %H:%M")
        parcel.marchandise_rendue_par = user_nom or "Agent"
        saved = self.repo.save(parcel)
        motif = f"Rendu à l'expéditeur : {int(saved.montant_a_retourner)} Ar de marchandise non prise"
        self.record_history(
            colis_id=saved.id,
            action="MARCHANDISE_RENDUE_EXPEDITEUR",
            user_id=user_id,
            user_nom=user_nom,
            user_role=user_role,
            statut_precedent=saved.status.value,
            statut_nouveau=saved.status.value,
            motif=motif,
            details=f"{motif} • remis par {user_nom or 'Agent'}",
            parcel_domain=saved,
        )
        return self._to_response_dto(saved, include_history=True)

    def admin_edit_parcel(
        self,
        parcel_id: int,
        recipient_name: Optional[str] = None,
        recipient_phone: Optional[str] = None,
        delivery_address: Optional[str] = None,
        designation: Optional[str] = None,
        observation: Optional[str] = None,
        merchandise_amount: Optional[int] = None,
        delivery_fee: Optional[int] = None,
        encaissement_lieu: Optional[str] = None,
        frais_prepayes_vendeur: Optional[bool] = None,
        axis: Optional[str] = None,
        frais_chez_vendeur: Optional[bool] = None,
        user_id: Optional[int] = None,
        user_nom: Optional[str] = None,
        user_role: Optional[str] = None,
    ) -> ParcelResponseDTO:
        """Édition complète par l'administrateur : tout statut sauf colis clôturé.
        Les règles de verrouillage par statut ne s'appliquent pas ; chaque modification est tracée."""
        parcel = self.repo.get_by_id(parcel_id)
        if not parcel:
            raise BusinessRuleViolationException(f"Colis introuvable (ID: {parcel_id})")
        if parcel.status == ParcelStatus.CLOTURE_CAISSE:
            raise BusinessRuleViolationException("Colis clôturé en caisse : modification impossible.")
        # Colis déjà reversé : ses montants figurent sur un bordereau émis, ils ne bougent plus
        # (le téléphone, l'adresse, la désignation restent corrigeables).
        p_orm = self.db.query(ParcelORM).filter(ParcelORM.id == parcel_id).first()
        if p_orm is not None and p_orm.statut_reversement == "REVERSE":
            changements = [
                nom for nom, nouveau, actuel in (
                    ("marchandise", merchandise_amount, int(p_orm.montant_marchandise or 0)),
                    ("frais de livraison", delivery_fee, int(p_orm.frais_livraison or 0)),
                    ("lieu d'encaissement", encaissement_lieu, p_orm.encaissement_lieu),
                    ("frais prépayés", frais_prepayes_vendeur, bool(p_orm.frais_prepayes_vendeur)),
                    ("frais chez l'expéditeur", frais_chez_vendeur, bool(p_orm.frais_chez_vendeur)),
                )
                if nouveau is not None and nouveau != actuel
            ]
            if changements:
                raise BusinessRuleViolationException(
                    f"Colis BDR-{p_orm.numero_bordereau} déjà reversé à l'expéditeur : "
                    f"{', '.join(changements)} non modifiable(s)."
                )

        statut_avant = parcel.status.value
        notes = []

        if recipient_name is not None and recipient_name.strip():
            if recipient_name.strip() != parcel.recipient_name:
                notes.append(f"Destinataire : {parcel.recipient_name} ➔ {recipient_name.strip()}")
                parcel.recipient_name = recipient_name.strip()
        if recipient_phone is not None and recipient_phone.strip():
            validated = PhoneNumber(recipient_phone.strip())
            if validated.formatted != (parcel.recipient_phone.formatted if parcel.recipient_phone else None):
                notes.append(f"Téléphone : {validated.formatted}")
                parcel.recipient_phone = validated
        if delivery_address is not None and delivery_address.strip():
            if delivery_address.strip() != parcel.delivery_address:
                notes.append(f"Adresse : {parcel.delivery_address} ➔ {delivery_address.strip()}")
                parcel.delivery_address = delivery_address.strip()
        if designation is not None:
            nouvelle = designation.strip() or None
            if nouvelle != parcel.designation:
                notes.append(f"Désignation : {parcel.designation} ➔ {nouvelle}")
                parcel.designation = nouvelle
        if observation is not None:
            nouvelle = observation.strip() or None
            if nouvelle != parcel.observation:
                notes.append("Remarque modifiée")
                parcel.observation = nouvelle
        if merchandise_amount is not None and merchandise_amount != parcel.merchandise_amount.amount:
            notes.append(f"Marchandise : {parcel.merchandise_amount.amount} ➔ {merchandise_amount} Ar")
            parcel.merchandise_amount = Money(merchandise_amount)
        if delivery_fee is not None and delivery_fee != parcel.delivery_fee.amount:
            notes.append(f"Frais de livraison : {parcel.delivery_fee.amount} ➔ {delivery_fee} Ar")
            parcel.delivery_fee = Money(delivery_fee)
        if encaissement_lieu is not None and encaissement_lieu != parcel.encaissement_lieu:
            notes.append(f"Lieu d'encaissement : {parcel.encaissement_lieu} ➔ {encaissement_lieu}")
            parcel.encaissement_lieu = encaissement_lieu
        if frais_prepayes_vendeur is not None and frais_prepayes_vendeur != parcel.frais_prepayes_vendeur:
            notes.append(f"Frais prépayés vendeur : {parcel.frais_prepayes_vendeur} ➔ {frais_prepayes_vendeur}")
            parcel.frais_prepayes_vendeur = frais_prepayes_vendeur
            parcel.frais_chez_vendeur = False  # par défaut : frais payés à TMS
        if frais_chez_vendeur is not None:
            nouveau = bool(frais_chez_vendeur) and parcel.frais_prepayes_vendeur
            if nouveau != parcel.frais_chez_vendeur:
                notes.append(
                    "Frais gardés par la boutique (retenus au reversement)" if nouveau
                    else "Frais prépayés à TMS (rien à retenir au reversement)"
                )
                parcel.frais_chez_vendeur = nouveau
        if axis:
            nouvel_axe = LogisticAxis(axis)
            if nouvel_axe != parcel.axis:
                notes.append(f"Axe : {parcel.axis.value} ➔ {nouvel_axe.value}")
                parcel.axis = nouvel_axe
                parcel.is_manual_axis = True
                # Cohérence du flux avec l'axe (même règle que Parcel.override_axis)
                note = parcel.reclasser_flux(province=axe_est_province(nouvel_axe))
                if note:
                    notes.append(note)
        # Marchandise modifiée : le flux suit (COD ⇄ SIMPLE). Sans effet si rien n'a changé.
        note = parcel.reclasser_flux()
        if note:
            notes.append(note)

        if not notes:
            return self._to_response_dto(parcel, include_history=True)

        saved = self.repo.save(parcel)
        self.record_history(
            colis_id=saved.id,
            action="MODIFICATION_ADMIN",
            user_id=user_id,
            user_nom=user_nom,
            user_role=user_role,
            statut_precedent=statut_avant,
            statut_nouveau=saved.status.value,
            motif=" • ".join(notes),
            details=f"Modification administrateur par {user_nom or 'Admin'} • {' • '.join(notes)}",
            parcel_domain=saved,
        )
        return self._to_response_dto(saved, include_history=True)

    def get_parcel(self, parcel_id: int) -> Optional[ParcelResponseDTO]:
        p = self.repo.get_by_id(parcel_id)
        return self._to_response_dto(p, include_history=True) if p else None

    def list_parcels(
        self,
        status: Optional[str] = None,
        axis: Optional[str] = None,
        date_str: Optional[str] = None,
        tour_id: Optional[int] = None,
        courier_id: Optional[int] = None,
        flux_type: Optional[str] = None,
        receptionniste_id: Optional[int] = None,
    ) -> List[ParcelResponseDTO]:
        q = self.db.query(ParcelORM).filter(ParcelORM.actif == 1)
        if status:
            q = q.filter(ParcelORM.statut == status)
        if axis:
            q = q.filter(ParcelORM.axe == axis)
        if date_str:
            q = q.outerjoin(TourORM, ParcelORM.tournee_id == TourORM.id)
            q = q.filter(
                or_(
                    ParcelORM.date_reception == date_str,
                    TourORM.date_tournee == date_str,
                    ParcelORM.date_report == date_str,
                )
            )
        if tour_id is not None:
            q = q.filter(ParcelORM.tournee_id == tour_id)
        if courier_id is not None:
            q = q.filter(ParcelORM.livreur_id == courier_id)
        if flux_type:
            q = q.filter(ParcelORM.type_flux == flux_type)
        if receptionniste_id is not None:
            q = q.filter(ParcelORM.receptionniste_id == receptionniste_id)

        orms = q.order_by(ParcelORM.id.desc()).all()
        parcels = [self.repo._to_domain(o) for o in orms]
        return [self._to_response_dto(p) for p in parcels]

    def reassign_parcel(
        self,
        parcel_id: int,
        courier_id: int,
        tour_id: Optional[int] = None,
        tour_date: Optional[str] = None,
        reason: Optional[str] = None,
        user_role: str = "SUPER_ADMIN",
        user_id: Optional[int] = None,
        user_nom: Optional[str] = None,
        peut_reassigner_en_cours: Optional[bool] = None,
    ) -> ParcelResponseDTO:
        self._verifier_non_reverse(self.db, parcel_id)
        # Permission « colis.reassigner_en_cours » (calculée par le routeur) ; à défaut : Super Admin
        if peut_reassigner_en_cours is None:
            peut_reassigner_en_cours = user_role == "SUPER_ADMIN"
        parcel = self.repo.get_by_id(parcel_id)
        if not parcel:
            raise BusinessRuleViolationException(f"Colis introuvable (ID: {parcel_id})")

        # RBAC Check according to CDC Section 3 & 8.1
        if parcel.status == ParcelStatus.EN_COURS:
            if not peut_reassigner_en_cours:
                raise BusinessRuleViolationException(
                    f"Le colis BDR-{parcel.tracking_number} est déjà en cours de livraison. "
                    f"Seul le Super Admin est habilité à effectuer une réassignation d'urgence."
                )
        elif parcel.status not in [ParcelStatus.EN_DEPOT, ParcelStatus.ASSIGNE, ParcelStatus.REPORTE]:
            raise BusinessRuleViolationException(
                f"Impossible de réassigner le colis BDR-{parcel.tracking_number} au statut '{parcel.status.value}'."
            )

        # Resolve or create target tour
        from backend.app.infrastructure.persistence.models import TourORM
        target_tour_id = tour_id
        if not target_tour_id:
            effective_date = tour_date or parcel.reception_date
            existing_tour = self.db.query(TourORM).filter(
                TourORM.livreur_id == courier_id,
                TourORM.date_tournee == effective_date,
            ).first()
            if existing_tour:
                target_tour_id = existing_tour.id
            else:
                new_tour = TourORM(
                    date_tournee=effective_date,
                    livreur_id=courier_id,
                    statut="ASSIGNE",
                    total_theorique_caisse=0,
                    total_reel_verse=0,
                )
                self.db.add(new_tour)
                self.db.commit()
                self.db.refresh(new_tour)
                target_tour_id = new_tour.id

        old_status = parcel.status
        old_courier_id = parcel.courier_id

        courier_name = None
        from backend.app.infrastructure.persistence.models import UserORM
        courier_orm = self.db.query(UserORM).filter(UserORM.id == courier_id).first()
        if courier_orm:
            courier_name = courier_orm.nom_complet

        assignment_motif = (
            reason
            or (f"Réassignation d'urgence (Super Admin) vers le coursier #{courier_id}"
                if old_status == ParcelStatus.EN_COURS
                else f"Réassigné du coursier #{old_courier_id} vers le coursier #{courier_id}")
        )

        parcel.assign_to_courier(courier_id=courier_id, tour_id=target_tour_id, reason=assignment_motif)
        saved = self.repo.save(parcel)

        # Record audit trail
        assignment_details = (
            f"Colis réassigné au coursier {courier_name or courier_id} (Tournée #{target_tour_id}) par {user_nom or user_role}"
        )
        self.record_history(
            colis_id=saved.id,
            action="AFFECTATION_LIVREUR",
            user_id=user_id,
            user_nom=user_nom,
            user_role=user_role,
            statut_precedent=old_status.value,
            statut_nouveau=saved.status.value,
            motif=assignment_motif,
            details=assignment_details,
            parcel_domain=saved,
        )

        # Recalculate totals on target tour
        from backend.app.infrastructure.persistence.repositories import PostgresTourRepository
        tour_repo = PostgresTourRepository(self.db)
        if target_tour_id:
            t = tour_repo.get_by_id(target_tour_id)
            if t:
                parcels_in_tour = self.db.query(ParcelORM).filter(ParcelORM.tournee_id == target_tour_id, ParcelORM.actif == 1).all()
                t.parcels = [self.repo._to_domain(po) for po in parcels_in_tour]
                t.calculate_theoretical_total()
                tour_repo.save(t)

        self.db.commit()
        return self._to_response_dto(saved, include_history=True)

    def return_to_depot(
        self,
        parcel_id: int,
        reason: Optional[str] = None,
        user_role: str = "SUPERVISEUR",
        user_id: Optional[int] = None,
        user_nom: Optional[str] = None,
    ) -> ParcelResponseDTO:
        """Remet un colis au dépôt (EN_DEPOT) sans le réassigner.

        Réservé aux colis Reportés (REPORTE) ou Refusés (ANNULE_RETOUR).
        Un colis retourné au dépôt n'est jamais réassigné automatiquement.
        """
        parcel = self.repo.get_by_id(parcel_id)
        if not parcel:
            raise BusinessRuleViolationException(f"Colis introuvable (ID: {parcel_id})")

        self._verifier_non_reverse(self.db, parcel_id)
        if parcel.status not in (ParcelStatus.REPORTE, ParcelStatus.ANNULE_RETOUR):
            raise BusinessRuleViolationException(
                f"Retour au dépôt impossible pour le colis BDR-{parcel.tracking_number} au statut "
                f"'{parcel.status.value}' (autorisé : Reporté ou Refusé)."
            )

        old_status = parcel.status
        old_courier_id = parcel.courier_id
        motif_depot = reason or f"Retour au dépôt depuis le coursier #{old_courier_id}"

        # Retour au dépôt (libère le coursier et la tournée)
        old_tour_id = parcel.tour_id
        parcel.unassign()
        saved = self.repo.save(parcel)
        self.record_history(
            colis_id=saved.id,
            action="RETOUR_DEPOT",
            user_id=user_id,
            user_nom=user_nom,
            user_role=user_role,
            statut_precedent=old_status.value,
            statut_nouveau=ParcelStatus.EN_DEPOT.value,
            motif=motif_depot,
            details=f"Colis remis au dépôt par {user_nom or user_role} (non réassigné)",
            parcel_domain=saved,
        )
        self.db.commit()

        # Recalcule le total théorique de l'ancienne tournée (le colis n'en fait plus partie)
        if old_tour_id:
            from backend.app.infrastructure.persistence.models import ParcelORM
            from backend.app.infrastructure.persistence.repositories import PostgresTourRepository
            tour_repo = PostgresTourRepository(self.db)
            old_tour = tour_repo.get_by_id(old_tour_id)
            if old_tour:
                parcels_in_old_tour = (
                    self.db.query(ParcelORM)
                    .filter(ParcelORM.tournee_id == old_tour_id, ParcelORM.actif == 1)
                    .all()
                )
                old_tour.parcels = [self.repo._to_domain(po) for po in parcels_in_old_tour]
                old_tour.calculate_theoretical_total()
                tour_repo.save(old_tour)
                self.db.commit()

        return self._to_response_dto(saved, include_history=True)

    def mark_as_prepaid(
        self,
        parcel_id: int,
        dto: MarkPrepaidDTO,
        user_id: Optional[int] = None,
        user_nom: Optional[str] = None,
        user_role: Optional[str] = None,
    ) -> ParcelResponseDTO:
        """Handle scenario where customer pays in advance to the headquarters or shop while parcel is in tour."""
        parcel = self.repo.get_by_id(parcel_id)
        if not parcel:
            raise BusinessRuleViolationException(f"Colis #{parcel_id} introuvable.")

        if parcel.status in (ParcelStatus.CLOTURE_CAISSE, ParcelStatus.RETOUR_BOUTIQUE):
            raise BusinessRuleViolationException(
                f"Impossible d'enregistrer un paiement anticipé pour un colis au statut '{parcel.status.value}'."
            )

        try:
            pm = PaymentMethod(dto.payment_method)
        except ValueError:
            pm = PaymentMethod.MVOLA

        parcel.mark_as_prepaid(
            prepaid_type=dto.prepaid_type,
            payment_method=pm,
            payment_reference=dto.payment_reference,
        )

        saved = self.repo.save(parcel)

        # Audit trail in status history
        motif_audit = f"Paiement anticipé ({dto.payment_method}): COD neutralisé ({dto.prepaid_type})"
        if dto.payment_reference:
            motif_audit += f" - Réf: {dto.payment_reference}"

        self.record_history(
            colis_id=saved.id,
            action="REGLEMENT_PREPAYE",
            user_id=user_id,
            user_nom=user_nom,
            user_role=user_role,
            statut_precedent=parcel.status.value,
            statut_nouveau=saved.status.value,
            motif=motif_audit,
            details=f"Paiement anticipé validé par {user_nom or 'Agent'}: {dto.payment_method} ({dto.prepaid_type}) - Réf: {dto.payment_reference or 'N/A'}",
            parcel_domain=saved,
        )

        # If parcel was assigned to a tour, update tour theoretical total
        if parcel.tour_id:
            from backend.app.infrastructure.persistence.repositories import PostgresTourRepository
            tour_repo = PostgresTourRepository(self.db)
            t = tour_repo.get_by_id(parcel.tour_id)
            if t:
                parcels_in_tour = self.db.query(ParcelORM).filter(ParcelORM.tournee_id == parcel.tour_id, ParcelORM.actif == 1).all()
                t.parcels = [self.repo._to_domain(po) for po in parcels_in_tour]
                t.calculate_theoretical_total()
                tour_repo.save(t)

        self.db.commit()
        return self._to_response_dto(saved, include_history=True)

    # Statuts sans aucun mouvement d'argent : seuls ceux-là peuvent être supprimés définitivement.
    STATUTS_SUPPRIMABLES = ("EN_DEPOT", "ASSIGNE", "ANNULE")

    @classmethod
    def _verifier_sans_argent(cls, p_orm) -> None:
        """Interdit la suppression d'un colis qui a touché de l'argent (encaissé, livré, refusé
        avec frais, clôturé) ou déjà reversé : la suppression effaçait la trace comptable."""
        if getattr(p_orm, "statut_reversement", None) == "REVERSE" or p_orm.statut not in cls.STATUTS_SUPPRIMABLES:
            raise BusinessRuleViolationException(
                f"Colis BDR-{p_orm.numero_bordereau} ({p_orm.statut}"
                f"{', reversé' if getattr(p_orm, 'statut_reversement', None) == 'REVERSE' else ''}) : "
                "suppression interdite, il a déjà un impact sur la caisse ou le reversement. "
                "Utilisez une correction (Édition admin) à la place."
            )

    @staticmethod
    def _verifier_non_reverse(db, parcel_id: int, cible: Optional[str] = None) -> None:
        """Un colis déjà reversé à l'expéditeur ne repart plus en circulation (seule son issue
        finale, le retour à la boutique, reste possible)."""
        p = db.query(ParcelORM).filter(ParcelORM.id == parcel_id).first()
        if p is not None and p.statut_reversement == "REVERSE" and cible != "RETOUR_BOUTIQUE":
            raise BusinessRuleViolationException(
                f"Colis BDR-{p.numero_bordereau} déjà reversé à l'expéditeur : il ne peut plus changer de statut "
                "ni être remis en circulation."
            )

    def delete_parcel(
        self, parcel_id: int, user_role: str, user_id: Optional[int] = None,
        peut_supprimer_hors_depot: Optional[bool] = None,
    ) -> bool:
        """Supprime définitivement un colis : à tout statut avec la permission « colis.supprimer_hors_depot »,
        sinon uniquement s'il est encore EN_DEPOT (permission calculée par le routeur ; à défaut, d'après le rôle)."""
        if peut_supprimer_hors_depot is None:  # appel sans permission calculée : règle historique par rôle
            if user_role not in ["RECEPTIONNISTE", "SUPERVISEUR", "SUPER_ADMIN"]:
                raise BusinessRuleViolationException(
                    f"Action non autorisée. Profil requis : RECEPTIONNISTE, SUPERVISEUR ou SUPER_ADMIN (profil actuel : {user_role})."
                )
            peut_supprimer_hors_depot = user_role in ("SUPERVISEUR", "SUPER_ADMIN")

        parcel_orm = self.db.query(ParcelORM).filter(ParcelORM.id == parcel_id).first()
        if not parcel_orm:
            raise DomainException(f"Colis #{parcel_id} introuvable.")

        if not peut_supprimer_hors_depot and parcel_orm.statut != "EN_DEPOT":
            raise BusinessRuleViolationException(
                f"Action non autorisée. Vous ne pouvez supprimer que les colis encore en dépôt (EN_DEPOT). Statut actuel : {parcel_orm.statut}."
            )
        self._verifier_sans_argent(parcel_orm)

        from backend.app.infrastructure.persistence.models import (
            CourierDebtORM,
            CashCollectionORM,
        )

        # 1. Détacher les dettes éventuelles
        self.db.query(CourierDebtORM).filter(CourierDebtORM.colis_id == parcel_id).update({"colis_id": None})

        # 2. Supprimer les encaissements associés
        self.db.query(CashCollectionORM).filter(CashCollectionORM.colis_id == parcel_id).delete()

        # 3. Supprimer l'historique de statut
        self.db.query(ParcelStatusHistoryORM).filter(ParcelStatusHistoryORM.colis_id == parcel_id).delete()

        tour_id = parcel_orm.tournee_id

        # 4. Supprimer le colis
        self.db.delete(parcel_orm)

        # 5. Si le colis était affecté à une tournée, mettre à jour la tournée
        if tour_id:
            from backend.app.infrastructure.persistence.repositories import PostgresTourRepository
            tour_repo = PostgresTourRepository(self.db)
            t = tour_repo.get_by_id(tour_id)
            if t:
                remaining = self.db.query(ParcelORM).filter(
                    ParcelORM.tournee_id == tour_id,
                    ParcelORM.actif == 1,
                    ParcelORM.id != parcel_id,
                ).all()
                t.parcels = [self.repo._to_domain(po) for po in remaining]
                t.calculate_theoretical_total()
                tour_repo.save(t)

        self.db.commit()
        return True

    def delete_parcels(
        self, parcel_ids: List[int], user_role: str, user_id: Optional[int] = None,
        peut_supprimer_hors_depot: Optional[bool] = None,
    ) -> dict:
        """Supprime par lot une liste de colis (hors dépôt : permission « colis.supprimer_hors_depot »)."""
        if peut_supprimer_hors_depot is None:  # appel sans permission calculée : règle historique par rôle
            if user_role not in ["RECEPTIONNISTE", "SUPERVISEUR", "SUPER_ADMIN"]:
                raise BusinessRuleViolationException(
                    f"Action non autorisée. Profil requis : RECEPTIONNISTE, SUPERVISEUR ou SUPER_ADMIN (profil actuel : {user_role})."
                )
            peut_supprimer_hors_depot = user_role in ("SUPERVISEUR", "SUPER_ADMIN")

        if not parcel_ids:
            return {"success": True, "deleted_count": 0, "deleted_ids": [], "errors": []}

        for pid in parcel_ids:
            p_orm = self.db.query(ParcelORM).filter(ParcelORM.id == pid).first()
            if p_orm and not peut_supprimer_hors_depot and p_orm.statut != "EN_DEPOT":
                raise BusinessRuleViolationException(
                    f"Colis #{p_orm.numero_bordereau or pid} n'est plus en dépôt (statut : {p_orm.statut}). Suppression hors dépôt non autorisée pour votre profil."
                )
            if p_orm:
                self._verifier_sans_argent(p_orm)

        from backend.app.infrastructure.persistence.models import (
            CourierDebtORM,
            CashCollectionORM,
        )
        from backend.app.infrastructure.persistence.repositories import PostgresTourRepository

        tour_repo = PostgresTourRepository(self.db)
        deleted_ids = []
        errors = []
        impacted_tour_ids = set()

        for pid in parcel_ids:
            try:
                p_orm = self.db.query(ParcelORM).filter(ParcelORM.id == pid).first()
                if not p_orm:
                    continue
                if p_orm.tournee_id:
                    impacted_tour_ids.add(p_orm.tournee_id)

                self.db.query(CourierDebtORM).filter(CourierDebtORM.colis_id == pid).update({"colis_id": None})
                self.db.query(CashCollectionORM).filter(CashCollectionORM.colis_id == pid).delete()
                self.db.query(ParcelStatusHistoryORM).filter(ParcelStatusHistoryORM.colis_id == pid).delete()
                self.db.delete(p_orm)
                deleted_ids.append(pid)
            except Exception as e:
                errors.append(f"Colis #{pid}: {str(e)}")

        for tid in impacted_tour_ids:
            t = tour_repo.get_by_id(tid)
            if t:
                remaining = self.db.query(ParcelORM).filter(
                    ParcelORM.tournee_id == tid,
                    ParcelORM.actif == 1,
                    ~ParcelORM.id.in_(deleted_ids),
                ).all()
                t.parcels = [self.repo._to_domain(po) for po in remaining]
                t.calculate_theoretical_total()
                tour_repo.save(t)

        self.db.commit()
        return {
            "success": True,
            "deleted_count": len(deleted_ids),
            "deleted_ids": deleted_ids,
            "errors": errors,
        }

    def update_date_reception(
        self,
        parcel_id: int,
        new_date_reception: str,
        user_id: Optional[int] = None,
        user_nom: Optional[str] = None,
        user_role: Optional[str] = None,
    ) -> ParcelResponseDTO:
        """A1: Modifier date_reception post-création. RBAC: Superviseur / Super Admin seulement."""
        if user_role not in ("SUPERVISEUR", "SUPER_ADMIN"):
            raise BusinessRuleViolationException(
                "Seul Superviseur ou Super Admin peut modifier la date de réception."
            )

        parcel = self.repo.get_by_id(parcel_id)
        if not parcel:
            raise BusinessRuleViolationException(f"Colis introuvable (ID: {parcel_id})")

        new_date = self._validate_date_reception(new_date_reception)
        old_date = parcel.date_reception.isoformat() if parcel.date_reception else parcel.reception_date

        parcel.date_reception = new_date
        saved = self.repo.save(parcel)

        self.record_history(
            colis_id=saved.id,
            action="CORRECTION_DATE_RECEPTION",
            user_id=user_id,
            user_nom=user_nom,
            user_role=user_role,
            statut_precedent=saved.status.value,
            statut_nouveau=saved.status.value,
            motif="Correction date de réception",
            details=f"Date de réception modifiée de {old_date} à {new_date.isoformat()} par {user_nom or user_role}",
            parcel_domain=saved,
        )

        # Also write to audit_log (sauf compte fantôme : aucune trace)
        if not acteur_fantome(self.db, user_id, user_role):
            from backend.app.infrastructure.persistence.models import AuditLogORM
            audit = AuditLogORM(
                utilisateur_id=user_id,
                action="EDIT_DATE_RECEPTION",
                entite="COLIS",
                entite_id=saved.id,
                details=f"old={old_date}, new={new_date.isoformat()}",
            )
            self.db.add(audit)
            self.db.commit()

        return self._to_response_dto(saved, include_history=True)

    def list_parcels_by_date_reception(self, date_reception: str) -> List[ParcelResponseDTO]:
        """Filter parcels by business reception date (A1)."""
        orms = (
            self.db.query(ParcelORM)
            .filter(ParcelORM.actif == 1, ParcelORM.date_reception == date_reception)
            .order_by(ParcelORM.id.desc())
            .all()
        )
        parcels = [self.repo._to_domain(o) for o in orms]
        return [self._to_response_dto(p) for p in parcels]

