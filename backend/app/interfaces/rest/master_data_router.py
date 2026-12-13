"""Master Reference Data REST Router (Axes, Zones, Partners, Vendors)."""

from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy.orm import Session
from backend.app.core.config import settings
from backend.app.infrastructure.database.connection import get_db
from backend.app.infrastructure.persistence.models import (
    AxisORM,
    CompanySettingsORM,
    LigneDestinationORM,
    MotCleDetectionORM,
    ParametreSystemeORM,
    PartnerORM,
    UserORM,
    VendorORM,
    ZoneORM,
)
from backend.app.infrastructure.security.auth import require_roles

router = APIRouter(prefix="/master", tags=["Référentiel Métier"])


class ZoneResponseDTO(BaseModel):
    id: int
    nom: str
    type: str = "quartier"
    tarif_livraison: int = 3000
    quartier_parent_id: Optional[int] = None
    destinations: Optional[str] = None
    axe_id: Optional[int] = None
    axe_code: Optional[str] = None


class ZoneDetailDTO(BaseModel):
    id: int
    nom: str
    type: str = "quartier"
    tarif_livraison: int = 3000
    quartier_parent_id: Optional[int] = None
    destinations: Optional[str] = None
    axe_id: Optional[int] = None
    axe_code: Optional[str] = None
    # Villes desservies par la gare (table lignes_destinations), ex. ["Tamatave (Toamasina)", "Moramanga"]
    villes: List[str] = []


def _build_zone_dto(z: ZoneORM, axe: Optional[AxisORM] = None) -> ZoneDetailDTO:
    axe_obj = axe or z.axe
    return ZoneDetailDTO(
        id=z.id,
        nom=z.nom,
        type=z.type or "quartier",
        tarif_livraison=z.tarif_livraison or 3000,
        quartier_parent_id=z.quartier_parent_id,
        destinations=z.destinations,
        axe_id=z.axe_id,
        axe_code=axe_obj.code if axe_obj else None,
    )


class AxisResponseDTO(BaseModel):
    id: int
    code: str
    libelle: str
    type_axe: str = "URBAIN"
    actif: int = 1
    zones: List[str]
    zones_detail: List[ZoneDetailDTO] = []


class CreateAxisInputDTO(BaseModel):
    code: str
    libelle: str
    type_axe: str = "URBAIN"  # URBAIN or PROVINCE
    zones: Optional[List[str]] = []


class UpdateAxisInputDTO(BaseModel):
    code: Optional[str] = None
    libelle: Optional[str] = None
    type_axe: Optional[str] = None
    actif: Optional[int] = None


class PartnerResponseDTO(BaseModel):
    id: int
    nom: str
    contact: Optional[str] = None
    type: str
    gare_rattachement: Optional[str] = None


class VendorResponseDTO(BaseModel):
    id: int
    nom: str
    type_expediteur: str = "CYBERMARCHAND"
    telephone: Optional[str] = None
    adresse: Optional[str] = None
    email: Optional[str] = None
    contact_responsable: Optional[str] = None
    nif_stat: Optional[str] = None
    modalite_paiement: str


class CreatePartnerInputDTO(BaseModel):
    nom: str
    contact: Optional[str] = None
    type: str  # COOPERATIVE, GARE, CONFRERE
    gare_rattachement: Optional[str] = None


class CreateZoneInputDTO(BaseModel):
    nom: str
    axe_id: Optional[int] = None
    axe_code: Optional[str] = None
    type: str = "quartier"  # 'quartier', 'gare', 'cooperative'
    tarif_livraison: Optional[int] = 3000
    quartier_parent_id: Optional[int] = None
    destinations: Optional[str] = None


class UpdateVendorInputDTO(BaseModel):
    nom: Optional[str] = None
    type_expediteur: Optional[str] = None
    telephone: Optional[str] = None
    adresse: Optional[str] = None
    email: Optional[str] = None
    contact_responsable: Optional[str] = None
    nif_stat: Optional[str] = None
    modalite_paiement: Optional[str] = None
    actif: Optional[int] = None


class CreateVendorInputDTO(BaseModel):
    nom: str
    type_expediteur: str = "CYBERMARCHAND"  # CYBERMARCHAND, PARTICULIER, ENTREPRISE
    telephone: Optional[str] = None
    adresse: Optional[str] = None
    email: Optional[str] = None
    contact_responsable: Optional[str] = None
    nif_stat: Optional[str] = None
    modalite_paiement: str = "COMPTANT"


@router.get("/axes", response_model=List[AxisResponseDTO])
def get_axes(
    type_axe: Optional[str] = None,
    actif: Optional[int] = 1,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(["RECEPTIONNISTE", "SUPERVISEUR", "SUPER_ADMIN"])),
):
    q = db.query(AxisORM)
    if actif is not None:
        q = q.filter(AxisORM.actif == actif)
    if type_axe:
        q = q.filter(AxisORM.type_axe == type_axe.upper())
    axes = q.order_by(AxisORM.id.asc()).all()
    results = []
    for a in axes:
        zones_detail = [_build_zone_dto(z, a) for z in a.zones]
        zones = [z.nom for z in a.zones]
        results.append(
            AxisResponseDTO(
                id=a.id,
                code=a.code,
                libelle=a.libelle,
                type_axe=a.type_axe or "URBAIN",
                actif=a.actif,
                zones=zones,
                zones_detail=zones_detail,
            )
        )
    return results


@router.get("/detection-config")
def get_detection_config(
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(["RECEPTIONNISTE", "SUPERVISEUR", "SUPER_ADMIN"])),
):
    """Mots-clés et gares utilisés pour détecter l'axe et le tarif d'une adresse.

    Lu par le frontend au chargement : aucune liste de détection n'est codée côté client.
    """
    cle_categorie = {
        "GARE": "gare",
        "URBAIN": "urbain",
        "TARIF_5000": "tarif_5000",
        "TARIF_4000": "tarif_4000",
        "TARIF_3000": "tarif_3000",
        "PROVINCE": "province",
    }
    config = {cle: [] for cle in cle_categorie.values()}
    config["gares"] = []

    codes_par_axe = {a.id: a.code for a in db.query(AxisORM).all()}
    for row in db.query(MotCleDetectionORM).order_by(MotCleDetectionORM.id).all():
        cle = cle_categorie.get(row.categorie)
        if cle is None:
            continue
        if row.categorie in ("GARE", "URBAIN"):
            config[cle].append({"axe_code": codes_par_axe.get(row.axe_id), "mot": row.mot})
        else:
            config[cle].append(row.mot)

    for zone in db.query(ZoneORM).filter(ZoneORM.type == "gare").order_by(ZoneORM.id).all():
        if zone.axe is not None:
            config["gares"].append({"nom": zone.nom, "axe_code": zone.axe.code})
    return config


@router.get("/zones", response_model=List[ZoneDetailDTO])
def get_zones(
    axe_id: Optional[int] = None,
    axe_code: Optional[str] = None,
    type: Optional[str] = None,
    search: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(["RECEPTIONNISTE", "SUPERVISEUR", "SUPER_ADMIN"])),
):
    """Liste exhaustive des localités, quartiers, gares et coopératives avec leur axe urbain de rattachement."""
    q = db.query(ZoneORM).join(AxisORM, ZoneORM.axe_id == AxisORM.id).filter(AxisORM.actif == 1)
    if axe_id is not None:
        q = q.filter(ZoneORM.axe_id == axe_id)
    if axe_code:
        q = q.filter(AxisORM.code == axe_code.upper().strip())
    if type:
        q = q.filter(ZoneORM.type == type.lower().strip())
    if search:
        term = f"%{search.strip()}%"
        q = q.filter((ZoneORM.nom.ilike(term)) | (ZoneORM.destinations.ilike(term)))
    
    zones = q.order_by(ZoneORM.type.asc(), ZoneORM.nom.asc()).all()
    villes_par_zone: dict[int, List[str]] = {}
    if zones:
        lignes = (
            db.query(LigneDestinationORM)
            .filter(LigneDestinationORM.zone_id.in_([z.id for z in zones]))
            .order_by(LigneDestinationORM.destination.asc())
            .all()
        )
        for ligne in lignes:
            villes_par_zone.setdefault(ligne.zone_id, []).append(ligne.destination)
    resultat = []
    for z in zones:
        dto = _build_zone_dto(z)
        dto.villes = sorted(set(villes_par_zone.get(z.id, [])))
        resultat.append(dto)
    return resultat


@router.post("/zones", response_model=ZoneDetailDTO, status_code=201)
def create_or_update_zone(
    data: CreateZoneInputDTO,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(["RECEPTIONNISTE", "SUPERVISEUR", "SUPER_ADMIN"])),
):
    """Création ou association dynamique d'une nouvelle gare, coopérative ou quartier à un axe.
    Permet à l'agent d'enregistrer immédiatement une nouvelle gare pour qu'elle soit mémorisée.
    """
    clean_nom = data.nom.strip()
    if not clean_nom:
        raise HTTPException(status_code=400, detail="Le nom du quartier / gare est requis.")

    # Trouver l'axe par id ou par code
    axis = None
    if data.axe_id:
        axis = db.query(AxisORM).filter(AxisORM.id == data.axe_id, AxisORM.actif == 1).first()
    elif data.axe_code:
        axis = db.query(AxisORM).filter(AxisORM.code == data.axe_code.upper().strip(), AxisORM.actif == 1).first()

    if not axis:
        raise HTTPException(status_code=400, detail="Axe urbain valide requis (axe_id ou axe_code manquant ou inexistant).")

    zone = db.query(ZoneORM).filter(ZoneORM.nom.ilike(clean_nom)).first()
    if zone:
        zone.axe_id = axis.id
        if data.type:
            zone.type = data.type.lower()
        if data.tarif_livraison is not None:
            zone.tarif_livraison = data.tarif_livraison
        if data.quartier_parent_id is not None:
            zone.quartier_parent_id = data.quartier_parent_id
        if data.destinations is not None:
            zone.destinations = data.destinations.strip()
    else:
        zone_type = data.type.lower() if data.type else "quartier"
        default_tarif = 0 if zone_type in ("gare", "cooperative") else 3000
        zone = ZoneORM(
            nom=clean_nom,
            axe_id=axis.id,
            type=zone_type,
            tarif_livraison=data.tarif_livraison if data.tarif_livraison is not None else default_tarif,
            quartier_parent_id=data.quartier_parent_id,
            destinations=data.destinations.strip() if data.destinations else None,
        )
        db.add(zone)

    db.commit()
    db.refresh(zone)
    return _build_zone_dto(zone, axis)


@router.put("/zones/{zone_id}", response_model=ZoneDetailDTO)
def update_zone(
    zone_id: int,
    data: CreateZoneInputDTO,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(["RECEPTIONNISTE", "SUPERVISEUR", "SUPER_ADMIN"])),
):
    zone = db.query(ZoneORM).filter(ZoneORM.id == zone_id).first()
    if not zone:
        raise HTTPException(status_code=404, detail="Zone introuvable.")
    clean_nom = data.nom.strip()
    if not clean_nom:
        raise HTTPException(status_code=400, detail="Le nom est requis.")
    axis = None
    if data.axe_id:
        axis = db.query(AxisORM).filter(AxisORM.id == data.axe_id, AxisORM.actif == 1).first()
    elif data.axe_code:
        axis = db.query(AxisORM).filter(AxisORM.code == data.axe_code.upper().strip(), AxisORM.actif == 1).first()
    if not axis:
        raise HTTPException(status_code=400, detail="Axe valide requis.")
    zone.nom = clean_nom
    zone.axe_id = axis.id
    if data.type:
        zone.type = data.type.lower()
    if data.tarif_livraison is not None:
        zone.tarif_livraison = data.tarif_livraison
    if data.destinations is not None:
        zone.destinations = data.destinations.strip() or None
    db.commit()
    db.refresh(zone)
    return _build_zone_dto(zone, axis)


@router.delete("/zones/{zone_id}", status_code=204)
def delete_zone(
    zone_id: int,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(["SUPERVISEUR", "SUPER_ADMIN"])),
):
    zone = db.query(ZoneORM).filter(ZoneORM.id == zone_id).first()
    if not zone:
        raise HTTPException(status_code=404, detail="Zone introuvable.")
    db.delete(zone)
    db.commit()
    return None


@router.post("/axes", response_model=AxisResponseDTO, status_code=201)
def create_axis(
    data: CreateAxisInputDTO,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(["SUPER_ADMIN", "SUPERVISEUR"])),
):
    clean_code = data.code.strip().upper()
    if not clean_code:
        raise HTTPException(status_code=400, detail="Le code de l'axe est obligatoire.")
    if data.type_axe and data.type_axe.upper() == "PROVINCE":
        if not clean_code.startswith("AXE_PROV"):
            clean_code = f"AXE_PROVINCE_{clean_code.replace('AXE_', '')}"
    elif not clean_code.startswith("AXE_"):
        clean_code = f"AXE_{clean_code}"

    existing = db.query(AxisORM).filter(AxisORM.code == clean_code).first()
    if existing:
        if existing.actif == 0:
            existing.actif = 1
        if data.libelle and data.libelle.strip():
            existing.libelle = data.libelle.strip()
        if data.type_axe:
            existing.type_axe = data.type_axe.upper()
        db.commit()
        db.refresh(existing)
        zones_detail = [ZoneDetailDTO(id=z.id, nom=z.nom) for z in existing.zones]
        return AxisResponseDTO(
            id=existing.id,
            code=existing.code,
            libelle=existing.libelle,
            type_axe=existing.type_axe or ("PROVINCE" if "PROV" in existing.code else "URBAIN"),
            actif=existing.actif,
            zones=[z.nom for z in existing.zones],
            zones_detail=zones_detail,
        )

    axis = AxisORM(
        code=clean_code,
        libelle=data.libelle.strip(),
        type_axe=data.type_axe.upper() if data.type_axe else "URBAIN",
        actif=1,
    )
    db.add(axis)
    db.commit()
    db.refresh(axis)

    if data.zones:
        for z_name in data.zones:
            name_clean = z_name.strip()
            if name_clean:
                existing_z = db.query(ZoneORM).filter(ZoneORM.nom == name_clean).first()
                if existing_z:
                    existing_z.axe_id = axis.id
                else:
                    z = ZoneORM(axe_id=axis.id, nom=name_clean)
                    db.add(z)
        db.commit()
        db.refresh(axis)

    zones_detail = [ZoneDetailDTO(id=z.id, nom=z.nom) for z in axis.zones]
    return AxisResponseDTO(
        id=axis.id,
        code=axis.code,
        libelle=axis.libelle,
        type_axe=axis.type_axe or "URBAIN",
        actif=axis.actif,
        zones=[z.nom for z in axis.zones],
        zones_detail=zones_detail,
    )


@router.patch("/axes/{axis_id}", response_model=AxisResponseDTO)
def update_axis(
    axis_id: int,
    data: UpdateAxisInputDTO,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(["SUPER_ADMIN", "SUPERVISEUR"])),
):
    axis = db.query(AxisORM).filter(AxisORM.id == axis_id).first()
    if not axis:
        raise HTTPException(status_code=404, detail="Axe introuvable.")

    if data.code is not None:
        clean_code = data.code.strip().upper()
        if clean_code and clean_code != axis.code:
            existing = db.query(AxisORM).filter(AxisORM.code == clean_code, AxisORM.id != axis_id).first()
            if existing:
                raise HTTPException(status_code=400, detail=f"Un axe avec le code '{clean_code}' existe déjà.")
            axis.code = clean_code

    if data.libelle is not None:
        axis.libelle = data.libelle.strip()
    if data.type_axe is not None:
        axis.type_axe = data.type_axe.upper()
    if data.actif is not None:
        axis.actif = data.actif

    db.commit()
    db.refresh(axis)
    zones_detail = [ZoneDetailDTO(id=z.id, nom=z.nom) for z in axis.zones]
    return AxisResponseDTO(
        id=axis.id,
        code=axis.code,
        libelle=axis.libelle,
        type_axe=axis.type_axe or "URBAIN",
        actif=axis.actif,
        zones=[z.nom for z in axis.zones],
        zones_detail=zones_detail,
    )


@router.delete("/axes/{axis_id}")
def delete_axis(
    axis_id: int,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(["SUPER_ADMIN", "SUPERVISEUR"])),
):
    axis = db.query(AxisORM).filter(AxisORM.id == axis_id).first()
    if not axis:
        raise HTTPException(status_code=404, detail="Axe introuvable.")

    axis.actif = 0  # Soft delete compliant with CDC section 14
    db.commit()
    return {"success": True, "message": f"Axe '{axis.code}' désactivé avec succès."}


@router.get("/partners", response_model=List[PartnerResponseDTO])
def get_partners(
    type: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(["RECEPTIONNISTE", "SUPERVISEUR", "SUPER_ADMIN"])),
):
    q = db.query(PartnerORM).filter(PartnerORM.actif == 1)
    if type:
        q = q.filter(PartnerORM.type == type)
    partners = q.order_by(PartnerORM.nom.asc()).all()
    return [
        PartnerResponseDTO(
            id=p.id,
            nom=p.nom,
            contact=p.contact,
            type=p.type,
            gare_rattachement=p.gare_rattachement,
        )
        for p in partners
    ]


@router.get("/vendors", response_model=List[VendorResponseDTO])
def get_vendors(
    type_expediteur: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(["RECEPTIONNISTE", "SUPERVISEUR", "SUPER_ADMIN"])),
):
    q = db.query(VendorORM).filter(VendorORM.actif == 1)
    if type_expediteur:
        q = q.filter(VendorORM.type_expediteur == type_expediteur)
    vendors = q.order_by(VendorORM.nom.asc()).all()
    return [
        VendorResponseDTO(
            id=v.id,
            nom=v.nom,
            type_expediteur=v.type_expediteur or "CYBERMARCHAND",
            telephone=v.telephone,
            adresse=v.adresse,
            email=v.email,
            contact_responsable=v.contact_responsable,
            nif_stat=v.nif_stat,
            modalite_paiement=v.modalite_paiement,
        )
        for v in vendors
    ]


@router.post("/vendors", response_model=VendorResponseDTO, status_code=201)
def create_vendor(
    data: CreateVendorInputDTO,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(["RECEPTIONNISTE", "SUPERVISEUR", "SUPER_ADMIN"])),
):
    v = VendorORM(
        nom=data.nom,
        type_expediteur=data.type_expediteur,
        telephone=data.telephone,
        adresse=data.adresse,
        email=data.email,
        contact_responsable=data.contact_responsable,
        nif_stat=data.nif_stat,
        modalite_paiement=data.modalite_paiement,
        actif=1,
    )
    db.add(v)
    db.commit()
    db.refresh(v)
    return VendorResponseDTO(
        id=v.id,
        nom=v.nom,
        type_expediteur=v.type_expediteur,
        telephone=v.telephone,
        adresse=v.adresse,
        email=v.email,
        contact_responsable=v.contact_responsable,
        nif_stat=v.nif_stat,
        modalite_paiement=v.modalite_paiement,
    )


@router.patch("/vendors/{vendor_id}", response_model=VendorResponseDTO)
def update_vendor(
    vendor_id: int,
    data: UpdateVendorInputDTO,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(["RECEPTIONNISTE", "SUPERVISEUR", "SUPER_ADMIN"])),
):
    v = db.query(VendorORM).filter(VendorORM.id == vendor_id).first()
    if not v:
        from fastapi import HTTPException
        raise HTTPException(status_code=404, detail="Expéditeur introuvable")

    if data.nom is not None:
        v.nom = data.nom
    if data.type_expediteur is not None:
        v.type_expediteur = data.type_expediteur
    if data.telephone is not None:
        v.telephone = data.telephone
    if data.adresse is not None:
        v.adresse = data.adresse
    if data.email is not None:
        v.email = data.email
    if data.contact_responsable is not None:
        v.contact_responsable = data.contact_responsable
    if data.nif_stat is not None:
        v.nif_stat = data.nif_stat
    if data.modalite_paiement is not None:
        v.modalite_paiement = data.modalite_paiement
    if data.actif is not None:
        v.actif = data.actif

    db.commit()
    db.refresh(v)
    return VendorResponseDTO(
        id=v.id,
        nom=v.nom,
        type_expediteur=v.type_expediteur,
        telephone=v.telephone,
        adresse=v.adresse,
        email=v.email,
        contact_responsable=v.contact_responsable,
        nif_stat=v.nif_stat,
        modalite_paiement=v.modalite_paiement,
    )


@router.post("/partners", response_model=PartnerResponseDTO, status_code=201)
def create_partner(
    data: CreatePartnerInputDTO,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(["SUPERVISEUR", "SUPER_ADMIN"])),
):
    p = PartnerORM(
        nom=data.nom,
        contact=data.contact,
        type=data.type,
        gare_rattachement=data.gare_rattachement,
        actif=1,
    )
    db.add(p)
    db.commit()
    db.refresh(p)
    return PartnerResponseDTO(
        id=p.id,
        nom=p.nom,
        contact=p.contact,
        type=p.type,
        gare_rattachement=p.gare_rattachement,
    )


@router.put("/partners/{partner_id}", response_model=PartnerResponseDTO)
def update_partner(
    partner_id: int,
    data: CreatePartnerInputDTO,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(["SUPERVISEUR", "SUPER_ADMIN"])),
):
    p = db.query(PartnerORM).filter(PartnerORM.id == partner_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Partenaire introuvable")
    p.nom = data.nom.strip()
    p.contact = data.contact.strip() if data.contact else None
    p.type = data.type
    p.gare_rattachement = data.gare_rattachement.strip() if data.gare_rattachement else None
    db.commit()
    db.refresh(p)
    return PartnerResponseDTO(
        id=p.id,
        nom=p.nom,
        contact=p.contact,
        type=p.type,
        gare_rattachement=p.gare_rattachement,
    )


@router.delete("/partners/{partner_id}")
def delete_partner(
    partner_id: int,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(["SUPER_ADMIN", "SUPERVISEUR"])),
):
    p = db.query(PartnerORM).filter(PartnerORM.id == partner_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Partenaire introuvable")
    p.actif = 0
    db.commit()
    return {"success": True, "message": f"Partenaire '{p.nom}' supprimé avec succès."}


@router.post("/axes/{axis_id}/zones", response_model=AxisResponseDTO)
def add_zone_to_axis(
    axis_id: int,
    data: CreateZoneInputDTO,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(["SUPER_ADMIN", "SUPERVISEUR", "RECEPTIONNISTE"])),
):
    axis = db.query(AxisORM).filter(AxisORM.id == axis_id).first()
    if not axis:
        raise HTTPException(status_code=404, detail="Axe introuvable")

    clean_nom = data.nom.strip()
    existing_zone = db.query(ZoneORM).filter(ZoneORM.nom.ilike(clean_nom)).first()
    if existing_zone:
        existing_zone.axe_id = axis.id
        if data.type:
            existing_zone.type = data.type.lower()
        if data.tarif_livraison is not None:
            existing_zone.tarif_livraison = data.tarif_livraison
        if data.destinations is not None:
            existing_zone.destinations = data.destinations.strip()
    else:
        zone = ZoneORM(
            axe_id=axis.id,
            nom=clean_nom,
            type=data.type.lower() if data.type else "quartier",
            tarif_livraison=data.tarif_livraison or 3000,
            quartier_parent_id=data.quartier_parent_id,
            destinations=data.destinations.strip() if data.destinations else None,
        )
        db.add(zone)

    db.commit()
    db.refresh(axis)
    zones_detail = [_build_zone_dto(z, axis) for z in axis.zones]
    return AxisResponseDTO(
        id=axis.id,
        code=axis.code,
        libelle=axis.libelle,
        type_axe=axis.type_axe or "URBAIN",
        actif=axis.actif,
        zones=[z.nom for z in axis.zones],
        zones_detail=zones_detail,
    )


@router.delete("/axes/{axis_id}/zones/{zone_id}", response_model=AxisResponseDTO)
def remove_zone_from_axis(
    axis_id: int,
    zone_id: int,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(["SUPER_ADMIN", "SUPERVISEUR"])),
):
    axis = db.query(AxisORM).filter(AxisORM.id == axis_id).first()
    if not axis:
        raise HTTPException(status_code=404, detail="Axe introuvable.")

    zone = db.query(ZoneORM).filter(ZoneORM.id == zone_id, ZoneORM.axe_id == axis_id).first()
    if not zone:
        raise HTTPException(status_code=404, detail="Quartier/Zone introuvable pour cet axe.")

    db.delete(zone)
    db.commit()
    db.refresh(axis)
    zones_detail = [ZoneDetailDTO(id=z.id, nom=z.nom) for z in axis.zones]
    return AxisResponseDTO(
        id=axis.id,
        code=axis.code,
        libelle=axis.libelle,
        type_axe=axis.type_axe or "URBAIN",
        actif=axis.actif,
        zones=[z.nom for z in axis.zones],
        zones_detail=zones_detail,
    )


# -------------------------------------------------------------------------------
# Configuration Dynamique Entreprise & Facturation (Nom Application, NIF, STAT...)
# -------------------------------------------------------------------------------
class CompanySettingsDTO(BaseModel):
    id: int
    app_name: str
    company_name: str
    nif: str
    stat: str
    rcs: Optional[str] = None
    cif: Optional[str] = None
    address: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    website: Optional[str] = None
    currency: str = "MGA"
    footer_text: Optional[str] = None
    logo_url: Optional[str] = None


class UpdateCompanySettingsInputDTO(BaseModel):
    app_name: Optional[str] = None
    company_name: Optional[str] = None
    nif: Optional[str] = None
    stat: Optional[str] = None
    rcs: Optional[str] = None
    cif: Optional[str] = None
    address: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    website: Optional[str] = None
    currency: Optional[str] = None
    footer_text: Optional[str] = None
    logo_url: Optional[str] = None


@router.get("/company-settings", response_model=CompanySettingsDTO)
def get_company_settings(
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(["RECEPTIONNISTE", "SUPERVISEUR", "SUPER_ADMIN"])),
):
    """Récupère les informations dynamiques de l'entreprise et de l'application."""
    cs = db.query(CompanySettingsORM).first()
    if not cs:
        cs = CompanySettingsORM(
            app_name=settings.PROJECT_NAME + " " + settings.VERSION,
            company_name=settings.COMPANY_NAME,
            nif=settings.COMPANY_NIF,
            stat=settings.COMPANY_STAT,
            rcs=settings.COMPANY_RCS,
            cif=settings.COMPANY_CIF,
            address=settings.COMPANY_ADDRESS,
            phone=settings.COMPANY_PHONE,
            email=settings.COMPANY_EMAIL,
            website=settings.COMPANY_WEBSITE,
            currency=settings.CURRENCY,
            footer_text="Merci pour votre confiance. Envois garantis et tracés.",
        )
        db.add(cs)
        db.commit()
        db.refresh(cs)
    return CompanySettingsDTO(
        id=cs.id,
        app_name=cs.app_name,
        company_name=cs.company_name,
        nif=cs.nif,
        stat=cs.stat,
        rcs=cs.rcs,
        cif=cs.cif,
        address=cs.address,
        phone=cs.phone,
        email=cs.email,
        website=cs.website,
        currency=cs.currency,
        footer_text=cs.footer_text,
        logo_url=cs.logo_url,
    )


@router.patch("/company-settings", response_model=CompanySettingsDTO)
def update_company_settings(
    data: UpdateCompanySettingsInputDTO,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(["SUPER_ADMIN", "SUPERVISEUR"])),
):
    """Met à jour les informations dynamiques de l'entreprise et de l'application."""
    cs = db.query(CompanySettingsORM).first()
    if not cs:
        cs = CompanySettingsORM(
            app_name=settings.PROJECT_NAME + " " + settings.VERSION,
            company_name=settings.COMPANY_NAME,
            nif=settings.COMPANY_NIF,
            stat=settings.COMPANY_STAT,
            rcs=settings.COMPANY_RCS,
            cif=settings.COMPANY_CIF,
            address=settings.COMPANY_ADDRESS,
            phone=settings.COMPANY_PHONE,
            email=settings.COMPANY_EMAIL,
            website=settings.COMPANY_WEBSITE,
            currency=settings.CURRENCY,
        )
        db.add(cs)

    if data.app_name is not None and data.app_name.strip():
        cs.app_name = data.app_name.strip()
    if data.company_name is not None and data.company_name.strip():
        cs.company_name = data.company_name.strip()
    if data.nif is not None and data.nif.strip():
        cs.nif = data.nif.strip()
    if data.stat is not None and data.stat.strip():
        cs.stat = data.stat.strip()
    if data.rcs is not None:
        cs.rcs = data.rcs.strip()
    if data.cif is not None:
        cs.cif = data.cif.strip()
    if data.address is not None:
        cs.address = data.address.strip()
    if data.phone is not None:
        cs.phone = data.phone.strip()
    if data.email is not None:
        cs.email = data.email.strip()
    if data.website is not None:
        cs.website = data.website.strip()
    if data.currency is not None:
        cs.currency = data.currency.strip()
    if data.footer_text is not None:
        cs.footer_text = data.footer_text.strip()
    if data.logo_url is not None:
        cs.logo_url = data.logo_url.strip() if data.logo_url else None

    db.commit()
    db.refresh(cs)
    return CompanySettingsDTO(
        id=cs.id,
        app_name=cs.app_name,
        company_name=cs.company_name,
        nif=cs.nif,
        stat=cs.stat,
        rcs=cs.rcs,
        cif=cs.cif,
        address=cs.address,
        phone=cs.phone,
        email=cs.email,
        website=cs.website,
        currency=cs.currency,
        footer_text=cs.footer_text,
        logo_url=cs.logo_url,
    )


# ---------------------------------------------------------------------------
# Motifs de refus / report (dynamiques, stockés en base dans parametres_systeme)
# ---------------------------------------------------------------------------

MOTIFS_CONFIG = {
    "refus": {
        "code": "motifs_refus",
        "description": "Liste des motifs de refus / annulation (JSON)",
        "defaut": [
            "Refus client : article non conforme",
            "Refus client : emballage endommagé",
            "Client a annulé la commande",
            "Refus du client de régler le montant COD",
            "Numéro faux ou destinataire inconnu",
            "Client introuvable à l'adresse indiquée",
        ],
    },
    "report": {
        "code": "motifs_report",
        "description": "Liste des motifs de report de livraison (JSON)",
        "defaut": [
            "Client absent au rendez-vous",
            "Client injoignable après 3 appels",
            "Demande expresse du client (report de date)",
            "Adresse inaccessible temporairement",
            "Fonds indisponibles au moment du passage",
        ],
    },
}

ROLES_MOTIFS = ["RECEPTIONNISTE", "SUPERVISEUR", "SUPER_ADMIN", "LIVREUR"]


class MotifInputDTO(BaseModel):
    motif: str


def _motifs_param(db: Session, type_motif: str) -> ParametreSystemeORM:
    """Retourne la ligne parametres_systeme du type demandé, créée avec la liste par défaut si absente."""
    import json

    cfg = MOTIFS_CONFIG.get(type_motif)
    if not cfg:
        raise HTTPException(status_code=404, detail="Type de motif inconnu (attendu : refus ou report).")
    param = db.query(ParametreSystemeORM).filter(ParametreSystemeORM.code == cfg["code"]).first()
    if not param:
        param = ParametreSystemeORM(
            code=cfg["code"],
            valeur=json.dumps(cfg["defaut"], ensure_ascii=False),
            description=cfg["description"],
        )
        db.add(param)
        db.commit()
        db.refresh(param)
    return param


def _lire_motifs(param: ParametreSystemeORM) -> List[str]:
    import json

    try:
        valeur = json.loads(param.valeur or "[]")
        return [str(m) for m in valeur if str(m).strip()] if isinstance(valeur, list) else []
    except ValueError:
        return []


def _ecrire_motifs(db: Session, param: ParametreSystemeORM, motifs: List[str]) -> List[str]:
    import json

    param.valeur = json.dumps(motifs, ensure_ascii=False)
    db.commit()
    return motifs


@router.get("/motifs/{type_motif}", response_model=List[str])
def list_motifs(
    type_motif: str,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(ROLES_MOTIFS)),
):
    """Liste des motifs (refus ou report), partagée par tous les postes."""
    return _lire_motifs(_motifs_param(db, type_motif))


@router.post("/motifs/{type_motif}", response_model=List[str])
def add_motif(
    type_motif: str,
    data: MotifInputDTO,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(ROLES_MOTIFS)),
):
    """Ajoute un motif (ignoré s'il existe déjà)."""
    texte = (data.motif or "").strip()
    if not texte:
        raise HTTPException(status_code=400, detail="Le motif ne peut pas être vide.")
    if len(texte) > 255:
        raise HTTPException(status_code=400, detail="Motif trop long (255 caractères maximum).")
    param = _motifs_param(db, type_motif)
    motifs = _lire_motifs(param)
    if texte.lower() not in (m.lower() for m in motifs):
        motifs.append(texte)
        _ecrire_motifs(db, param, motifs)
    return motifs


@router.delete("/motifs/{type_motif}", response_model=List[str])
def delete_motif(
    type_motif: str,
    motif: str,
    db: Session = Depends(get_db),
    current_user: UserORM = Depends(require_roles(["SUPERVISEUR", "SUPER_ADMIN"])),
):
    """Supprime un motif. Au moins un motif est toujours conservé."""
    param = _motifs_param(db, type_motif)
    motifs = _lire_motifs(param)
    restants = [m for m in motifs if m != motif]
    if not restants:
        raise HTTPException(status_code=400, detail="Impossible de supprimer le dernier motif de la liste.")
    if len(restants) != len(motifs):
        _ecrire_motifs(db, param, restants)
    return restants
