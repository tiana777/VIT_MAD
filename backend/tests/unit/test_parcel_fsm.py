"""Unit tests for Parcel Finite State Machine (FSM)."""

import pytest
from backend.app.domain.exceptions import (
    InvalidStateTransitionException,
    MissingRequiredDataException,
)
from backend.app.domain.state_machine.parcel_fsm import (
    ALLOWED_TRANSITIONS,
    ParcelStateMachine,
    ParcelStatus,
    PaymentMethod,
    TransitionContext,
)


class TestParcelStateMachine:
    def test_initial_creation_to_en_depot(self):
        assert ParcelStateMachine.can_transition(None, ParcelStatus.EN_DEPOT)
        ParcelStateMachine.validate_transition(None, ParcelStatus.EN_DEPOT)

    def test_assign_to_courier_requires_courier_id(self):
        # Missing courier_id
        with pytest.raises(MissingRequiredDataException) as exc:
            ParcelStateMachine.validate_transition(ParcelStatus.EN_DEPOT, ParcelStatus.ASSIGNE)
        assert "identifiant du coursier" in str(exc.value)

        # With courier_id
        ctx = TransitionContext(courier_id=12)
        ParcelStateMachine.validate_transition(ParcelStatus.EN_DEPOT, ParcelStatus.ASSIGNE, ctx)

    def test_start_delivery_tour(self):
        assert ParcelStateMachine.can_transition(ParcelStatus.ASSIGNE, ParcelStatus.EN_COURS)
        ParcelStateMachine.validate_transition(ParcelStatus.ASSIGNE, ParcelStatus.EN_COURS)

    def test_delivery_requires_payment_method(self):
        # Missing payment method
        with pytest.raises(MissingRequiredDataException) as exc:
            ParcelStateMachine.validate_transition(ParcelStatus.EN_COURS, ParcelStatus.LIVRE_ENCAISSE)
        assert "mode de paiement" in str(exc.value)

        # With payment method
        ctx = TransitionContext(payment_method=PaymentMethod.MVOLA)
        ParcelStateMachine.validate_transition(ParcelStatus.EN_COURS, ParcelStatus.LIVRE_ENCAISSE, ctx)

    def test_separated_livre_and_encaisse_transitions(self):
        # 1. EN_COURS -> LIVRE: physical delivery does not require payment method
        assert ParcelStateMachine.can_transition(ParcelStatus.EN_COURS, ParcelStatus.LIVRE)
        ParcelStateMachine.validate_transition(ParcelStatus.EN_COURS, ParcelStatus.LIVRE)

        # 2. LIVRE -> ENCAISSE: cash collection requires payment method
        assert ParcelStateMachine.can_transition(ParcelStatus.LIVRE, ParcelStatus.ENCAISSE)
        with pytest.raises(MissingRequiredDataException) as exc:
            ParcelStateMachine.validate_transition(ParcelStatus.LIVRE, ParcelStatus.ENCAISSE)
        assert "mode de paiement" in str(exc.value)

        # With payment method
        ctx = TransitionContext(payment_method=PaymentMethod.ESPECES)
        ParcelStateMachine.validate_transition(ParcelStatus.LIVRE, ParcelStatus.ENCAISSE, ctx)

        # 3. EN_COURS -> ENCAISSE directly (delivery and payment in one step)
        assert ParcelStateMachine.can_transition(ParcelStatus.EN_COURS, ParcelStatus.ENCAISSE)
        ctx_mvola = TransitionContext(payment_method=PaymentMethod.MVOLA)
        ParcelStateMachine.validate_transition(ParcelStatus.EN_COURS, ParcelStatus.ENCAISSE, ctx_mvola)

        # 4. ENCAISSE -> CLOTURE_CAISSE
        assert ParcelStateMachine.can_transition(ParcelStatus.ENCAISSE, ParcelStatus.CLOTURE_CAISSE)
        ParcelStateMachine.validate_transition(ParcelStatus.ENCAISSE, ParcelStatus.CLOTURE_CAISSE)

        # 5. LIVRE -> CLOTURE_CAISSE (e.g. port payé / no cash to collect)
        assert ParcelStateMachine.can_transition(ParcelStatus.LIVRE, ParcelStatus.CLOTURE_CAISSE)
        ParcelStateMachine.validate_transition(ParcelStatus.LIVRE, ParcelStatus.CLOTURE_CAISSE)

    def test_reschedule_requires_iso_date_and_reason(self):
        # Missing date
        with pytest.raises(MissingRequiredDataException) as exc:
            ParcelStateMachine.validate_transition(
                ParcelStatus.EN_COURS,
                ParcelStatus.REPORTE,
                TransitionContext(incident_reason="Client indisponible"),
            )
        assert "date de reprogrammation" in str(exc.value)

        # Invalid date format
        with pytest.raises(MissingRequiredDataException):
            ParcelStateMachine.validate_transition(
                ParcelStatus.EN_COURS,
                ParcelStatus.REPORTE,
                TransitionContext(reschedule_date="08/11/2026", incident_reason="Client absent"),
            )

        # Missing reason
        with pytest.raises(MissingRequiredDataException) as exc:
            ParcelStateMachine.validate_transition(
                ParcelStatus.EN_COURS,
                ParcelStatus.REPORTE,
                TransitionContext(reschedule_date="2026-11-08"),
            )
        assert "motif circonstancié" in str(exc.value)

        # Valid reschedule
        ctx = TransitionContext(reschedule_date="2026-11-08", incident_reason="Client injoignable par téléphone")
        ParcelStateMachine.validate_transition(ParcelStatus.EN_COURS, ParcelStatus.REPORTE, ctx)

    def test_cancellation_requires_reason(self):
        with pytest.raises(MissingRequiredDataException) as exc:
            ParcelStateMachine.validate_transition(ParcelStatus.EN_COURS, ParcelStatus.ANNULE_RETOUR)
        assert "motif circonstancié" in str(exc.value)

        ctx = TransitionContext(incident_reason="Produit non conforme à la commande")
        ParcelStateMachine.validate_transition(ParcelStatus.EN_COURS, ParcelStatus.ANNULE_RETOUR, ctx)

    def test_outsource_to_province_requires_partner_details(self):
        # Missing all
        with pytest.raises(MissingRequiredDataException) as exc:
            ParcelStateMachine.validate_transition(ParcelStatus.ASSIGNE, ParcelStatus.SOUS_TRAITE)
        assert "coopérative" in str(exc.value)

        # Missing reference
        with pytest.raises(MissingRequiredDataException) as exc:
            ParcelStateMachine.validate_transition(
                ParcelStatus.ASSIGNE,
                ParcelStatus.SOUS_TRAITE,
                TransitionContext(partner_name="Cotisse"),
            )
        assert "récépissé" in str(exc.value)

        # Valid province handover
        ctx = TransitionContext(
            partner_name="Cotisse Transport",
            partner_reference="COT-7842",
            partner_fee=12000,
        )
        ParcelStateMachine.validate_transition(ParcelStatus.ASSIGNE, ParcelStatus.SOUS_TRAITE, ctx)

    def test_reassignment_transitions(self):
        # 1. Reassign before tour start: ASSIGNE -> ASSIGNE
        assert ParcelStateMachine.can_transition(ParcelStatus.ASSIGNE, ParcelStatus.ASSIGNE)
        ctx = TransitionContext(courier_id=5)
        ParcelStateMachine.validate_transition(ParcelStatus.ASSIGNE, ParcelStatus.ASSIGNE, ctx)

        # 2. Urgent reassignment during tour: EN_COURS -> ASSIGNE (Super Admin power)
        assert ParcelStateMachine.can_transition(ParcelStatus.EN_COURS, ParcelStatus.ASSIGNE)
        ctx_urgent = TransitionContext(courier_id=7, incident_reason="Panne de moto du livreur initial")
        ParcelStateMachine.validate_transition(ParcelStatus.EN_COURS, ParcelStatus.ASSIGNE, ctx_urgent)

    def test_illegal_transitions_rejected(self):
        illegal_cases = [
            (ParcelStatus.EN_DEPOT, ParcelStatus.LIVRE_ENCAISSE),  # Cannot deliver directly from stock
            (ParcelStatus.EN_DEPOT, ParcelStatus.EN_COURS),        # Must be assigned first
            (ParcelStatus.LIVRE_ENCAISSE, ParcelStatus.EN_COURS),  # Already delivered
            (ParcelStatus.CLOTURE_CAISSE, ParcelStatus.EN_DEPOT),  # Closed is terminal
            (ParcelStatus.RETOUR_BOUTIQUE, ParcelStatus.ASSIGNE),  # Returned to merchant is terminal
        ]
        for from_s, to_s in illegal_cases:
            assert not ParcelStateMachine.can_transition(from_s, to_s)
            with pytest.raises(InvalidStateTransitionException):
                ParcelStateMachine.validate_transition(from_s, to_s)


class TestReturnToDepotTransitions:
    """Retour au dépôt : seuls ASSIGNE et REPORTE peuvent repasser par EN_DEPOT (aucun flux financier touché)."""

    @pytest.mark.parametrize("from_s", [ParcelStatus.ASSIGNE, ParcelStatus.REPORTE])
    def test_return_to_depot_allowed_from_assigned_or_reported(self, from_s):
        assert ParcelStateMachine.can_transition(from_s, ParcelStatus.EN_DEPOT)
        ParcelStateMachine.validate_transition(from_s, ParcelStatus.EN_DEPOT)

    def test_return_to_depot_then_reassign_is_allowed(self):
        ParcelStateMachine.validate_transition(ParcelStatus.ASSIGNE, ParcelStatus.EN_DEPOT)
        ctx = TransitionContext(courier_id=2)
        ParcelStateMachine.validate_transition(ParcelStatus.EN_DEPOT, ParcelStatus.ASSIGNE, ctx)

    def test_return_to_depot_refused_while_in_progress(self):
        assert not ParcelStateMachine.can_transition(ParcelStatus.EN_COURS, ParcelStatus.EN_DEPOT)
        with pytest.raises(InvalidStateTransitionException):
            ParcelStateMachine.validate_transition(ParcelStatus.EN_COURS, ParcelStatus.EN_DEPOT)


class TestRefusReportRules:
    """Un colis reporté ne peut plus être refusé ; un colis refusé peut être reporté mais pas re-refusé."""

    def test_reported_parcel_cannot_be_refused(self):
        assert not ParcelStateMachine.can_transition(ParcelStatus.REPORTE, ParcelStatus.ANNULE_RETOUR)
        with pytest.raises(InvalidStateTransitionException):
            ParcelStateMachine.validate_transition(ParcelStatus.REPORTE, ParcelStatus.ANNULE_RETOUR)

    def test_refused_parcel_can_be_reported(self):
        assert ParcelStateMachine.can_transition(ParcelStatus.ANNULE_RETOUR, ParcelStatus.REPORTE)

    def test_refused_parcel_cannot_be_refused_again(self):
        assert not ParcelStateMachine.can_transition(ParcelStatus.ANNULE_RETOUR, ParcelStatus.ANNULE_RETOUR)

    def test_reported_parcel_can_change_date(self):
        assert ParcelStateMachine.can_transition(ParcelStatus.REPORTE, ParcelStatus.REPORTE)


class TestAnnulationRules:
    """ANNULE : commande annulée, colis remis au quai. Statut final, motif obligatoire."""

    @pytest.mark.parametrize(
        "from_s",
        [
            ParcelStatus.EN_DEPOT,
            ParcelStatus.ASSIGNE,
            ParcelStatus.EN_COURS,
            ParcelStatus.REPORTE,
            ParcelStatus.SOUS_TRAITE,
        ],
    )
    def test_non_final_parcel_can_be_cancelled(self, from_s):
        ctx = TransitionContext(incident_reason="Commande annulée par l'expéditeur")
        ParcelStateMachine.validate_transition(from_s, ParcelStatus.ANNULE, ctx)

    @pytest.mark.parametrize(
        "from_s",
        [
            ParcelStatus.LIVRE,
            ParcelStatus.ENCAISSE,
            ParcelStatus.LIVRE_ENCAISSE,
            ParcelStatus.CLOTURE_CAISSE,
            ParcelStatus.RETOUR_BOUTIQUE,
            ParcelStatus.ANNULE_RETOUR,
        ],
    )
    def test_delivered_cashed_or_refused_parcel_cannot_be_cancelled(self, from_s):
        assert not ParcelStateMachine.can_transition(from_s, ParcelStatus.ANNULE)

    def test_cancellation_requires_reason(self):
        with pytest.raises(MissingRequiredDataException):
            ParcelStateMachine.validate_transition(ParcelStatus.EN_COURS, ParcelStatus.ANNULE)
        with pytest.raises(MissingRequiredDataException):
            ParcelStateMachine.validate_transition(
                ParcelStatus.EN_COURS, ParcelStatus.ANNULE, TransitionContext(incident_reason="   ")
            )

    def test_cancelled_parcel_is_final(self):
        # Suites possibles : le retour physique à l'expéditeur (financièrement neutre) et la remise
        # au dépôt, réservée au SUPER_ADMIN (contrôle du rôle dans ParcelUseCases.update_status,
        # décision du 18/12/2026). Jamais RETOUR_BOUTIQUE : le reversement facturerait ses frais.
        assert ALLOWED_TRANSITIONS[ParcelStatus.ANNULE] == {ParcelStatus.RETOUR_EXPEDITEUR, ParcelStatus.EN_DEPOT}
        assert ALLOWED_TRANSITIONS[ParcelStatus.RETOUR_EXPEDITEUR] == {ParcelStatus.EN_DEPOT}

    def test_cancelled_parcel_can_be_returned_to_sender(self):
        ParcelStateMachine.validate_transition(ParcelStatus.ANNULE, ParcelStatus.RETOUR_EXPEDITEUR)

    def test_refused_parcel_cannot_use_retour_expediteur(self):
        # Le refus a sa propre voie (RETOUR_BOUTIQUE, facturée) : jamais RETOUR_EXPEDITEUR.
        assert not ParcelStateMachine.can_transition(
            ParcelStatus.ANNULE_RETOUR, ParcelStatus.RETOUR_EXPEDITEUR
        )
