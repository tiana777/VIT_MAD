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

    Ne supprime ni ne modifie aucune donnée existante, sauf à la toute première création :
    les colis déjà marqués « Tout payé au cybermarchand » ou « frais payés au vendeur » sont repris.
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
        conn.execute(sql(
            "UPDATE colis SET frais_chez_vendeur = TRUE WHERE frais_prepayes_vendeur = TRUE AND ("
            "observation ILIKE '%Paiement intégral au cybermarchand%' "
            "OR observation ILIKE '%payés d''avance au vendeur%')"
        ))


# Mount REST Routers
app.include_router(auth_router, prefix=settings.API_V1_STR)
app.include_router(parcel_router, prefix=settings.API_V1_STR)
app.include_router(tour_router, prefix=settings.API_V1_STR)
app.include_router(courier_router, prefix=settings.API_V1_STR)
app.include_router(dispute_router, prefix=settings.API_V1_STR)
app.include_router(master_router, prefix=settings.API_V1_STR)
app.include_router(payout_router, prefix=settings.API_V1_STR)
app.include_router(ai_vision_router, prefix=settings.API_V1_STR)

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
