"""Domain Service: AxisAutoDetector — axe logistique et tarif de livraison.

Aucune liste de mots-clés n'est codée ici : les gares, quartiers et tarifs sont lus
depuis la base (table `mots_cles_detection` et table `zones`) via `charger_registre`.
Seule la règle métier Alasora (4 000 / 5 000 Ar) reste dans le code.
"""

from dataclasses import dataclass
from typing import Optional, List, Dict, Any
import re
import unicodedata
from backend.app.domain.value_objects.axis import LogisticAxis


def normalize_text(text: str) -> str:
    """Normalize text for insensitive keyword search: lowercasing, strip accents and punctuation."""
    if not text:
        return ""
    text = unicodedata.normalize("NFKD", text).encode("ASCII", "ignore").decode("utf-8")
    return re.sub(r"[^a-z0-9]", "", text.lower().strip())


# -----------------------------------------------------------------------------
# Registre chargé depuis la base
# -----------------------------------------------------------------------------
_REGISTRE: Dict[str, list] = {
    "GARE": [],          # [(LogisticAxis, mot)]
    "URBAIN": [],        # [(LogisticAxis, mot)]
    "GARE_NOM": [],      # [(LogisticAxis, nom normalisé)] depuis zones de type = gare
    "TARIF_5000": [],    # [mot]
    "TARIF_4000": [],    # [mot]
    "TARIF_3000": [],    # [mot]
    "PROVINCE": [],      # [mot] villes et destinations provinciales
}

_PREFIXE_GARE = re.compile(r"^gare\s+(routi[eè]re\s+|fret\s+)?", re.IGNORECASE)


def _nom_court_gare(nom: str) -> str:
    """« Gare Routière Andohatapenaka (Maki) » -> « Andohatapenaka (Maki) »."""
    return _PREFIXE_GARE.sub("", nom).strip()


def charger_registre(db) -> None:
    """Recharge les mots-clés de détection depuis la base (table mots_cles_detection et zones)."""
    from backend.app.infrastructure.persistence.models import MotCleDetectionORM, ZoneORM, AxisORM

    axes_par_id = {a.id: a.code for a in db.query(AxisORM).all()}
    code_vers_axe = {ax.value: ax for ax in LogisticAxis}

    for cat in _REGISTRE:
        _REGISTRE[cat] = []

    for row in db.query(MotCleDetectionORM).order_by(MotCleDetectionORM.id).all():
        if row.categorie in ("GARE", "URBAIN"):
            axis = code_vers_axe.get(axes_par_id.get(row.axe_id))
            if axis is not None:
                _REGISTRE[row.categorie].append((axis, row.mot))
        elif row.categorie in _REGISTRE:
            _REGISTRE[row.categorie].append(row.mot)

    for zone in db.query(ZoneORM).filter(ZoneORM.type == "gare").order_by(ZoneORM.id).all():
        axis = code_vers_axe.get(axes_par_id.get(zone.axe_id))
        if axis is None:
            continue
        # Nom court, alias entre parenthèses (« Maki ») et nom complet
        base = _nom_court_gare(zone.nom)
        noms = {normalize_text(re.sub(r"\(.*?\)", " ", base)), normalize_text(zone.nom)}
        noms.update(normalize_text(alias) for alias in re.findall(r"\(([^)]+)\)", base))
        for nom in noms:
            if nom:
                _REGISTRE["GARE_NOM"].append((axis, nom))


def _zone_du_referentiel(norm_addr: str, db):
    """Zone active (axe actif) citée dans l'adresse, même règle que trouverZonePersonnalisee côté
    écran : la plus tôt dans l'adresse, puis la plus longue. Une seule règle pour l'axe et le tarif."""
    try:
        from backend.app.infrastructure.persistence.models import ZoneORM, AxisORM

        meilleure, cle = None, None
        for z in db.query(ZoneORM).join(AxisORM).filter(AxisORM.actif == 1).all():
            norm_z = normalize_text(z.nom)
            pos = norm_addr.find(norm_z) if len(norm_z) >= 3 else -1
            if pos < 0:
                continue
            candidat = (pos, -len(norm_z))
            if cle is None or candidat < cle:
                meilleure, cle = z, candidat
        return meilleure
    except Exception:
        return None


@dataclass(frozen=True)
class AxisDetectionResult:
    axis: LogisticAxis
    matched_keyword: Optional[str]
    is_fallback: bool
    delivery_fee: int = 3000


def get_axis_for_gare(gare_or_axis: str, db=None) -> Optional[LogisticAxis]:
    """Résout un nom de gare routière ou un code d'axe vers son LogisticAxis."""
    if not gare_or_axis:
        return None
    cleaned = gare_or_axis.strip()
    # Déjà un code d'axe connu
    for ax in LogisticAxis:
        if ax.value == cleaned:
            return ax
    if db is not None:
        charger_registre(db)
    norm = normalize_text(cleaned)
    for axis, nom_gare in _REGISTRE["GARE_NOM"]:
        if nom_gare and (nom_gare == norm or nom_gare in norm):
            return axis

    # Repli : zone du référentiel portant ce nom
    if db is not None:
        try:
            from backend.app.infrastructure.persistence.models import ZoneORM
            zone = db.query(ZoneORM).filter(ZoneORM.nom.ilike(cleaned)).first()
            if zone and zone.axe:
                for ax in LogisticAxis:
                    if ax.value == zone.axe.code:
                        return ax
        except Exception:
            pass
    return None


class AxisAutoDetector:
    """Détecte l'axe logistique et le tarif officiel selon le CDC 5.3 :
    - 3 000 Ar : arrondissements 1 à 6 de la CUA
    - 4 000 Ar : première couronne (Avaradrano, Atsimondrano, Ambohidratrimo, Ambohimangakely)
    - 5 000 Ar : périphérie lointaine / grande couronne
    """

    CUSTOM_ZONES: List[Dict[str, Any]] = []

    @classmethod
    def register_custom_zone(cls, name: str, axis: LogisticAxis, fee: int):
        trimmed = name.strip()
        if not trimmed:
            return
        cls.CUSTOM_ZONES.insert(0, {"name": trimmed, "axis": axis, "fee": fee})

    @classmethod
    def detect_fee(cls, address: str, db=None) -> int:
        if not address:
            return 3000
        if db is not None:
            charger_registre(db)
        norm_addr = normalize_text(address)

        # 0. Zones enregistrées en priorité
        for cz in cls.CUSTOM_ZONES:
            if normalize_text(cz["name"]) in norm_addr:
                return cz["fee"]

        # 0.B Quartiers / destinations du référentiel avec leur tarif (même règle que l'écran de
        # réception) : sans cela, un colis créé sans tarif saisi prenait 3 000 Ar au lieu du tarif de la zone.
        if db is not None:
            zone = _zone_du_referentiel(norm_addr, db)
            if zone is not None and zone.tarif_livraison:
                return int(zone.tarif_livraison)

        # 1. Spécifique 3 000 Ar (ex. Ambatobe Ambany vs Ambatobe Ambony)
        for kw in _REGISTRE["TARIF_3000"]:
            if normalize_text(kw) in norm_addr:
                return 3000

        # 2. Règle Alasora : 4 000 Ar, 5 000 Ar pour les axes Alatsinainy / Mahatsinjo / Ambohitanety
        if "bypassalasora" in norm_addr or "alasora" in norm_addr:
            if any(sub in norm_addr for sub in ["alatsinainy", "mahatsinjo", "ambohitanety"]):
                return 5000
            return 4000

        # 3. Grille 5 000 Ar
        for kw in _REGISTRE["TARIF_5000"]:
            if normalize_text(kw) in norm_addr:
                return 5000

        # 4. Grille 4 000 Ar
        for kw in _REGISTRE["TARIF_4000"]:
            if normalize_text(kw) in norm_addr:
                return 4000

        # 5. Défaut intra-urbain
        return 3000

    @classmethod
    def detect(cls, address: str, db=None) -> AxisDetectionResult:
        if not address:
            return AxisDetectionResult(
                axis=LogisticAxis.AXE_CENTRE_1,
                matched_keyword=None,
                is_fallback=True,
                delivery_fee=3000,
            )
        if db is not None:
            charger_registre(db)

        norm_addr = normalize_text(address)
        fee = cls.detect_fee(address)

        # 0. Zones enregistrées en priorité
        for cz in cls.CUSTOM_ZONES:
            if normalize_text(cz["name"]) in norm_addr:
                return AxisDetectionResult(
                    axis=cz["axis"],
                    matched_keyword=cz["name"],
                    is_fallback=False,
                    delivery_fee=cz["fee"],
                )

        # 0.B Zones du référentiel (apprentissage dynamique) : la plus précise citée dans l'adresse
        if db is not None:
            z = _zone_du_referentiel(norm_addr, db)
            axis_enum = {ax.value: ax for ax in LogisticAxis}.get(z.axe.code) if z is not None and z.axe else None
            if axis_enum:
                return AxisDetectionResult(
                    axis=axis_enum,
                    matched_keyword=z.nom,
                    is_fallback=False,
                    delivery_fee=z.tarif_livraison or fee,
                )

        # 1. Gares routières et stations (provinces), rattachées aux axes urbains
        for axis, kw in _REGISTRE["GARE"]:
            norm_kw = normalize_text(kw)
            if len(norm_kw) >= 3 and norm_kw in norm_addr:
                return AxisDetectionResult(axis=axis, matched_keyword=kw, is_fallback=False, delivery_fee=fee)

        # 2. Axes urbains (quartiers et corridors)
        for axis, kw in _REGISTRE["URBAIN"]:
            norm_kw = normalize_text(kw)
            if len(norm_kw) >= 3 and norm_kw in norm_addr:
                return AxisDetectionResult(axis=axis, matched_keyword=kw, is_fallback=False, delivery_fee=fee)

        # 3. Repli sur AXE_CENTRE_1
        return AxisDetectionResult(
            axis=LogisticAxis.AXE_CENTRE_1,
            matched_keyword=None,
            is_fallback=True,
            delivery_fee=fee,
        )
