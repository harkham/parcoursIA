"""
Exemple 08 — la sonde de cache : deux requêtes au même préfixe, l'une après l'autre,
et les quatre compteurs de usage pour chacune. La seconde doit lire le cache.
Avec --date, la date et l'heure sont ajoutées en tête du system : l'invalidateur silencieux classique.
Lancer : pnpm example 08 sonde-cache --py        puis : pnpm example 08 sonde-cache --py -- --date
"""
import os
import sys
from datetime import datetime
from pathlib import Path

import anthropic
from anthropic.types import TextBlockParam, Usage
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")  # --modele opus|haiku pour changer

avec_date = "--date" in sys.argv[1:]
cgv = Path("cgv.md").read_text(encoding="utf-8")


def system() -> list[TextBlockParam]:
    """Le system, reconstruit à chaque appel pour montrer ce que coûte une valeur qui change."""
    consigne = "Tu réponds aux questions des conseillers de Cordée à partir des CGV ci-dessous, en citant l'article."
    entete = f"Horodatage : {datetime.now().isoformat()}\n" if avec_date else ""  # ✗ change à chaque appel
    return [
        {"type": "text", "text": entete + consigne},
        {"type": "text", "text": cgv, "cache_control": {"type": "ephemeral"}},
    ]


client = anthropic.Anthropic()
questions = ["Un client suisse doit-il payer la TVA française ?", "Peut-on retourner un casque déjà porté ?"]
usages: list[Usage] = []

for question in questions:
    # Séquentiel : la seconde requête part après la réponse à la première, sinon elle ne peut rien lire.
    response = client.messages.create(
        model=MODEL,
        max_tokens=16000,
        output_config={"effort": "low"},
        system=system(),
        messages=[{"role": "user", "content": question}],
    )
    u = response.usage
    usages.append(u)
    print(
        f"{question}\n  entrée={u.input_tokens} écrits_cache={u.cache_creation_input_tokens or 0} "
        f"lus_cache={u.cache_read_input_tokens or 0} sortie={u.output_tokens}"
    )

lus = usages[1].cache_read_input_tokens or 0
if lus > 0:
    print(f"\n✓ La seconde requête a lu {lus} tokens depuis le cache.")
else:
    print("\n✗ Aucune lecture de cache sur la seconde requête.")
    if avec_date:
        print("  Normal : l'horodatage en tête du system change le préfixe à chaque appel. Relance sans --date.")
    else:
        print("  Cherche ce qui diffère entre les deux requêtes (ou : préfixe sous 512 tokens, ou faux serveur avec --mock).")
