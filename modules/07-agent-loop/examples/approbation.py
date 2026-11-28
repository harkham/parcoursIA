"""
Exemple 07 — approbation humaine avant une action sensible.
L'agent du SAV peut consulter une commande librement, mais un remboursement (irréversible, de l'argent
qui sort) passe par deux barrières : une règle métier vérifiée par le code, PUIS un « oui » de l'opérateur.
Un refus n'est pas un plantage : il repart chez Claude en is_error, avec la conduite à tenir.
Lancer : pnpm example 07 approbation --py
"""
import os
import json
import sys

import anthropic
from anthropic.types import MessageParam, ToolParam, ToolResultBlockParam, ToolUseBlock
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")  # --modele opus|haiku pour changer

COMMANDES = {
    "CMD-1047": {"client": "Léa Fontaine", "total_eur": 214.8, "statut": "livrée", "note": "Veste reçue avec une couture ouverte (photo jointe au ticket)."},
    "CMD-1051": {"client": "Marc Dubois", "total_eur": 64.9, "statut": "livrée", "note": ""},
}

TOOLS: list[ToolParam] = [
    {
        "name": "get_order",
        "description": "Renvoie une commande (client, montant total, statut, note du SAV). Utilise-le avant toute décision.",
        "strict": True,
        "input_schema": {
            "type": "object",
            "properties": {"order_id": {"type": "string"}},
            "required": ["order_id"],
            "additionalProperties": False,
        },
    },
    {
        "name": "refund_order",
        "description": (
            "Rembourse tout ou partie d'une commande. Action IRRÉVERSIBLE, validée par un opérateur humain avant exécution. "
            "N'appelle cet outil que si le remboursement est justifié par la commande et la demande du client."
        ),
        "strict": True,
        "input_schema": {
            "type": "object",
            "properties": {
                "order_id": {"type": "string"},
                "amount_eur": {"type": "number", "description": "Montant à rembourser, en euros."},
                "reason": {"type": "string", "description": "Motif, en une phrase, montré à l'opérateur."},
            },
            "required": ["order_id", "amount_eur", "reason"],
            "additionalProperties": False,
        },
    },
]

SENSIBLES = {"refund_order"}  # les actions qui exigent un humain : celles qu'on ne peut pas défaire


def demander_accord(question: str) -> bool:
    print(f"\n⚠️  {question} Valider ? [o/N] ", end="", file=sys.stderr, flush=True)
    reponse = sys.stdin.readline()  # chaîne vide si l'entrée est fermée : on refuse par défaut
    return reponse.strip().lower() == "o"


def lancer_outil(appel: ToolUseBlock) -> str:
    entree = appel.input
    if appel.name == "get_order":
        commande = COMMANDES.get(entree["order_id"])
        if commande is None:
            raise LookupError(f"Aucune commande {entree['order_id']}.")
        return json.dumps({"order_id": entree["order_id"], **commande}, ensure_ascii=False)
    if appel.name == "refund_order":
        commande = COMMANDES.get(entree["order_id"])
        # Barrière 1 : la règle métier, vérifiée par le code (strict garantit la forme, pas le sens).
        if commande is None:
            raise LookupError(f"Aucune commande {entree['order_id']} : remboursement impossible.")
        montant = entree["amount_eur"]
        if montant <= 0 or montant > commande["total_eur"]:
            raise ValueError(f"Montant refusé : {montant} € pour une commande de {commande['total_eur']} €.")
        # Barrière 2 : l'humain, qui voit exactement ce qui va être exécuté.
        if not demander_accord(f"Claude veut rembourser {montant:.2f} € sur {entree['order_id']} ({commande['client']}). Motif : {entree['reason']}"):
            raise PermissionError("Remboursement refusé par l'opérateur. Ne le propose plus : indique au client qu'un conseiller le recontacte sous 24 h.")
        return f"Remboursement de {montant:.2f} € enregistré sur {entree['order_id']}."
    raise ValueError(f"Outil inconnu : {appel.name}.")


def executer_outil(appel: ToolUseBlock) -> ToolResultBlockParam:
    try:
        return {"type": "tool_result", "tool_use_id": appel.id, "content": lancer_outil(appel)}
    except Exception as err:
        return {"type": "tool_result", "tool_use_id": appel.id, "content": str(err), "is_error": True}


client = anthropic.Anthropic()
messages: list[MessageParam] = [
    {
        "role": "user",
        "content": "Bonjour, ma veste (commande CMD-1047) est arrivée avec une couture ouverte. Je voudrais être remboursée de la veste, 189 €.",
    },
]

for tour in range(1, 7):
    response = client.messages.create(
        model=MODEL,
        max_tokens=16000,
        system="Tu es le conseiller SAV de Cordée. Vérifie la commande avant toute action. Réponds en français, en vouvoyant.",
        tools=TOOLS,
        messages=messages,
    )
    if response.stop_reason != "tool_use":
        for block in response.content:
            if block.type == "text":
                print(f"\n{block.text}")
        if response.stop_reason != "end_turn":
            print(f"(arrêt sur {response.stop_reason})")
        sys.exit(0)
    messages.append({"role": "assistant", "content": response.content})
    # Les actions sensibles s'exécutent une par une (une question à la fois pour l'opérateur), jamais en parallèle.
    resultats: list[ToolResultBlockParam] = []
    for appel in (b for b in response.content if b.type == "tool_use"):
        print(f"[{'SENSIBLE' if appel.name in SENSIBLES else 'lecture'}] {appel.name} {json.dumps(appel.input, ensure_ascii=False)}")
        resultats.append(executer_outil(appel))
    messages.append({"role": "user", "content": resultats})

print("Plafond de 6 appels atteint.")
sys.exit(4)
