"""
Solution de référence — Exercice 08 (FAQ économique).
Essaie vraiment avant de lire ! pnpm verify 08 --py --solution pour la tester.
"""
import os
import sys
import time
from pathlib import Path

import anthropic
from anthropic.types import Message, TextBlockParam, Usage
from anthropic.types.message_create_params import MessageCreateParamsNonStreaming

MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")
# Tarifs d'Opus 5.5, en dollars par million de tokens.
TARIFS = {"claude-opus-5-5": (4, 20), "claude-sonnet-5-5": (2, 10), "claude-haiku-5-5": (0.1, 0.5)}
PRIX_ENTREE, PRIX_SORTIE = TARIFS.get(MODEL, TARIFS["claude-sonnet-5-5"])  # $ par million de tokens
PRIX_ECRITURE_CACHE = PRIX_ENTREE * 1.25  # cache de 5 minutes : 1,25 × l'entrée
PRIX_LECTURE_CACHE = {"claude-opus-5-5": 0.2, "claude-sonnet-5-5": 0.1, "claude-haiku-5-5": 0.01}.get(MODEL, 0.1)
REMISE_BATCH = 0.5  # la Batch API facture tous les tokens à 50 %, cache compris
POLL_INTERVAL_MS = int(os.environ.get("POLL_INTERVAL_MS", "10000"))

INSTRUCTIONS = """Tu es l'assistant interne du service client de Cordée. Les conseillers te posent des questions pendant qu'ils traitent une demande client.
- Réponds uniquement à partir du manuel ci-dessous, et cite la section qui fonde ta réponse (par exemple « § 4.2 »).
- Si le manuel ne permet pas de répondre, dis-le clairement et indique à qui transmettre la question (§ 11.2).
- Réponds en français, en 2 à 5 phrases, sans formule de politesse : le conseiller reformulera pour le client."""

batch = "--batch" in sys.argv[1:]
if not Path("data/manuel.md").exists() or not Path("data/questions.txt").exists():
    print("Fichiers introuvables : data/manuel.md et data/questions.txt sont attendus.", file=sys.stderr)
    sys.exit(1)
manuel = Path("data/manuel.md").read_text(encoding="utf-8")
questions = [ligne.strip() for ligne in Path("data/questions.txt").read_text(encoding="utf-8").split("\n") if ligne.strip()]

# Le préfixe commun à TOUTES les requêtes : instructions puis manuel, construit UNE fois.
# Le point de cache (cache_control) est posé sur le dernier bloc : tout ce qui précède est mis en cache.
# Rien de variable ici (date, numéro de question, identifiant) : un seul octet de différence et le cache est perdu.
SYSTEM: list[TextBlockParam] = [
    {"type": "text", "text": INSTRUCTIONS},
    {"type": "text", "text": manuel, "cache_control": {"type": "ephemeral"}},
]


def parametres(question: str) -> MessageCreateParamsNonStreaming:
    """Les paramètres d'une question : seul le message user change d'une question à l'autre."""
    return {
        "model": MODEL,
        "max_tokens": 16000,
        "output_config": {"effort": "low"},  # questions factuelles : effort bas, identique à chaque appel (à valider par une éval)
        "system": SYSTEM,
        "messages": [{"role": "user", "content": question}],
    }


total = {"entree": 0, "ecrits": 0, "lus": 0, "sortie": 0}


def compter(usage: Usage) -> None:
    total["entree"] += usage.input_tokens
    total["ecrits"] += usage.cache_creation_input_tokens or 0
    total["lus"] += usage.cache_read_input_tokens or 0
    total["sortie"] += usage.output_tokens


def afficher(question: str, message: Message | None, raison: str = "") -> None:
    """Affiche une question et sa réponse (ou la raison de son absence)."""
    print(f"## {question}")
    if message is not None and message.stop_reason not in ("refusal", "max_tokens"):
        for block in message.content:
            if block.type == "text":
                print(block.text)
    else:
        print(f"(pas de réponse : {message.stop_reason if message is not None else raison})")
    print()


def afficher_usage(numero: int, usage: Usage) -> None:
    print(
        f"[Q{numero}] entrée={usage.input_tokens} écrits_cache={usage.cache_creation_input_tokens or 0} "
        f"lus_cache={usage.cache_read_input_tokens or 0} sortie={usage.output_tokens}",
        file=sys.stderr,
    )


client = anthropic.Anthropic()

# 1. Compter AVANT d'envoyer : count_tokens mesure l'entrée sans lancer de génération.
par_question = client.messages.count_tokens(model=MODEL, system=SYSTEM, messages=[{"role": "user", "content": questions[0]}]).input_tokens
n = len(questions)
estime_sans_cache = par_question * n * PRIX_ENTREE / 1_000_000
estime_avec_cache = (par_question * PRIX_ECRITURE_CACHE + par_question * (n - 1) * PRIX_LECTURE_CACHE) / 1_000_000
print(
    f"[estimation] {par_question} tokens d'entrée par question, {n} questions : "
    f"entrée ≈ {estime_sans_cache:.4f}$ sans cache, ≈ {estime_avec_cache:.4f}$ avec cache\n"
)

facteur = 1.0
if not batch:
    # 2. Une question après l'autre : une entrée de cache n'est lisible qu'une fois la réponse précédente commencée.
    for i, question in enumerate(questions):
        response = client.messages.create(**parametres(question))
        compter(response.usage)
        afficher_usage(i + 1, response.usage)
        afficher(question, response)
else:
    # 2 bis. Batch API : toutes les questions dans un lot, traité de façon asynchrone, à moitié prix.
    def id_pour(i: int) -> str:
        return f"q{i + 1:02d}"

    lot = client.messages.batches.create(
        requests=[{"custom_id": id_pour(i), "params": parametres(question)} for i, question in enumerate(questions)]
    )
    if not getattr(lot, "processing_status", None):
        raise RuntimeError("Réponse inattendue de l'API : ce n'est pas un lot de messages.")
    print(f"Lot {lot.id} créé, sondage toutes les {POLL_INTERVAL_MS} ms…", file=sys.stderr)
    while lot.processing_status != "ended":
        time.sleep(POLL_INTERVAL_MS / 1000)
        lot = client.messages.batches.retrieve(lot.id)
    # Les résultats arrivent dans N'IMPORTE QUEL ordre : on les range par custom_id.
    resultats = {ligne.custom_id: ligne.result for ligne in client.messages.batches.results(lot.id)}
    for i, question in enumerate(questions):
        resultat = resultats.get(id_pour(i))
        if resultat is not None and resultat.type == "succeeded":
            compter(resultat.message.usage)
            afficher_usage(i + 1, resultat.message.usage)
            afficher(question, resultat.message)
        else:
            afficher(question, None, resultat.type if resultat is not None else "résultat absent")
    facteur = REMISE_BATCH

# 3. Le rapport : input_tokens ne compte QUE la partie non cachée ; le prompt complet = entrée + écrits + lus.
reel = (
    total["entree"] * PRIX_ENTREE + total["ecrits"] * PRIX_ECRITURE_CACHE + total["lus"] * PRIX_LECTURE_CACHE + total["sortie"] * PRIX_SORTIE
) / 1_000_000 * facteur
sans_cache = ((total["entree"] + total["ecrits"] + total["lus"]) * PRIX_ENTREE + total["sortie"] * PRIX_SORTIE) / 1_000_000 * facteur
economie = (1 - reel / sans_cache) * 100 if sans_cache > 0 else 0.0
if batch:
    print("[batch] remise de 50 % incluse dans les deux coûts ci-dessous")
print(f"[tokens] entrée={total['entree']} écrits_cache={total['ecrits']} lus_cache={total['lus']} sortie={total['sortie']}")
print(f"[coût] réel={reel:.6f}$ sans_cache={sans_cache:.6f}$ économie={economie:.1f}%")
