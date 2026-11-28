"""
Exemple 09 — contextual retrieval : situer chaque morceau dans son document avant de l'indexer.
Pour chaque section de la charte du télétravail, Claude écrit une ou deux phrases de contexte,
que l'on indexerait AVEC le morceau. Le document complet est mis en cache (cache_control) :
d'un appel à l'autre, seul le morceau change.
Lancer : pnpm example 09 contexte-morceaux --py
"""
import os
import re
from pathlib import Path

import anthropic
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")  # --modele opus|haiku pour changer

document = Path("charte-teletravail.md").read_text(encoding="utf-8")
morceaux = [bloc.strip() for bloc in re.split(r"^## ", document, flags=re.MULTILINE)[1:]]

client = anthropic.Anthropic()

for morceau in morceaux:
    response = client.messages.create(
        model=MODEL,
        max_tokens=16000,
        output_config={"effort": "low"},  # tâche courte et répétée sur tout le corpus : peu de réflexion suffit
        messages=[
            {
                "role": "user",
                "content": [
                    {
                        "type": "text",
                        "text": f"<document>\n{document}\n</document>",
                        "cache_control": {"type": "ephemeral"},  # préfixe identique à chaque appel : relu depuis le cache
                    },
                    {
                        "type": "text",
                        "text": (
                            f"Voici un morceau de ce document :\n<morceau>\n{morceau}\n</morceau>\n"
                            "Écris une ou deux phrases qui situent ce morceau dans l'ensemble du document, pour améliorer "
                            "sa recherche. Réponds uniquement par ces phrases."
                        ),
                    },
                ],
            }
        ],
    )

    contexte = "".join(b.text for b in response.content if b.type == "text").strip()
    usage = response.usage
    print(f"── {morceau.splitlines()[0]}")
    print(f"   contexte : {contexte}")
    print(
        f"   [tokens] entrée={usage.input_tokens} écrits en cache={usage.cache_creation_input_tokens or 0} "
        f"lus du cache={usage.cache_read_input_tokens or 0}\n"
    )
# À indexer ensuite : f"{contexte}\n{morceau}" (BM25 et/ou embeddings). Le morceau envoyé à Claude reste le texte d'origine.
