"""
Exemple 05 — une boucle d'outils bornée : enchaînement, appels parallèles et is_error.
Pour chiffrer une commande livrée, Claude doit d'abord lire la fiche produit (poids, prix),
puis demander les frais de port, dont un pour un pays non desservi (erreur exploitable).
Lancer : pnpm example 05 boucle-outils --py
"""
import os
import json
import sys

import anthropic
from anthropic.types import MessageParam, ToolParam, ToolResultBlockParam, ToolUseBlock
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")  # --modele opus|haiku pour changer

PRODUITS = {
    "CRD-DYN-98-60": {"name": "Corde dynamique 9,8 mm × 60 m", "price_eur": 149.0, "weight_kg": 3.7},
    "PAD-BLOC-120": {"name": "Crash pad Bloc 120", "price_eur": 189.0, "weight_kg": 6.5},
    "DEG-SPORT-6": {"name": "Dégaines Sport (lot de 6)", "price_eur": 64.9, "weight_kg": 0.6},
}
TARIFS = {
    "France": {"base_eur": 4.9, "per_kg_eur": 0.5, "delay": "2 à 4 jours ouvrés"},
    "Belgique": {"base_eur": 9.9, "per_kg_eur": 0.9, "delay": "4 à 6 jours ouvrés"},
    "Luxembourg": {"base_eur": 9.9, "per_kg_eur": 0.9, "delay": "4 à 6 jours ouvrés"},
    "Espagne": {"base_eur": 12.9, "per_kg_eur": 1.1, "delay": "5 à 7 jours ouvrés"},
    "Italie": {"base_eur": 12.9, "per_kg_eur": 1.1, "delay": "5 à 7 jours ouvrés"},
    "Suisse": {"base_eur": 14.9, "per_kg_eur": 1.2, "delay": "4 à 6 jours ouvrés, plus le dédouanement"},
}

TOOLS: list[ToolParam] = [
    {
        "name": "get_product",
        "description": "Renvoie la fiche d'un produit Cordée (nom, prix TTC en euros, poids en kg) à partir de sa référence. Utilise-le avant tout calcul de prix ou de frais de port.",
        "strict": True,
        "input_schema": {
            "type": "object",
            "properties": {"sku": {"type": "string", "description": "Référence produit, par exemple CRD-DYN-98-60."}},
            "required": ["sku"],
            "additionalProperties": False,
        },
    },
    {
        "name": "get_shipping_rate",
        "description": "Calcule les frais de port Cordée pour un pays et un poids total. Utilise-le pour toute question de livraison ; le poids vient des fiches produits.",
        "strict": True,
        "input_schema": {
            "type": "object",
            "properties": {
                "country": {"type": "string", "description": "Pays de livraison, en français (ex : France, Belgique)."},
                "weight_kg": {"type": "number", "description": "Poids total du colis en kilogrammes."},
            },
            "required": ["country", "weight_kg"],
            "additionalProperties": False,
        },
    },
]


def lancer_outil(nom: str, entree: dict) -> str:
    """Exécute un outil ; lève une exception au message exploitable en cas d'échec."""
    if nom == "get_product":
        produit = PRODUITS.get(entree["sku"])
        if produit is None:
            raise LookupError(f"Référence {entree['sku']} inconnue. Références valides : {', '.join(PRODUITS)}.")
        return json.dumps({"sku": entree["sku"], **produit}, ensure_ascii=False)
    if nom == "get_shipping_rate":
        tarif = TARIFS.get(entree["country"])
        if tarif is None:
            raise LookupError(
                f"Cordée ne livre pas vers ce pays (« {entree['country']} »). Pays desservis : {', '.join(TARIFS)}. "
                "Propose au client une adresse dans l'un de ces pays."
            )
        prix = round(tarif["base_eur"] + tarif["per_kg_eur"] * entree["weight_kg"], 2)
        return json.dumps({"country": entree["country"], "weight_kg": entree["weight_kg"], "shipping_eur": prix, "delay": tarif["delay"]}, ensure_ascii=False)
    raise ValueError(f"Outil inconnu : {nom}.")


def executer_outil(appel: ToolUseBlock) -> ToolResultBlockParam:
    try:
        content = lancer_outil(appel.name, appel.input)
        print(f"    ✓ {appel.name} {json.dumps(appel.input, ensure_ascii=False)}")
        return {"type": "tool_result", "tool_use_id": appel.id, "content": content}
    except Exception as err:
        print(f"    ✗ {appel.name} {json.dumps(appel.input, ensure_ascii=False)} → {err}")
        return {"type": "tool_result", "tool_use_id": appel.id, "content": str(err), "is_error": True}


MAX_TOURS = 6
client = anthropic.Anthropic()
messages: list[MessageParam] = [
    {
        "role": "user",
        "content": "J'habite à Bruxelles : combien me coûteraient deux cordes CRD-DYN-98-60, livraison comprise ? Et si je me faisais livrer chez ma sœur à Londres ?",
    },
]

for tour in range(1, MAX_TOURS + 1):
    response = client.messages.create(
        model=MODEL,
        max_tokens=16000,
        system="Tu es le conseiller de vente de Cordée. Vérifie prix et frais de port avec les outils, ne les invente jamais.",
        tools=TOOLS,
        messages=messages,
    )
    appels = [b for b in response.content if b.type == "tool_use"]
    print(f"Tour {tour} → stop_reason : {response.stop_reason}, {len(appels)} appel(s) d'outil")

    if response.stop_reason != "tool_use":
        print()
        for block in response.content:
            if block.type == "text":
                print(block.text)
        if response.stop_reason != "end_turn":
            print(f"(arrêt sur {response.stop_reason})")
        sys.exit(0)
    if tour == MAX_TOURS:
        break

    messages.append({"role": "assistant", "content": response.content})
    messages.append({"role": "user", "content": [executer_outil(a) for a in appels]})

print(f"Plafond de {MAX_TOURS} tours atteint sans réponse finale.")
sys.exit(4)
