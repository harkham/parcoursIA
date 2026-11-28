"""
Exercice 04 — Conseiller vendeur en chat
Énoncé : modules/04-conversations-streaming/exercice.md (ou dans la plateforme : pnpm dev)

Lancer pour de vrai : pnpm ex 04 --py     (puis tape tes questions ; /reset, /quit)
Vérifier            : pnpm verify 04 --py

Le catalogue (data/catalogue.json) est chargé et mis en texte par catalogue.py : tu n'as pas à y toucher.
"""
import os
import sys

import anthropic
from anthropic.types import MessageParam, Usage

from catalogue import catalogue_en_texte, charger_catalogue

# Sonnet 5.5 par défaut ; `pnpm ex 04 --py --modele opus|haiku` change de modèle via CLAUDE_MODEL.
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")
# Tarifs en $ par million de tokens (entrée, sortie) : le coût affiché suit le modèle utilisé.
TARIFS = {
    "claude-opus-5-5": (4, 20),
    "claude-sonnet-5-5": (2, 10),
    "claude-haiku-5-5": (0.1, 0.5),
}
PRIX_ENTREE, PRIX_SORTIE = TARIFS.get(MODEL, TARIFS["claude-sonnet-5-5"])

CONSIGNES = """Tu es le conseiller vendeur de Cordée, boutique en ligne de matériel d'escalade et de randonnée basée à Annecy. Tu discutes avec un client dans la fenêtre de chat du site.
- Recommande uniquement des produits du catalogue ci-dessous, avec leur nom, leur référence (SKU) et leur prix. Si rien ne convient, dis-le franchement.
- Si le besoin n'est pas clair (niveau, usage, budget, taille), pose une question avant de recommander.
- Un produit en rupture de stock peut être proposé avec sa date de retour, jamais présenté comme disponible.
- Pour un débutant, rappelle qu'on apprend l'assurage et les manœuvres avec un encadrant, en salle ou en club.
- Vouvoie le client et réponds en quelques phrases : c'est un chat, pas une fiche produit."""

def construire_system() -> str:
    """Le system prompt, construit UNE fois au démarrage."""
    # TODO 1 : CONSIGNES, puis le catalogue (catalogue_en_texte(charger_catalogue("data/catalogue.json")))
    #          entre balises <catalogue> et </catalogue>.
    #          Rien de variable dedans (ni date, ni compteur, ni historique) : il doit être identique à chaque tour.
    raise NotImplementedError("TODO 1 : construire le system prompt avec le catalogue")


SYSTEM = construire_system()

client = anthropic.Anthropic()
# L'API est sans état : c'est cette liste, renvoyée en entier à chaque tour, qui fait la « mémoire » du chat.
historique: list[MessageParam] = []
cout_cumule = 0.0


def afficher_consommation(usage: Usage) -> None:
    """Affiche la ligne de consommation d'un tour (format fixé par l'énoncé)."""
    global cout_cumule
    cout = (usage.input_tokens * PRIX_ENTREE + usage.output_tokens * PRIX_SORTIE) / 1_000_000
    cout_cumule += cout
    print(f"[tokens] entrée={usage.input_tokens} sortie={usage.output_tokens} coût={cout:.6f}$ cumul={cout_cumule:.6f}$")


def repondre(question: str) -> None:
    """Envoie la question, affiche la réponse au fil de l'eau, met à jour l'historique."""
    # TODO 2 :
    #   - ajoute la question à l'historique (message user) ;
    #   - with client.messages.stream(model=..., max_tokens=64000, system=SYSTEM, messages=historique) as stream: ;
    #   - affiche chaque morceau dès qu'il arrive : for morceau in stream.text_stream: print(morceau, end="", flush=True) ;
    #   - message = stream.get_final_message(), puis un retour à la ligne ;
    #   - stop_reason "refusal" → retire la question de l'historique, et écris sur stderr une ligne qui commence par [refus] ;
    #   - sinon → ajoute TOUT message.content à l'historique (message assistant, blocs thinking compris),
    #     puis afficher_consommation(message.usage) ;
    #   - anthropic.APIError (avant ou PENDANT le flux) → retour à la ligne, retire la question de l'historique,
    #     et écris sur stderr une ligne qui commence par [erreur]. Dans tous les cas, le chat continue.
    raise NotImplementedError("TODO 2 : streamer la réponse et mettre à jour l'historique")


def traiter_ligne(texte: str) -> bool:
    """Traite une ligne saisie. Renvoie False pour quitter."""
    # TODO 3 : les commandes.
    #   - "/quit"    → renvoie False ;
    #   - "/reset"   → vide l'historique (historique.clear()) et affiche « (nouvelle conversation) », sans appeler l'API ;
    #   - ligne vide → rien ;
    #   - sinon      → repondre(texte).
    raise NotImplementedError("TODO 3 : gérer les commandes et les questions")


print("Conseiller Cordée : posez votre question. /reset pour recommencer, /quit pour quitter.")
while True:
    try:
        ligne = input("> ")
    except EOFError:  # entrée fermée (Ctrl+D, ou fin d'un fichier redirigé) : on quitte proprement
        break
    if not traiter_ligne(ligne.strip()):
        break
print("\nÀ bientôt sur les sentiers !")
