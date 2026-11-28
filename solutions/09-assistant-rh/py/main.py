"""
Solution de référence — Exercice 09 (Assistant RH).
Essaie vraiment avant de lire ! pnpm verify 09 --py --solution pour la tester.
"""
import os
import math
import re
import sys
from collections import Counter

import anthropic
from anthropic.types import ContentBlockParam, DocumentBlockParam, Message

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
        # Pour chaque morceau : terme → nombre d'occurrences (tf).
        self.frequences = [Counter(m.tokens) for m in morceaux]
        # Terme → nombre de morceaux qui le contiennent (df).
        self.nb_morceaux_avec: Counter[str] = Counter()
        for compte in self.frequences:
            self.nb_morceaux_avec.update(compte.keys())
        self.longueur_moyenne = sum(len(m.tokens) for m in morceaux) / len(morceaux)

    def idf(self, terme: str) -> float:
        """Rareté d'un terme : élevée s'il n'apparaît que dans peu de morceaux."""
        n = len(self.morceaux)
        df = self.nb_morceaux_avec[terme]
        return math.log(1 + (n - df + 0.5) / (df + 0.5))

    def rechercher(self, question: str) -> list[Resultat]:
        """Les morceaux de score > 0, du plus pertinent au moins pertinent (à score égal : ordre des morceaux)."""
        termes = dict.fromkeys(tokeniser(question))  # chaque terme compte une fois (ordre conservé)
        resultats: list[Resultat] = []
        for morceau, compte in zip(self.morceaux, self.frequences):
            normalisation = 1 - B + B * len(morceau.tokens) / self.longueur_moyenne
            score = 0.0
            for terme in termes:
                tf = compte[terme]
                if tf > 0:
                    score += self.idf(terme) * tf * (K1 + 1) / (tf + K1 * normalisation)
            if score > 0:
                resultats.append(Resultat(morceau, score))
        return sorted(resultats, key=lambda r: r.score, reverse=True)  # tri stable : les ex æquo gardent leur ordre


def selectionner(resultats: list[Resultat]) -> list[Morceau]:
    """Les morceaux à envoyer : au-dessus du seuil, TOP_K au maximum. On ne complète jamais avec du hors sujet."""
    return [r.morceau for r in resultats if r.score >= SCORE_MIN][:TOP_K]


def construire_contenu(morceaux: list[Morceau], question: str) -> list[ContentBlockParam]:
    """Le contenu du message user : un bloc document par morceau, puis la question, en dernier."""
    documents: list[DocumentBlockParam] = [
        {
            "type": "document",
            "source": {"type": "text", "media_type": "text/plain", "data": m.texte},
            "title": m.titre,  # repris dans chaque citation (document_title)
            "citations": {"enabled": True},  # sur tous les documents, ou sur aucun
        }
        for m in morceaux
    ]
    return [*documents, {"type": "text", "text": question}]


def afficher_reponse(response: Message, envoyes: list[Morceau]) -> None:
    """Affiche la réponse, puis une source par citation distincte, dans l'ordre d'apparition."""
    # Avec les citations, la réponse arrive découpée en plusieurs blocs text : on les recolle tels quels.
    blocs = [b for b in response.content if b.type == "text"]
    print("".join(b.text for b in blocs).strip())

    sources: dict[tuple[int, str], str] = {}  # clé : document + extrait, pour dédoublonner
    for bloc in blocs:
        for citation in bloc.citations or []:
            # Ces trois types de citations désignent un bloc document de la requête (document_index).
            if citation.type not in ("char_location", "page_location", "content_block_location"):
                continue
            titre = citation.document_title or (
                envoyes[citation.document_index].titre if citation.document_index < len(envoyes) else "document sans titre"
            )
            extrait = re.sub(r"\s+", " ", citation.cited_text).strip()
            sources.setdefault((citation.document_index, extrait), f"- {titre} : « {extrait} »")

    if not sources:
        print("\nSources : aucune citation")
        return
    print("\nSources :")
    for ligne in sources.values():
        print(ligne)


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

# 3. Génération : les morceaux en blocs document avec citations, puis la question.
client = anthropic.Anthropic()
response = client.messages.create(
    model=MODEL,
    max_tokens=16000,
    system=SYSTEM,
    messages=[{"role": "user", "content": construire_contenu(selection, question)}],
)

if response.stop_reason == "max_tokens":
    print("Réponse tronquée (max_tokens atteint) : relance avec une question plus précise.", file=sys.stderr)
    sys.exit(2)
if response.stop_reason == "refusal":
    raison = (response.stop_details and response.stop_details.explanation) or "aucune explication fournie"
    print(f"Claude a refusé de répondre ({raison}). Pose ta question au service RH.", file=sys.stderr)
    sys.exit(3)

# 4. Affichage : la réponse, puis les sources tirées des citations.
afficher_reponse(response, selection)
