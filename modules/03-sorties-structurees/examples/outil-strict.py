"""
Exemple 03 — Outil strict : quand Claude doit DÉCIDER d'agir

Montre : un outil avec strict: True (arguments garantis conformes au schéma), tool_choice laissé
en auto (un choix forcé renvoie 400 sur Sonnet 5.5 et Opus 5.5), et les deux issues possibles : Claude appelle
l'outil, ou répond en texte parce qu'il lui manque une information.

Lancer : pnpm example 03 outil-strict --py
"""
import json
import os
import sys

import anthropic
from anthropic.types import ToolParam

# Sonnet 5.5 par défaut ; --modele opus|haiku change de modèle via CLAUDE_MODEL.
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")

CREER_BON_DE_RETOUR: ToolParam = {
    "name": "creer_bon_de_retour",
    "description": (
        "Crée un bon de retour pour une commande Cordée et renvoie le numéro du bon. "
        "Utilise cet outil uniquement quand le client a donné son numéro de commande et le produit à retourner ; "
        "sinon, demande-lui l'information manquante."
    ),
    "strict": True,  # input sera TOUJOURS conforme au schéma (exige additionalProperties: False)
    "input_schema": {
        "type": "object",
        "properties": {
            "numero_commande": {"type": "string", "description": "Numéro de commande, par exemple CMD-1068."},
            "produit": {"type": "string", "description": "Produit à retourner."},
            "motif": {"type": "string", "enum": ["taille", "defaut", "ne_convient_pas", "erreur_livraison", "autre"]},
        },
        "required": ["numero_commande", "produit", "motif"],
        "additionalProperties": False,
    },
}

DEMANDES = [
    "Bonjour, je veux renvoyer le casque Plume de la commande CMD-1072, il est trop grand.",
    "Bonjour, je voudrais retourner mon sac à dos, il ne me convient pas.",  # numéro de commande manquant
]

client = anthropic.Anthropic()

try:
    for demande in DEMANDES:
        response = client.messages.create(
            model=MODEL,
            max_tokens=16000,
            system="Tu es l'assistant retours du service client de Cordée.",
            tools=[CREER_BON_DE_RETOUR],  # tool_choice absent = auto : Claude décide
            messages=[{"role": "user", "content": demande}],
        )

        print(f"Client : {demande}")
        if response.stop_reason == "tool_use":
            for block in response.content:
                # strict: True → pas besoin de vérifier la forme. Le SENS (la commande existe-t-elle ?) reste à vérifier.
                if block.type == "tool_use":
                    print(f"  → appel de {block.name} : {json.dumps(block.input, ensure_ascii=False)}")
        elif response.stop_reason == "end_turn":
            texte = "\n".join(b.text for b in response.content if b.type == "text")
            print(f"  → pas d'appel d'outil, Claude répond : {texte}")
        else:
            print(f"  → arrêt inattendu : {response.stop_reason}")
except anthropic.APIError as err:
    print(f"Erreur de l'API : {err.message}", file=sys.stderr)
    sys.exit(1)
