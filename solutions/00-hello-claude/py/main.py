"""
Solution de référence — Exercice 00 (Hello Claude).
Essaie vraiment avant de lire ! pnpm verify 00 --py --solution pour la tester.
"""
import os
import sys

import anthropic

# Sonnet 5.5 par défaut ; `pnpm ex 00 --py --modele opus|haiku` change de modèle via CLAUDE_MODEL.
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")
# Tarifs en $ par million de tokens (entrée, sortie).
TARIFS = {
    "claude-opus-5-5": (4, 20),
    "claude-sonnet-5-5": (2, 10),
    "claude-haiku-5-5": (0.1, 0.5),
}

question = " ".join(sys.argv[1:]).strip()
if not question:
    print('Usage : pnpm ex 00 --py -- "ta question"', file=sys.stderr)
    sys.exit(1)

client = anthropic.Anthropic()
response = client.messages.create(
    model=MODEL,
    max_tokens=16000,
    messages=[{"role": "user", "content": question}],
)

for block in response.content:
    if block.type == "text":
        print(block.text)

usage = response.usage
prix_entree, prix_sortie = TARIFS.get(MODEL, TARIFS["claude-sonnet-5-5"])
cout = (usage.input_tokens * prix_entree + usage.output_tokens * prix_sortie) / 1_000_000
print(f"\n[tokens] entrée={usage.input_tokens} sortie={usage.output_tokens} coût={cout:.6f}$")
