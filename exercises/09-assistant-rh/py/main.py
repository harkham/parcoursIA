"""
Exercice 09 — Assistant RH
Énoncé : modules/09-rag-documents/exercice.md (ou dans la plateforme : pnpm dev)

Lancer pour de vrai : pnpm ex 09 --py -- "Combien est remboursé un trajet en voiture personnelle ?"
Vérifier            : pnpm verify 09 --py

Le chargement et le découpage des documents (data/docs/*.md), la tokenisation et l'affichage
de la recherche sont fournis par docs.py : tu n'as pas à y toucher.
"""
import os
import math
import sys
from collections import Counter

import anthropic
from anthropic.types import ContentBlockParam, Message

from docs import Morceau, Resultat, afficher_resultats, charger_morceaux, tokeniser

MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")
K1 = 1.2  # saturation : au-delà de quelques occurrences, un terme de plus n'ajoute presque rien
B = 0.75  # normalisation par la longueur : un morceau long est pénalisé
TOP_K = 3  # nombre maximal de morceaux envoyés à Claude
SCORE_MIN = 4.0  # en dessous de ce score BM25, un morceau n'est pas jugé pertinent

SYSTEM = """Tu es l'assistant RH de Cordée, boutique en ligne de matériel d'escalade et de randonnée basée à Annecy (40 salariés). Tu réponds aux questions des salariés sur les règles internes de l'entreprise.
- Réponds uniquement à partir des documents fournis dans le message, jamais à partir de tes connaissances générales sur le droit du travail.
- Certains documents peuvent être hors sujet : ignore-les.
- Si les documents ne permettent pas de répondre, dis-le clairement (« Je ne trouve pas la réponse dans la documentation RH. ») et propose de contacter le service RH. N'invente jamais un montant, un délai ou une règle.
- Tutoie la personne, comme c'est l'usage chez Cordée. Réponds en quelques phrases, sans titre."""


class IndexBM25:
    """Index BM25 : construit une fois (indexation), interrogé à chaque question (recherche)."""

    def __init__(self, morceaux: list[Morceau]) -> None:
        self.morceaux = morceaux
        # TODO 1a : indexer les morceaux (les termes d'un morceau sont dans morceau.tokens) :
        #   - pour chaque morceau, le nombre d'occurrences de chaque terme (tf) : Counter(morceau.tokens) ;
        #   - pour chaque terme, le nombre de morceaux qui le contiennent (df) ;
        #   - la longueur moyenne d'un morceau, en nombre de termes (avgdl).

    def rechercher(self, question: str) -> list[Resultat]:
        """Les morceaux de score > 0, du plus pertinent au moins pertinent (à score égal : ordre des morceaux)."""
        # TODO 1b : le score BM25 de chaque morceau, avec les termes DISTINCTS de tokeniser(question) :
        #   idf(t)   = ln(1 + (N - df(t) + 0.5) / (df(t) + 0.5))                 N = nombre de morceaux
        #   score(d) = Σ idf(t) × tf × (K1 + 1) / (tf + K1 × (1 - B + B × |d| / avgdl))   |d| = nombre de termes de d
        #   Garde les morceaux de score > 0 (Resultat(morceau, score)) et trie-les par score décroissant.
        raise NotImplementedError("TODO 1 : écrire l'index BM25 (constructeur et rechercher)")


def selectionner(resultats: list[Resultat]) -> list[Morceau]:
    """Les morceaux à envoyer à Claude."""
    # TODO 2 : garder les résultats dont le score est >= SCORE_MIN, au plus TOP_K, et renvoyer leurs morceaux.
    #          S'il n'en reste que 1 ou 2, on n'en ajoute pas d'autres pour arriver à 3.
    raise NotImplementedError("TODO 2 : appliquer le seuil et garder les TOP_K meilleurs morceaux")


def construire_contenu(morceaux: list[Morceau], question: str) -> list[ContentBlockParam]:
    """Le contenu du message user : un bloc document par morceau, puis la question."""
    # TODO 3a : pour chaque morceau, un bloc document :
    #   {"type": "document", "source": {"type": "text", "media_type": "text/plain", "data": morceau.texte},
    #    "title": morceau.titre, "citations": {"enabled": True}}
    #   puis, en dernier, un bloc {"type": "text", "text": question}.
    raise NotImplementedError("TODO 3 : construire les blocs document et la question")


def afficher_reponse(response: Message, envoyes: list[Morceau]) -> None:
    """Affiche la réponse, puis la section Sources construite à partir des citations."""
    # TODO 4 :
    #   - la réponse : le texte de TOUS les blocs text, recollés sans séparateur (avec les citations,
    #     une même phrase peut être coupée en plusieurs blocs) ;
    #   - une ligne vide, puis « Sources : » et une ligne par citation distincte (même document_index, même extrait),
    #     dans l'ordre d'apparition :  - <document_title> : « <cited_text> »
    #     (document_title absent → envoyes[document_index].titre ; espaces multiples et sauts de ligne de l'extrait → un espace)
    #   - aucune citation → la ligne « Sources : aucune citation ».
    raise NotImplementedError("TODO 4 : afficher la réponse et ses sources")


question = " ".join(sys.argv[1:]).strip()
if not question:
    print('Usage : pnpm ex 09 --py -- "Combien est remboursé un trajet en voiture personnelle ?"', file=sys.stderr)
    sys.exit(1)

# 1. Recherche : BM25 sur les sections des documents RH.
index = IndexBM25(charger_morceaux())
resultats = index.rechercher(question)
afficher_resultats(resultats)

# 2. Sélection : rien de pertinent → on ne dérange pas Claude, il risquerait d'inventer.
selection = selectionner(resultats)
if not selection:
    print("Je ne trouve aucun document sur ce sujet dans la documentation RH. Pose ta question au service RH (rh@cordee.example).")
    sys.exit(0)

# 3. Génération.
client = anthropic.Anthropic()
# TODO 3b : appeler Claude (model, max_tokens, system, un seul message user dont le contenu est
#           construire_contenu(selection, question)). Pas de output_config : incompatible avec les citations.
#   - stop_reason "max_tokens" → message sur stderr, sys.exit(2) ;
#   - stop_reason "refusal"    → message sur stderr (response.stop_details.explanation), sys.exit(3) ;
#   - sinon                    → afficher_reponse(response, selection).
raise NotImplementedError("TODO 3 : appeler Claude avec les documents")
