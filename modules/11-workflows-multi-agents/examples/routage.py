"""
Exemple 11 — routage : un petit modèle trie, un grand modèle spécialisé répond.
Haiku 5.5 classe chaque question du chat du site (sortie structurée), puis Opus 5.5 répond
avec le prompt système de la route choisie. Si le tri est inexploitable (refus, JSON invalide),
la question part sur la route par défaut : un routeur ne doit jamais bloquer le flux.
Le coût de chaque étape est affiché : le tri coûte une fraction de la réponse.
Lancer : pnpm example 11 routage --py
"""
import os
from typing import Literal

import anthropic
from anthropic.types import TextBlock, Usage
from pydantic import BaseModel, ValidationError
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")  # --modele opus|haiku pour changer

client = anthropic.Anthropic()

Route = Literal["technique", "commande", "autre"]


class Tri(BaseModel):
    route: Route


SYSTEM_TRI = """Tu classes les questions posées sur le chat du site de Cordée (matériel d'escalade et de randonnée).
- technique : choix ou usage d'un matériel ;
- commande : suivi, livraison, retour, remboursement ;
- autre : tout le reste."""

# Un spécialiste par route : même modèle, consignes différentes.
SYSTEMS: dict[str, str] = {
    "technique": (
        "Tu es conseiller technique chez Cordée. Tu aides à choisir le matériel : critères, compromis, questions à se poser. "
        "Jamais de prix ni de référence inventés. Trois phrases au plus."
    ),
    "commande": (
        "Tu réponds aux questions sur les commandes Cordée. Tu n'as pas accès aux commandes : explique où trouver l'information "
        "(espace client, mail de confirmation) et propose de transmettre à un conseiller. Trois phrases au plus."
    ),
    "autre": "Tu es l'accueil du service client de Cordée. Réponds poliment en trois phrases au plus et oriente vers le bon service.",
}

TARIFS = {"claude-haiku-5-5": (0.10, 0.50), "claude-sonnet-5-5": (2.0, 10.0), "claude-opus-5-5": (4.0, 20.0)}


def cout(modele: str, u: Usage) -> float:
    entree, sortie = TARIFS[modele]
    return (u.input_tokens * entree + u.output_tokens * sortie) / 1_000_000


def trier(question: str) -> tuple[Route, float]:
    """Étape 1 : le tri, sur Haiku. Toute sortie inexploitable mène à la route par défaut."""
    try:
        response = client.messages.parse(
            model="claude-haiku-5-5",
            max_tokens=2000,
            system=SYSTEM_TRI,
            output_config={"effort": "low"},
            output_format=Tri,
            messages=[{"role": "user", "content": f"<question>\n{question}\n</question>"}],
        )
    except ValidationError:  # JSON inexploitable ; une vraie erreur d'API, elle, remonte
        print("   (sortie du tri inexploitable : route par défaut)")
        return "autre", 0.0
    # Un refus n'a pas de texte : parsed_output vaut None.
    route = response.parsed_output.route if response.parsed_output else "autre"
    return route, cout("claude-haiku-5-5", response.usage)


def repondre(question: str, route: Route) -> tuple[str, float]:
    """Étape 2 : la réponse, sur Opus, avec le system du spécialiste."""
    response = client.messages.create(
        model=MODEL,
        max_tokens=16000,
        system=SYSTEMS[route],
        messages=[{"role": "user", "content": question}],
    )
    if response.stop_reason == "refusal":
        return "(refus : question transmise à un conseiller)", 0.0
    texte = "\n".join(b.text for b in response.content if isinstance(b, TextBlock))
    return texte, cout(MODEL, response.usage)


QUESTIONS = [
    "Je débute en salle de bloc : des chaussons à velcro ou à lacets ?",
    "Mon colis CMD-2215 n'a pas bougé depuis jeudi, c'est normal ?",
    "Vous recrutez des vendeurs pour la saison d'hiver ?",
]

for question in QUESTIONS:
    print(f"\n❓ {question}")
    route, cout_tri = trier(question)
    texte, cout_reponse = repondre(question, route)
    print(f"   route : {route}")
    print("   " + texte.replace("\n", "\n   "))
    print(f"   coût : tri {cout_tri:.6f} $ (Haiku) + réponse {cout_reponse:.6f} $ (Opus)")
