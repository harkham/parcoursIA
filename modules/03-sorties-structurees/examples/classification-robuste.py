"""
Exemple 03 — Classification robuste d'avis clients

Montre le motif à utiliser pour un traitement par lot : messages.create + output_config.format,
stop_reason lu AVANT le JSON, validation par le même modèle Pydantic (contraintes que l'API ne garantit pas),
puis une règle métier. Un avis qui pose problème est signalé, le lot continue.

Lancer : pnpm example 03 classification-robuste --py
"""
import json
import os
import sys
from typing import Literal

import anthropic
import pydantic
from pydantic import BaseModel, Field

# Sonnet 5.5 par défaut ; --modele opus|haiku change de modèle via CLAUDE_MODEL.
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")


class Analyse(BaseModel):
    """Analyse d'un avis client."""

    sentiment: Literal["positif", "neutre", "negatif"] = Field(description="Tonalité générale de l'avis.")
    note: int = Field(ge=1, le=5, description="Note sur 5 que l'avis laisse deviner.")
    sujets: list[Literal["produit", "livraison", "prix", "service_client", "site"]] = Field(
        description="Les sujets abordés, sans doublon."
    )
    a_traiter: bool = Field(description="true si un conseiller doit répondre ou agir.")


# transform_schema ajoute additionalProperties: false et retire ge/le (non pris en charge par l'API).
FORMAT = {"type": "json_schema", "schema": anthropic.transform_schema(Analyse)}

AVIS = [
    "Baudrier Grand Roc reçu en 48 h, très confortable en grande voie. Je recommande !",
    "Tente correcte mais un arceau est arrivé fendu, et personne ne répond à mes mails depuis une semaine.",
    "Prix dans la moyenne, rien à signaler.",
]

client = anthropic.Anthropic()


def analyser(avis: str) -> Analyse | str:
    """Renvoie l'analyse validée, ou une chaîne qui explique pourquoi l'avis doit être revu par un humain."""
    response = client.messages.create(
        model=MODEL,
        max_tokens=16000,
        system="Tu analyses des avis clients laissés sur le site de Cordée, boutique de matériel d'escalade et de randonnée.",
        messages=[{"role": "user", "content": f"<avis>\n{avis}\n</avis>"}],
        output_config={"format": FORMAT},
    )

    # 1. stop_reason d'abord : seul end_turn garantit un JSON complet et conforme au schéma.
    if response.stop_reason == "refusal":
        return "refus"
    if response.stop_reason == "max_tokens":
        return "tronqué (max_tokens)"

    # 2. Le JSON est dans le bloc text, après le bloc thinking. 3. Pydantic valide (note entre 1 et 5).
    texte = next((b.text for b in response.content if b.type == "text"), "")
    try:
        analyse = Analyse.model_validate_json(texte)
    except pydantic.ValidationError as err:
        return "; ".join(f"{'.'.join(map(str, e['loc'])) or 'json'} : {e['msg']}" for e in err.errors())

    # 4. La règle métier : un avis positif noté 1 ou 2 est incohérent.
    if analyse.sentiment == "positif" and analyse.note <= 2:
        return "incohérent : sentiment positif mais note ≤ 2"
    return analyse


try:
    for avis in AVIS:
        resultat = analyser(avis)
        print(f"« {avis[:50]}… »")
        if isinstance(resultat, Analyse):
            print(f"   {json.dumps(resultat.model_dump(), ensure_ascii=False)}")
        else:
            print(f"   à revoir par un humain : {resultat}")
except anthropic.APIError as err:
    print(f"Erreur de l'API : {err.message}", file=sys.stderr)
    sys.exit(1)
