"""
Exemple 09 — BM25 à la main, sur quatre petits morceaux.
Affiche la rareté (idf) de chaque terme de la question, puis le score de chaque morceau :
on voit l'effet de la rareté, de la saturation et de la longueur. Aucun appel à l'API.
Lancer : pnpm example 09 bm25 --py [-- "ta question"]
"""
import math
import re
import sys
import unicodedata

K1 = 1.2  # saturation de la fréquence d'un terme
B = 0.75  # poids de la normalisation par la longueur

MORCEAUX = [
    "Frais kilométriques : la voiture personnelle est remboursée 0,42 € par kilomètre.",
    "Repas : un repas en déplacement est remboursé jusqu'à 20 €, sur justificatif.",
    "Télétravail : deux jours par semaine au maximum, indemnité de 2,50 € par jour.",
    "Véhicules de service : réserve la voiture partagée ou le fourgon dans l'agenda. "
    "La voiture personnelle reste le dernier recours, la voiture partagée est prioritaire.",
]

MOTS_VIDES = set("la le les de des du un une est par en au ou dans sur reste ma mon".split())


def tokeniser(texte: str) -> list[str]:
    """Minuscules, sans accents, sans mots vides ; pluriel retiré et 6 premières lettres gardées."""
    sans_accents = "".join(c for c in unicodedata.normalize("NFD", texte.lower()) if not unicodedata.combining(c))
    termes = []
    for mot in re.split(r"[^a-z0-9]+", sans_accents):
        if len(mot) > 1 and mot not in MOTS_VIDES:
            singulier = mot[:-1] if len(mot) > 3 and mot[-1] in "sx" else mot
            termes.append(singulier[:6])
    return termes


# Indexation : on tokenise chaque morceau une fois, on compte les documents qui contiennent chaque terme.
docs = [tokeniser(m) for m in MORCEAUX]
N = len(docs)
longueur_moyenne = sum(len(d) for d in docs) / N
df: dict[str, int] = {}
for d in docs:
    for terme in set(d):
        df[terme] = df.get(terme, 0) + 1


def idf(terme: str) -> float:
    n = df.get(terme, 0)
    return math.log(1 + (N - n + 0.5) / (n + 0.5))


# Recherche.
question = " ".join(sys.argv[1:]).strip() or "Combien est remboursée la voiture personnelle ?"
termes = list(dict.fromkeys(tokeniser(question)))
print(f"Question : {question}")
print(f"Termes   : {', '.join(termes)}   (N = {N} morceaux, longueur moyenne = {longueur_moyenne:.2f} termes)\n")

for terme in termes:
    print(f"  idf({terme}) = {idf(terme):.3f}   (présent dans {df.get(terme, 0)} morceau(x))")
print()

for i, d in enumerate(docs, start=1):
    normalisation = 1 - B + B * len(d) / longueur_moyenne
    score = 0.0
    details = []
    for terme in termes:
        tf = d.count(terme)
        if tf == 0:
            continue
        contribution = idf(terme) * tf * (K1 + 1) / (tf + K1 * normalisation)
        details.append(f"{terme} : tf={tf} → {contribution:.3f}")
        score += contribution
    print(f"D{i}  score = {score:.3f}   ({len(d)} termes)   {' ; '.join(details) or 'aucun terme commun'}")
    print(f"    « {MORCEAUX[i - 1]} »")
