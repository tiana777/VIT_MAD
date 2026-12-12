"""Database connection and session factory using SQLAlchemy 2.0."""

import re
import urllib.parse
from typing import Generator
from sqlalchemy import create_engine, text
from sqlalchemy.orm import declarative_base, sessionmaker, Session
from backend.app.core.config import settings


def get_safe_engine(raw_url: str):
    clean_url = (raw_url or "").strip().strip('"').strip("'")
    if not clean_url:
        raise RuntimeError("DATABASE_URL non défini : renseignez-le dans backend/.env.")
    if "://" not in clean_url:
        clean_url = f"postgresql+psycopg://postgres:{clean_url}@localhost:5432/tms_express_db"

    try:
        return create_engine(clean_url, pool_pre_ping=True, echo=False)
    except Exception:
        # Si le mot de passe contient des caractères spéciaux (ex: @, #, $, %) non encodés :
        m = re.match(r"^([^:]+://)([^:]+):(.*)@([^@:/]+)(?::(\d+))?/(.+)$", clean_url)
        if m:
            driver, user, password, host, port, dbname = m.groups()
            encoded_password = urllib.parse.quote_plus(password)
            safe_url = f"{driver}{user}:{encoded_password}@{host}:{port or '5432'}/{dbname}"
            return create_engine(safe_url, pool_pre_ping=True, echo=False)
        # Si le format est purement postgresql:// sans psycopg driver :
        if clean_url.startswith("postgresql://"):
            safe_url = clean_url.replace("postgresql://", "postgresql+psycopg://", 1)
            return create_engine(safe_url, pool_pre_ping=True, echo=False)
        raise


def ensure_database_exists(raw_url: str) -> bool:
    """Vérifie si la base de données cible existe dans PostgreSQL, et la crée automatiquement si besoin."""
    clean_url = (raw_url or "").strip().strip('"').strip("'")
    if not clean_url or not clean_url.startswith("postgres"):
        return False

    m = re.match(r"^(.*?)/([^/?]+)(\?.*)?$", clean_url)
    if not m:
        return False
    prefix, dbname, suffix = m.group(1), m.group(2), m.group(3) or ""
    if dbname in ("postgres", "template0", "template1"):
        return True

    maint_url = f"{prefix}/postgres{suffix}"
    try:
        maint_engine = get_safe_engine(maint_url)
        with maint_engine.connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
            exists = conn.execute(
                text(f"SELECT 1 FROM pg_database WHERE datname = '{dbname}'")
            ).scalar()
            if not exists:
                print(f"   [PostgreSQL] Base '{dbname}' absente. Création automatique...")
                conn.execute(text(f'CREATE DATABASE "{dbname}" ENCODING \'UTF8\';'))
                print(f"   ✓ Base de données '{dbname}' créée avec succès.")
        maint_engine.dispose()
        return True
    except Exception:
        return False


def recreate_database(raw_url: str) -> bool:
    """Recrée proprement la base de données PostgreSQL ou son schéma public (DROP CASCADE) pour garantir une base saine et neuve."""
    clean_url = (raw_url or "").strip().strip('"').strip("'")
    if not clean_url or not clean_url.startswith("postgres"):
        return False

    m = re.match(r"^(.*?)/([^/?]+)(\?.*)?$", clean_url)
    if not m:
        return False
    prefix, dbname, suffix = m.group(1), m.group(2), m.group(3) or ""
    if dbname in ("postgres", "template0", "template1"):
        return False

    # 1. Tentative via connexion de maintenance sur 'postgres' : DROP DATABASE puis CREATE DATABASE
    maint_url = f"{prefix}/postgres{suffix}"
    try:
        maint_engine = get_safe_engine(maint_url)
        with maint_engine.connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
            try:
                conn.execute(text(
                    f"SELECT pg_terminate_backend(pid) FROM pg_stat_activity "
                    f"WHERE datname = '{dbname}' AND pid <> pg_backend_pid();"
                ))
            except Exception:
                pass
            conn.execute(text(f'DROP DATABASE IF EXISTS "{dbname}";'))
            conn.execute(text(f'CREATE DATABASE "{dbname}" ENCODING \'UTF8\';'))
            print(f"   ✓ Base de données '{dbname}' recréée à neuf dans PostgreSQL.")
        maint_engine.dispose()
        return True
    except Exception:
        pass

    # 2. Fallback robuste : si DROP DATABASE échoue, réinitialisation directe du schéma public (DROP SCHEMA CASCADE)
    try:
        target_engine = get_safe_engine(clean_url)
        with target_engine.begin() as conn:
            conn.execute(text("DROP SCHEMA IF EXISTS public CASCADE;"))
            conn.execute(text("CREATE SCHEMA public;"))
            conn.execute(text("GRANT ALL ON SCHEMA public TO postgres;"))
            conn.execute(text("GRANT ALL ON SCHEMA public TO public;"))
        target_engine.dispose()
        print(f"   ✓ Schéma public de la base '{dbname}' réinitialisé à neuf (DROP SCHEMA CASCADE).")
        return True
    except Exception as e2:
        print(f"   ⚠️ Impossible de recréer la base ou le schéma : {e2}")
        return False


# Assurer que la base existe physiquement si PostgreSQL est accessible
try:
    ensure_database_exists(settings.DATABASE_URL)
except Exception:
    pass

# Engine configured for PostgreSQL with connection pooling
engine = get_safe_engine(settings.DATABASE_URL)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()


def get_db() -> Generator[Session, None, None]:
    """Dependency provider yielding an active database session."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
