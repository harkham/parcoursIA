"""
Solution de référence — Exercice 05 (Agent de suivi de commande).
Essaie vraiment avant de lire ! pnpm verify 05 --py --solution pour la tester.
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

# Les deux outils : un nom, une description qui dit QUOI et QUAND, un schéma JSON des arguments.
# strict: True garantit des arguments conformes au schéma (il exige additionalProperties: False).
TOOLS: list[ToolParam] = [
    {
        "name": "get_order",
        "description": (
            "Renvoie une commande Cordée : statut, date, articles, montants, mode de livraison, numéros de suivi des colis "
            "et note éventuelle (annulation, remboursement, paiement attendu, réapprovisionnement). "
            "Utilise cet outil dès que le client cite un numéro de commande (de la forme CMD-1234)."
        ),
        "strict": True,
        "input_schema": {
            "type": "object",
            "properties": {
                "order_id": {"type": "string", "description": "Numéro de commande, par exemple CMD-1042."},
            },
            "required": ["order_id"],
            "additionalProperties": False,
        },
    },
    {
        "name": "get_shipment",
        "description": (
            "Renvoie le suivi d'un colis : transporteur, statut, date de livraison estimée, note du transporteur "
            "(retard, adresse incomplète, point relais) et historique des événements. "
            "Utilise cet outil pour chaque numéro de suivi (champ tracking_numbers) d'une commande."
        ),
        "strict": True,
        "input_schema": {
            "type": "object",
            "properties": {
                "tracking_number": {"type": "string", "description": "Numéro de suivi du colis, par exemple CA-48219077."},
            },
            "required": ["tracking_number"],
            "additionalProperties": False,
        },
    },
]


def afficher_appel(appel: ToolUseBlock) -> None:
    """Signale un appel d'outil sur la sortie d'erreur (stdout reste réservé à la réponse finale)."""
    print(f"[outil] {appel.name} {json.dumps(appel.input, ensure_ascii=False)}", file=sys.stderr)


def lancer_outil(nom: str, entree: dict) -> str:
    """Exécute l'outil demandé. Lève une exception (avec un message utile au modèle) en cas d'échec."""
    if nom == "get_order":
        commande = trouver_commande(entree["order_id"])
        if commande is None:
            raise LookupError(
                f"Aucune commande {entree['order_id']}. Les numéros de commande ont la forme CMD-1234 : "
                "demande au client de vérifier le numéro dans son mail de confirmation."
            )
        return json.dumps(commande, ensure_ascii=False)
    if nom == "get_shipment":
        expedition = trouver_expedition(entree["tracking_number"])
        if expedition is None:
            raise LookupError(
                f"Aucun colis avec le numéro de suivi {entree['tracking_number']}. "
                "Utilise uniquement les numéros du champ tracking_numbers renvoyé par get_order."
            )
        return json.dumps(expedition, ensure_ascii=False)
    raise ValueError(f"Outil inconnu : {nom}. Outils disponibles : get_order, get_shipment.")


def executer_outil(appel: ToolUseBlock) -> ToolResultBlockParam:
    """Transforme un bloc tool_use en tool_result. Une erreur d'outil ne tue pas le programme : elle repart chez Claude."""
    afficher_appel(appel)
    try:
        return {"type": "tool_result", "tool_use_id": appel.id, "content": lancer_outil(appel.name, appel.input)}
    except Exception as err:  # volontairement large : quelle que soit l'erreur, Claude doit en être informé
        return {"type": "tool_result", "tool_use_id": appel.id, "content": str(err), "is_error": True}


question = " ".join(sys.argv[1:]).strip()
if not question:
    print('Usage : pnpm ex 05 --py -- "Où en est ma commande CMD-1042 ?"', file=sys.stderr)
    sys.exit(1)

client = anthropic.Anthropic()
# L'historique ne fait que s'allonger : on ajoute à la fin, on ne réécrit jamais un message déjà envoyé.
messages: list[MessageParam] = [{"role": "user", "content": question}]


def demander_a_claude():
    return client.messages.create(model=MODEL, max_tokens=16000, system=SYSTEM, tools=TOOLS, messages=messages)


response = demander_a_claude()
tours = 1

# Tant que Claude demande des outils : on exécute, on renvoie les résultats, on rappelle.
while response.stop_reason == "tool_use":
    if tours >= MAX_TOURS:
        print(f"Plafond de {MAX_TOURS} tours atteint sans réponse finale : la question est transmise à un conseiller.", file=sys.stderr)
        sys.exit(4)
    # 1. Le message assistant COMPLET, tel quel : thinking + text + tool_use.
    messages.append({"role": "assistant", "content": response.content})
    # 2. Un tool_result par tool_use, tous dans UN SEUL message user.
    appels = [b for b in response.content if b.type == "tool_use"]
    messages.append({"role": "user", "content": [executer_outil(a) for a in appels]})

    response = demander_a_claude()
    tours += 1

if response.stop_reason == "max_tokens":
    # Un tool_use coupé en plein milieu aurait une entrée incomplète : on n'exécute rien.
    print("Réponse tronquée (max_tokens atteint) : aucune action n'a été exécutée pour ce tour.", file=sys.stderr)
    sys.exit(2)
if response.stop_reason == "refusal":
    raison = (response.stop_details and response.stop_details.explanation) or "aucune explication fournie"
    print(f"Claude a refusé de répondre ({raison}). La question est transmise à un conseiller.", file=sys.stderr)
    sys.exit(3)

for block in response.content:
    if block.type == "text":
        print(block.text)
