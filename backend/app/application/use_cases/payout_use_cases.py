"""Use cases for Vendor Payouts & Remittances (Reversements Cybermarchands & Donneurs d'Ordre).
Implements the exact accounting formula from CDC Section 13.3.
"""

from datetime import datetime, timezone
from typing import List, Optional
from sqlalchemy import and_, or_
from sqlalchemy.orm import Session
from backend.app.domain.exceptions import BusinessRuleViolationException, EntityNotFoundException
from backend.app.infrastructure.persistence.models import (
    ParcelORM,
    VendorORM,
    VendorPayoutORM,
)
from backend.app.application.dtos.payout_dtos import (
    CreatePayoutDTO,
    PayoutParcelSummaryDTO,
    PayoutResponseDTO,
    PendingPayoutSummaryDTO,
)


class PayoutUseCases:
    def __init__(self, session: Session):
        self.session = session

    @staticmethod
    def _parcel_breakdown(parcel: ParcelORM) -> dict[str, int]:
        """Ventile un colis selon le bénéficiaire réel du COD et des frais.

        - Un COD déjà encaissé directement par l'expéditeur ne lui est pas reversé une seconde fois.
        - Les frais ne sont déduits du reversement QUE s'ils n'ont pas été payés à TMS par le client :
          frais payés au livreur ou au quai = déjà perçus, rien à récupérer (décision métier du
          13/12/2026 : auparavant ils étaient aussi déduits, l'expéditeur payait donc les frais en double).
        - Frais à récupérer chez l'expéditeur : frais reçus par l'expéditeur lui-même, colis PROVINCE
          (aucun COD, frais dus par l'expéditeur), colis refusé dont le destinataire n'a pas payé les frais.
        """
        statut = getattr(parcel, "statut", None)
        if statut in ("ANNULE_RETOUR", "RETOUR_BOUTIQUE"):
            return PayoutUseCases._refused_parcel_breakdown(parcel)

        merchandise = int(parcel.montant_marchandise or 0)
        delivery_fee = int(parcel.frais_livraison or 0)
        is_province = getattr(parcel, "type_flux", None) == "PROVINCE"
        # Frais encaissés par le livreur/quai : jamais pour un colis province (dus par l'expéditeur ou payés au caisse)
        effective_fee = 0 if (bool(getattr(parcel, "frais_prepayes_vendeur", False)) or is_province) else delivery_fee
        location = parcel.encaissement_lieu or "LIVREUR"
        repartition = parcel.repartition_vendeur or "COD_SEUL"

        vendor_merchandise = 0
        vendor_fee = 0
        courier_merchandise = 0
        courier_fee = 0
        siege_merchandise = 0
        siege_fee = 0

        if location == "SIEGE":
            siege_merchandise, siege_fee = merchandise, effective_fee
        elif location == "DIRECT_VENDEUR":
            if repartition == "COD_SEUL":
                vendor_merchandise, courier_fee = merchandise, effective_fee
            elif repartition == "FRAIS_SEUL":
                courier_merchandise, vendor_fee = merchandise, effective_fee
            elif repartition == "TOUT_VENDEUR":
                vendor_merchandise, vendor_fee = merchandise, effective_fee
        else:
            courier_merchandise, courier_fee = merchandise, effective_fee

        if bool(getattr(parcel, "frais_prepayes_vendeur", False)) and not bool(
            getattr(parcel, "frais_chez_vendeur", False)
        ):
            # Frais prépayés à TMS par l'expéditeur : déjà payés, rien à retenir.
            fee_to_recover = 0
        else:
            # Frais déjà perçus par TMS (livreur ou quai) : rien à récupérer sur l'expéditeur
            fee_to_recover = max(0, delivery_fee - courier_fee - siege_fee)
        # Le fret payé en gare (frais_partenaire) n'entre pas dans le reversement (décision du 13/12/2026)
        merchandise_to_reverse = max(0, merchandise - vendor_merchandise)
        return {
            "merchandise_to_reverse": merchandise_to_reverse,
            "fee_to_recover": fee_to_recover,
            "net_to_vendor": merchandise_to_reverse - fee_to_recover,
            "vendor_merchandise_received": vendor_merchandise,
            "vendor_fee_received": vendor_fee,
            "courier_merchandise_received": courier_merchandise,
            "courier_fee_received": courier_fee,
            "siege_merchandise_received": siege_merchandise,
            "siege_fee_received": siege_fee,
        }

    @staticmethod
    def _refused_parcel_breakdown(parcel: ParcelORM) -> dict[str, int]:
        """Colis refusé / retourné : aucune marchandise à reverser ; frais non payés par le
        destinataire à récupérer chez l'expéditeur (même lecture que le front, cashSettlement.ts).

        La fenêtre de refus du pointage écrit dans le motif :
          « Frais encaissés par le livreur : X Ar » et/ou « Frais à réclamer chez l'expéditeur : Y Ar ».
        """
        import re

        notes = f"{getattr(parcel, 'motif_incident', None) or ''} | {getattr(parcel, 'observation', None) or ''}"
        # Frais prépayés à TMS : rien à récupérer. Frais gardés par la boutique : à récupérer.
        prepayes_a_tms = bool(getattr(parcel, "frais_prepayes_vendeur", False)) and not bool(
            getattr(parcel, "frais_chez_vendeur", False)
        )
        total_fee = 0 if prepayes_a_tms else int(parcel.frais_livraison or 0)
        m = re.search(r"Frais encaissés par le livreur\s*[:=]\s*([\d\s  ,.]+)\s*Ar", notes, re.IGNORECASE)
        collected = int(float(re.sub(r"[\s  ]", "", m.group(1)).replace(",", "."))) if m else 0
        has_fee_to_claim = "Frais à réclamer chez l'expéditeur" in notes or (not collected and total_fee > 0)
        fee_to_recover = max(0, total_fee - collected) if has_fee_to_claim else 0
        return {
            "merchandise_to_reverse": 0,
            "fee_to_recover": fee_to_recover,
            "net_to_vendor": -fee_to_recover,
            "vendor_merchandise_received": 0,
            "vendor_fee_received": 0,
            "courier_merchandise_received": 0,
            "courier_fee_received": collected,
            "siege_merchandise_received": 0,
            "siege_fee_received": 0,
        }

    MODES_REVERSEMENT = ("MVOLA", "AIRTEL_MONEY", "ORANGE_MONEY", "ESPECES", "VIREMENT")

    @classmethod
    def _est_reversable(cls, p: ParcelORM) -> bool:
        """Colis pouvant entrer dans un reversement (miroir du filtre de get_pending_payouts)."""
        if not getattr(p, "actif", 1):
            return False
        if p.statut in ("ENCAISSE", "LIVRE_ENCAISSE", "CLOTURE_CAISSE"):
            return True
        if p.statut == "LIVRE":
            return bool(p.frais_prepayes_vendeur) or getattr(p, "type_flux", None) == "PROVINCE"
        if p.statut in ("ANNULE_RETOUR", "RETOUR_BOUTIQUE"):
            return cls._parcel_breakdown(p)["fee_to_recover"] > 0
        return False

    @classmethod
    def _parcel_summary(cls, parcel: ParcelORM) -> PayoutParcelSummaryDTO:
        breakdown = cls._parcel_breakdown(parcel)
        return PayoutParcelSummaryDTO(
            id=parcel.id,
            tracking_number=parcel.numero_bordereau,
            recipient_name=parcel.client_nom,
            merchandise_amount=int(parcel.montant_marchandise),
            delivery_fee=int(parcel.frais_livraison),
            status=parcel.statut,
            reception_date=parcel.date_reception,
            frais_prepayes_vendeur=bool(getattr(parcel, "frais_prepayes_vendeur", False)),
            frais_chez_vendeur=bool(getattr(parcel, "frais_chez_vendeur", False)),
            montant_a_retourner=int(getattr(parcel, "montant_a_retourner", 0) or 0),
            retour_marchandise_confirme=bool(getattr(parcel, "retour_marchandise_confirme", False)),
            marchandise_rendue_at=getattr(parcel, "marchandise_rendue_at", None),
            marchandise_rendue_par=getattr(parcel, "marchandise_rendue_par", None),
            **breakdown,
        )

    @staticmethod
    def _marchandise_a_retourner(parcels: List[ParcelORM]) -> int:
        """Marchandise non prise (vente partielle) pas encore rendue à l'expéditeur (au livreur ou au bureau)."""
        return sum(
            int(getattr(p, "montant_a_retourner", 0) or 0)
            for p in parcels
            if not getattr(p, "marchandise_rendue_at", None)
        )

    def get_pending_payouts(self, vendor_id: Optional[int] = None) -> List[PendingPayoutSummaryDTO]:
        """Calculates balances pending remittance, including prepaid delivery fees."""
        query = self.session.query(ParcelORM).filter(
            or_(
                # ENCAISSE (livré puis encaissé plus tard) est financièrement identique à
                # LIVRE_ENCAISSE : il était oublié du reversement jusqu'à la clôture de caisse.
                ParcelORM.statut.in_(["ENCAISSE", "LIVRE_ENCAISSE", "CLOTURE_CAISSE"]),
                and_(
                    ParcelORM.statut == "LIVRE",
                    or_(
                        ParcelORM.frais_prepayes_vendeur.is_(True),
                        # Colis PROVINCE livré : aucun COD, frais dus par l'expéditeur (même règle
                        # que _parcel_breakdown et le bordereau du front) ; ils étaient oubliés ici.
                        ParcelORM.type_flux == "PROVINCE",
                    ),
                ),
                # Colis refusés / retournés : leurs frais non payés sont à récupérer chez l'expéditeur
                ParcelORM.statut.in_(["ANNULE_RETOUR", "RETOUR_BOUTIQUE"]),
            ),
            ParcelORM.statut_reversement == "NON_REVERSE",
            ParcelORM.actif == 1,
        )
        if vendor_id:
            query = query.filter(ParcelORM.vendeur_id == vendor_id)

        parcels = [
            p for p in query.all()
            if p.statut not in ("ANNULE_RETOUR", "RETOUR_BOUTIQUE")
            or self._parcel_breakdown(p)["fee_to_recover"] > 0
        ]

        # Group parcels by vendor
        by_vendor = {}
        for p in parcels:
            by_vendor.setdefault(p.vendeur_id, []).append(p)

        # Also get all vendors if specific vendor requested or list all with pending
        vendors_query = self.session.query(VendorORM).filter(VendorORM.actif == 1)
        if vendor_id:
            vendors_query = vendors_query.filter(VendorORM.id == vendor_id)
        vendors = {v.id: v for v in vendors_query.all()}

        results: List[PendingPayoutSummaryDTO] = []
        for vid, v_parcels in by_vendor.items():
            vendor = vendors.get(vid)
            if not vendor:
                continue

            breakdowns = [self._parcel_breakdown(p) for p in v_parcels]
            tot_merch = sum(b["merchandise_to_reverse"] for b in breakdowns)
            tot_fees = sum(b["fee_to_recover"] for b in breakdowns)
            net = tot_merch - tot_fees

            parcels_dto = [self._parcel_summary(p) for p in v_parcels]

            results.append(
                PendingPayoutSummaryDTO(
                    vendor_id=vendor.id,
                    vendor_name=vendor.nom,
                    vendor_type=vendor.type_expediteur or "CYBERMARCHAND",
                    vendor_phone=vendor.telephone,
                    vendor_address=vendor.adresse,
                    eligible_parcels_count=len(v_parcels),
                    total_merchandise=tot_merch,
                    total_delivery_fees=tot_fees,
                    total_indemnisation_litiges=0,
                    net_payable=net,
                    net_payable_formatted=f"{net:,} Ar".replace(",", "\u00a0"),
                    eligible_parcels=parcels_dto,
                    total_marchandise_a_reverser=tot_merch,
                    total_frais_a_recuperer=tot_fees,
                    total_marchandise_a_retourner=self._marchandise_a_retourner(v_parcels),
                )
            )

        return results

    def create_payout(self, dto: CreatePayoutDTO, current_user_id: Optional[int] = None) -> PayoutResponseDTO:
        """Executes a formal remittance to a vendor, locking eligible parcels."""
        vendor = self.session.query(VendorORM).filter(VendorORM.id == dto.vendor_id).first()
        if not vendor:
            raise EntityNotFoundException("Vendor", dto.vendor_id)

        if not dto.parcel_ids:
            raise BusinessRuleViolationException("Au moins un colis doit être sélectionné pour le reversement.")
        # Mêmes canaux que l'écran de reversement (un canal inconnu provoquait une erreur 500)
        if dto.payment_mode not in self.MODES_REVERSEMENT:
            raise BusinessRuleViolationException(
                f"Canal de reversement inconnu : '{dto.payment_mode}' "
                f"(attendu : {', '.join(self.MODES_REVERSEMENT)})."
            )
        if (dto.indemnisation_litiges or 0) < 0:
            raise BusinessRuleViolationException("L'indemnisation des litiges ne peut pas être négative.")

        parcels = (
            self.session.query(ParcelORM)
            .filter(
                ParcelORM.id.in_(dto.parcel_ids),
                ParcelORM.vendeur_id == dto.vendor_id,
            )
            .all()
        )

        if len(parcels) != len(dto.parcel_ids):
            raise BusinessRuleViolationException(
                "Un ou plusieurs colis sélectionnés sont invalides ou n'appartiennent pas à ce donneur d'ordre."
            )

        for p in parcels:
            if p.statut_reversement == "REVERSE":
                raise BusinessRuleViolationException(
                    f"Le colis {p.numero_bordereau} a déjà fait l'objet d'un reversement validé."
                )
            # Même règle que la liste « en attente de reversement » : jamais un colis au dépôt,
            # en tournée, reporté ou annulé (l'API acceptait tout colis de l'expéditeur).
            if not self._est_reversable(p):
                raise BusinessRuleViolationException(
                    f"Le colis {p.numero_bordereau} n'est pas reversable (statut {p.statut}) : "
                    "seuls les colis livrés/encaissés et les refus avec frais à récupérer le sont."
                )

        today_str = datetime.now().strftime("%Y-%m-%d")
        today_compact = datetime.now().strftime("%Y%m%d")

        count_today = (
            self.session.query(VendorPayoutORM)
            .filter(VendorPayoutORM.date_reversement == today_str)
            .count()
        )
        ref_seq = str(count_today + 1).zfill(4)
        reference_reversement = f"REV-{today_compact}-{ref_seq}"

        breakdowns = [self._parcel_breakdown(p) for p in parcels]
        tot_merch = sum(b["merchandise_to_reverse"] for b in breakdowns)
        tot_fees = sum(b["fee_to_recover"] for b in breakdowns)
        # Formula CDC 13.3: Net = Total Merch - Delivery Fees + Disputes Compensation
        solde_net = tot_merch - tot_fees + dto.indemnisation_litiges
        if solde_net < 0:
            raise BusinessRuleViolationException(
                f"Le donneur d'ordre doit encore {abs(solde_net)} Ar de frais de livraison. "
                "Les colis restent en attente et seront compensés par un prochain reversement."
            )

        payout = VendorPayoutORM(
            reference_reversement=reference_reversement,
            vendeur_id=vendor.id,
            date_reversement=today_str,
            total_marchandise_encaissee=float(tot_merch),
            total_frais_livraison_deduits=float(tot_fees),
            total_indemnisation_litiges=float(dto.indemnisation_litiges),
            solde_net_verse=float(solde_net),
            mode_reglement=dto.payment_mode,
            reference_preuve=dto.payment_reference,
            statut="VALIDE",
            nombre_colis=len(parcels),
            notes=dto.notes,
            utilisateur_id=current_user_id,
        )
        self.session.add(payout)
        self.session.flush()

        for p in parcels:
            p.reversement_id = payout.id
            p.statut_reversement = "REVERSE"
            p.updated_at = datetime.now(timezone.utc)

        self.session.commit()
        self.session.refresh(payout)

        return self._to_dto(payout, vendor, parcels)

    def get_payouts(self, vendor_id: Optional[int] = None) -> List[PayoutResponseDTO]:
        query = self.session.query(VendorPayoutORM).order_by(VendorPayoutORM.id.desc())
        if vendor_id:
            query = query.filter(VendorPayoutORM.vendeur_id == vendor_id)
        payouts = query.all()

        results = []
        for p in payouts:
            vendor = self.session.query(VendorORM).filter(VendorORM.id == p.vendeur_id).first()
            parcels = self.session.query(ParcelORM).filter(ParcelORM.reversement_id == p.id).all()
            results.append(self._to_dto(p, vendor, parcels))
        return results

    def get_payout_by_id(self, payout_id: int) -> PayoutResponseDTO:
        payout = self.session.query(VendorPayoutORM).filter(VendorPayoutORM.id == payout_id).first()
        if not payout:
            raise EntityNotFoundException("VendorPayout", payout_id)
        vendor = self.session.query(VendorORM).filter(VendorORM.id == payout.vendeur_id).first()
        parcels = self.session.query(ParcelORM).filter(ParcelORM.reversement_id == payout.id).all()
        return self._to_dto(payout, vendor, parcels)

    def _to_dto(
        self,
        payout: VendorPayoutORM,
        vendor: Optional[VendorORM],
        parcels: List[ParcelORM],
    ) -> PayoutResponseDTO:
        net = int(payout.solde_net_verse)
        parcels_dto = [self._parcel_summary(p) for p in parcels]

        return PayoutResponseDTO(
            id=payout.id,
            reference_reversement=payout.reference_reversement,
            vendor_id=payout.vendeur_id,
            vendor_name=vendor.nom if vendor else "Vendeur Inconnu",
            vendor_phone=vendor.telephone if vendor else None,
            vendor_address=vendor.adresse if vendor else None,
            date_reversement=payout.date_reversement,
            total_marchandise_encaissee=int(payout.total_marchandise_encaissee),
            total_frais_livraison_deduits=int(payout.total_frais_livraison_deduits),
            total_indemnisation_litiges=int(payout.total_indemnisation_litiges),
            solde_net_verse=net,
            solde_net_verse_formatted=f"{net:,} Ar".replace(",", "\u00a0"),
            mode_reglement=payout.mode_reglement,
            reference_preuve=payout.reference_preuve,
            statut=payout.statut,
            nombre_colis=payout.nombre_colis,
            notes=payout.notes,
            created_at=payout.created_at.strftime("%Y-%m-%d %H:%M:%S") if payout.created_at else "",
            colis=parcels_dto,
            total_marchandise_a_reverser=int(payout.total_marchandise_encaissee),
            total_frais_a_recuperer=int(payout.total_frais_livraison_deduits),
            total_marchandise_a_retourner=self._marchandise_a_retourner(parcels),
        )
