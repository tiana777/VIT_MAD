"""Contrôle d'accès par permissions (gestionnaire de rôles).

- require_permission("colis.supprimer") : dépendance FastAPI, 403 si l'utilisateur ne l'a pas.
- permissions_de(db, role) : ensemble des permissions d'un rôle (SUPER_ADMIN : toutes).
- initialiser_roles(db) : crée les rôles système et applique les droits par défaut des permissions
  jamais initialisées. Idempotent ; un droit retiré par un administrateur n'est jamais remis.

Les droits sont lus en base à chaque requête : une modification dans le gestionnaire s'applique
immédiatement, sans reconnexion.
"""

from typing import Set

from fastapi import Depends, HTTPException, status
from sqlalchemy.orm import Session

from backend.app.domain.permissions import CATALOGUE, PAR_CODE, ROLES_SYSTEME, SUPER_ADMIN, TOUTES
from backend.app.infrastructure.database.connection import get_db
from backend.app.infrastructure.persistence.models import (
    PermissionInitialiseeORM,
    RoleORM,
    RolePermissionORM,
    UserORM,
)
from backend.app.infrastructure.security.auth import get_current_user


def initialiser_roles(db: Session) -> None:
    existants = {r.code for r in db.query(RoleORM.code).all()}
    for code, libelle in ROLES_SYSTEME.items():
        if code not in existants:
            db.add(RoleORM(code=code, libelle=libelle, systeme=True))
            existants.add(code)
    # Rôles déjà portés par des comptes mais absents de la table (anciennes bases)
    for (code,) in db.query(UserORM.role).distinct().all():
        if code and code not in existants:
            db.add(RoleORM(code=code, libelle=code.title(), systeme=False))
            existants.add(code)
    db.flush()

    deja = {p for (p,) in db.query(PermissionInitialiseeORM.permission).all()}
    for perm in CATALOGUE:
        if perm.code in deja:
            continue
        for role in perm.defaut:
            if role != SUPER_ADMIN and role in existants:
                db.add(RolePermissionORM(role_code=role, permission=perm.code))
        db.add(PermissionInitialiseeORM(permission=perm.code))
    db.commit()


def _initialise(db: Session) -> None:
    if db.query(PermissionInitialiseeORM).count() < len(CATALOGUE):
        initialiser_roles(db)


def permissions_de(db: Session, role: str) -> Set[str]:
    if role == SUPER_ADMIN:
        return set(TOUTES)
    _initialise(db)
    rows = db.query(RolePermissionORM.permission).filter(RolePermissionORM.role_code == role).all()
    return {p for (p,) in rows if p in PAR_CODE}


def a_permission(db: Session, user: UserORM, code: str) -> bool:
    assert code in PAR_CODE, f"permission inconnue : {code}"
    return code in permissions_de(db, user.role)


def require_permission(code: str, *autres: str):
    """Dépendance : l'utilisateur doit avoir AU MOINS UNE des permissions indiquées."""
    codes = (code,) + autres
    for c in codes:
        assert c in PAR_CODE, f"permission inconnue : {c}"

    def verifier(
        current_user: UserORM = Depends(get_current_user),
        db: Session = Depends(get_db),
    ) -> UserORM:
        if not permissions_de(db, current_user.role) & set(codes):
            libelles = " ou ".join(f"« {PAR_CODE[c].libelle} »" for c in codes)
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Accès refusé : permission {libelles} requise pour le profil '{current_user.role}'.",
            )
        return current_user

    verifier.__name__ = "permission_" + "__".join(c.replace(".", "_") for c in codes)
    return verifier


def roles_avec(db: Session, code: str) -> Set[str]:
    """Rôles possédant une permission (SUPER_ADMIN inclus)."""
    _initialise(db)
    rows = db.query(RolePermissionORM.role_code).filter(RolePermissionORM.permission == code).all()
    return {SUPER_ADMIN} | {r for (r,) in rows}


def roles_existants(db: Session) -> list:
    """Codes des rôles attribuables à un compte (table roles)."""
    _initialise(db)
    return sorted(r for (r,) in db.query(RoleORM.code).all())
