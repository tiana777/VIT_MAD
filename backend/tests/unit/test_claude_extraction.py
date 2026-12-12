"""Tests de l'extraction de colis par Claude (client simulé, sans appel réseau)."""

import asyncio
from types import SimpleNamespace

import pytest

from backend.app.infrastructure.ai import claude_extraction as ce


def _reponse(texte: str, stop_reason: str = "end_turn", entree: int = 1000, sortie: int = 500):
    return SimpleNamespace(
        content=[SimpleNamespace(type="text", text=texte)],
        stop_reason=stop_reason,
        model="claude-opus-5-5",
        usage=SimpleNamespace(input_tokens=entree, output_tokens=sortie),
    )


class _ClientSimule:
    reponse = None
    derniere_requete = None

    def __init__(self, *args, **kwargs):
        self.messages = SimpleNamespace(create=self._create)

    async def _create(self, **kwargs):
        _ClientSimule.derniere_requete = kwargs
        return _ClientSimule.reponse


@pytest.fixture
def client_simule(monkeypatch):
    monkeypatch.setattr(ce.anthropic, "AsyncAnthropic", _ClientSimule)
    return _ClientSimule


def test_lire_colis_accepte_bloc_markdown_et_enveloppe():
    brut = '```json\n[{"tracking_number": "BDR-1", "recipient_name": "Rakoto"}]\n```'
    assert ce._lire_colis(brut) == [{"tracking_number": "BDR-1", "recipient_name": "Rakoto"}]
    assert ce._lire_colis('{"parcels": [{"recipient_name": "A"}]}') == [{"recipient_name": "A"}]


def test_extraire_colis_renvoie_colis_et_cout(client_simule):
    client_simule.reponse = _reponse('[{"recipient_name": "Rasoa", "delivery_address": "Analakely"}]')
    res = asyncio.run(
        ce.extraire_colis(api_key="sk-ant-test", model="claude-opus-5-5", texte="Rasoa, Analakely")
    )
    assert res.parcels == [{"recipient_name": "Rasoa", "delivery_address": "Analakely"}]
    assert res.model == "claude-opus-5-5"
    # 1000 tokens d'entrée à 4 $/M + 500 de sortie à 20 $/M
    assert res.cost_usd == pytest.approx(1000 * 4 / 1e6 + 500 * 20 / 1e6)
    # Le texte collé est bien transmis dans le message utilisateur
    contenu = client_simule.derniere_requete["messages"][0]["content"]
    assert any("Rasoa, Analakely" in bloc.get("text", "") for bloc in contenu)


def test_extraire_colis_envoie_les_images_en_base64(client_simule):
    client_simule.reponse = _reponse("[]")
    asyncio.run(ce.extraire_colis(api_key="sk-ant-test", model="claude-opus-5-5", images=[(b"abc", "image/png")]))
    premier = client_simule.derniere_requete["messages"][0]["content"][0]
    assert premier["type"] == "image"
    assert premier["source"] == {"type": "base64", "media_type": "image/png", "data": "YWJj"}


def test_extraire_colis_refus_leve_erreur_metier(client_simule):
    client_simule.reponse = _reponse("", stop_reason="refusal")
    with pytest.raises(ce.ErreurExtraction) as info:
        asyncio.run(ce.extraire_colis(api_key="sk-ant-test", model="claude-opus-5-5", texte="x"))
    assert info.value.code_http == 422
