"""
Exemple 01 — erreurs typées, rejeux et délais.
Trois appels : un modèle qui n'existe pas (404), un paramètre retiré (400), puis un appel normal.
Le client est réglé avec un délai et un nombre de rejeux explicites ; chaque échec affiche
statut, type, message de l'API et request-id, sans trace de pile.
Lancer : pnpm example 01 erreurs-et-rejeux --py
(Avec --mock, le faux serveur accepte tout : les trois appels réussissent.)
"""
import os
from typing import Any

import anthropic
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")  # --modele opus|haiku pour changer

# 30 s par essai, 3 rejeux au plus pour les erreurs passagères (429, 5xx, réseau) : le SDK s'en charge.
client = anthropic.Anthropic(timeout=30.0, max_retries=3)


def essayer(titre: str, **params: Any) -> None:
    print(f"\n=== {titre} ===")
    try:
        response = client.messages.create(**params)
    except anthropic.NotFoundError as err:
        print(f"404 : modèle ou route introuvable. {err.api_message} (request-id {err.request_id})")
    except anthropic.BadRequestError as err:
        print(f"400 : requête invalide, inutile de la rejouer. {err.api_message} (request-id {err.request_id})")
    except anthropic.APIStatusError as err:
        print(f"{err.status_code} {err.type} : {err.api_message} (request-id {err.request_id}, après {client.max_retries} rejeux)")
    except anthropic.APIConnectionError as err:
        print(f"Réseau : {err.message} (après {client.max_retries} rejeux)")
    else:
        texte = " ".join(b.text for b in response.content if b.type == "text")
        print(f"OK ({response.stop_reason}, request-id {response._request_id}) : {texte[:120]}")


question = [{"role": "user", "content": "En une phrase : à quoi sert un mousqueton à vis ?"}]

essayer("Modèle inexistant", model="claude-opus-9-9", max_tokens=16000, messages=question)

# temperature n'est plus un argument de messages.create (TypeError avant tout envoi) :
# extra_body l'ajoute quand même au JSON, pour voir la réponse de l'API.
essayer(
    "Paramètre retiré (temperature)",
    model=MODEL,
    max_tokens=16000,
    messages=question,
    extra_body={"temperature": 0.2},
)

essayer(
    "Appel normal",
    model=MODEL,
    max_tokens=16000,
    output_config={"effort": "low"},
    messages=question,
)
