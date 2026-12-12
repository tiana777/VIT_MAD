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

        Un montant déjà encaissé directement par l'expéditeur ne doit pas lui
        être reversé une seconde fois. Les frais encaissés par le livreur ou
        le quai restent une charge de livraison de l'expéditeur et sont donc
        déduits de son reversement. Le cas COD seul remis directement à
        l'expéditeur reste séparé : les frais sont alors gérés par le livreur
        ou le quai et ne sont pas récupérés une seconde fois dans ce relevé.
        """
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

        is_direct_vendor_cod_only = location == "DIRECT_VENDEUR" and repartition == "COD_SEUL"
        fee_to_recover = (
            0
            if bool(getattr(parcel, "frais_prepayes_vendeur", False))
            else 0 if is_direct_vendor_cod_only else delivery_fee
        )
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
            **breakdown,
        )

    def get_pending_payouts(self, vendor_id: Optional[int] = None) -> List[PendingPayoutSummaryDTO]:
        """Calculates balances pending remittance, including prepaid delivery fees."""
        query = self.session.query(ParcelORM).filter(
            or_(
                ParcelORM.statut.in_(["LIVRE_ENCAISSE", "CLOTURE_CAISSE"]),
                and_(
                    ParcelORM.statut == "LIVRE",
                    ParcelORM.frais_prepayes_vendeur.is_(True),
                ),
            ),
            ParcelORM.statut_reversement == "NON_REVERSE",
            ParcelORM.actif == 1,
        )
        if vendor_id:
            query = query.filter(ParcelORM.vendeur_id == vendor_id)

        parcels = query.all()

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
        )
