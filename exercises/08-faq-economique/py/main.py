"""
Exercice 08 — FAQ économique
Énoncé : modules/08-contexte-cache-couts/exercice.md (ou dans la plateforme : pnpm dev)

Lancer pour de vrai : pnpm ex 08 --py                 (les 10 questions de data/questions.txt, quelques centimes)
                      pnpm ex 08 --py -- --batch      (la même chose avec la Batch API : à moitié prix, résultat différé)
Vérifier            : pnpm verify 08 --py

Fourni : la lecture du manuel et des questions, les instructions, les tarifs, l'affichage.
À toi d'écrire : le préfixe mis en cache, le comptage préalable, les appels, le mode --batch et le rapport de coût.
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

# TODO 1 : le préfixe commun à TOUTES les requêtes, construit une seule fois.
#   Une liste de blocs texte : INSTRUCTIONS, puis le manuel complet, ce dernier bloc portant
#   "cache_control": {"type": "ephemeral"}. Rien de variable dedans (ni date, ni numéro, ni question).
SYSTEM: list[TextBlockParam] = []


# TODO 2 : les paramètres d'une question (réutilisés tels quels en mode --batch) :
#   model, max_tokens (16 000), system=SYSTEM, et un seul message user : la question.
def parametres(question: str) -> MessageCreateParamsNonStreaming:
    raise NotImplementedError(f"TODO 2 : construire les paramètres de la question « {question} »")


total = {"entree": 0, "ecrits": 0, "lus": 0, "sortie": 0}


# TODO 3 : additionner les QUATRE compteurs de usage dans total :
#   input_tokens, cache_creation_input_tokens, cache_read_input_tokens (ces deux-là peuvent valoir None), output_tokens.
def compter(usage: Usage) -> None:
    raise NotImplementedError("TODO 3 : additionner les compteurs de usage")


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

# TODO 4 : compter AVANT d'envoyer. Un seul appel à client.messages.count_tokens, avec le même modèle,
#   le même SYSTEM et la première question, puis une ligne sur stdout qui commence par « [estimation] »
#   et contient input_tokens (et, si tu veux, le coût d'entrée estimé avec et sans cache).

# TODO 5 : le mode normal (sans --batch). Pour chaque question, DANS L'ORDRE et UNE PAR UNE (pas de gather :
#   une entrée de cache n'est lisible qu'après le début de la réponse qui l'écrit) :
#   client.messages.create(**parametres(question)), puis compter, afficher_usage et afficher.

# TODO 6 : le mode --batch. Un lot (client.messages.batches.create) avec une requête par question
#   {"custom_id": "q01", "params": parametres(question)} ; sonde client.messages.batches.retrieve toutes les
#   POLL_INTERVAL_MS ms jusqu'à processing_status == "ended" ; lis client.messages.batches.results(id), range les
#   résultats par custom_id (ils arrivent dans n'importe quel ordre) et affiche-les dans l'ordre des questions.
#   Les coûts du rapport sont alors multipliés par REMISE_BATCH.

# TODO 7 : le rapport, les deux DERNIÈRES lignes de stdout :
#   [tokens] entrée=<n> écrits_cache=<n> lus_cache=<n> sortie=<n>
#   [coût] réel=<x>$ sans_cache=<y>$ économie=<z>%
#   réel       = entrée × PRIX_ENTREE + écrits × PRIX_ECRITURE_CACHE + lus × PRIX_LECTURE_CACHE + sortie × PRIX_SORTIE (par million)
#   sans_cache = (entrée + écrits + lus) × PRIX_ENTREE + sortie × PRIX_SORTIE (par million)
#   économie   = (1 − réel / sans_cache) × 100 ; x et y avec 6 décimales, z avec 1 décimale.

raise NotImplementedError("TODO 4 : compter les tokens, puis envoyer les questions")
