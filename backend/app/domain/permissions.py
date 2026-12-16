"""Catalogue des permissions de TMS EXPRESS et droits par défaut de chaque rôle.

Une permission = une action de l'application. Le serveur la vérifie (require_permission) et le
frontend affiche le bouton ou la page correspondante seulement si l'utilisateur la possède.

Droits par défaut : reprise EXACTE des règles en place avant le gestionnaire de rôles
(listes de rôles des routes). Ils ne sont appliqués qu'une fois par permission : un droit retiré
par un administrateur n'est jamais remis ; une permission ajoutée dans une version future reçoit
ses droits par défaut au démarrage suivant.

Le rôle SUPER_ADMIN possède toujours toutes les permissions (non modifiable) : personne ne peut
bloquer l'administration de l'application.
"""

from dataclasses import dataclass
from typing import Dict, FrozenSet, List, Optional

SUPER_ADMIN = "SUPER_ADMIN"

# Rôle « fantôme » : tout-puissant comme le Super Admin, mais ses actions ne sont JAMAIS
# historisées ni journalisées, et le compte reste caché des listes et de la matrice des rôles.
# Il n'est ni dans ROLES_SYSTEME ni dans le catalogue : il n'apparaît nulle part dans l'interface.
SYSADMIN = "SYSADMIN"

R, S, A, D, L = "RECEPTIONNISTE", "SUPERVISEUR", "SUPER_ADMIN", "DIRECTEUR", "LIVREUR"


def est_role_fantome(role: Optional[str]) -> bool:
    """Vrai si ce rôle agit sans laisser de trace (compte sysadmin caché)."""
    return role == SYSADMIN

# Rôles livrés avec l'application (non supprimables)
ROLES_SYSTEME: Dict[str, str] = {
    SUPER_ADMIN: "Super Administrateur",
    "SUPERVISEUR": "Superviseur",
    "RECEPTIONNISTE": "Réceptionniste",
    "DIRECTEUR": "Directeur",
    "LIVREUR": "Livreur",
}


@dataclass(frozen=True)
class Permission:
    code: str
    module: str
    libelle: str
    defaut: FrozenSet[str]


def _p(code: str, module: str, libelle: str, *roles: str) -> Permission:
    return Permission(code, module, libelle, frozenset(roles) | {A})


_PAGES = (R, S, A, D)

CATALOGUE: List[Permission] = [
    # --- Pages du menu ---
    _p("page.tableau_de_bord", "Pages", "Ouvrir le tableau de bord", *_PAGES),
    _p("page.reception", "Pages", "Ouvrir Réception quai", *_PAGES),
    _p("page.import", "Pages", "Ouvrir Importation fichiers", *_PAGES),
    _p("page.dispatch", "Pages", "Ouvrir Dispatching urbain", *_PAGES),
    _p("page.province", "Pages", "Ouvrir Expéditions province", *_PAGES),
    _p("page.livreurs", "Pages", "Ouvrir Flotte & livreurs", *_PAGES),
    _p("page.pointage", "Pages", "Ouvrir Pointage terrain", *_PAGES),
    _p("page.caisse", "Pages", "Ouvrir Caisse & rapprochements", *_PAGES),
    _p("page.expediteurs", "Pages", "Ouvrir Gestion expéditeurs", *_PAGES),
    _p("page.referentiel", "Pages", "Ouvrir Référentiel logistique", *_PAGES),
    _p("page.performance", "Pages", "Ouvrir Performance flotte", *_PAGES),
    _p("page.litiges", "Pages", "Ouvrir Litiges & recouvrement", *_PAGES),
    _p("page.ia", "Pages", "Ouvrir Clé API & consommation IA"),
    # --- Colis ---
    _p("colis.voir", "Colis", "Voir les colis et leur historique", R, S),
    _p("colis.creer", "Colis", "Créer des colis (réception, import)", R, S),
    _p("colis.statut", "Colis", "Pointer : livré, encaissé, reporté, refusé…", L, R, S),
    _p("colis.annuler", "Colis", "Annuler un colis (remis au quai)", L, R, S),
    _p("colis.note_pointage", "Colis", "Mémo de pointage / mise en attente", L, R, S),
    _p("colis.modifier_axe", "Colis", "Modifier l'axe ou le lieu de livraison", R, S),
    _p("colis.modifier_contact", "Colis", "Corriger le téléphone du destinataire", R, S),
    _p("colis.reassigner", "Colis", "Réassigner à un autre livreur", R, S),
    _p("colis.reassigner_en_cours", "Colis", "Réassigner un colis déjà en livraison (urgence)"),
    _p("colis.retour_depot", "Colis", "Remettre un colis au dépôt", R, S),
    _p("colis.deja_regle", "Colis", "Marquer « déjà réglé » (COD à 0)", R, S),
    _p("colis.retour_expediteur", "Colis", "Clore un colis annulé/refusé vers l'expéditeur", S),
    _p("colis.supprimer", "Colis", "Supprimer un colis encore au dépôt", R, S),
    _p("colis.supprimer_hors_depot", "Colis", "Supprimer un colis à tout statut", S),
    _p("colis.edition_admin", "Colis", "Édition administrateur d'un colis"),
    # --- Tournées ---
    _p("tournees.voir", "Tournées", "Voir les tournées", R, S),
    _p("tournees.creer", "Tournées", "Créer une tournée / assigner des colis", R, S),
    _p("tournees.demarrer", "Tournées", "Démarrer une tournée", L, R, S),
    _p("tournees.retirer_colis", "Tournées", "Retirer un colis d'une tournée", R, S),
    _p("tournees.cloturer", "Tournées", "Clôturer une tournée (décharge)", S),
    # --- Caisse ---
    _p("caisse.cloture_groupee", "Caisse", "Clôture de caisse groupée"),
    _p("tableau_de_bord.finances", "Caisse", "Voir les montants encaissés au tableau de bord", S),
    # --- Livreurs ---
    _p("livreurs.voir", "Livreurs", "Voir les livreurs", R, S),
    _p("livreurs.gerer", "Livreurs", "Créer, modifier, activer un livreur", D, S),
    _p("livreurs.gerer_avance", "Livreurs", "Modifier les champs protégés d'un livreur", D),
    _p("livreurs.supprimer", "Livreurs", "Supprimer un livreur", D),
    _p("livreurs.capacite_axe", "Livreurs", "Changer capacité et axe d'un livreur", S),
    _p("livreurs.performance", "Livreurs", "Voir les performances (scorecards)", S),
    # --- Litiges ---
    _p("litiges.voir", "Litiges", "Voir les litiges et dettes", R, S),
    _p("litiges.gerer", "Litiges", "Créer un litige, rembourser, force majeure"),
    # --- Expéditeurs ---
    _p("expediteurs.voir", "Expéditeurs", "Voir les expéditeurs", R, S),
    _p("expediteurs.gerer", "Expéditeurs", "Créer ou modifier un expéditeur", R, S),
    _p("reversements.gerer", "Expéditeurs", "Reversements aux expéditeurs"),
    # --- Référentiel ---
    _p("referentiel.voir", "Référentiel", "Voir axes, zones, partenaires, paramètres", R, S),
    _p("zones.modifier", "Référentiel", "Créer ou modifier une zone, l'ajouter à un axe", R, S),
    _p("zones.supprimer", "Référentiel", "Supprimer une zone ou la retirer d'un axe", S),
    _p("axes.gerer", "Référentiel", "Créer, modifier, supprimer un axe", S),
    _p("partenaires.gerer", "Référentiel", "Créer, modifier, supprimer un partenaire", S),
    _p("parametres.modifier", "Référentiel", "Modifier les paramètres de l'entreprise", S),
    _p("motifs.ajouter", "Référentiel", "Voir et ajouter des motifs (report, refus…)", L, R, S),
    _p("motifs.supprimer", "Référentiel", "Supprimer un motif", S),
    # --- Utilisateurs ---
    _p("utilisateurs.voir", "Utilisateurs", "Voir le personnel de réception", R, S),
    _p("utilisateurs.voir_tous", "Utilisateurs", "Voir tous les comptes", S),
    _p("utilisateurs.gerer", "Utilisateurs", "Créer, modifier, activer un compte", S),
    _p("utilisateurs.supprimer", "Utilisateurs", "Supprimer un compte"),
    _p("roles.gerer", "Utilisateurs", "Gérer les rôles et permissions"),
    # --- IA ---
    _p("ia.reconnaissance", "IA", "Lecture automatique des bordereaux (IA)", R, S),
    _p("ia.configurer", "IA", "Clé API et consommation IA"),
]

PAR_CODE: Dict[str, Permission] = {p.code: p for p in CATALOGUE}
TOUTES: FrozenSet[str] = frozenset(PAR_CODE)

assert len(PAR_CODE) == len(CATALOGUE), "code de permission en double"
