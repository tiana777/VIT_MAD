"""Courier REST Router."""

from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from backend.app.application.dtos.other_dtos import (
    CourierResponseDTO,
    CreateCourierDTO,
    ScorecardResponseDTO,
    UpdateCourierCapacityDTO,
    UpdateCourierAxisDTO,
    UpdateCourierProfileDTO,
)
from backend.app.application.use_cases.tour_use_cases import CourierUseCases
from backend.app.domain.exceptions import DomainException
from backend.app.infrastructure.database.connection import get_db
from backend.app.infrastructure.persistence.models import UserORM
from backend.app.infrastructure.security.auth import get_current_user, require_roles

router = APIRouter(prefix="/couriers", tags=["Livreurs & Performance"])


@router.get("", response_model=List[CourierResponseDTO])
def list_couriers(
    axis: Optional[str] = None,
    include_inactive: bool = False,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(["RECEPTIONNISTE", "SUPERVISEUR", "SUPER_ADMIN"])),
):
    use_cases = CourierUseCases(db)
    return use_cases.list_couriers(axis=axis, include_inactive=include_inactive)


@router.post("", response_model=CourierResponseDTO, status_code=status.HTTP_201_CREATED)
def create_courier(
    dto: CreateCourierDTO,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(["SUPER_ADMIN", "DIRECTEUR", "SUPERVISEUR"])),
):
    try:
        use_cases = CourierUseCases(db)
        return use_cases.create_courier(dto)
    except DomainException as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.patch("/{courier_id}", response_model=CourierResponseDTO)
def update_courier_profile(
    courier_id: int,
    dto: UpdateCourierProfileDTO,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(["SUPER_ADMIN", "DIRECTEUR", "SUPERVISEUR"])),
):
    try:
        use_cases = CourierUseCases(db)
        is_admin_or_dir = current_user.role in ["SUPER_ADMIN", "DIRECTEUR"]
        return use_cases.update_courier_profile(
            courier_id, dto, is_admin=is_admin_or_dir
        )
    except DomainException as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.patch("/{courier_id}/toggle-status", response_model=CourierResponseDTO)
def toggle_courier_status(
    courier_id: int,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(["SUPER_ADMIN", "DIRECTEUR", "SUPERVISEUR"])),
):
    try:
        use_cases = CourierUseCases(db)
        is_admin_or_dir = current_user.role in ["SUPER_ADMIN", "DIRECTEUR"]
        return use_cases.toggle_courier_active(courier_id, is_admin=is_admin_or_dir)
    except DomainException as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.delete("/{courier_id}")
def delete_courier(
    courier_id: int,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(["SUPER_ADMIN", "DIRECTEUR"])),
):
    """Archivage / mise en inactif d'un livreur (pas de suppression physique en base). Réservé à l'Admin et au Directeur."""
    try:
        use_cases = CourierUseCases(db)
        use_cases.delete_courier(courier_id, is_admin=True)
        return {
            "success": True,
            "message": f"Livreur #{courier_id} archivé (passé inactif). L'historique des tournées et livraisons est conservé.",
        }
    except DomainException as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.get("/scorecards/leaderboard", response_model=List[ScorecardResponseDTO])
def get_fleet_leaderboard(
    period: str,  # YYYY-MM
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(["SUPERVISEUR", "SUPER_ADMIN"])),
):
    try:
        use_cases = CourierUseCases(db)
        return use_cases.compute_fleet_leaderboard(period)
    except DomainException as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.patch("/{courier_id}/capacity", response_model=CourierResponseDTO)
def update_courier_capacity(
    courier_id: int,
    dto: UpdateCourierCapacityDTO,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(["SUPERVISEUR", "SUPER_ADMIN"])),
):
    try:
        use_cases = CourierUseCases(db)
        return use_cases.update_courier_capacity(courier_id, dto.max_parcels)
    except DomainException as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.patch("/{courier_id}/axis", response_model=CourierResponseDTO)
def update_courier_axis(
    courier_id: int,
    dto: UpdateCourierAxisDTO,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(["SUPERVISEUR", "SUPER_ADMIN"])),
):
    try:
        use_cases = CourierUseCases(db)
        return use_cases.update_courier_axis(courier_id, dto.assigned_axis)
    except DomainException as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.get("/{courier_id}/scorecard", response_model=ScorecardResponseDTO)
def get_scorecard(
    courier_id: int,
    period: str,  # YYYY-MM
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(["SUPERVISEUR", "SUPER_ADMIN"])),
):
    try:
        use_cases = CourierUseCases(db)
        return use_cases.compute_scorecard(courier_id, period)
    except DomainException as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
