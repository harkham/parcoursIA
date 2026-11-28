"""
Exercice 06 — Boîte à outils CRM
Énoncé : modules/06-concevoir-outils/exercice.md (ou dans la plateforme : pnpm dev)

Lancer pour de vrai : pnpm ex 06 --py -- "La cliente Léa Moreau de Lyon attend sa corde depuis une semaine, fais-lui un geste."
Vérifier            : pnpm verify 06 --py

Fourni : l'accès au CRM (crm.py), le prompt système, l'exécution des outils et la boucle (en bas du fichier).
À écrire : les trois définitions d'outils (TODO 1) et les trois fonctions d'outil (TODO 2 à 4).
"""
import os
import json
import sys
import traceback
from datetime import datetime, timezone

import anthropic
from anthropic.types import MessageParam, ToolParam, ToolResultBlockParam, ToolUseBlock

from crm import (
    ErreurOutil,
    clients,
    commandes,
    decoder_curseur,
    demander_confirmation,
    encoder_curseur,
    gestes_existants,
    interactions,
    journaliser_geste,
    normaliser,
)

MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")
MAX_TOURS = 10

PAGE_DEFAUT = 5  # clients par page de recherche
PAGE_MAX = 10
COMMANDES_AFFICHEES = 10  # commandes les plus récentes dans l'historique
MONTANT_MIN = 5  # €
SEUIL_CONFIRMATION = 20  # € : au-delà, le conseiller confirme
PLAFOND = 50  # € : au-delà, refus

CODES_MOTIF = {
    "retard_livraison": "RET",
    "produit_defectueux": "DEF",
    "erreur_preparation": "PRE",
    "geste_fidelite": "FID",
}

SYSTEM = """Tu assistes les conseillers du service client de Cordée, boutique en ligne de matériel d'escalade et de randonnée basée à Annecy. Tu as accès au CRM : recherche de clients, historique d'achats, création de gestes commerciaux (bons d'achat).
- Retrouve toujours le client avec search_customers avant d'agir. S'il y a plusieurs homonymes, demande au conseiller de préciser (ville, e-mail) au lieu de choisir.
- Avant tout geste, consulte l'historique : la commande concernée doit appartenir au client, et aucun geste ne doit déjà exister pour ce motif.
- Barème indicatif : retard de livraison 10 à 15 €, erreur de préparation 10 à 20 €, produit défectueux 15 à 30 €, geste de fidélité 10 à 30 €. Jamais plus de 50 €.
- Réponds au conseiller en français, en quelques phrases : ce que tu as vérifié, ce que tu as fait (avec le code du bon), ce qui reste à faire."""

# TODO 1 : déclarer search_customers, get_purchase_history et create_voucher (contrat : exercice.md, point 3).
#   - description d'au moins 150 caractères : ce que l'outil renvoie, quand l'utiliser, quand NE PAS l'utiliser, ses limites ;
#   - chaque propriété décrite (format, exemple, valeur par défaut), enums pour les valeurs fermées ;
#   - "strict": True et "additionalProperties": False ; pas de minimum / maximum / minLength / maxLength (refusés en strict) :
#     écris les bornes dans la description et vérifie-les dans le code.
TOOLS: list[ToolParam] = []


def search_customers(entree: dict) -> dict:
    """TODO 2 : recherche paginée (exercice.md, point 4).

    Renvoie {total_matches, customers, next_cursor} (+ remaining et note s'il reste des résultats, note si aucun résultat).
    Erreur prévue (query trop courte, curseur invalide) : raise ErreurOutil("message qui dit quoi faire").
    """
    raise NotImplementedError("TODO 2 : écrire search_customers")


def get_purchase_history(entree: dict) -> dict:
    """TODO 3 : historique d'achats (exercice.md, point 5).

    Au plus COMMANDES_AFFICHEES commandes, les plus récentes d'abord ; omitted_orders + note si on en omet.
    """
    raise NotImplementedError("TODO 3 : écrire get_purchase_history")


def create_voucher(entree: dict) -> dict:
    """TODO 4 : création d'un bon d'achat (exercice.md, point 6). Contrôles dans cet ordre :

    client et commande cohérents → idempotence (clé « commande:motif ») → montant (5 à 50 €)
    → confirmation au-delà de 20 € (demander_confirmation(...)) → journaliser_geste(...).
    """
    raise NotImplementedError("TODO 4 : écrire create_voucher")


# ───────────── À partir d'ici : l'exécution des outils et la boucle (fournies, vues au module 05) ─────────────

OUTILS = {
    "search_customers": search_customers,
    "get_purchase_history": get_purchase_history,
    "create_voucher": create_voucher,
}


def executer_outil(appel: ToolUseBlock) -> ToolResultBlockParam:
    """Exécute un appel d'outil et construit le tool_result : erreur prévue → message pour Claude ; bug → trace pour toi."""
    print(f"[outil] {appel.name} {json.dumps(appel.input, ensure_ascii=False)}", file=sys.stderr)
    try:
        if appel.name not in OUTILS:
            raise ErreurOutil(f"Outil inconnu : {appel.name}. Outils disponibles : {', '.join(OUTILS)}.")
        resultat = OUTILS[appel.name](appel.input)
        return {"type": "tool_result", "tool_use_id": appel.id, "content": json.dumps(resultat, ensure_ascii=False)}
    except ErreurOutil as err:
        return {"type": "tool_result", "tool_use_id": appel.id, "content": str(err), "is_error": True}
    except Exception:
        traceback.print_exc()  # un bug : la trace est pour toi, pas pour le modèle
        return {
            "type": "tool_result",
            "tool_use_id": appel.id,
            "content": f"Erreur interne de l'outil {appel.name}. Ne réessaie pas : indique au conseiller qu'un problème technique empêche l'action.",
            "is_error": True,
        }


demande = " ".join(sys.argv[1:]).strip()
if not demande:
    print('Usage : pnpm ex 06 --py -- "La cliente Léa Moreau de Lyon attend sa corde depuis une semaine, fais-lui un geste."', file=sys.stderr)
    sys.exit(1)

if not TOOLS:
    raise NotImplementedError("TODO 1 : déclarer les trois outils dans TOOLS")

client = anthropic.Anthropic()
messages: list[MessageParam] = [{"role": "user", "content": demande}]

tour = 0
while True:
    tour += 1
    response = client.messages.create(model=MODEL, max_tokens=16000, system=SYSTEM, tools=TOOLS, messages=messages)

    if response.stop_reason == "max_tokens":
        print("Réponse tronquée (max_tokens atteint) : aucune action n'a été exécutée pour ce tour.", file=sys.stderr)
        sys.exit(2)
    if response.stop_reason == "refusal":
        raison = (response.stop_details and response.stop_details.explanation) or "aucune explication fournie"
        print(f"Claude a refusé de répondre ({raison}).", file=sys.stderr)
        sys.exit(3)
    if response.stop_reason != "tool_use":
        for block in response.content:
            if block.type == "text":
                print(block.text)
        sys.exit(0)
    if tour == MAX_TOURS:
        print(f"Plafond de {MAX_TOURS} tours atteint sans réponse finale.", file=sys.stderr)
        sys.exit(4)

    messages.append({"role": "assistant", "content": response.content})
    # Les appels sont exécutés un par un, dans l'ordre : deux confirmations ne doivent pas s'entremêler.
    resultats = [executer_outil(b) for b in response.content if b.type == "tool_use"]
    messages.append({"role": "user", "content": resultats})
