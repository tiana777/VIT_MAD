"""Parcel REST Router."""

from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from backend.app.application.dtos.parcel_dtos import (
    BulkCloseCashDTO,
    BulkDeleteParcelsDTO,
    CreateBatchParcelDTO,
    CreateParcelDTO,
    DriverPhotoDTO,
    MarkPrepaidDTO,
    ParcelHistoryItemDTO,
    ParcelResponseDTO,
    ReassignParcelDTO,
    ReturnToDepotDTO,
    UpdateParcelAxisDTO,
    UpdateParcelContactDTO,
    AdminEditParcelDTO,
    PointageNoteDTO,
    UpdateParcelStatusDTO,
)
from backend.app.application.use_cases.parcel_use_cases import ParcelUseCases
from backend.app.domain.exceptions import DomainException
from backend.app.infrastructure.database.connection import get_db
from backend.app.infrastructure.persistence.models import UserORM
from backend.app.infrastructure.security.auth import get_current_user
from backend.app.infrastructure.security.rbac import a_permission, require_permission
from backend.app.domain.permissions import PAR_CODE

router = APIRouter(prefix="/parcels", tags=["Colis & Inbound"])


@router.post("", response_model=ParcelResponseDTO, status_code=status.HTTP_201_CREATED)
def create_parcel(
    dto: CreateParcelDTO,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_permission("colis.creer")),
):
    try:
        use_cases = ParcelUseCases(db)
        return use_cases.create_parcel(dto, user_id=current_user.id, user_nom=current_user.nom_complet)
    except DomainException as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.post("/batch", response_model=List[ParcelResponseDTO], status_code=status.HTTP_201_CREATED)
def create_batch_parcels(
    dto: CreateBatchParcelDTO,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_permission("colis.creer")),
):
    try:
        use_cases = ParcelUseCases(db)
        return use_cases.create_batch(dto, user_id=current_user.id, user_nom=current_user.nom_complet)
    except DomainException as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.get("", response_model=List[ParcelResponseDTO])
def list_parcels(
    status: Optional[str] = None,
    axis: Optional[str] = None,
    date: Optional[str] = None,
    tour_id: Optional[int] = None,
    courier_id: Optional[int] = None,
    flux_type: Optional[str] = None,
    receptionniste_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_permission("colis.voir")),
):
    # Les agents de quai peuvent voir les colis entre agents sur l'ensemble du Hub
    # La traçabilité détaillée (qui a créé, qui a modifié, dernière action) est enregistrée dans l'historique
    use_cases = ParcelUseCases(db)
    return use_cases.list_parcels(
        status=status,
        axis=axis,
        date_str=date,
        tour_id=tour_id,
        courier_id=courier_id,
        flux_type=flux_type,
        receptionniste_id=receptionniste_id,
    )


@router.get("/{parcel_id}", response_model=ParcelResponseDTO)
def get_parcel(
    parcel_id: int,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_permission("colis.voir")),
):
    use_cases = ParcelUseCases(db)
    parcel = use_cases.get_parcel(parcel_id)
    if not parcel:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Colis introuvable.")
    return parcel


@router.get("/{parcel_id}/history", response_model=List[ParcelHistoryItemDTO])
def get_parcel_history(
    parcel_id: int,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_permission("colis.voir")),
):
    """Historique complet et audit de traçabilité d'un colis (qui a fait quoi sur ce flux)."""
    use_cases = ParcelUseCases(db)
    parcel = use_cases.get_parcel(parcel_id)
    if not parcel:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Colis introuvable.")
    return use_cases.get_parcel_history(parcel_id)


@router.patch("/{parcel_id}/status", response_model=ParcelResponseDTO)
def update_parcel_status(
    parcel_id: int,
    dto: UpdateParcelStatusDTO,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_permission("colis.statut", "colis.annuler", "colis.retour_expediteur")),
):
    # Annuler, clore vers l'expéditeur (annulé ou refus) et pointer sont des permissions distinctes
    cible = (dto.status or "").upper()
    if cible == "ANNULE":
        requise = "colis.annuler"
    elif cible in ("RETOUR_EXPEDITEUR", "RETOUR_BOUTIQUE"):
        requise = "colis.retour_expediteur"
    else:
        requise = "colis.statut"
    if not a_permission(db, current_user, requise):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                            detail=f"Accès refusé : permission « {PAR_CODE[requise].libelle} » requise.")
    try:
        use_cases = ParcelUseCases(db)
        return use_cases.update_status(
            parcel_id,
            dto,
            user_id=current_user.id,
            user_nom=current_user.nom_complet,
            user_role=current_user.role,
        )
    except DomainException as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.patch("/{parcel_id}/axis", response_model=ParcelResponseDTO)
def override_parcel_axis(
    parcel_id: int,
    dto: UpdateParcelAxisDTO,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_permission("colis.modifier_axe")),
):
    try:
        use_cases = ParcelUseCases(db)
        return use_cases.override_parcel_axis(
            parcel_id,
            dto.axis,
            dto.delivery_fee,
            user_id=current_user.id,
            user_nom=current_user.nom_complet,
            user_role=current_user.role,
        )
    except DomainException as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.patch("/{parcel_id}/admin-edit", response_model=ParcelResponseDTO)
def admin_edit_parcel(
    parcel_id: int,
    dto: AdminEditParcelDTO,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_permission("colis.edition_admin")),
):
    try:
        use_cases = ParcelUseCases(db)
        return use_cases.admin_edit_parcel(
            parcel_id=parcel_id,
            recipient_name=dto.recipient_name,
            recipient_phone=dto.recipient_phone,
            delivery_address=dto.delivery_address,
            designation=dto.designation,
            observation=dto.observation,
            merchandise_amount=dto.merchandise_amount,
            delivery_fee=dto.delivery_fee,
            encaissement_lieu=dto.encaissement_lieu,
            frais_prepayes_vendeur=dto.frais_prepayes_vendeur,
            frais_chez_vendeur=dto.frais_chez_vendeur,
            axis=dto.axis,
            user_id=current_user.id,
            user_nom=current_user.nom_complet,
            user_role=current_user.role,
        )
    except DomainException as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.patch("/{parcel_id}/pointage-note", response_model=ParcelResponseDTO)
def update_pointage_note(
    parcel_id: int,
    dto: PointageNoteDTO,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_permission("colis.note_pointage")),
):
    try:
        return ParcelUseCases(db).update_pointage_note(
            parcel_id=parcel_id,
            note=dto.note_pointage,
            en_attente=dto.en_attente,
            user_id=current_user.id,
            user_nom=current_user.nom_complet,
            user_role=current_user.role,
        )
    except DomainException as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.patch("/{parcel_id}/contact", response_model=ParcelResponseDTO)
def update_parcel_contact(
    parcel_id: int,
    dto: UpdateParcelContactDTO,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_permission("colis.modifier_contact")),
):
    try:
        use_cases = ParcelUseCases(db)
        return use_cases.update_parcel_contact(
            parcel_id=parcel_id,
            recipient_phone=dto.recipient_phone,
            recipient_name=dto.recipient_name,
            delivery_address=dto.delivery_address,
            axis=dto.axis,
            designation=dto.designation,
            observation=dto.observation,
            merchandise_amount=dto.merchandise_amount,
            delivery_fee=dto.delivery_fee,
            encaissement_lieu=dto.encaissement_lieu,
            frais_prepayes_vendeur=dto.frais_prepayes_vendeur,
            vente_partielle=dto.vente_partielle,
            user_id=current_user.id,
            user_nom=current_user.nom_complet,
            user_role=current_user.role,
        )
    except DomainException as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.post("/{parcel_id}/driver-photo", response_model=ParcelResponseDTO)
def save_driver_photo(
    parcel_id: int,
    dto: DriverPhotoDTO,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_permission("colis.modifier_contact")),
):
    """Colis province : enregistre la photo des coordonnées du chauffeur (à renvoyer ensuite à l'expéditeur)."""
    try:
        return ParcelUseCases(db).save_driver_photo(
            parcel_id=parcel_id,
            image=dto.image,
            user_id=current_user.id,
            user_nom=current_user.nom_complet,
            user_role=current_user.role,
        )
    except DomainException as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.get("/{parcel_id}/driver-photo")
def get_driver_photo(
    parcel_id: int,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_permission("colis.voir")),
):
    """Photo des coordonnées du chauffeur (data-URL), ou null. Chargée à part : les listes restent légères."""
    try:
        return {"image": ParcelUseCases(db).get_driver_photo(parcel_id)}
    except DomainException as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e))


@router.post("/{parcel_id}/driver-sent", response_model=ParcelResponseDTO)
def mark_driver_sent(
    parcel_id: int,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_permission("colis.modifier_contact")),
):
    """Colis province : note que les coordonnées du chauffeur ont été envoyées à l'expéditeur."""
    try:
        return ParcelUseCases(db).mark_driver_sent(
            parcel_id=parcel_id,
            user_id=current_user.id,
            user_nom=current_user.nom_complet,
            user_role=current_user.role,
        )
    except DomainException as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.post("/{parcel_id}/confirm-return-amount", response_model=ParcelResponseDTO)
def confirm_return_amount(
    parcel_id: int,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_permission("colis.retour_depot")),
):
    """Vente partielle : confirme que la marchandise non prise (montant en Ar) est revenue au quai."""
    try:
        return ParcelUseCases(db).confirm_return_amount(
            parcel_id=parcel_id,
            user_id=current_user.id,
            user_nom=current_user.nom_complet,
            user_role=current_user.role,
        )
    except DomainException as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.post("/{parcel_id}/hand-back-to-sender", response_model=ParcelResponseDTO)
def hand_back_to_sender(
    parcel_id: int,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_permission("colis.retour_depot")),
):
    """Vente partielle : la marchandise non prise, revenue au bureau, est remise à l'expéditeur."""
    try:
        return ParcelUseCases(db).hand_back_to_sender(
            parcel_id=parcel_id,
            user_id=current_user.id,
            user_nom=current_user.nom_complet,
            user_role=current_user.role,
        )
    except DomainException as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.post("/{parcel_id}/reassign", response_model=ParcelResponseDTO)
def reassign_parcel(
    parcel_id: int,
    dto: ReassignParcelDTO,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_permission("colis.reassigner")),
):
    try:
        use_cases = ParcelUseCases(db)
        return use_cases.reassign_parcel(
            parcel_id=parcel_id,
            courier_id=dto.courier_id,
            tour_id=dto.tour_id,
            tour_date=dto.tour_date,
            reason=dto.reason,
            user_role=current_user.role,
            user_id=current_user.id,
            user_nom=current_user.nom_complet,
            peut_reassigner_en_cours=a_permission(db, current_user, "colis.reassigner_en_cours"),
        )
    except DomainException as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.post("/{parcel_id}/return-depot", response_model=ParcelResponseDTO)
def return_parcel_to_depot(
    parcel_id: int,
    dto: ReturnToDepotDTO,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_permission("colis.retour_depot")),
):
    """Retour au dépôt simple (REPORTE/ANNULE_RETOUR uniquement) : le colis repasse EN_DEPOT, sans réassignation."""
    try:
        use_cases = ParcelUseCases(db)
        return use_cases.return_to_depot(
            parcel_id=parcel_id,
            reason=dto.reason,
            user_role=current_user.role,
            user_id=current_user.id,
            user_nom=current_user.nom_complet,
        )
    except DomainException as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.post("/{parcel_id}/prepaid", response_model=ParcelResponseDTO)
def mark_parcel_prepaid(
    parcel_id: int,
    dto: MarkPrepaidDTO,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_permission("colis.deja_regle")),
):
    try:
        use_cases = ParcelUseCases(db)
        return use_cases.mark_as_prepaid(
            parcel_id,
            dto,
            user_id=current_user.id,
            user_nom=current_user.nom_complet,
            user_role=current_user.role,
        )
    except DomainException as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.post("/bulk-close-cash", response_model=List[ParcelResponseDTO])
def bulk_close_cash(
    dto: BulkCloseCashDTO,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_permission("caisse.cloture_groupee")),
):
    """Validation groupée de l'encaissement effectif des fonds et clôture caisse."""
    try:
        use_cases = ParcelUseCases(db)
        results = []
        for pid in dto.parcel_ids:
            try:
                res = use_cases.update_status(
                    pid,
                    UpdateParcelStatusDTO(status="CLOTURE_CAISSE"),
                    user_id=current_user.id,
                    user_nom=current_user.nom_complet,
                    user_role=current_user.role,
                )
                results.append(res)
            except Exception as ex:
                print(f"Warning bulk close cash parcel {pid}: {ex}")
        return results
    except DomainException as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.delete("/{parcel_id}", status_code=status.HTTP_200_OK)
def delete_parcel(
    parcel_id: int,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_permission("colis.supprimer")),
):
    """Suppression unitaire d'un colis. Autorisé pour RECEPTIONNISTE si EN_DEPOT, ou SUPERVISEUR/SUPER_ADMIN."""
    try:
        use_cases = ParcelUseCases(db)
        use_cases.delete_parcel(
            parcel_id, user_role=current_user.role, user_id=current_user.id,
            peut_supprimer_hors_depot=a_permission(db, current_user, "colis.supprimer_hors_depot"),
        )
        return {"success": True, "message": f"Colis #{parcel_id} supprimé avec succès."}
    except DomainException as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.post("/bulk-delete", status_code=status.HTTP_200_OK)
def bulk_delete_parcels(
    dto: BulkDeleteParcelsDTO,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_permission("colis.supprimer")),
):
    """Suppression groupée de colis sélectionnés. Autorisé pour RECEPTIONNISTE si EN_DEPOT, ou SUPERVISEUR/SUPER_ADMIN."""
    try:
        use_cases = ParcelUseCases(db)
        result = use_cases.delete_parcels(
            dto.parcel_ids, user_role=current_user.role, user_id=current_user.id,
            peut_supprimer_hors_depot=a_permission(db, current_user, "colis.supprimer_hors_depot"),
        )
        return result
    except DomainException as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))

