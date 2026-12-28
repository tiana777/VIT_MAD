"""Main FastAPI application integrating REST API and Strawberry GraphQL."""

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from strawberry.fastapi import GraphQLRouter
from backend.app.core.config import settings
from backend.app.infrastructure.security.auth import get_current_user
from backend.app.interfaces.graphql.schema import schema
from backend.app.interfaces.rest.auth_router import router as auth_router
from backend.app.interfaces.rest.courier_router import router as courier_router
from backend.app.interfaces.rest.dispute_router import router as dispute_router
from backend.app.interfaces.rest.master_data_router import router as master_router
from backend.app.interfaces.rest.parcel_router import router as parcel_router
from backend.app.interfaces.rest.payout_router import router as payout_router
from backend.app.interfaces.rest.tour_router import router as tour_router
from backend.app.interfaces.rest.ai_vision_router import router as ai_vision_router
from backend.app.interfaces.rest.roles_router import router as roles_router
from backend.app.interfaces.rest.sysadmin_router import router as sysadmin_router

app = FastAPI(
    title=settings.PROJECT_NAME,
    version=settings.VERSION,
    description="TMS EXPRESS: API REST & GraphQL pour la logistique urbaine et régionale.",
)

# CORS configuration for Next.js frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    # L'authentification passe par l'en-tête Authorization (pas de cookie) : pas besoin d'identifiants CORS
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)



@app.on_event("startup")
def assurer_colonne_frais_chez_vendeur() -> None:
    """Ajoute colis.frais_chez_vendeur si elle manque (l'installateur ne lance pas de migration).

    Schéma seulement : aucune donnée existante n'est modifiée (les colis déjà enregistrés gardent
    la valeur par défaut FALSE ; seuls les nouveaux colis suivent la règle « frais gardés par la boutique »).
    """
    from sqlalchemy import text as sql
    from backend.app.infrastructure.database.connection import engine

    if engine.dialect.name != "postgresql":
        return
    with engine.begin() as conn:
        existe = conn.execute(sql(
            "SELECT 1 FROM information_schema.columns "
            "WHERE table_name = 'colis' AND column_name = 'frais_chez_vendeur'"
        )).first()
        if existe:
            return
        conn.execute(sql(
            "ALTER TABLE colis ADD COLUMN IF NOT EXISTS frais_chez_vendeur BOOLEAN NOT NULL DEFAULT FALSE"
        ))


@app.on_event("startup")
def assurer_colonnes_vente_partielle() -> None:
    """Ajoute les colonnes de suivi de la marchandise non prise (vente partielle) si elles manquent.

    Schéma seulement : les colis existants gardent 0 Ar à retourner, aucune donnée n'est modifiée.
    """
    from sqlalchemy import text as sql
    from backend.app.infrastructure.database.connection import engine

    if engine.dialect.name != "postgresql":
        return
    with engine.begin() as conn:
        conn.execute(sql("ALTER TABLE colis ADD COLUMN IF NOT EXISTS montant_marchandise_initial DOUBLE PRECISION"))
        conn.execute(sql("ALTER TABLE colis ADD COLUMN IF NOT EXISTS montant_a_retourner DOUBLE PRECISION NOT NULL DEFAULT 0"))
        conn.execute(sql("ALTER TABLE colis ADD COLUMN IF NOT EXISTS retour_marchandise_confirme BOOLEAN NOT NULL DEFAULT FALSE"))
        conn.execute(sql("ALTER TABLE colis ADD COLUMN IF NOT EXISTS marchandise_rendue_at VARCHAR(30)"))
        conn.execute(sql("ALTER TABLE colis ADD COLUMN IF NOT EXISTS marchandise_rendue_par VARCHAR(100)"))


@app.on_event("startup")
def assurer_colonnes_chauffeur_province() -> None:
    """Ajoute les colonnes de suivi des coordonnées du chauffeur (colis province) si elles manquent.

    Schéma seulement : les colis existants restent « sans photo, non envoyée », aucune donnée n'est modifiée.
    """
    from sqlalchemy import text as sql
    from backend.app.infrastructure.database.connection import engine

    if engine.dialect.name != "postgresql":
        return
    with engine.begin() as conn:
        conn.execute(sql("ALTER TABLE colis ADD COLUMN IF NOT EXISTS photo_chauffeur TEXT"))
        conn.execute(sql("ALTER TABLE colis ADD COLUMN IF NOT EXISTS photo_chauffeur_prise BOOLEAN NOT NULL DEFAULT FALSE"))
        conn.execute(sql("ALTER TABLE colis ADD COLUMN IF NOT EXISTS chauffeur_envoye_at VARCHAR(30)"))
        conn.execute(sql("ALTER TABLE colis ADD COLUMN IF NOT EXISTS chauffeur_envoye_par VARCHAR(100)"))


STATUTS_COLIS = (
    "EN_DEPOT", "ASSIGNE", "EN_COURS", "SOUS_TRAITE", "LIVRE", "ENCAISSE", "LIVRE_ENCAISSE",
    "REPORTE", "ANNULE_RETOUR", "ANNULE", "RETOUR_BOUTIQUE", "RETOUR_EXPEDITEUR", "CLOTURE_CAISSE",
)


@app.on_event("startup")
def assurer_statut_annule() -> None:
    """Autorise le statut ANNULE dans la contrainte colis_statut_check d'une base existante.

    L'installateur n'altère jamais une contrainte : sans cela, annuler un colis échouait en base.
    La liste est seulement élargie (tous les statuts déjà présents restent valides) : aucune
    donnée n'est modifiée. Sans effet si le statut est déjà autorisé.
    """
    from sqlalchemy import text as sql
    from backend.app.infrastructure.database.connection import engine

    if engine.dialect.name != "postgresql":
        return
    with engine.begin() as conn:
        definition = conn.execute(sql(
            "SELECT pg_get_constraintdef(oid) FROM pg_constraint "
            "WHERE conname = 'colis_statut_check' AND conrelid = 'colis'::regclass"
        )).scalar()
        if definition is None or "'RETOUR_EXPEDITEUR'::" in definition:
            return
        liste = ", ".join(f"'{s}'" for s in STATUTS_COLIS)
        conn.execute(sql("ALTER TABLE colis DROP CONSTRAINT colis_statut_check"))
        conn.execute(sql(f"ALTER TABLE colis ADD CONSTRAINT colis_statut_check CHECK (statut IN ({liste}))"))


@app.on_event("startup")
def assurer_flux_entreprise() -> None:
    """Autorise le flux ENTREPRISE dans la contrainte colis_type_flux_check d'une base existante.

    Sans cela, enregistrer un colis d'un expéditeur Entreprise échouait en base. La liste est
    seulement élargie (RETOUR reste admis pour d'anciennes données) : aucune donnée n'est
    modifiée. Sans effet si le flux est déjà autorisé.
    """
    from sqlalchemy import text as sql
    from backend.app.infrastructure.database.connection import engine

    if engine.dialect.name != "postgresql":
        return
    with engine.begin() as conn:
        definition = conn.execute(sql(
            "SELECT pg_get_constraintdef(oid) FROM pg_constraint "
            "WHERE conname = 'colis_type_flux_check' AND conrelid = 'colis'::regclass"
        )).scalar()
        if definition is None or "'ENTREPRISE'::" in definition:
            return
        conn.execute(sql("ALTER TABLE colis DROP CONSTRAINT colis_type_flux_check"))
        conn.execute(sql(
            "ALTER TABLE colis ADD CONSTRAINT colis_type_flux_check "
            "CHECK (type_flux IN ('COD', 'SIMPLE', 'PROVINCE', 'ENTREPRISE', 'RETOUR'))"
        ))


@app.on_event("startup")
def assurer_roles_permissions() -> None:
    """Gestionnaire de rôles : crée les tables roles / role_permissions / permissions_initialisees
    si elles manquent, retire la contrainte qui figeait la liste des rôles des comptes, puis
    applique les droits par défaut (reprise exacte des anciennes règles). Aucune donnée existante
    n'est modifiée ; sans effet si tout est déjà en place.
    """
    from sqlalchemy import text as sql
    from backend.app.infrastructure.database.connection import Base, SessionLocal, engine
    from backend.app.infrastructure.persistence.models import (
        PermissionInitialiseeORM, RoleORM, RolePermissionORM,
    )
    from backend.app.infrastructure.security.rbac import initialiser_roles

    Base.metadata.create_all(bind=engine, tables=[
        RoleORM.__table__, RolePermissionORM.__table__, PermissionInitialiseeORM.__table__,
    ])
    if engine.dialect.name == "postgresql":
        with engine.begin() as conn:
            conn.execute(sql("ALTER TABLE utilisateurs DROP CONSTRAINT IF EXISTS utilisateurs_role_check"))
    db = SessionLocal()
    try:
        initialiser_roles(db)
    finally:
        db.close()


# Mount REST Routers
app.include_router(auth_router, prefix=settings.API_V1_STR)
app.include_router(parcel_router, prefix=settings.API_V1_STR)
app.include_router(tour_router, prefix=settings.API_V1_STR)
app.include_router(courier_router, prefix=settings.API_V1_STR)
app.include_router(dispute_router, prefix=settings.API_V1_STR)
app.include_router(master_router, prefix=settings.API_V1_STR)
app.include_router(payout_router, prefix=settings.API_V1_STR)
app.include_router(ai_vision_router, prefix=settings.API_V1_STR)
app.include_router(roles_router, prefix=settings.API_V1_STR)
app.include_router(sysadmin_router, prefix=settings.API_V1_STR)

# Mount Strawberry GraphQL
async def get_graphql_context(user=Depends(get_current_user)):
    """Expose l'utilisateur authentifié (JWT) aux résolveurs, qui contrôlent son rôle."""
    return {"user": user}


graphql_app = GraphQLRouter(schema, context_getter=get_graphql_context)
# GraphQL : token JWT obligatoire (même règle que les routes REST)
app.include_router(graphql_app, prefix="/graphql", dependencies=[Depends(get_current_user)])


@app.get("/health", tags=["Monitoring"])
def health_check():
    return {
        "status": "healthy",
        "app": settings.PROJECT_NAME,
        "version": settings.VERSION,
        "timezone": settings.TIMEZONE,
        "currency": settings.CURRENCY,
    }


@app.get("/", tags=["Root"])
def root():
    return {
        "message": f"Bienvenue sur l'API {settings.PROJECT_NAME} v{settings.VERSION}",
        "docs_url": "/docs",
        "graphql_url": "/graphql",
    }
