"""
Exemple 06 — tool search : beaucoup d'outils, peu chargés.
Deux outils CRM restent chargés ; dix autres (logistique, stock, compta…) sont déclarés avec defer_loading.
Claude cherche ceux dont il a besoin avec l'outil serveur tool_search_tool_bm25, puis les appelle.
Le programme affiche les recherches, les outils découverts et les appels.
Lancer : pnpm example 06 recherche-outils --py
"""
import os
import json

import anthropic
from anthropic.types import MessageParam, ToolParam, ToolResultBlockParam, ToolUnionParam, ToolUseBlock
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")  # --modele opus|haiku pour changer


def outil(name: str, description: str, argument: str, aide: str) -> ToolParam:
    """Fabrique un outil client à un seul argument texte (pour garder l'exemple court)."""
    return {
        "name": name,
        "description": description,
        "strict": True,
        "input_schema": {
            "type": "object",
            "properties": {argument: {"type": "string", "description": aide}},
            "required": [argument],
            "additionalProperties": False,
        },
    }


charges = [
    outil("search_customers", "Recherche des clients du CRM par nom, e-mail ou ville. Renvoie identifiant, nom et ville. Utilise-le dès qu'un client est désigné par son nom.", "query", "Nom, e-mail ou ville."),
    outil("get_purchase_history", "Renvoie les commandes récentes d'un client et les gestes déjà accordés. Utilise-le avant toute décision commerciale.", "customer_id", "Identifiant client, forme CLI-0042."),
]
differes = [
    outil("compute_shipping_rate", "Calcule les frais de port d'un colis selon le pays de destination et le poids (format « Belgique;6.5 »). Utilise-le pour toute question de frais de livraison.", "destination_and_weight", "Pays et poids en kg séparés par un point-virgule, par exemple « Belgique;6.5 »."),
    outil("get_stock", "Renvoie le stock disponible d'un produit dans les entrepôts d'Annecy, et la date de réapprovisionnement s'il est épuisé.", "sku", "Référence produit, par exemple PAD-BLOC-120."),
    outil("get_supplier_lead_time", "Renvoie le délai de réapprovisionnement d'un fournisseur pour un produit.", "sku", "Référence produit."),
    outil("schedule_pickup", "Planifie l'enlèvement d'un colis retour chez le client par le transporteur.", "order_id", "Numéro de commande, forme CMD-1042."),
    outil("list_open_tickets", "Liste les tickets SAV encore ouverts d'un client.", "customer_id", "Identifiant client."),
    outil("export_accounting_entries", "Exporte les écritures comptables d'un mois pour la comptabilité.", "month", "Mois au format AAAA-MM."),
    outil("list_promotions", "Liste les promotions en cours dans une catégorie du catalogue.", "category", "Catégorie : escalade, randonnee, bivouac ou vetements."),
    outil("get_store_hours", "Renvoie les horaires d'ouverture du magasin d'usine d'Annecy pour une date.", "date", "Date au format AAAA-MM-JJ."),
    outil("translate_product_sheet", "Traduit la fiche d'un produit pour le site belge ou suisse.", "sku", "Référence produit."),
    outil("send_newsletter_test", "Envoie un test de la newsletter du mois à une adresse interne.", "email", "Adresse e-mail interne."),
]

TOOLS: list[ToolUnionParam] = [
    {"type": "tool_search_tool_bm25_20251119", "name": "tool_search_tool_bm25"},
    *charges,
    *({**o, "defer_loading": True} for o in differes),  # jamais tout différer : l'API le refuse
]


def executer(appel: ToolUseBlock) -> ToolResultBlockParam:
    """Implémentations factices : seules deux réponses sont réalistes, le reste renvoie un accusé de réception."""
    resultat: dict = {"info": f"Outil {appel.name} appelé (données d'exemple).", "input": appel.input}
    if appel.name == "compute_shipping_rate":
        resultat = {"destination_and_weight": appel.input["destination_and_weight"], "shipping_eur": 15.75, "delay": "4 à 6 jours ouvrés"}
    if appel.name == "get_stock":
        resultat = {"sku": appel.input["sku"], "quantity": 0, "restock_date": "2026-12-03"}
    return {"type": "tool_result", "tool_use_id": appel.id, "content": json.dumps(resultat, ensure_ascii=False)}


client = anthropic.Anthropic()
messages: list[MessageParam] = [
    {"role": "user", "content": "Combien coûterait l'envoi d'un colis de 6,5 kg en Belgique ? Et le crash pad PAD-BLOC-120 est-il en stock ?"},
]

for tour in range(1, 7):
    response = client.messages.create(model=MODEL, max_tokens=16000, tools=TOOLS, messages=messages)
    for block in response.content:
        if block.type == "server_tool_use":
            print(f"(recherche d'outils : {json.dumps(block.input, ensure_ascii=False)})")
        if block.type == "tool_search_tool_result" and block.content.type == "tool_search_tool_search_result":
            print(f"(outils découverts : {', '.join(r.tool_name for r in block.content.tool_references)})")
        if block.type == "tool_use":
            print(f"[outil] {block.name} {json.dumps(block.input, ensure_ascii=False)}")
    if response.stop_reason != "tool_use":
        print()
        for block in response.content:
            if block.type == "text":
                print(block.text)
        break
    # Les blocs de la recherche (server_tool_use, tool_search_tool_result) repartent tels quels dans response.content ;
    # on ne répond qu'aux tool_use de nos propres outils.
    messages.append({"role": "assistant", "content": response.content})
    appels = [b for b in response.content if b.type == "tool_use"]
    messages.append({"role": "user", "content": [executer(a) for a in appels]})
