"""
Exemple 03 — Extraction avec messages.parse et Pydantic

Montre : un modèle Pydantic comme source unique (schéma envoyé + type + validation), des champs
nullables pour ce qui peut manquer, response.parsed_output typé, et l'échec d'analyse rattrapé.

Lancer : pnpm example 03 extraction --py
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


class Article(BaseModel):
    produit: str = Field(description="Nom du produit tel que le client l'écrit.")
    quantite: int = Field(description="Quantité à retourner (1 si le client ne précise pas).")


class DemandeRetour(BaseModel):
    """Demande de retour adressée au service client de Cordée."""  # la docstring part dans le schéma

    numero_commande: str | None = Field(description="Numéro de commande au format CMD-1234, ou null s'il n'est pas cité.")
    articles: list[Article] = Field(description="Uniquement les articles que le client veut retourner.")
    motif: Literal["taille", "defaut", "ne_convient_pas", "erreur_livraison", "autre"] = Field(description="Raison du retour.")
    souhait: Literal["remboursement", "echange", "avoir", "non_precise"] = Field(description="Ce que le client demande en retour.")
    precision_echange: str | None = Field(description="Taille, pointure ou coloris souhaité pour un échange, sinon null.")


MESSAGE = """Bonjour,
je voudrais renvoyer les chaussures d'approche Crête de ma commande CMD-1068 : elles taillent petit.
Si possible, je préfère un échange en 42. Les deux paires de chaussettes, je les garde !
Merci, Julie"""

client = anthropic.Anthropic()

try:
    response = client.messages.parse(
        model=MODEL,
        max_tokens=16000,
        system=(
            "Tu extrais les informations d'une demande de retour adressée au service client de Cordée. "
            "Recopie les faits du message, n'invente rien : une information absente vaut null."
        ),
        messages=[{"role": "user", "content": f"<message>\n{MESSAGE}\n</message>"}],
        output_format=DemandeRetour,
    )
except pydantic.ValidationError as err:
    # parse() lève cette erreur si le texte n'est pas du JSON (réponse tronquée) ou ne respecte pas le modèle.
    print(f"La réponse n'a pas pu être analysée : à traiter par un humain.\n   {err.errors()[0]['msg']}", file=sys.stderr)
    sys.exit(0)
except anthropic.APIError as err:
    print(f"Erreur de l'API : {err.message}", file=sys.stderr)
    sys.exit(1)

# parsed_output vaut None quand la réponse ne contient aucun bloc text (un refus, par exemple).
demande = response.parsed_output
if demande is None:
    print(f"Aucune fiche extraite (stop_reason : {response.stop_reason}) : à traiter par un humain.", file=sys.stderr)
else:
    print(json.dumps(demande.model_dump(), ensure_ascii=False, indent=2))
    # demande est une instance de DemandeRetour : demande.articles, demande.souhait…
    print(f"\n→ {len(demande.articles)} article(s) à retourner, souhait : {demande.souhait}")
