"""
Exemple 09 — un document texte, des citations.
Envoie la charte du télétravail en bloc document (citations activées), pose une question,
puis affiche la réponse avec des renvois [1], [2]… et la liste des passages cités.
Lancer : pnpm example 09 document-cite --py [-- "ta question"]
"""
import os
import sys
from pathlib import Path

import anthropic
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")  # --modele opus|haiku pour changer

charte = Path("charte-teletravail.md").read_text(encoding="utf-8")
question = (
    " ".join(sys.argv[1:]).strip()
    or "Je suis au service client : combien de jours de télétravail puis-je prendre en décembre ?"
)

client = anthropic.Anthropic()
response = client.messages.create(
    model=MODEL,
    max_tokens=16000,
    messages=[
        {
            "role": "user",
            "content": [
                {
                    "type": "document",
                    "source": {"type": "text", "media_type": "text/plain", "data": charte},
                    "title": "Charte du télétravail",
                    "citations": {"enabled": True},
                },
                {"type": "text", "text": question},
            ],
        }
    ],
)

if response.stop_reason == "max_tokens":
    print("Réponse tronquée (max_tokens).", file=sys.stderr)
    sys.exit(2)
if response.stop_reason == "refusal":
    raison = (response.stop_details and response.stop_details.explanation) or "sans explication"
    print(f"Refus : {raison}", file=sys.stderr)
    sys.exit(3)

# La réponse arrive en plusieurs blocs text : on les recolle, en ajoutant un renvoi [n] après chaque bloc cité.
passages: list[str] = []
texte = ""
for block in response.content:
    if block.type != "text":
        continue
    texte += block.text
    for citation in block.citations or []:
        if citation.type != "char_location":  # document texte → positions en caractères
            continue
        passage = (
            f"{citation.document_title} (caractères {citation.start_char_index} à {citation.end_char_index}) : "
            f"« {citation.cited_text.strip()} »"
        )
        if passage not in passages:
            passages.append(passage)
        texte += f"[{passages.index(passage) + 1}]"

print(texte.strip())
print("\nPassages cités :")
if not passages:
    print("  (aucun)")
for i, passage in enumerate(passages, start=1):
    print(f"  [{i}] {passage}")
print(f"\n[tokens] entrée={response.usage.input_tokens} sortie={response.usage.output_tokens}")
