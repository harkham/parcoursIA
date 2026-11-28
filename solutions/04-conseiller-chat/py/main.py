"""
Solution de référence — Exercice 04 (Conseiller vendeur en chat).
Essaie vraiment avant de lire ! pnpm verify 04 --py --solution pour la tester.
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

# Construit UNE fois au démarrage, puis envoyé tel quel à chaque tour : aucune date, aucun compteur,
# aucun morceau d'historique dedans. Un system identique d'un tour à l'autre, c'est aussi un préfixe
# que le cache de prompt pourra réutiliser (module 08).
SYSTEM = f"{CONSIGNES}\n\n<catalogue>\n{catalogue_en_texte(charger_catalogue('data/catalogue.json'))}\n</catalogue>"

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
    historique.append({"role": "user", "content": question})
    try:
        with client.messages.stream(model=MODEL, max_tokens=64000, system=SYSTEM, messages=historique) as stream:
            # Chaque morceau de texte est affiché dès qu'il arrive : le client lit pendant que Claude écrit.
            for morceau in stream.text_stream:
                print(morceau, end="", flush=True)
            # get_final_message() rend le message complet, comme messages.create l'aurait fait.
            message = stream.get_final_message()
    except anthropic.APIError as err:
        # Erreur avant le flux, ou en plein flux (événement « error ») : la réponse est incomplète, on ne la garde pas.
        historique.pop()
        print()
        print(f"[erreur] {err.message} (la question n'a pas été gardée : vous pouvez la reposer)", file=sys.stderr)
        return
    print()

    if message.stop_reason == "refusal":
        # Rien d'exploitable à garder : on retire la question pour que la conversation reste valide.
        historique.pop()
        explication = (message.stop_details and message.stop_details.explanation) or "Claude ne peut pas répondre à cette demande."
        print(f"[refus] {explication}", file=sys.stderr)
        return
    # TOUT le contenu, blocs thinking compris (avec leur signature) : c'est la suite exacte de la conversation.
    historique.append({"role": "assistant", "content": message.content})
    if message.stop_reason == "max_tokens":
        print("[tronqué] la réponse a atteint max_tokens.", file=sys.stderr)
    afficher_consommation(message.usage)


def traiter_ligne(texte: str) -> bool:
    """Traite une ligne saisie. Renvoie False pour quitter."""
    if texte == "/quit":
        return False
    if texte == "/reset":
        historique.clear()  # une nouvelle conversation, c'est simplement un historique vide
        print("(nouvelle conversation)")
    elif texte:
        repondre(texte)
    return True


print("Conseiller Cordée : posez votre question. /reset pour recommencer, /quit pour quitter.")
while True:
    try:
        ligne = input("> ")
    except EOFError:  # entrée fermée (Ctrl+D, ou fin d'un fichier redirigé) : on quitte proprement
        break
    if not traiter_ligne(ligne.strip()):
        break
print("\nÀ bientôt sur les sentiers !")
