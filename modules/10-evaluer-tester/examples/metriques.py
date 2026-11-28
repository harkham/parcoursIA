"""
Exemple 10 — les métriques d'un classifieur, et la comparaison de deux modèles.
À partir des prédictions de deux modèles sur les mêmes 16 mails : exactitude, base « classe majoritaire »,
précision / rappel / F1 par catégorie, matrice de confusion, puis comparaison appariée et ordre de grandeur du bruit.
Aucun appel à l'API.
Lancer : pnpm example 10 metriques --py
"""
import math

CATEGORIES = ["commande", "retour", "reclamation", "spam"]

# Étiquettes attendues (vérité terrain) et prédictions de deux modèles, mail par mail.
ATTENDUES = ["commande"] * 6 + ["retour"] * 4 + ["reclamation"] * 3 + ["spam"] * 3
MODELE_A = ["commande", "commande", "commande", "commande", "commande", "retour", "retour", "retour", "commande", "retour", "reclamation", "retour", "reclamation", "spam", "spam", "commande"]
MODELE_B = ["commande", "commande", "commande", "commande", "commande", "commande", "retour", "retour", "retour", "retour", "reclamation", "commande", "reclamation", "spam", "spam", "spam"]


def pct(x: float | None) -> str:
    return "  –  " if x is None else f"{x * 100:3.0f} %"


def rapport(nom: str, predites: list[str]) -> float:
    n = len(ATTENDUES)
    matrice = {a: {p: 0 for p in CATEGORIES} for a in CATEGORIES}
    for a, p in zip(ATTENDUES, predites):
        matrice[a][p] += 1
    exactitude = sum(a == p for a, p in zip(ATTENDUES, predites)) / n

    print(f"\n=== {nom} : exactitude {pct(exactitude)}")
    print("catégorie      précision  rappel     F1   support")
    for c in CATEGORIES:
        vp = matrice[c][c]
        predits = sum(matrice[a][c] for a in CATEGORIES)
        support = sum(matrice[c].values())
        precision = vp / predits if predits else None
        rappel = vp / support if support else None
        f1 = 2 * precision * rappel / (precision + rappel) if precision and rappel else None
        print(f"{c:<14} {pct(precision)}    {pct(rappel)}  {pct(f1)}  {support:4d}")
    print(f"matrice (lignes : attendue, colonnes : prédite) : {' | '.join(CATEGORIES)}")
    for a in CATEGORIES:
        print(f"  {a:<12} {' '.join(f'{matrice[a][p]:3d}' for p in CATEGORIES)}")
    return exactitude


# Un classifieur qui répond toujours la catégorie la plus fréquente : le score à battre.
majoritaire = max(CATEGORIES, key=ATTENDUES.count)
print(f"Base « toujours {majoritaire} » : exactitude {pct(ATTENDUES.count(majoritaire) / len(ATTENDUES))}")

exactitude_a = rapport("Modèle A", MODELE_A)
exactitude_b = rapport("Modèle B", MODELE_B)

# Comparaison appariée : sur les MÊMES mails, qui a raison quand l'autre se trompe ?
seul_a = sum(1 for a, pa, pb in zip(ATTENDUES, MODELE_A, MODELE_B) if pa == a and pb != a)
seul_b = sum(1 for a, pa, pb in zip(ATTENDUES, MODELE_A, MODELE_B) if pb == a and pa != a)
bruit = 1 / math.sqrt(len(ATTENDUES))  # ordre de grandeur de l'incertitude sur une proportion
print(f"\nComparaison appariée : B corrige {seul_b} erreur(s) de A, A corrige {seul_a} erreur(s) de B.")
print(f"Écart d'exactitude : {(exactitude_b - exactitude_a) * 100:.1f} points ; bruit de l'ordre de ±{bruit * 100:.0f} points avec {len(ATTENDUES)} mails.")
print(
    "→ Écart sous le bruit : agrandis le jeu ou répète les passes avant de conclure."
    if abs(exactitude_b - exactitude_a) < bruit
    else "→ Écart au-dessus du bruit."
)
