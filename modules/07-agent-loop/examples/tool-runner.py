"""
Exemple 07 — le même agent SAV que dans approbation.py, avec le Tool Runner du SDK (bêta).
Le SDK écrit la boucle : appel, exécution des outils, renvoi des résultats, arrêt.
Tu gardes la main par ses crochets : l'approbation dans la fonction de l'outil, un journal de chaque
tour avec generate_tool_call_response(), un plafond avec max_iterations, et la vérification du stop_reason final.
Lancer : pnpm example 07 tool-runner --py
"""
import os
import json
import sys

import anthropic
from anthropic import beta_tool
from anthropic.lib.tools import ToolError
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")  # --modele opus|haiku pour changer

COMMANDES = {
    "CMD-1047": {"client": "Léa Fontaine", "total_eur": 214.8, "statut": "livrée", "note": "Veste reçue avec une couture ouverte (photo jointe au ticket)."},
    "CMD-1051": {"client": "Marc Dubois", "total_eur": 64.9, "statut": "livrée", "note": ""},
}


def demander_accord(question: str) -> bool:
    print(f"\n⚠️  {question} Valider ? [o/N] ", end="", file=sys.stderr, flush=True)
    return sys.stdin.readline().strip().lower() == "o"


# Un outil = une fonction typée + sa docstring : le SDK en tire l'input_schema et valide l'entrée.
@beta_tool(strict=True)
def get_order(order_id: str) -> str:
    """Renvoie une commande (client, montant total, statut, note du SAV). Utilise-le avant toute décision.

    Args:
        order_id: Numéro de commande, par exemple CMD-1047.
    """
    commande = COMMANDES.get(order_id)
    if commande is None:
        raise ToolError(f"Aucune commande {order_id}.")  # tool_result is_error, avec ce message tel quel
    return json.dumps({"order_id": order_id, **commande}, ensure_ascii=False)


@beta_tool(strict=True)
def refund_order(order_id: str, amount_eur: float, reason: str) -> str:
    """Rembourse tout ou partie d'une commande. Action IRRÉVERSIBLE, validée par un opérateur humain avant exécution.
    N'appelle cet outil que si le remboursement est justifié par la commande et la demande du client.

    Args:
        order_id: Numéro de commande.
        amount_eur: Montant à rembourser, en euros.
        reason: Motif, en une phrase, montré à l'opérateur.
    """
    # L'approbation humaine se place DANS l'outil : le runner n'exécute rien d'autre que ce que tu écris ici.
    commande = COMMANDES.get(order_id)
    if commande is None:
        raise ToolError(f"Aucune commande {order_id} : remboursement impossible.")
    if amount_eur <= 0 or amount_eur > commande["total_eur"]:
        raise ToolError(f"Montant refusé : {amount_eur} € pour une commande de {commande['total_eur']} €.")
    if not demander_accord(f"Claude veut rembourser {amount_eur:.2f} € sur {order_id}. Motif : {reason}"):
        raise ToolError("Remboursement refusé par l'opérateur. Ne le propose plus : un conseiller recontacte le client sous 24 h.")
    return f"Remboursement de {amount_eur:.2f} € enregistré sur {order_id}."


client = anthropic.Anthropic()
runner = client.beta.messages.tool_runner(
    model=MODEL,
    max_tokens=16000,
    max_iterations=6,  # plafond d'appels à l'API : au-delà, la boucle s'arrête SANS erreur
    system="Tu es le conseiller SAV de Cordée. Vérifie la commande avant toute action. Réponds en français, en vouvoyant.",
    tools=[get_order, refund_order],
    messages=[
        {
            "role": "user",
            "content": "Bonjour, ma veste (commande CMD-1047) est arrivée avec une couture ouverte. Je voudrais être remboursée de la veste, 189 €.",
        }
    ],
    # Par défaut, ce SDK fait tourner la boucle sur un « message thread » (bêta) : le serveur garde la conversation
    # quelques minutes et chaque tour n'envoie que les nouveaux messages. thread=False renvoie tout l'historique.
)

tokens = 0
final = None
for message in runner:
    # Chaque réponse est rendue AVANT l'exécution de ses outils : c'est ici qu'on observe, trace ou intervient.
    tokens += message.usage.input_tokens + message.usage.output_tokens
    print(f"Tour → {message.stop_reason} ({tokens} tokens cumulés)")
    final = message
    # generate_tool_call_response() exécute les outils du tour QUEL QUE SOIT le stop_reason : on ne l'appelle que sur
    # tool_use (jamais sur max_tokens ou refusal, où l'entrée peut être coupée). Le runner réutilise ce résultat.
    if message.stop_reason != "tool_use":
        continue
    reponse = runner.generate_tool_call_response()
    contenu = reponse["content"] if reponse else []
    for bloc in contenu if isinstance(contenu, list) else []:
        if bloc["type"] == "tool_result":
            print(f"    {'✗' if bloc.get('is_error') else '✓'} {bloc['tool_use_id']}")

# Le runner s'arrête aussi sur max_tokens, refusal… et en silence sur max_iterations : vérifie toujours.
if final is not None:
    if final.stop_reason == "tool_use":
        print(f"Plafond de max_iterations atteint ({tokens} tokens).")
    elif final.stop_reason != "end_turn":
        print(f"Arrêt sur {final.stop_reason}.")
    for block in final.content:
        if block.type == "text":
            print(f"\n{block.text}")
