"""
Outillage du banc d'essai (fourni, rien à modifier) : jeu de données, tarifs, arguments,
écriture des fichiers et rendu Markdown du rapport.

Le jeu de données est lu dans le dossier courant (data/dataset.jsonl) : `pnpm ex 10 --py`
et les tests lancent le programme depuis le dossier de l'exercice.

Les structures sont des dict, avec les clés de out/eval.json :
- un mail (ligne du jeu de données) : id, de, objet, corps, categorie (attendue), difficulte ;
- un exemple évalué : id, attendue, predite, resume, score_resume (1 à 5 ou None), justification (ou None) ;
- une erreur : id, etape ("tri" ou "juge"), raison.
"""
import json
import os
import sys
from typing import Any, Literal

CATEGORIES = ["commande", "retour", "reclamation", "question_produit", "partenariat", "spam", "autre"]
Categorie = Literal["commande", "retour", "reclamation", "question_produit", "partenariat", "spam", "autre"]

# Prix en dollars par million de tokens : (entrée, sortie).
TARIFS: dict[str, tuple[float, float]] = {
    "claude-opus-5-5": (4, 20),
    "claude-sonnet-5-5": (2, 10),
    "claude-haiku-5-5": (0.10, 0.50),
}


def cout_appel(modele: str, usage: Any) -> float:
    """Coût d'un appel en dollars, d'après le modèle et le champ usage de la réponse."""
    entree, sortie = TARIFS[modele]
    return (usage.input_tokens * entree + usage.output_tokens * sortie) / 1_000_000


def charger_dataset(chemin: str = "data/dataset.jsonl") -> list[dict]:
    """Lit data/dataset.jsonl : un objet JSON par ligne, dans l'ordre du fichier."""
    with open(chemin, encoding="utf-8") as f:
        return [json.loads(ligne) for ligne in f if ligne.strip()]


def formater_mail(mail: dict) -> str:
    """Le mail mis en forme pour un message user, entre balises : c'est une donnée, pas une consigne."""
    return f'<mail id="{mail["id"]}">\nDe : {mail["de"]}\nObjet : {mail["objet"]}\n\n{mail["corps"]}\n</mail>'


def lire_arguments(argv: list[str]) -> tuple[float | None, str]:
    """Arguments : [--seuil 0.8] [--modele claude-haiku-5-5]. Quitte avec le code 1 si l'usage est incorrect."""
    usage = f"Usage : pnpm ex 10 --py [-- --seuil 0.8] [--modele {'|'.join(TARIFS)}]"
    seuil: float | None = None
    modele = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")
    i = 0
    while i < len(argv):
        valeur = argv[i + 1] if i + 1 < len(argv) else None
        if argv[i] == "--seuil" and valeur is not None and valeur.replace(".", "", 1).isdigit() and float(valeur) <= 1:
            seuil = float(valeur)
            i += 2
        elif argv[i] == "--modele" and valeur in TARIFS:
            modele = valeur
            i += 2
        else:
            print(f"Argument invalide : {argv[i]} {valeur or ''}\n{usage}", file=sys.stderr)
            sys.exit(1)
    return seuil, modele


def ecrire_fichier(chemin: str, contenu: str) -> None:
    os.makedirs(os.path.dirname(chemin), exist_ok=True)
    with open(chemin, "w", encoding="utf-8") as f:
        f.write(contenu)


def _pct(x: float | None) -> str:
    return "–" if x is None else f"{x * 100:.1f} %".replace(".", ",")


def _dollars(x: float) -> str:
    return f"{x:.4f} $".replace(".", ",")


def rapport_markdown(r: dict) -> str:
    """Le rapport lisible (out/eval.md), construit à partir du contenu de out/eval.json."""
    verdict = "pas de seuil" if r["seuil"] is None else f"seuil : {_pct(r['seuil'])} → {'réussi' if r['reussi'] else 'ÉCHEC'}"
    moyenne = r["resumes"]["score_moyen"]
    lignes = [
        "# Banc d'essai du trieur",
        "",
        f"- Modèle évalué : {r['modele']} (juge : {r['juge']})",
        f"- Exemples : {r['n_exemples']} (évalués : {r['n_evalues']}, erreurs : {len(r['erreurs'])})",
        f"- **Exactitude : {_pct(r['exactitude'])}** ({verdict})",
        f"- Résumés : {'–' if moyenne is None else f'{moyenne:.2f}'.replace('.', ',')} / 5 en moyenne",
        f"- Coût de l'évaluation : {_dollars(r['cout']['total'])} "
        f"(classifieur {_dollars(r['cout']['classifieur'])}, juge {_dollars(r['cout']['juge'])})",
        "",
        "## Par catégorie",
        "",
        "| Catégorie | Précision | Rappel | Support |",
        "|---|---|---|---|",
    ]
    for c in CATEGORIES:
        m = r["par_categorie"][c]
        lignes.append(f"| {c} | {_pct(m['precision'])} | {_pct(m['rappel'])} | {m['support']} |")
    lignes += ["", "## Matrice de confusion (lignes : attendue, colonnes : prédite)", ""]
    lignes.append(f"| attendue \\ prédite | {' | '.join(CATEGORIES)} |")
    lignes.append("|---|" + "|".join("---" for _ in CATEGORIES) + "|")
    for a in CATEGORIES:
        lignes.append(f"| {a} | {' | '.join(str(r['matrice_confusion'][a][p]) for p in CATEGORIES)} |")
    mal_classes = [e for e in r["exemples"] if e["attendue"] != e["predite"]]
    lignes += ["", f"## Erreurs de classement ({len(mal_classes)})", ""]
    lignes += [f"- {e['id']} : attendue {e['attendue']}, prédite {e['predite']}" for e in mal_classes]
    faibles = [e for e in r["exemples"] if e["score_resume"] is not None and e["score_resume"] <= 2]
    lignes += ["", f"## Résumés notés 2 ou moins ({len(faibles)})", ""]
    lignes += [f"- {e['id']} ({e['score_resume']}/5) : {e['justification']}" for e in faibles]
    if r["erreurs"]:
        lignes += ["", f"## Erreurs d'exécution ({len(r['erreurs'])})", ""]
        lignes += [f"- {e['id']} ({e['etape']}) : {e['raison']}" for e in r["erreurs"]]
    return "\n".join(lignes) + "\n"
