"""Extraction de colis par Claude (vision sur photos / scans, ou texte collé).

Utilise le SDK officiel `anthropic`. La clé API et le modèle viennent de la configuration
(ANTHROPIC_API_KEY, CLAUDE_MODEL), ou d'une clé enregistrée dans les paramètres système.
"""

import base64
import json
import os
import re
from dataclasses import dataclass
from typing import List, Optional, Tuple

import anthropic

# Tarif Claude Opus 5.5 (API Anthropic) : 4 $ / million de tokens d'entrée, 20 $ / million de sortie
PRIX_ENTREE_PAR_TOKEN_USD = 4.0 / 1_000_000
PRIX_SORTIE_PAR_TOKEN_USD = 20.0 / 1_000_000

SYSTEM_PROMPT = (
    "Tu es un assistant expert en logistique et reconnaissance optique pour TMS EXPRESS à Madagascar. "
    "Analyse avec précision les photos, documents ou texte fournis représentant une liste de colis, "
    "des bordereaux d'expédition ou un manifeste. "
    "Extrais l'ensemble des colis détectés sous la forme d'un tableau JSON d'objets. "
    "Le texte peut être très désordonné : lignes coupées, plusieurs colis sur une même ligne, "
    "ordre quelconque, téléphones écrits avec espaces, tirets ou points, mots parasites ('urgent', 'payé', 'svp'). "
    "Repère chaque destinataire distinct, même sans séparateur, et ne fusionne jamais deux personnes en un seul colis. "
    "Un montant indiqué comme COD ou 'à encaisser' va dans merchandise_amount ; un montant de frais de livraison va dans delivery_fee. "
    "Si le texte contient des phrases qui ne décrivent pas de colis (salutations, consignes), ignore-les. "
    "Chaque objet doit comporter exactement ces clés :\n"
    "- tracking_number: (string ou null, ex: '1001', 'BDR-1002')\n"
    "- recipient_name: (string, nom du destinataire ou de l'entreprise)\n"
    "- recipient_phone: (string, numéro de téléphone malgache au format local ex: '0341234567')\n"
    "- delivery_address: (string, quartier, ville, repère de livraison)\n"
    "- merchandise_amount: (int, montant de la marchandise en Ariary MGA, 0 si port payé)\n"
    "- delivery_fee: (int, frais de livraison, généralement entre 3000 et 10000 Ar)\n"
    "- observation: (string ou null, notes ou créneaux horaires)\n"
    "- zone: (string) 'PROVINCE' si la destination est une ville hors Antananarivo (ex: Toamasina, Mahajanga, "
    "Fianarantsoa, Antsirabe, Toliara, Antsiranana, Ambositra, Moramanga, Manakara, Morondava), "
    "'TANA' si elle est dans Antananarivo ou ses environs (ex: Analakely, Ankorondrano, Andohalo, Ivandry), "
    "null si on ne peut pas savoir.\n\n"
    "N'invente aucun colis : si une information manque, mets null (ou 0 pour les montants). "
    "Un téléphone masqué ou incomplet (ex: 032XXXXX89, 03X...) n'est pas un numéro valide : "
    "mets recipient_phone à null et recopie la valeur brute dans observation. "
    "Réponds EXCLUSIVEMENT avec le tableau JSON valide, sans texte d'introduction ni explications."
)


@dataclass
class ResultatExtraction:
    parcels: List[dict]
    model: str
    input_tokens: int
    output_tokens: int
    cost_usd: float


class ErreurExtraction(Exception):
    """Erreur métier renvoyée à l'interface avec un code HTTP et un message en français."""

    def __init__(self, code_http: int, detail: str):
        super().__init__(detail)
        self.code_http = code_http
        self.detail = detail


def _lire_colis(texte_reponse: str) -> List[dict]:
    """Extrait le tableau de colis du texte renvoyé par le modèle."""
    nettoye = texte_reponse.strip()
    nettoye = re.sub(r"^```(?:json)?\s*", "", nettoye)
    nettoye = re.sub(r"\s*```$", "", nettoye)
    parsed = json.loads(nettoye)
    if isinstance(parsed, dict):
        parsed = parsed.get("parcels", [parsed])
    if not isinstance(parsed, list):
        raise ValueError("Le modèle n'a pas renvoyé de liste de colis.")
    return [item for item in parsed if isinstance(item, dict)]


async def extraire_colis(
    api_key: str,
    model: str,
    workspace_id: str = "",
    images: Optional[List[Tuple[bytes, str]]] = None,
    texte: Optional[str] = None,
) -> ResultatExtraction:
    """Envoie les images et/ou le texte à Claude et renvoie les colis extraits."""
    contenu: List[dict] = []
    for img_bytes, media_type in images or []:
        contenu.append({
            "type": "image",
            "source": {
                "type": "base64",
                "media_type": media_type,
                "data": base64.b64encode(img_bytes).decode("utf-8"),
            },
        })

    consigne = "Extrais tous les colis de ce document au format JSON demandé."
    if texte:
        consigne = f"{consigne}\n\nTexte à analyser :\n{texte}"
    contenu.append({"type": "text", "text": consigne})

    entetes = {}
    workspace = (workspace_id or os.getenv("ANTHROPIC_WORKSPACE_ID", "")).strip()
    if workspace:
        # Clé non rattachée à un espace de travail : Anthropic exige cet en-tête
        entetes["anthropic-workspace-id"] = workspace
    client = anthropic.AsyncAnthropic(api_key=api_key, timeout=120.0, max_retries=2, default_headers=entetes)
    try:
        response = await client.messages.create(
            model=model,
            max_tokens=16000,
            system=SYSTEM_PROMPT,
            messages=[{"role": "user", "content": contenu}],
        )
    except anthropic.AuthenticationError:
        raise ErreurExtraction(
            400,
            "Clé API Claude non valide (erreur 401). Vérifiez la clé enregistrée dans les paramètres IA "
            "(https://console.anthropic.com/settings/keys).",
        )
    except anthropic.PermissionDeniedError:
        raise ErreurExtraction(403, "Accès refusé par l'API Claude (erreur 403). Vérifiez les droits de la clé.")
    except anthropic.RateLimitError:
        raise ErreurExtraction(429, "Quota d'appels Claude dépassé temporairement (erreur 429). Veuillez patienter.")
    except anthropic.BadRequestError as exc:
        raise ErreurExtraction(400, f"Requête refusée par l'API Claude : {exc.message}")
    except anthropic.APIConnectionError as exc:
        raise ErreurExtraction(503, f"Impossible de joindre l'API Claude : {exc}")
    except anthropic.APIStatusError as exc:
        raise ErreurExtraction(502, f"Erreur de l'API Claude ({exc.status_code}) : {exc.message}")

    if response.stop_reason == "refusal":
        raise ErreurExtraction(422, "Claude a refusé de traiter ce document. Vérifiez son contenu.")
    if response.stop_reason == "max_tokens":
        raise ErreurExtraction(
            422,
            "La réponse de Claude est trop longue et a été tronquée. Découpez le document en plusieurs envois.",
        )

    texte_reponse = "".join(bloc.text for bloc in response.content if bloc.type == "text")
    try:
        colis = _lire_colis(texte_reponse)
    except (ValueError, json.JSONDecodeError) as exc:
        raise ErreurExtraction(500, f"Réponse de Claude illisible (JSON attendu) : {exc}")

    entree = response.usage.input_tokens or 0
    sortie = response.usage.output_tokens or 0
    cout = entree * PRIX_ENTREE_PAR_TOKEN_USD + sortie * PRIX_SORTIE_PAR_TOKEN_USD
    return ResultatExtraction(
        parcels=colis,
        model=response.model,
        input_tokens=entree,
        output_tokens=sortie,
        cost_usd=round(cout, 6),
    )
