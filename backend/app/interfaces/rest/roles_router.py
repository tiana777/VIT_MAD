"""Gestionnaire de rôles et permissions (Référentiel → Rôles & permissions)."""

import json
import re
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session

from backend.app.domain.permissions import CATALOGUE, PAR_CODE, SUPER_ADMIN, est_role_fantome
from backend.app.infrastructure.database.connection import get_db
from backend.app.infrastructure.persistence.models import AuditLogORM, RoleORM, RolePermissionORM, UserORM
from backend.app.infrastructure.security.auth import get_current_user
from backend.app.infrastructure.security.rbac import permissions_de, require_permission

router = APIRouter(prefix="/roles", tags=["Rôles & permissions"])


class PermissionDTO(BaseModel):
    code: str
    module: str
    libelle: str


class RoleDTO(BaseModel):
    code: str
    libelle: str
    systeme: bool
    modifiable: bool
    nb_utilisateurs: int
    permissions: List[str]


class CreerRoleDTO(BaseModel):
    code: str
    libelle: str
    copier_de: Optional[str] = None


class ModifierRoleDTO(BaseModel):
    libelle: Optional[str] = None
    permissions: Optional[List[str]] = None


def _role_dto(db: Session, role: RoleORM) -> RoleDTO:
    nb = db.query(func.count(UserORM.id)).filter(UserORM.role == role.code).scalar() or 0
    return RoleDTO(
        code=role.code,
        libelle=role.libelle,
        systeme=bool(role.systeme),
        modifiable=role.code != SUPER_ADMIN,
        nb_utilisateurs=nb,
        permissions=sorted(permissions_de(db, role.code)),
    )


def _journal(db: Session, user: UserORM, action: str, details: dict) -> None:
    # Compte fantôme (sysadmin) : aucune trace, même pour les changements de rôles.
    if est_role_fantome(user.role):
        return
    db.add(AuditLogORM(utilisateur_id=user.id, action=action, entite="role",
                       details=json.dumps(details, ensure_ascii=False)))


def exiger_sysadmin(current_user: UserORM = Depends(get_current_user)) -> UserORM:
    """Réservé au compte fantôme : la gestion des rôles n'est accessible qu'au sysadmin."""
    if not est_role_fantome(current_user.role):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                            detail="Gestion des rôles réservée à l'administrateur système.")
    return current_user


def _role_ou_404(db: Session, code: str) -> RoleORM:
    role = db.query(RoleORM).filter(RoleORM.code == code.upper()).first()
    if not role:
        raise HTTPException(status_code=404, detail=f"Rôle '{code}' introuvable.")
    return role


@router.get("/catalogue", response_model=List[PermissionDTO])
def catalogue(current_user: UserORM = Depends(get_current_user)):
    """Toutes les permissions possibles, groupées par module (libellés pour l'affichage)."""
    return [PermissionDTO(code=p.code, module=p.module, libelle=p.libelle) for p in CATALOGUE]


@router.get("", response_model=List[RoleDTO])
def lister_roles(
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_permission("roles.gerer", "utilisateurs.gerer", "utilisateurs.voir_tous")),
):
    permissions_de(db, current_user.role)  # initialise les rôles si besoin
    # Le rôle fantôme (sysadmin) n'apparaît jamais dans la matrice des rôles.
    roles = [r for r in db.query(RoleORM).all() if not est_role_fantome(r.code)]
    ordre = {SUPER_ADMIN: 0, "SUPERVISEUR": 1, "DIRECTEUR": 2, "RECEPTIONNISTE": 3, "LIVREUR": 4}
    roles.sort(key=lambda r: (ordre.get(r.code, 9), r.libelle))
    return [_role_dto(db, r) for r in roles]


@router.post("", response_model=RoleDTO, status_code=status.HTTP_201_CREATED)
def creer_role(
    dto: CreerRoleDTO,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(exiger_sysadmin),
):
    code = re.sub(r"[^A-Z0-9_]", "_", dto.code.strip().upper()).strip("_")
    libelle = dto.libelle.strip()
    if len(code) < 3 or len(code) > 30:
        raise HTTPException(status_code=400, detail="Le code du rôle doit faire de 3 à 30 caractères (lettres, chiffres, _).")
    if not libelle:
        raise HTTPException(status_code=400, detail="Le libellé du rôle est obligatoire.")
    if db.query(RoleORM).filter(RoleORM.code == code).first():
        raise HTTPException(status_code=400, detail=f"Le rôle '{code}' existe déjà.")
    perms: set = set()
    if dto.copier_de:
        perms = permissions_de(db, _role_ou_404(db, dto.copier_de).code)
    role = RoleORM(code=code, libelle=libelle, systeme=False)
    db.add(role)
    db.flush()
    for p in sorted(perms):
        db.add(RolePermissionORM(role_code=code, permission=p))
    _journal(db, current_user, "CREATION_ROLE", {"role": code, "libelle": libelle, "copie_de": dto.copier_de})
    db.commit()
    return _role_dto(db, role)


@router.patch("/{code}", response_model=RoleDTO)
def modifier_role(
    code: str,
    dto: ModifierRoleDTO,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(exiger_sysadmin),
):
    role = _role_ou_404(db, code)
    if role.code == SUPER_ADMIN:
        raise HTTPException(status_code=400, detail="Le Super Administrateur a toujours toutes les permissions : il n'est pas modifiable.")
    details: dict = {"role": role.code}
    if dto.libelle is not None and dto.libelle.strip():
        details["libelle"] = [role.libelle, dto.libelle.strip()]
        role.libelle = dto.libelle.strip()
    if dto.permissions is not None:
        inconnues = [p for p in dto.permissions if p not in PAR_CODE]
        if inconnues:
            raise HTTPException(status_code=400, detail=f"Permissions inconnues : {', '.join(inconnues)}.")
        nouvelles = set(dto.permissions)
        if role.code == current_user.role and "roles.gerer" not in nouvelles:
            raise HTTPException(status_code=400, detail="Vous ne pouvez pas retirer à votre propre rôle le droit de gérer les rôles.")
        anciennes = permissions_de(db, role.code)
        db.query(RolePermissionORM).filter(RolePermissionORM.role_code == role.code).delete()
        for p in sorted(nouvelles):
            db.add(RolePermissionORM(role_code=role.code, permission=p))
        details["ajoutees"] = sorted(nouvelles - anciennes)
        details["retirees"] = sorted(anciennes - nouvelles)
    _journal(db, current_user, "MODIFICATION_ROLE", details)
    db.commit()
    return _role_dto(db, role)


@router.delete("/{code}")
def supprimer_role(
    code: str,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(exiger_sysadmin),
):
    role = _role_ou_404(db, code)
    if role.systeme:
        raise HTTPException(status_code=400, detail="Un rôle livré avec l'application ne peut pas être supprimé.")
    nb = db.query(func.count(UserORM.id)).filter(UserORM.role == role.code).scalar() or 0
    if nb:
        raise HTTPException(status_code=400, detail=f"Le rôle est attribué à {nb} compte(s), désactivés compris : changez-leur de rôle d'abord.")
    db.query(RolePermissionORM).filter(RolePermissionORM.role_code == role.code).delete()
    db.delete(role)
    _journal(db, current_user, "SUPPRESSION_ROLE", {"role": role.code})
    db.commit()
    return {"success": True}
