"""Security and Authentication utilities (JWT tokens & RBAC)."""

import base64
import hashlib
import hmac
import json
import os
import time
from typing import List, Optional
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session
from backend.app.core.config import settings
from backend.app.infrastructure.database.connection import get_db
from backend.app.infrastructure.persistence.models import UserORM

security_bearer = HTTPBearer(auto_error=False)


_PBKDF2_ALGO = "pbkdf2_sha256"
_PBKDF2_ITERATIONS = 600_000  # recommandation OWASP pour PBKDF2-HMAC-SHA256
_SALT_BYTES = 16


def hash_password(password: str) -> str:
    """Hache le mot de passe avec PBKDF2-HMAC-SHA256 et un sel aléatoire.

    Format : pbkdf2_sha256$<itérations>$<sel hex>$<hash hex>
    """
    salt = os.urandom(_SALT_BYTES).hex()
    digest = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), bytes.fromhex(salt), _PBKDF2_ITERATIONS
    ).hex()
    return f"{_PBKDF2_ALGO}${_PBKDF2_ITERATIONS}${salt}${digest}"


def _is_legacy_sha256(hashed_password: str) -> bool:
    """Ancien format : SHA-256 simple sans sel (64 caractères hexadécimaux)."""
    return len(hashed_password) == 64 and all(c in "0123456789abcdef" for c in hashed_password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    if not hashed_password:
        return False
    if _is_legacy_sha256(hashed_password):
        legacy = hashlib.sha256(plain_password.encode("utf-8")).hexdigest()
        return hmac.compare_digest(legacy, hashed_password)
    try:
        algo, iterations, salt, expected = hashed_password.split("$")
        if algo != _PBKDF2_ALGO:
            return False
        digest = hashlib.pbkdf2_hmac(
            "sha256", plain_password.encode("utf-8"), bytes.fromhex(salt), int(iterations)
        ).hex()
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(digest, expected)


def needs_rehash(hashed_password: str) -> bool:
    """Vrai si le hachage stocké doit être recalculé (ancien format ou itérations inférieures)."""
    if _is_legacy_sha256(hashed_password):
        return True
    try:
        algo, iterations, _salt, _digest = hashed_password.split("$")
        return algo != _PBKDF2_ALGO or int(iterations) < _PBKDF2_ITERATIONS
    except (ValueError, TypeError):
        return True


def create_access_token(data: dict, expires_in_seconds: Optional[int] = None) -> str:
    """Generates signed JWT-compatible token using HMAC-SHA256."""
    if expires_in_seconds is None:
        expires_in_seconds = settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60

    payload = data.copy()
    payload["exp"] = int(time.time()) + expires_in_seconds

    header_bytes = base64.urlsafe_b64encode(json.dumps({"alg": "HS256", "typ": "JWT"}).encode()).rstrip(b"=")
    payload_bytes = base64.urlsafe_b64encode(json.dumps(payload).encode()).rstrip(b"=")
    to_sign = header_bytes + b"." + payload_bytes

    sig = hmac.new(settings.SECRET_KEY.encode(), to_sign, hashlib.sha256).digest()
    sig_bytes = base64.urlsafe_b64encode(sig).rstrip(b"=")

    return (to_sign + b"." + sig_bytes).decode()


def decode_access_token(token: str) -> dict:
    """Decodes and verifies signed token."""
    parts = token.split(".")
    if len(parts) != 3:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token invalide ou corrompu.",
        )

    header_b64, payload_b64, sig_b64 = parts[0], parts[1], parts[2]
    to_verify = f"{header_b64}.{payload_b64}".encode()

    expected_sig = base64.urlsafe_b64encode(
        hmac.new(settings.SECRET_KEY.encode(), to_verify, hashlib.sha256).digest()
    ).rstrip(b"=").decode()

    if not hmac.compare_digest(sig_b64, expected_sig):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Signature du token non valide.",
        )

    # Decode payload
    rem = len(payload_b64) % 4
    if rem:
        payload_b64 += "=" * (4 - rem)
    payload_json = base64.urlsafe_b64decode(payload_b64.encode()).decode()
    payload = json.loads(payload_json)

    if payload.get("exp", 0) < time.time():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token expiré.",
        )

    return payload


def _unauthorized(detail: str = "Authentification requise.") -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detail,
        headers={"WWW-Authenticate": "Bearer"},
    )


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security_bearer),
    db: Session = Depends(get_db),
) -> UserORM:
    """Identifie l'appelant UNIQUEMENT via un JWT valide (signature, expiration, utilisateur actif).

    Aucun repli sur les en-têtes X-User-* ni sur un utilisateur par défaut : sans token valide, 401.
    Le rôle est lu en base (jamais dans le token ni dans un en-tête).
    """
    if not credentials:
        raise _unauthorized()

    # decode_access_token lève déjà une 401 si le token est mal formé, falsifié ou expiré
    payload = decode_access_token(credentials.credentials)

    try:
        uid = int(payload.get("sub"))
    except (TypeError, ValueError):
        raise _unauthorized("Token invalide.")

    user = db.query(UserORM).filter(UserORM.id == uid, UserORM.actif == 1).first()
    if not user:
        raise _unauthorized("Utilisateur introuvable ou désactivé.")
    return user


def require_roles(allowed_roles: List[str]):
    """Role-Based Access Control (RBAC) Dependency matching CDC section 3.4."""
    def role_checker(current_user: UserORM = Depends(get_current_user)) -> UserORM:
        if current_user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Accès refusé pour le profil '{current_user.role}'. Rôles requis : {', '.join(allowed_roles)}.",
            )
        return current_user
    return role_checker
