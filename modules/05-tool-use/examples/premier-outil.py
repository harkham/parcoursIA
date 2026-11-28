"""
Exemple 05 — un aller-retour d'outil, décortiqué.
Claude demande le stock de deux produits, le programme exécute les demandes,
renvoie les résultats dans un seul message, puis Claude rédige la réponse.
Lancer : pnpm example 05 premier-outil --py
"""
import os
import json
import sys

import anthropic
from anthropic.types import MessageParam, ToolParam, ToolResultBlockParam
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")  # --modele opus|haiku pour changer

# Le « back-office » de l'exemple : un stock en mémoire.
STOCK = {
    "CRD-DYN-98-60": {"name": "Corde dynamique 9,8 mm × 60 m", "quantity": 12, "restock_date": None},
    "PAD-BLOC-120": {"name": "Crash pad Bloc 120", "quantity": 0, "restock_date": "2026-12-03"},
    "CHA-GRIP-41": {"name": "Chaussons d'escalade Grip, pointure 41", "quantity": 3, "restock_date": None},
}

TOOLS: list[ToolParam] = [
    {
        "name": "get_stock",
        "description": (
            "Renvoie le stock disponible d'un produit Cordée à partir de sa référence (SKU), avec la date de "
            "réapprovisionnement s'il est épuisé. Utilise cet outil dès qu'une question porte sur la disponibilité d'un produit."
        ),
        "strict": True,
        "input_schema": {
            "type": "object",
            "properties": {"sku": {"type": "string", "description": "Référence produit, par exemple CRD-DYN-98-60."}},
            "required": ["sku"],
            "additionalProperties": False,
        },
    },
]

client = anthropic.Anthropic()
messages: list[MessageParam] = [
    {"role": "user", "content": "Avez-vous la corde CRD-DYN-98-60 et le crash pad PAD-BLOC-120 en stock ?"},
]

# ── Appel 1 : la question et les outils disponibles ──
response = client.messages.create(model=MODEL, max_tokens=16000, tools=TOOLS, messages=messages)
print("Appel 1 → stop_reason :", response.stop_reason)
print("  blocs reçus :", ", ".join(b.type for b in response.content))

if response.stop_reason != "tool_use":
    # Claude a répondu sans outil (c'est aussi ce que fait le faux serveur de --mock).
    for block in response.content:
        if block.type == "text":
            print(block.text)
    sys.exit(0)

# ── Exécution : un tool_result par tool_use, tous dans UN message user ──
messages.append({"role": "assistant", "content": response.content})  # la réponse COMPLÈTE, thinking compris
resultats: list[ToolResultBlockParam] = []
for block in response.content:
    if block.type != "tool_use":
        continue
    print(f"  demande {block.id} : {block.name} {json.dumps(block.input, ensure_ascii=False)}")
    sku = block.input["sku"]
    produit = STOCK.get(sku)
    if produit:
        resultats.append({"type": "tool_result", "tool_use_id": block.id, "content": json.dumps({"sku": sku, **produit}, ensure_ascii=False)})
    else:
        resultats.append({"type": "tool_result", "tool_use_id": block.id, "content": f"Référence {sku} inconnue au catalogue.", "is_error": True})
messages.append({"role": "user", "content": resultats})
print("\nMessage user renvoyé :\n" + json.dumps(messages[-1], ensure_ascii=False, indent=2))

# ── Appel 2 : l'historique complet, résultats compris ──
suite = client.messages.create(model=MODEL, max_tokens=16000, tools=TOOLS, messages=messages)
print(f"\nAppel 2 → stop_reason : {suite.stop_reason}\n")
for block in suite.content:
    if block.type == "text":
        print(block.text)
if suite.stop_reason == "tool_use":
    print("(Claude demande encore un outil : il faut une boucle, voir l'exemple boucle-outils.)")
