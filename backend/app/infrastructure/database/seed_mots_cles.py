"""Seed des mots-clés de détection d'axe et de tarif (table mots_cles_detection).

Source : donnees/mots_cles_detection.json. Idempotent : seules les paires
(categorie, mot) absentes de la base sont ajoutées ; les lignes existantes,
éventuellement modifiées depuis le référentiel, ne sont jamais écrasées.
"""

import json
from pathlib import Path

from backend.app.infrastructure.persistence.models import AxisORM, MotCleDetectionORM

FICHIER_MOTS = Path(__file__).parent / "donnees" / "mots_cles_detection.json"


def seed_mots_cles_detection(session) -> int:
    """Ajoute les mots-clés manquants. Renvoie le nombre de lignes insérées."""
    lignes = json.loads(FICHIER_MOTS.read_text(encoding="utf-8"))
    axes_par_code = {a.code: a.id for a in session.query(AxisORM).all()}
    existants = {
        (m.categorie, m.mot)
        for m in session.query(MotCleDetectionORM.categorie, MotCleDetectionORM.mot).all()
    }

    inseres = 0
    for ligne in lignes:
        cle = (ligne["categorie"], ligne["mot"])
        if cle in existants:
            continue
        axe_id = None
        if ligne.get("axe_code"):
            axe_id = axes_par_code.get(ligne["axe_code"])
            if axe_id is None:
                continue  # axe absent du référentiel : mot ignoré
        session.add(MotCleDetectionORM(categorie=ligne["categorie"], axe_id=axe_id, mot=ligne["mot"]))
        existants.add(cle)
        inseres += 1
    session.commit()
    return inseres
