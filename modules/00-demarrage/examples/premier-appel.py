"""
Exemple 00 — premier appel à l'API Claude.
Lancer : pnpm example 00 premier-appel --py
"""
import os

import anthropic

client = anthropic.Anthropic()  # lit ANTHROPIC_API_KEY dans l'environnement
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")  # --modele opus|haiku pour changer
TARIFS = {"claude-opus-5-5": (4, 20), "claude-sonnet-5-5": (2, 10), "claude-haiku-5-5": (0.1, 0.5)}

response = client.messages.create(
    model=MODEL,
    max_tokens=16000,
    messages=[{"role": "user", "content": "Donne-moi 3 conseils pour une première grande voie, en 3 lignes."}],
)

# content est une LISTE de blocs typés : on n'affiche que le texte.
for block in response.content:
    if block.type == "text":
        print(block.text)

print("\n--- Métadonnées ---")
print("modèle       :", response.model)
print("blocs reçus  :", ", ".join(b.type for b in response.content))
print("stop_reason  :", response.stop_reason)
print("tokens       :", response.usage.input_tokens, "en entrée,", response.usage.output_tokens, "en sortie")
prix_entree, prix_sortie = TARIFS.get(MODEL, TARIFS["claude-sonnet-5-5"])
cost = (response.usage.input_tokens * prix_entree + response.usage.output_tokens * prix_sortie) / 1_000_000
print(f"coût estimé  : {cost:.6f} $")
