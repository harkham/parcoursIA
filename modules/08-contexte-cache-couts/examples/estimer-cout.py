"""
Exemple 08 — compter avant d'envoyer.
count_tokens mesure l'entrée d'une requête sans lancer de génération. On en déduit le coût
d'entrée d'un traitement de 200 questions sur les CGV, sans cache, avec cache, puis en lot.
Lancer : pnpm example 08 estimer-cout --py
"""
import os
from pathlib import Path

import anthropic
from anthropic.types import TextBlockParam
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")  # --modele opus|haiku pour changer

QUESTIONS_PAR_JOUR = 200
PRIX_ENTREE, PRIX_ECRITURE_CACHE, PRIX_LECTURE_CACHE = 4, 5, 0.2  # $ par million de tokens, Opus 5.5

cgv = Path("cgv.md").read_text(encoding="utf-8")
SYSTEM: list[TextBlockParam] = [
    {"type": "text", "text": "Tu réponds aux questions des conseillers de Cordée à partir des CGV ci-dessous, en citant l'article."},
    {"type": "text", "text": cgv, "cache_control": {"type": "ephemeral"}},
]

client = anthropic.Anthropic()

# Deux mesures : la question seule, puis la question avec les CGV. La différence, c'est le poids du document.
question = "Un client suisse doit-il payer la TVA française ?"
seule = client.messages.count_tokens(model=MODEL, messages=[{"role": "user", "content": question}])
complete = client.messages.count_tokens(model=MODEL, system=SYSTEM, messages=[{"role": "user", "content": question}])
prefixe = complete.input_tokens - seule.input_tokens  # ce qui se répète d'une question à l'autre


def par_million(tokens: int, prix: float) -> float:
    return tokens * prix / 1_000_000


sans_cache = par_million(complete.input_tokens * QUESTIONS_PAR_JOUR, PRIX_ENTREE)
# Hypothèse : les questions arrivent à moins de 5 minutes d'intervalle, une seule écriture suffit.
avec_cache = (
    par_million(prefixe, PRIX_ECRITURE_CACHE)
    + par_million(prefixe * (QUESTIONS_PAR_JOUR - 1), PRIX_LECTURE_CACHE)
    + par_million(seule.input_tokens * QUESTIONS_PAR_JOUR, PRIX_ENTREE)
)

print(f"Question seule      : {seule.input_tokens} tokens")
print(f"Question + CGV      : {complete.input_tokens} tokens (préfixe répété : {prefixe})")
print(f"\nEntrée pour {QUESTIONS_PAR_JOUR} questions par jour (sortie non comprise) :")
print(f"  sans cache        : {sans_cache:.4f} $")
print(f"  avec cache        : {avec_cache:.4f} $ ({(1 - avec_cache / sans_cache) * 100:.0f} % de moins)")
print(f"  avec cache, en lot: {avec_cache * 0.5:.4f} $ (la Batch API divise tout par deux)")
if prefixe < 512:
    print("\n⚠️  Préfixe sous les 512 tokens : Opus 5.5 ne le mettra pas en cache (sans erreur).")
