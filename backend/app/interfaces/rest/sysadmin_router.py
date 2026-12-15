"""Gestion des sauvegardes de la base — réservé au compte sysadmin."""

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import FileResponse

from backend.app.infrastructure.backup import service
from backend.app.infrastructure.database.connection import engine
from backend.app.infrastructure.persistence.models import UserORM
from backend.app.infrastructure.security.rbac import exiger_sysadmin

router = APIRouter(prefix="/sysadmin", tags=["Administration système"])


@router.get("/backups")
def lister_sauvegardes(_: UserORM = Depends(exiger_sysadmin)):
    return service.lister()


@router.post("/backups", status_code=status.HTTP_201_CREATED)
def creer_sauvegarde(_: UserORM = Depends(exiger_sysadmin)):
    try:
        return service.creer(engine, motif="manuelle_interface")
    except RuntimeError as e:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=str(e))


@router.get("/backups/{nom}")
def telecharger_sauvegarde(nom: str, _: UserORM = Depends(exiger_sysadmin)):
    try:
        chemin = service.chemin_pour_telechargement(nom)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    except FileNotFoundError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Sauvegarde introuvable.")
    return FileResponse(chemin, filename=chemin.name, media_type="application/octet-stream")


@router.delete("/backups/{nom}", status_code=status.HTTP_200_OK)
def supprimer_sauvegarde(nom: str, _: UserORM = Depends(exiger_sysadmin)):
    try:
        service.supprimer(nom)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    except FileNotFoundError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Sauvegarde introuvable.")
    return {"success": True, "message": f"Sauvegarde {nom} supprimée."}
