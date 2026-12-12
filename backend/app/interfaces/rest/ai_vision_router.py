"""Router pour la reconnaissance IA et Vision de listes/bordereaux de colis numérisés."""

import base64
import json
import os
import re
from typing import List, Optional
from fastapi import APIRouter, File, Form, HTTPException, UploadFile, status, Body, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session
from backend.app.core.config import settings
from backend.app.infrastructure.database.connection import get_db
from backend.app.infrastructure.persistence.models import ParametreSystemeORM, AIConsumptionLogORM
from backend.app.infrastructure.security.auth import require_roles
from backend.app.infrastructure.ai.claude_extraction import extraire_colis, ErreurExtraction

# Configuration de la clé Claude et suivi des coûts : réservés à la Direction
_ADMIN_ONLY = [Depends(require_roles(["SUPER_ADMIN"]))]
# Reconnaissance de bordereaux : profils qui saisissent / importent des colis
_RECOGNITION_ROLES = [Depends(require_roles(["RECEPTIONNISTE", "SUPERVISEUR", "SUPER_ADMIN"]))]

router = APIRouter(prefix="/manifests", tags=["AI Vision & OCR"])


class RecognizedParcelItem(BaseModel):
    tracking_number: Optional[str] = None
    recipient_name: str
    recipient_phone: str
    delivery_address: str
    merchandise_amount: int = 0
    delivery_fee: int = 4000
    observation: Optional[str] = None
    zone: Optional[str] = None


class AIRecognitionResponse(BaseModel):
    status: str
    engine: str
    model: str
    parcels: List[RecognizedParcelItem]
    count: int
    message: str
    has_api_key: bool
    prompt_tokens: Optional[int] = 0
    completion_tokens: Optional[int] = 0
    total_tokens: Optional[int] = 0
    estimated_cost_usd: Optional[float] = 0.0


class AIRecognitionRequest(BaseModel):
    image_base64: Optional[str] = None
    images_base64: Optional[List[str]] = None
    is_sample: Optional[bool] = False


class AIConfigResponse(BaseModel):
    has_saved_key: bool
    masked_key: str
    api_key: str
    model: str
    modeles_disponibles: List[str]
    workspace_id: str = ""


class SaveAIConfigRequest(BaseModel):
    api_key: Optional[str] = None
    model: Optional[str] = None
    workspace_id: Optional[str] = None


# Modèles Claude proposés à l'administrateur (identifiants exacts de l'API Anthropic)
MODELES_CLAUDE_DISPONIBLES = [
    "claude-opus-5-5",
    "claude-sonnet-5-5",
    "claude-haiku-5-5",
]

CODE_CLE_CLAUDE = "ANTHROPIC_API_KEY"
CODE_MODELE_CLAUDE = "CLAUDE_MODEL"
CODE_WORKSPACE_CLAUDE = "ANTHROPIC_WORKSPACE_ID"


def get_parametre(db: Session, code: str) -> str:
    try:
        param = db.query(ParametreSystemeORM).filter(ParametreSystemeORM.code == code).first()
        if param and param.valeur and param.valeur.strip():
            return param.valeur.strip()
    except Exception:
        pass
    return ""


def set_parametre(db: Session, code: str, valeur: str, description: str) -> None:
    param = db.query(ParametreSystemeORM).filter(ParametreSystemeORM.code == code).first()
    if not param:
        db.add(ParametreSystemeORM(code=code, valeur=valeur, description=description))
    else:
        param.valeur = valeur
    db.commit()


def get_persisted_api_key(db: Session) -> str:
    return get_parametre(db, CODE_CLE_CLAUDE)


def resolve_ai_settings(db: Session) -> tuple[str, str, str]:
    """Clé et modèle Claude actifs : paramètres enregistrés par l'administrateur, sinon configuration serveur."""
    cle = get_persisted_api_key(db) or os.getenv("ANTHROPIC_API_KEY") or settings.ANTHROPIC_API_KEY
    modele = get_parametre(db, CODE_MODELE_CLAUDE) or settings.CLAUDE_MODEL
    workspace = get_parametre(db, CODE_WORKSPACE_CLAUDE) or os.getenv("ANTHROPIC_WORKSPACE_ID", "")
    return nettoyer_cle(cle), modele, workspace.strip()


@router.get("/ai-config", response_model=AIConfigResponse, dependencies=_ADMIN_ONLY)
def get_ai_config(db: Session = Depends(get_db)):
    """État de la clé et du modèle Claude (administrateur uniquement)."""
    persisted = get_persisted_api_key(db)
    env_key = os.getenv("ANTHROPIC_API_KEY") or getattr(settings, "ANTHROPIC_API_KEY", "") or ""
    active = persisted or env_key.strip()
    masked = ""
    if active:
        masked = active[:6] + "..." + active[-4:] if len(active) > 10 else "***"
    return AIConfigResponse(
        has_saved_key=bool(active),
        masked_key=masked,
        api_key=persisted or active,
        model=get_parametre(db, CODE_MODELE_CLAUDE) or settings.CLAUDE_MODEL,
        modeles_disponibles=MODELES_CLAUDE_DISPONIBLES,
        workspace_id=get_parametre(db, CODE_WORKSPACE_CLAUDE),
    )


@router.post("/ai-config", dependencies=_ADMIN_ONLY)
def save_ai_config(req: SaveAIConfigRequest, db: Session = Depends(get_db)):
    """Enregistre la clé API Claude et/ou le modèle utilisé (administrateur uniquement)."""
    message = []
    if req.api_key is not None:
        cleaned = nettoyer_cle(req.api_key)
        if cleaned and not cleaned.startswith("sk-ant-"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Clé invalide : une clé Anthropic commence par 'sk-ant-'.",
            )
        set_parametre(db, CODE_CLE_CLAUDE, cleaned, "Clé d'API Anthropic (Claude) pour l'extraction IA des bordereaux")
        message.append("Clé API Claude enregistrée.")
    if req.workspace_id is not None:
        workspace = req.workspace_id.strip()
        if workspace and not workspace.startswith("wrkspc_"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Identifiant d'espace de travail invalide : il commence par 'wrkspc_'.",
            )
        set_parametre(db, CODE_WORKSPACE_CLAUDE, workspace, "Espace de travail Anthropic (vide si la clé n'en a pas besoin)")
        message.append("Espace de travail enregistré.")
    if req.model is not None:
        modele = req.model.strip()
        if modele not in MODELES_CLAUDE_DISPONIBLES:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Modèle non autorisé. Choisissez parmi : {', '.join(MODELES_CLAUDE_DISPONIBLES)}.",
            )
        set_parametre(db, CODE_MODELE_CLAUDE, modele, "Modèle Claude utilisé pour l'extraction IA des bordereaux")
        message.append(f"Modèle défini : {modele}.")
    return {
        "status": "SUCCESS",
        "message": " ".join(message) or "Aucune modification.",
        "has_saved_key": bool(get_persisted_api_key(db)),
    }


def log_ai_consumption(db: Session, model_name: str, prompt_tokens: int, completion_tokens: int, total_tokens: int, estimated_cost_usd: float, status: str = "SUCCESS", details: str = None):
    try:
        log = AIConsumptionLogORM(
            model_name=model_name,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            total_tokens=total_tokens,
            estimated_cost_usd=estimated_cost_usd,
            status=status,
            details=details,
        )
        db.add(log)
        db.commit()
    except Exception:
        db.rollback()


@router.get("/ai-consumption", dependencies=_ADMIN_ONLY)
def get_ai_consumption(db: Session = Depends(get_db)):
    """Récupère l'historique des consommations d'API IA et les totaux (tokens et coût USD)."""
    try:
        logs = db.query(AIConsumptionLogORM).order_by(AIConsumptionLogORM.timestamp.desc()).limit(150).all()
        total_calls = len(logs)
        total_prompt_tokens = sum(l.prompt_tokens for l in logs)
        total_completion_tokens = sum(l.completion_tokens for l in logs)
        total_tokens = sum(l.total_tokens for l in logs)
        total_cost_usd = round(sum(l.estimated_cost_usd for l in logs), 6)

        return {
            "status": "SUCCESS",
            "summary": {
                "total_calls": total_calls,
                "total_prompt_tokens": total_prompt_tokens,
                "total_completion_tokens": total_completion_tokens,
                "total_tokens": total_tokens,
                "total_cost_usd": total_cost_usd,
            },
            "logs": [
                {
                    "id": l.id,
                    "timestamp": l.timestamp.isoformat(),
                    "model_name": l.model_name,
                    "prompt_tokens": l.prompt_tokens,
                    "completion_tokens": l.completion_tokens,
                    "total_tokens": l.total_tokens,
                    "estimated_cost_usd": l.estimated_cost_usd,
                    "status": l.status,
                    "details": l.details,
                }
                for l in logs
            ],
        }
    except Exception:
        return {
            "status": "SUCCESS",
            "summary": {
                "total_calls": 0,
                "total_prompt_tokens": 0,
                "total_completion_tokens": 0,
                "total_tokens": 0,
                "total_cost_usd": 0.0,
            },
            "logs": [],
        }


def decode_base64_image(b64_str: str) -> tuple[bytes, str]:
    mime_type = "image/jpeg"
    b64_clean = (b64_str or "").strip()
    if "," in b64_clean:
        header, encoded = b64_clean.split(",", 1)
        match = re.search(r"data:([^;]+);base64", header)
        if match:
            mime_type = match.group(1)
        raw_b64 = re.sub(r"\s+", "", encoded)
    else:
        raw_b64 = re.sub(r"\s+", "", b64_clean)

    # Compléter le padding si nécessaire
    missing_padding = len(raw_b64) % 4
    if missing_padding:
        raw_b64 += "=" * (4 - missing_padding)

    image_bytes = base64.b64decode(raw_b64)
    return image_bytes, mime_type


SAMPLE_PARCELS: List[RecognizedParcelItem] = [
    RecognizedParcelItem(
        tracking_number="BDR-9021",
        recipient_name="Rasoa Ravalomanana",
        recipient_phone="034 12 345 67",
        delivery_address="Analakely près pharmacie",
        merchandise_amount=45000,
        delivery_fee=3000,
        observation="Appeler à l'arrivée",
    ),
    RecognizedParcelItem(
        tracking_number="BDR-9022",
        recipient_name="Rakoto Jean",
        recipient_phone="032 45 678 90",
        delivery_address="Ankorondrano en face Total",
        merchandise_amount=60000,
        delivery_fee=4000,
        observation=None,
    ),
    RecognizedParcelItem(
        tracking_number="BDR-9023",
        recipient_name="Société Alpha",
        recipient_phone="033 78 901 23",
        delivery_address="Tanjombato zone Zital",
        merchandise_amount=120000,
        delivery_fee=5000,
        observation="Livraison bureau",
    ),
    RecognizedParcelItem(
        tracking_number="BDR-9024",
        recipient_name="Andry Randria",
        recipient_phone="034 99 888 77",
        delivery_address="Itaosy Cité",
        merchandise_amount=35000,
        delivery_fee=4000,
        observation=None,
    ),
    RecognizedParcelItem(
        tracking_number="BDR-9025",
        recipient_name="Bao Marie",
        recipient_phone="032 11 222 33",
        delivery_address="Sabotsy Namehana Marché",
        merchandise_amount=50000,
        delivery_fee=4000,
        observation="Matinée souhaitée",
    ),
]


def nettoyer_cle(brute: Optional[str]) -> str:
    """Retire les préfixes et guillemets collés avec la clé, et rejette les valeurs factices."""
    cle = (brute or "").strip()
    if "ANTHROPIC_API_KEY=" in cle:
        cle = cle.split("ANTHROPIC_API_KEY=")[-1].strip()
    cle = cle.strip("\"'`")
    if cle.lower() in ("undefined", "null", "none", "", "test", "fake_key"):
        return ""
    return cle


async def process_manifest_recognition(
    image_bytes: Optional[bytes] = None,
    mime_type: str = "image/jpeg",
    image_items: Optional[List[tuple[bytes, str]]] = None,
    api_key: str = "",
    model: str = "",
    workspace_id: str = "",
    is_sample: bool = False,
    texte: Optional[str] = None,
) -> AIRecognitionResponse:
    if is_sample:
        return AIRecognitionResponse(
            status="SUCCESS",
            engine="SAMPLE_DEMO",
            model="sample-manifest",
            parcels=SAMPLE_PARCELS,
            count=len(SAMPLE_PARCELS),
            message="Données d'exemple chargées avec succès.",
            has_api_key=False,
            prompt_tokens=450,
            completion_tokens=180,
            total_tokens=630,
            estimated_cost_usd=0.000117,
        )

    active_key = nettoyer_cle(api_key)

    # Les clés OpenAI / DeepSeek commencent par « sk- » sans « ant- » ; les clés Claude commencent par « sk-ant- »
    if active_key.startswith("sk-") and not active_key.startswith("sk-ant-"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Clé OpenAI / DeepSeek détectée. La reconnaissance s'appuie sur l'API Claude d'Anthropic : "
                "générez une clé sur https://console.anthropic.com/settings/keys (elle commence par 'sk-ant-')."
            ),
        )

    items_to_process: List[tuple[bytes, str]] = []
    if image_items:
        items_to_process.extend(image_items)
    elif image_bytes:
        items_to_process.append((image_bytes, mime_type))

    if not items_to_process and not texte:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Veuillez fournir au moins une image, un scan ou un texte à analyser.",
        )

    if not active_key:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Aucune clé API Claude n'a été configurée. Aucune donnée fictive n'est générée : "
                "renseignez et enregistrez votre clé Anthropic (commençant par 'sk-ant-') dans les paramètres IA."
            ),
        )

    try:
        resultat = await extraire_colis(
            api_key=active_key,
            model=model or settings.CLAUDE_MODEL,
            workspace_id=workspace_id,
            images=items_to_process or None,
            texte=texte,
        )
    except ErreurExtraction as err:
        raise HTTPException(status_code=err.code_http, detail=err.detail)

    parcels: List[RecognizedParcelItem] = []
    for item in resultat.parcels:
        parcels.append(
            RecognizedParcelItem(
                tracking_number=str(item.get("tracking_number") or ""),
                recipient_name=str(item.get("recipient_name") or "Client"),
                recipient_phone=str(item.get("recipient_phone") or ""),
                delivery_address=str(item.get("delivery_address") or "Antananarivo"),
                merchandise_amount=int(item.get("merchandise_amount") or 0),
                delivery_fee=int(item.get("delivery_fee") or 4000),
                observation=item.get("observation"),
                zone=(str(item.get("zone")).upper() if item.get("zone") else None),
            )
        )

    total_tokens = resultat.input_tokens + resultat.output_tokens
    return AIRecognitionResponse(
        status="SUCCESS",
        engine="CLAUDE_VISION",
        model=resultat.model,
        parcels=parcels,
        count=len(parcels),
        message=f"{len(parcels)} colis extraits avec succès par Claude ({resultat.model}).",
        has_api_key=True,
        prompt_tokens=resultat.input_tokens,
        completion_tokens=resultat.output_tokens,
        total_tokens=total_tokens,
        estimated_cost_usd=resultat.cost_usd,
    )


@router.post("/recognize-ai", response_model=AIRecognitionResponse, dependencies=_RECOGNITION_ROLES)
async def recognize_manifest_form(
    file: Optional[UploadFile] = File(None),
    files: Optional[List[UploadFile]] = File(None),
    image_base64: Optional[str] = Form(None),
    images_base64: Optional[List[str]] = Form(None),
    db: Session = Depends(get_db),
):
    image_items: List[tuple[bytes, str]] = []

    if files:
        for f in files:
            b = await f.read()
            m = f.content_type or "image/jpeg"
            image_items.append((b, m))
    elif file:
        b = await file.read()
        m = file.content_type or "image/jpeg"
        image_items.append((b, m))
    elif images_base64:
        for b64 in images_base64:
            if b64:
                img_bytes, m_type = decode_base64_image(b64)
                image_items.append((img_bytes, m_type))
    elif image_base64:
        img_bytes, m_type = decode_base64_image(image_base64)
        image_items.append((img_bytes, m_type))

    cle, modele, workspace = resolve_ai_settings(db)
    res = await process_manifest_recognition(
        image_items=image_items,
        api_key=cle,
        model=modele,
        workspace_id=workspace,
    )
    if res.status == "SUCCESS" and res.total_tokens and res.total_tokens > 0:
        log_ai_consumption(
            db=db,
            model_name=res.model or "claude",
            prompt_tokens=res.prompt_tokens or 0,
            completion_tokens=res.completion_tokens or 0,
            total_tokens=res.total_tokens or 0,
            estimated_cost_usd=res.estimated_cost_usd or 0.0,
            status="SUCCESS",
            details=f"{res.count} colis extraits (Form)",
        )
    return res


@router.post("/recognize-ai-json", response_model=AIRecognitionResponse, dependencies=_RECOGNITION_ROLES)
async def recognize_manifest_json(
    req: AIRecognitionRequest = Body(...),
    db: Session = Depends(get_db),
):
    image_items: List[tuple[bytes, str]] = []

    if req.images_base64:
        for b64 in req.images_base64:
            if b64:
                try:
                    img_bytes, m_type = decode_base64_image(b64)
                    image_items.append((img_bytes, m_type))
                except Exception:
                    pass

    if not image_items and req.image_base64:
        try:
            img_bytes, m_type = decode_base64_image(req.image_base64)
            image_items.append((img_bytes, m_type))
        except Exception:
            pass

    cle, modele, workspace = resolve_ai_settings(db)
    res = await process_manifest_recognition(
        image_items=image_items,
        api_key=cle,
        model=modele,
        workspace_id=workspace,
        is_sample=bool(req.is_sample),
    )
    if res.status == "SUCCESS" and res.total_tokens and res.total_tokens > 0:
        log_ai_consumption(
            db=db,
            model_name=res.model or "claude",
            prompt_tokens=res.prompt_tokens or 0,
            completion_tokens=res.completion_tokens or 0,
            total_tokens=res.total_tokens or 0,
            estimated_cost_usd=res.estimated_cost_usd or 0.0,
            status="SUCCESS",
            details=f"{res.count} colis extraits (JSON)",
        )
    return res


class TexteIARequest(BaseModel):
    texte: str


@router.post("/parse-text", response_model=AIRecognitionResponse, dependencies=_RECOGNITION_ROLES)
async def parse_manifest_text(
    req: TexteIARequest = Body(...),
    db: Session = Depends(get_db),
):
    """Extrait les colis d'un texte copié-collé (liste, message, tableau) avec Claude."""
    texte = (req.texte or "").strip()
    if not texte:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Le texte à analyser est vide.")
    if len(texte) > 60000:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Texte trop long (60 000 caractères maximum). Découpez-le en plusieurs envois.",
        )

    cle, modele, workspace = resolve_ai_settings(db)
    res = await process_manifest_recognition(
        api_key=cle,
        model=modele,
        workspace_id=workspace,
        texte=texte,
    )
    if res.status == "SUCCESS" and res.total_tokens and res.total_tokens > 0:
        log_ai_consumption(
            db=db,
            model_name=res.model or "claude",
            prompt_tokens=res.prompt_tokens or 0,
            completion_tokens=res.completion_tokens or 0,
            total_tokens=res.total_tokens or 0,
            estimated_cost_usd=res.estimated_cost_usd or 0.0,
            status="SUCCESS",
            details=f"{res.count} colis extraits (texte collé)",
        )
    return res
