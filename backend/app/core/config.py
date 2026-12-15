"""Application configuration settings."""

import os
from pathlib import Path
from pydantic import BaseModel

# Mode développement (TMS_MODE=dev, posé par TMS.bat) : backend/.env.dev, jamais la base de production.
# Sinon : backend/.env (production). Une variable d'environnement déjà définie reste prioritaire
# (les tests y posent leur base SQLite) ; TMS.bat signale tout DATABASE_URL Windows en conflit.
_MODE_DEV = os.getenv("TMS_MODE", "").strip().lower() == "dev"
_BACKEND_DIR = Path(__file__).resolve().parent.parent.parent
_candidats = [
    _BACKEND_DIR / ".env",
    Path.cwd() / "backend" / ".env",
    Path.cwd() / ".env",
]
if _MODE_DEV:
    _candidats = [_BACKEND_DIR / ".env.dev"]

for env_candidate in _candidats:
    if env_candidate.exists():
        try:
            with open(env_candidate, "r", encoding="utf-8") as f:
                for line in f:
                    line = line.strip()
                    if line and not line.startswith("#") and "=" in line:
                        k, v = line.split("=", 1)
                        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))
        except Exception:
            pass
        break


class Settings(BaseModel):
    PROJECT_NAME: str = os.getenv("PROJECT_NAME", "TMS EXPRESS")
    VERSION: str = os.getenv("APP_VERSION", "5.0.0")
    API_V1_STR: str = "/api/v1"

    # Entreprise / Identité légale par défaut (surchargeable via DB ou .env)
    COMPANY_NAME: str = os.getenv("COMPANY_NAME", "VIT MAD")
    COMPANY_NIF: str = os.getenv("COMPANY_NIF", "6005585688")
    COMPANY_STAT: str = os.getenv("COMPANY_STAT", "47110112021004864")
    COMPANY_RCS: str = os.getenv("COMPANY_RCS", "RCS Antananarivo 2026")
    COMPANY_CIF: str = os.getenv("COMPANY_CIF", "0141713 / DGI - N")
    COMPANY_ADDRESS: str = os.getenv("COMPANY_ADDRESS", "Lot II T 70 B Ampandrana Atsinanana, Antananarivo 101")
    COMPANY_PHONE: str = os.getenv("COMPANY_PHONE", "+261 34 00 000 00")
    COMPANY_EMAIL: str = os.getenv("COMPANY_EMAIL", "contact@ariabox.mg")
    COMPANY_WEBSITE: str = os.getenv("COMPANY_WEBSITE", "www.ariabox.mg")
    
    # Database
    # Aucun repli codé en dur : l'URL et la clé doivent venir de backend/.env ou de l'environnement
    DATABASE_URL: str = os.getenv("DATABASE_URL", "")
    
    # Timezone & Locale
    TIMEZONE: str = os.getenv("TIMEZONE", "Indian/Antananarivo")  # GMT+3
    CURRENCY: str = os.getenv("CURRENCY", "MGA")
    
    # Security
    SECRET_KEY: str = os.getenv("SECRET_KEY", "")
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24  # 24 hours

    # Origines autorisées (séparées par des virgules). Ajouter ici l'adresse LAN du frontend, ex. http://192.168.x.x:3000
    CORS_ORIGINS: str = os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")

    @property
    def cors_origin_list(self) -> list:
        origins = [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]
        if "*" in origins:
            raise RuntimeError("CORS_ORIGINS ne doit pas contenir '*' : listez les origines explicitement.")
        return origins

    # Extraction IA des bordereaux et colis (Claude, API Anthropic)
    ANTHROPIC_API_KEY: str = os.getenv("ANTHROPIC_API_KEY", "")
    CLAUDE_MODEL: str = os.getenv("CLAUDE_MODEL", "claude-opus-5-5")


_MIN_SECRET_LENGTH = 32


def _check_required_secrets(s: Settings) -> None:
    """Refuse de démarrer sans secrets valides (plus de valeur de repli dans le code)."""
    problems = []
    if not s.DATABASE_URL.strip():
        problems.append("DATABASE_URL")
    if _MODE_DEV and "prod" in s.DATABASE_URL.rsplit("/", 1)[-1].split("?")[0].lower():
        raise RuntimeError(
            "Mode développement refusé : la base configurée est une base de PRODUCTION. "
            "Corrigez DATABASE_URL dans backend/.env.dev (base tms_express_dev)."
        )
    if len(s.SECRET_KEY) < _MIN_SECRET_LENGTH:
        problems.append(f"SECRET_KEY (au moins {_MIN_SECRET_LENGTH} caractères)")
    if problems:
        raise RuntimeError(
            "Configuration manquante ou invalide : " + ", ".join(problems)
            + ". Renseignez-les dans backend/.env ou dans les variables d'environnement."
        )


settings = Settings()
_check_required_secrets(settings)
