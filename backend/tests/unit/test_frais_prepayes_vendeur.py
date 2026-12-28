"""Unit tests for Priorité 6: Déduction des frais de livraison prépayés au vendeur."""

from unittest.mock import MagicMock
from types import SimpleNamespace
import pytest
from backend.app.application.dtos.parcel_dtos import MarkPrepaidDTO, UpdateParcelStatusDTO
from backend.app.application.dtos.payout_dtos import CreatePayoutDTO
from backend.app.application.use_cases.parcel_use_cases import ParcelUseCases
from backend.app.application.use_cases.payout_use_cases import PayoutUseCases
from backend.app.domain.exceptions import BusinessRuleViolationException
from backend.app.domain.models.parcel import FluxType, Parcel, PaymentMethod
from backend.app.domain.models.tour import Tour
from backend.app.domain.state_machine.parcel_fsm import ParcelStatus
from backend.app.domain.value_objects.axis import LogisticAxis
from backend.app.domain.value_objects.money import Money
from backend.app.domain.value_objects.phone_number import PhoneNumber


def _make_parcel(
    *,
    parcel_id: int = 1,
    merchandise: int = 50000,
    fee: int = 3000,
    status: ParcelStatus = ParcelStatus.EN_DEPOT,
    frais_prepayes_vendeur: bool = False,
) -> Parcel:
    return Parcel(
        id=parcel_id,
        tracking_number=f"TRK-{parcel_id:03d}",
        reception_date="2026-11-26",
        flux_type=FluxType.COD,
        status=status,
        recipient_name="Client Test",
        recipient_phone=PhoneNumber("0340000001"),
        delivery_address="Analakely",
        axis=LogisticAxis.AXE_CENTRE_1,
        merchandise_amount=Money(merchandise),
        delivery_fee=Money(fee),
        vendor_id=10,
        frais_prepayes_vendeur=frais_prepayes_vendeur,
    )


class TestFraisPrepayesVendeur:
    @pytest.mark.parametrize(
        ("location", "repartition", "merchandise_to_reverse", "fee_to_recover", "net_to_vendor"),
        [
            ("DIRECT_VENDEUR", "COD_SEUL", 0, 0, 0),
            ("DIRECT_VENDEUR", "FRAIS_SEUL", 50000, 5000, 45000),
            ("DIRECT_VENDEUR", "TOUT_VENDEUR", 0, 5000, -5000),
            # Frais payés par le client au livreur / au quai : non déduits (décision du 13/12/2026)
            ("LIVREUR", None, 50000, 0, 50000),
            ("SIEGE", None, 50000, 0, 50000),
        ],
    )
    def test_payout_matrix_matches_the_actual_cod_and_fee_recipient(
        self,
        location,
        repartition,
        merchandise_to_reverse,
        fee_to_recover,
        net_to_vendor,
    ):
        parcel = SimpleNamespace(
            montant_marchandise=50000,
            frais_livraison=5000,
            frais_prepayes_vendeur=False,
            encaissement_lieu=location,
            repartition_vendeur=repartition,
        )

        breakdown = PayoutUseCases._parcel_breakdown(parcel)

        assert breakdown["merchandise_to_reverse"] == merchandise_to_reverse
        assert breakdown["fee_to_recover"] == fee_to_recover
        assert breakdown["net_to_vendor"] == net_to_vendor

    def test_payout_breakdown_respects_actual_cod_and_fee_recipient(self):
        direct_cod = SimpleNamespace(
            montant_marchandise=50000,
            frais_livraison=5000,
            frais_prepayes_vendeur=False,
            encaissement_lieu="DIRECT_VENDEUR",
            repartition_vendeur="COD_SEUL",
        )
        all_direct = SimpleNamespace(
            montant_marchandise=50000,
            frais_livraison=5000,
            frais_prepayes_vendeur=False,
            encaissement_lieu="DIRECT_VENDEUR",
            repartition_vendeur="TOUT_VENDEUR",
        )
        courier = SimpleNamespace(
            montant_marchandise=50000,
            frais_livraison=5000,
            frais_prepayes_vendeur=False,
            encaissement_lieu="LIVREUR",
            repartition_vendeur=None,
        )

        cod_only = PayoutUseCases._parcel_breakdown(direct_cod)
        assert cod_only["merchandise_to_reverse"] == 0
        assert cod_only["fee_to_recover"] == 0

        cod_and_fee = PayoutUseCases._parcel_breakdown(all_direct)
        assert cod_and_fee["merchandise_to_reverse"] == 0
        assert cod_and_fee["fee_to_recover"] == 5000
        assert cod_and_fee["net_to_vendor"] == -5000

        courier_split = PayoutUseCases._parcel_breakdown(courier)
        assert courier_split["merchandise_to_reverse"] == 50000
        assert courier_split["fee_to_recover"] == 0
        assert courier_split["net_to_vendor"] == 50000

    def test_three_courier_collections_do_not_charge_fees_paid_by_clients(self):
        parcels = [
            SimpleNamespace(
                montant_marchandise=50000,
                frais_livraison=5000,
                frais_prepayes_vendeur=False,
                encaissement_lieu="LIVREUR",
                repartition_vendeur=None,
            ),
            SimpleNamespace(
                montant_marchandise=30000,
                frais_livraison=4000,
                frais_prepayes_vendeur=False,
                encaissement_lieu="LIVREUR",
                repartition_vendeur=None,
            ),
            SimpleNamespace(
                montant_marchandise=20000,
                frais_livraison=3000,
                frais_prepayes_vendeur=False,
                encaissement_lieu="LIVREUR",
                repartition_vendeur=None,
            ),
        ]

        breakdowns = [PayoutUseCases._parcel_breakdown(parcel) for parcel in parcels]

        assert sum(item["fee_to_recover"] for item in breakdowns) == 0
        assert sum(item["merchandise_to_reverse"] for item in breakdowns) == 100000
        assert sum(item["net_to_vendor"] for item in breakdowns) == 100000

    def test_full_vendor_prepayment_keeps_delivery_fee_for_sender_remittance(self):
        parcel = _make_parcel(merchandise=50000, fee=4000, status=ParcelStatus.EN_COURS)

        parcel.mark_as_prepaid("ALL_TO_VENDOR", PaymentMethod.MVOLA)

        assert parcel.merchandise_amount.amount == 0
        assert parcel.delivery_fee.amount == 4000
        assert parcel.frais_prepayes_vendeur is True
        assert parcel.total_to_collect.amount == 0

    def test_total_to_collect_excludes_fee_when_prepaid_to_vendor(self):
        standard = _make_parcel(merchandise=50000, fee=3000, frais_prepayes_vendeur=False)
        prepaid_fee = _make_parcel(merchandise=50000, fee=3000, frais_prepayes_vendeur=True)

        assert standard.total_to_collect.amount == 53000
        assert prepaid_fee.total_to_collect.amount == 50000

    def test_mark_as_prepaid_delivery_fee_only_sets_flag_and_keeps_merchandise(self):
        parcel = _make_parcel(merchandise=45000, fee=4000, status=ParcelStatus.EN_COURS)
        parcel.mark_as_prepaid("DELIVERY_FEE_ONLY", PaymentMethod.MVOLA, "MV-123")

        assert parcel.frais_prepayes_vendeur is True
        assert parcel.merchandise_amount.amount == 45000
        assert parcel.delivery_fee.amount == 4000
        assert parcel.total_to_collect.amount == 45000
        assert "Frais de livraison (4000 Ar) payés d'avance au vendeur" in (parcel.observation or "")

    def test_tour_theoretical_total_excludes_prepaid_vendor_fees(self):
        p1 = _make_parcel(parcel_id=1, merchandise=50000, fee=3000, status=ParcelStatus.LIVRE_ENCAISSE, frais_prepayes_vendeur=True)
        p2 = _make_parcel(parcel_id=2, merchandise=20000, fee=3000, status=ParcelStatus.LIVRE_ENCAISSE, frais_prepayes_vendeur=False)

        tour = Tour(tour_date="2026-11-26", courier_id=1, parcels=[p1, p2])
        theor = tour.calculate_theoretical_total()

        # p1: 50000 (frais déjà payés au vendeur) + p2: 23000 = 73000
        assert theor.amount == 73000

    def test_direct_vendor_cod_only_assigns_delivery_fee_to_courier(self):
        parcel = _make_parcel(
            merchandise=50000,
            fee=3000,
            status=ParcelStatus.LIVRE_ENCAISSE,
        )
        parcel.encaissement_lieu = "DIRECT_VENDEUR"
        parcel.repartition_vendeur = "COD_SEUL"

        split = parcel.collection_split()
        tour = Tour(tour_date="2026-11-26", courier_id=1, parcels=[parcel])

        assert split["vendor_merchandise"].amount == 50000
        assert split["courier_fee"].amount == 3000
        assert parcel.courier_due_amount.amount == 3000
        assert tour.calculate_theoretical_total().amount == 3000

    def test_direct_vendor_fee_only_with_prepaid_fee_assigns_only_cod_to_courier(self):
        parcel = _make_parcel(
            merchandise=50000,
            fee=3000,
            status=ParcelStatus.LIVRE_ENCAISSE,
            frais_prepayes_vendeur=True,
        )
        parcel.encaissement_lieu = "DIRECT_VENDEUR"
        parcel.repartition_vendeur = "FRAIS_SEUL"

        split = parcel.collection_split()

        assert split["courier_merchandise"].amount == 50000
        assert split["vendor_fee"].amount == 0
        assert parcel.courier_due_amount.amount == 50000

    def test_direct_vendor_collects_all_withholds_entire_amount_from_courier_due(self):
        parcel = _make_parcel(
            merchandise=50000,
            fee=3000,
            status=ParcelStatus.LIVRE_ENCAISSE,
        )
        parcel.encaissement_lieu = "DIRECT_VENDEUR"
        parcel.repartition_vendeur = "TOUT_VENDEUR"

        split = parcel.collection_split()

        assert split["vendor_merchandise"].amount == 50000
        assert split["vendor_fee"].amount == 3000
        assert parcel.courier_due_amount.amount == 0

    def test_update_status_persists_server_calculated_direct_vendor_split(self):
        repo_mock = MagicMock()
        parcel = _make_parcel(
            merchandise=50000,
            fee=3000,
            status=ParcelStatus.EN_COURS,
        )
        repo_mock.get_by_id.return_value = parcel
        repo_mock.save.side_effect = lambda item: item

        uc = ParcelUseCases(MagicMock())
        uc.repo = repo_mock
        uc.record_history = MagicMock()
        uc._to_response_dto = lambda item, include_history=False: item

        result = uc.update_status(
            parcel_id=parcel.id,
            dto=UpdateParcelStatusDTO(
                status="LIVRE_ENCAISSE",
                payment_method="ESPECES",
                encaissement_lieu="DIRECT_VENDEUR",
                repartition_vendeur="COD_SEUL",
                montant_encaisse_livreur=3000,
                montant_encaisse_vendeur=50000,
            ),
        )

        assert result.montant_encaisse_livreur.amount == 3000
        assert result.montant_encaisse_vendeur.amount == 50000

    def test_update_status_rejects_mismatched_direct_vendor_split(self):
        repo_mock = MagicMock()
        parcel = _make_parcel(status=ParcelStatus.EN_COURS)
        repo_mock.get_by_id.return_value = parcel
        repo_mock.save.side_effect = lambda item: item

        uc = ParcelUseCases(MagicMock())
        uc.repo = repo_mock
        uc.record_history = MagicMock()

        with pytest.raises(BusinessRuleViolationException, match="montant attribué au livreur"):
            uc.update_status(
                parcel_id=parcel.id,
                dto=UpdateParcelStatusDTO(
                    status="LIVRE_ENCAISSE",
                    payment_method="ESPECES",
                    encaissement_lieu="DIRECT_VENDEUR",
                    repartition_vendeur="COD_SEUL",
                    montant_encaisse_livreur=53000,
                    montant_encaisse_vendeur=0,
                ),
            )

        repo_mock.save.assert_not_called()

    def test_update_parcel_contact_can_toggle_frais_prepayes_vendeur(self):
        repo_mock = MagicMock()
        parcel = _make_parcel(merchandise=30000, fee=3000, status=ParcelStatus.EN_DEPOT, frais_prepayes_vendeur=False)
        repo_mock.get_by_id.return_value = parcel
        repo_mock.save.side_effect = lambda p: p

        uc = ParcelUseCases(MagicMock())
        uc.repo = repo_mock

        res = uc.update_parcel_contact(parcel_id=1, frais_prepayes_vendeur=True)
        assert res.frais_prepayes_vendeur is True
        assert res.total_to_collect == 30000

    def test_mark_as_prepaid_use_case_delivery_fee_only(self):
        repo_mock = MagicMock()
        parcel = _make_parcel(merchandise=60000, fee=5000, status=ParcelStatus.EN_COURS)
        repo_mock.get_by_id.return_value = parcel
        repo_mock.save.side_effect = lambda p: p

        uc = ParcelUseCases(MagicMock())
        uc.repo = repo_mock

        res = uc.mark_as_prepaid(
            parcel_id=1,
            dto=MarkPrepaidDTO(prepaid_type="DELIVERY_FEE_ONLY", payment_method="MVOLA"),
        )
        assert res.frais_prepayes_vendeur is True
        assert res.total_to_collect == 60000

    def test_payout_deducts_prepaid_delivery_fees_from_vendor_remittance(self):
        """When frais_prepayes_vendeur=True, vendor already prepaid delivery fees in advance,
        so delivery fees are not deducted a second time from vendor remittance (fee_to_recover = 0)."""
        p_orm = MagicMock()
        p_orm.id = 1
        p_orm.vendeur_id = 10
        p_orm.numero_bordereau = "TRK-001"
        p_orm.client_nom = "Client Test"
        p_orm.montant_marchandise = 50000.0
        p_orm.frais_livraison = 3000.0
        p_orm.statut = "CLOTURE_CAISSE"
        p_orm.statut_reversement = "NON_REVERSE"
        p_orm.date_reception = "2026-11-26"
        p_orm.frais_prepayes_vendeur = True
        p_orm.frais_chez_vendeur = False  # frais prépayés à TMS (réception)
        p_orm.marchandise_rendue_at = None
        p_orm.marchandise_rendue_par = None

        vendor_orm = MagicMock()
        vendor_orm.id = 10
        vendor_orm.nom = "Boutique Test"
        vendor_orm.type_expediteur = "CYBERMARCHAND"
        vendor_orm.telephone = "0340000000"
        vendor_orm.adresse = "Analakely"

        session = MagicMock()
        parcel_query = MagicMock()
        parcel_query.filter.return_value = parcel_query
        parcel_query.all.return_value = [p_orm]
        vendor_query = MagicMock()
        vendor_query.filter.return_value = vendor_query
        vendor_query.all.return_value = [vendor_orm]

        def query_side_effect(model):
            name = getattr(model, "__name__", "")
            if "ParcelORM" in name:
                return parcel_query
            return vendor_query

        session.query.side_effect = query_side_effect

        uc = PayoutUseCases(session)
        pending = uc.get_pending_payouts(vendor_id=10)

        assert len(pending) == 1
        assert pending[0].total_merchandise == 50000
        assert pending[0].total_delivery_fees == 0
        assert pending[0].net_payable == 50000
        assert pending[0].eligible_parcels[0].frais_prepayes_vendeur is True

    def test_pending_payout_includes_fully_prepaid_delivery_fee_as_sender_debt(self):
        p_orm = MagicMock()
        p_orm.id = 2
        p_orm.vendeur_id = 10
        p_orm.numero_bordereau = "TRK-002"
        p_orm.client_nom = "Client Test"
        p_orm.montant_marchandise = 0.0
        p_orm.frais_livraison = 4000.0
        p_orm.statut = "LIVRE"
        p_orm.statut_reversement = "NON_REVERSE"
        p_orm.date_reception = "2026-11-26"
        p_orm.frais_prepayes_vendeur = True
        p_orm.frais_chez_vendeur = False  # frais prépayés à TMS (réception)
        p_orm.marchandise_rendue_at = None
        p_orm.marchandise_rendue_par = None

        vendor_orm = MagicMock()
        vendor_orm.id = 10
        vendor_orm.nom = "Boutique Test"
        vendor_orm.type_expediteur = "CYBERMARCHAND"
        vendor_orm.telephone = "0340000000"
        vendor_orm.adresse = "Analakely"

        session = MagicMock()
        parcel_query = MagicMock()
        parcel_query.filter.return_value = parcel_query
        parcel_query.all.return_value = [p_orm]
        vendor_query = MagicMock()
        vendor_query.filter.return_value = vendor_query
        vendor_query.all.return_value = [vendor_orm]
        session.query.side_effect = lambda model: (
            parcel_query if "ParcelORM" in model.__name__ else vendor_query
        )

        pending = PayoutUseCases(session).get_pending_payouts(vendor_id=10)

        assert len(pending) == 1
        assert pending[0].total_delivery_fees == 0
        assert pending[0].net_payable == 0

    def test_negative_payout_keeps_sender_fees_pending(self):
        parcel_orm = MagicMock()
        parcel_orm.id = 2
        parcel_orm.vendeur_id = 10
        parcel_orm.numero_bordereau = "TRK-002"
        parcel_orm.client_nom = "Client Test"
        parcel_orm.montant_marchandise = 0.0
        parcel_orm.frais_livraison = 4000.0
        # LIVRE (et non SOUS_TRAITE, qui n'est pas reversable) : le test vise le solde négatif
        parcel_orm.statut = "LIVRE"
        parcel_orm.actif = 1
        parcel_orm.statut_reversement = "NON_REVERSE"
        parcel_orm.date_reception = "2026-11-26"
        parcel_orm.frais_prepayes_vendeur = False
        # Colis province : aucun COD, frais dus par l'expéditeur
        parcel_orm.type_flux = "PROVINCE"
        parcel_orm.encaissement_lieu = "LIVREUR"
        parcel_orm.repartition_vendeur = None

        vendor_orm = MagicMock()
        vendor_orm.id = 10

        session = MagicMock()
        vendor_query = MagicMock()
        vendor_query.filter.return_value.first.return_value = vendor_orm
        parcel_query = MagicMock()
        parcel_query.filter.return_value.all.return_value = [parcel_orm]
        session.query.side_effect = lambda model: (
            parcel_query if "ParcelORM" in model.__name__ else vendor_query
        )

        with pytest.raises(BusinessRuleViolationException, match="compensés par un prochain reversement"):
            PayoutUseCases(session).create_payout(
                CreatePayoutDTO(vendor_id=10, parcel_ids=[2]),
            )

        session.add.assert_not_called()
        session.commit.assert_not_called()


class TestReversementFraisNonPayes:
    """Seuls les frais non payés par le client sont récupérés chez l'expéditeur (décision du 13/12/2026)."""

    def test_province_fee_is_recovered_from_sender(self):
        parcel = SimpleNamespace(
            montant_marchandise=0, frais_livraison=6000, frais_prepayes_vendeur=False,
            encaissement_lieu="LIVREUR", repartition_vendeur=None, type_flux="PROVINCE", statut="SOUS_TRAITE",
        )
        b = PayoutUseCases._parcel_breakdown(parcel)
        assert (b["merchandise_to_reverse"], b["fee_to_recover"], b["net_to_vendor"]) == (0, 6000, -6000)

    def test_refused_unpaid_fee_is_claimed_from_sender(self):
        parcel = SimpleNamespace(
            montant_marchandise=45000, frais_livraison=4000, frais_prepayes_vendeur=False,
            encaissement_lieu="LIVREUR", repartition_vendeur=None, statut="ANNULE_RETOUR",
            motif_incident="Refus client : article non conforme | Frais à réclamer chez l'expéditeur : 4 000 Ar",
            observation=None,
        )
        b = PayoutUseCases._parcel_breakdown(parcel)
        assert (b["merchandise_to_reverse"], b["fee_to_recover"]) == (0, 4000)

    def test_refused_fee_paid_by_recipient_is_not_claimed(self):
        parcel = SimpleNamespace(
            montant_marchandise=45000, frais_livraison=4000, frais_prepayes_vendeur=False,
            encaissement_lieu="LIVREUR", repartition_vendeur=None, statut="ANNULE_RETOUR",
            motif_incident="Refus client | Frais encaissés par le livreur : 4 000 Ar", observation=None,
        )
        assert PayoutUseCases._parcel_breakdown(parcel)["fee_to_recover"] == 0

    def test_province_station_freight_is_not_in_payout(self):
        parcel = SimpleNamespace(
            montant_marchandise=0, frais_livraison=6000, frais_partenaire=8000, frais_prepayes_vendeur=False,
            encaissement_lieu="LIVREUR", repartition_vendeur=None, type_flux="PROVINCE", statut="CLOTURE_CAISSE",
        )
        b = PayoutUseCases._parcel_breakdown(parcel)
        assert (b["fee_to_recover"], b["net_to_vendor"]) == (6000, -6000)


class TestFraisGardesParLaBoutique:
    """Client qui a tout payé au cybermarchand : la boutique garde les frais TMS,
    ils sont retenus sur son reversement. Frais prépayés à TMS à la réception : rien à retenir."""

    @staticmethod
    def _orm(**champs):
        base = dict(
            statut="LIVRE_ENCAISSE", montant_marchandise=0, frais_livraison=4500, type_flux="SIMPLE",
            frais_prepayes_vendeur=True, frais_chez_vendeur=False, encaissement_lieu="LIVREUR",
            repartition_vendeur=None, motif_incident=None, observation=None,
        )
        base.update(champs)
        return SimpleNamespace(**base)

    def test_tout_paye_au_cybermarchand_marque_les_frais_chez_la_boutique(self):
        parcel = _make_parcel(merchandise=60000, fee=4500, status=ParcelStatus.EN_COURS)
        parcel.mark_as_prepaid("ALL_TO_VENDOR", PaymentMethod.MVOLA)
        assert parcel.frais_prepayes_vendeur is True
        assert parcel.frais_chez_vendeur is True
        assert parcel.total_to_collect.amount == 0

    def test_frais_payes_au_vendeur_marque_les_frais_chez_la_boutique(self):
        parcel = _make_parcel(merchandise=60000, fee=4500, status=ParcelStatus.EN_COURS)
        parcel.mark_as_prepaid("DELIVERY_FEE_ONLY", PaymentMethod.MVOLA)
        assert parcel.frais_chez_vendeur is True
        assert parcel.total_to_collect.amount == 60000

    def test_frais_gardes_par_la_boutique_sont_retenus(self):
        b = PayoutUseCases._parcel_breakdown(self._orm(frais_chez_vendeur=True))
        assert (b["merchandise_to_reverse"], b["fee_to_recover"], b["net_to_vendor"]) == (0, 4500, -4500)

    def test_frais_prepayes_a_tms_ne_sont_pas_retenus(self):
        b = PayoutUseCases._parcel_breakdown(self._orm(montant_marchandise=30000))
        assert (b["merchandise_to_reverse"], b["fee_to_recover"], b["net_to_vendor"]) == (30000, 0, 30000)

    def test_refus_frais_gardes_par_la_boutique_sont_retenus(self):
        b = PayoutUseCases._parcel_breakdown(
            self._orm(statut="ANNULE_RETOUR", frais_chez_vendeur=True, motif_incident="Refus client")
        )
        assert b["fee_to_recover"] == 4500


class TestCorrectionAdminFraisPrepayes:
    """La correction admin distingue : payés par le client / prépayés à TMS / gardés par la boutique."""

    def _uc(self, parcel):
        repo_mock = MagicMock()
        repo_mock.get_by_id.return_value = parcel
        repo_mock.save.side_effect = lambda p: p
        uc = ParcelUseCases(MagicMock())
        uc.repo = repo_mock
        uc.record_history = MagicMock()
        uc._to_response_dto = MagicMock(side_effect=lambda p, **_: p)
        return uc

    def test_admin_passe_en_frais_gardes_par_la_boutique(self):
        parcel = _make_parcel(status=ParcelStatus.EN_DEPOT)
        res = self._uc(parcel).admin_edit_parcel(1, frais_prepayes_vendeur=True, frais_chez_vendeur=True)
        assert (res.frais_prepayes_vendeur, res.frais_chez_vendeur) == (True, True)

    def test_admin_passe_en_prepayes_a_tms(self):
        parcel = _make_parcel(status=ParcelStatus.EN_DEPOT)
        parcel.frais_prepayes_vendeur, parcel.frais_chez_vendeur = True, True
        res = self._uc(parcel).admin_edit_parcel(1, frais_prepayes_vendeur=True, frais_chez_vendeur=False)
        assert (res.frais_prepayes_vendeur, res.frais_chez_vendeur) == (True, False)

    def test_frais_payes_par_le_client_efface_la_boutique(self):
        parcel = _make_parcel(status=ParcelStatus.EN_DEPOT)
        parcel.frais_prepayes_vendeur, parcel.frais_chez_vendeur = True, True
        res = self._uc(parcel).admin_edit_parcel(1, frais_prepayes_vendeur=False, frais_chez_vendeur=False)
        assert (res.frais_prepayes_vendeur, res.frais_chez_vendeur) == (False, False)
