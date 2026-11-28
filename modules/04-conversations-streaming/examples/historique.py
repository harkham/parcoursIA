"""
Exemple 04 — Une conversation à la main : l'historique et son coût

Montre : l'API sans état (on renvoie tout l'historique à chaque tour), la réponse COMPLÈTE de
l'assistant ajoutée à l'historique (blocs thinking compris), et input_tokens qui grossit à chaque tour.

Lancer : pnpm example 04 historique --py
"""
import os
import sys

import anthropic
from anthropic.types import MessageParam

# Sonnet 5.5 par défaut ; --modele opus|haiku change de modèle via CLAUDE_MODEL.
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")

SYSTEM = (
    "Tu es le conseiller vendeur de Cordée, boutique de matériel d'escalade et de randonnée à Annecy. "
    "Réponds en deux phrases au plus."
)
QUESTIONS = [
    "Je débute l'escalade en salle : de quoi ai-je besoin ?",
    "Et si je veux aller en falaise cet été ?",
    "Récapitule-moi la liste complète, salle et falaise.",  # n'a de sens que si Claude « se souvient »
]

client = anthropic.Anthropic()
messages: list[MessageParam] = []

try:
    for i, question in enumerate(QUESTIONS):
        messages.append({"role": "user", "content": question})
        response = client.messages.create(model=MODEL, max_tokens=16000, system=SYSTEM, messages=messages)

        if response.stop_reason in ("refusal", "max_tokens"):
            print(f"Tour {i + 1} interrompu ({response.stop_reason}) : fin de la démonstration.", file=sys.stderr)
            break
        # La réponse complète, telle quelle : c'est la suite exacte de la conversation.
        messages.append({"role": "assistant", "content": response.content})

        texte = "\n".join(b.text for b in response.content if b.type == "text")
        print(f"\n— Tour {i + 1} : {len(messages) - 1} message(s) envoyé(s), {response.usage.input_tokens} tokens en entrée")
        print(f"Client : {question}")
        print(f"Claude : {texte}")
except anthropic.APIError as err:
    print(f"Erreur de l'API : {err.message}", file=sys.stderr)
    sys.exit(1)
