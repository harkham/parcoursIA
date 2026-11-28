"""
Exemple 09 — un PDF téléversé une fois avec la Files API, puis cité page par page.
Téléverse livret-accueil.pdf, pose une question en référençant le file_id (citations activées),
affiche les citations page_location, puis supprime le fichier (il resterait stocké sinon).
Lancer : pnpm example 09 pdf-files-api --py [-- "ta question"]
"""
import os
import sys
from pathlib import Path

import anthropic
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")  # --modele opus|haiku pour changer

question = " ".join(sys.argv[1:]).strip() or "J'ai perdu mon badge : que dois-je faire, et qui contacter ?"

client = anthropic.Anthropic()

# 1. Téléversement : une seule fois, quel que soit le nombre de questions posées ensuite.
fichier = client.files.upload(
    file=("livret-accueil.pdf", Path("livret-accueil.pdf").read_bytes(), "application/pdf"),
)
print(f"Fichier téléversé : {fichier.id}\n")

try:
    # 2. Le document est référencé par son file_id : la requête ne transporte plus le PDF.
    response = client.messages.create(
        model=MODEL,
        max_tokens=16000,
        messages=[
            {
                "role": "user",
                "content": [
                    {
                        "type": "document",
                        "source": {"type": "file", "file_id": fichier.id},
                        "title": "Livret d'accueil",
                        "citations": {"enabled": True},
                    },
                    {"type": "text", "text": question},
                ],
            }
        ],
    )

    if response.stop_reason == "refusal":
        raison = (response.stop_details and response.stop_details.explanation) or "sans explication"
        print(f"Refus : {raison}", file=sys.stderr)
    else:
        texte = ""
        sources: list[str] = []
        for block in response.content:
            if block.type != "text":
                continue
            texte += block.text
            for citation in block.citations or []:
                # Un PDF est cité par pages (numérotées à partir de 1).
                if citation.type == "page_location":
                    source = f"p. {citation.start_page_number} à {citation.end_page_number} : « {citation.cited_text.strip()} »"
                    if source not in sources:
                        sources.append(source)
        print(texte.strip())
        print("\nSources :")
        print("\n".join(f"  - {s}" for s in sources) if sources else "  (aucune citation)")
finally:
    # 3. Les fichiers restent stockés jusqu'à leur suppression.
    client.files.delete(fichier.id)
    print(f"\nFichier {fichier.id} supprimé.")
