"""
Exercice 05 — Agent de suivi de commande
Énoncé : modules/05-tool-use/exercice.md (ou dans la plateforme : pnpm dev)

Lancer pour de vrai : pnpm ex 05 --py -- "Où en est ma commande CMD-1042 ?"
Vérifier            : pnpm verify 05 --py

Les données (data/orders.json, data/shipments.json) sont lues par commandes.py : tu n'as pas à y toucher.
"""
import os
import json
import sys

import anthropic
from anthropic.types import MessageParam, ToolParam, ToolResultBlockParam, ToolUseBlock

from commandes import trouver_commande, trouver_expedition

MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")
MAX_TOURS = 6  # nombre maximal d'appels à l'API pour une même question

SYSTEM = """Tu es l'assistant du service client de Cordée, boutique en ligne de matériel d'escalade et de randonnée basée à Annecy. Tu réponds aux questions des clients sur leurs commandes.
- Vérifie toujours avec les outils avant d'affirmer quoi que ce soit sur une commande ou un colis. N'invente jamais un statut, une date ou un numéro.
- Quand une commande a des numéros de suivi, consulte chaque expédition pour dire où en est le colis.
- Si un numéro est introuvable, dis-le simplement et demande au client de vérifier son mail de confirmation.
- Réponds en français, en vouvoyant le client, en quelques phrases claires. Écris les dates en toutes lettres (ex : « lundi 30 novembre »)."""

# TODO 1 : déclarer les deux outils, get_order (argument order_id) et get_shipment (argument tracking_number).
#          Pour chacun : name, description (ce que fait l'outil ET quand l'utiliser), input_schema
#          (type "object", properties, required, additionalProperties: False) et strict: True.
TOOLS: list[ToolParam] = []


def afficher_appel(appel: ToolUseBlock) -> None:
    """Signale un appel d'outil sur la sortie d'erreur (stdout reste réservé à la réponse finale)."""
    print(f"[outil] {appel.name} {json.dumps(appel.input, ensure_ascii=False)}", file=sys.stderr)


def executer_outil(appel: ToolUseBlock) -> ToolResultBlockParam:
    """Transforme un bloc tool_use en tool_result."""
    afficher_appel(appel)
    # TODO 2 : selon appel.name, appeler trouver_commande ou trouver_expedition avec l'argument de appel.input.
    #   - trouvé     → {"type": "tool_result", "tool_use_id": appel.id, "content": json.dumps(enregistrement, ensure_ascii=False)}
    #   - introuvable, outil inconnu ou exception → même bloc avec "is_error": True et un message
    #     qui cite l'identifiant demandé et dit à Claude quoi faire.
    raise NotImplementedError("TODO 2 : exécuter l'outil demandé et construire le tool_result")


question = " ".join(sys.argv[1:]).strip()
if not question:
    print('Usage : pnpm ex 05 --py -- "Où en est ma commande CMD-1042 ?"', file=sys.stderr)
    sys.exit(1)

client = anthropic.Anthropic()
messages: list[MessageParam] = [{"role": "user", "content": question}]

# TODO 3 : la boucle. Appelle Claude (model, max_tokens, system, tools, messages).
#   Tant que response.stop_reason == "tool_use" :
#     - si c'était le MAX_TOURS-ième appel : message contenant « plafond » sur stderr, sys.exit(4) ;
#     - ajoute TOUT response.content comme message assistant (blocs thinking compris) ;
#     - exécute chaque bloc tool_use avec executer_outil et ajoute TOUS les résultats dans UN SEUL message user ;
#     - rappelle Claude.

# TODO 4 : la fin.
#   - stop_reason "max_tokens" → message sur stderr, sys.exit(2) (n'exécute aucun outil de ce tour) ;
#   - stop_reason "refusal"    → message sur stderr (response.stop_details.explanation), sys.exit(3) ;
#   - sinon                    → affiche tous les blocs text de la réponse finale sur stdout.

raise NotImplementedError("TODO 3 : écrire la boucle d'outils")
