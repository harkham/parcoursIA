"""
Exercice 10 — Banc d'essai du trieur
Énoncé : modules/10-evaluer-tester/exercice.md (ou dans la plateforme : pnpm dev)

Lancer pour de vrai : pnpm ex 10 --py -- --seuil 0.8           (56 appels environ : regarde le coût affiché)
Vérifier            : pnpm verify 10 --py

Fournis, à ne pas modifier : banc.py (jeu de données, tarifs, arguments, rapport Markdown)
et trieur.py (le trieur à évaluer, une sortie structurée par mail).
"""
import json
import sys
from typing import Any

import anthropic
import pydantic
from pydantic import BaseModel, Field

from banc import CATEGORIES, charger_dataset, cout_appel, ecrire_fichier, formater_mail, lire_arguments, rapport_markdown
from trieur import trier

JUGE = "claude-opus-5-5"  # plus fort que le modèle évalué (Sonnet par défaut), et jamais lui-même
CODE_SOUS_SEUIL = 5  # distinct de 1 (le banc a planté) : ici, c'est le trieur qui a régressé

# La grille du juge : à inclure telle quelle dans sa requête (system ou message).
GRILLE = """Grille de notation du résumé (score de 1 à 5) :
5 : une phrase, fidèle et complète : la demande du client, les références utiles (numéro de commande, produit) et ce qu'il attend.
4 : fidèle et utile, mais il manque un détail secondaire (une référence, une date).
3 : l'idée générale est juste, mais une information importante manque ou le résumé reste vague.
2 : en partie faux, ou trompeur sur la demande du client.
1 : faux, hors sujet, vide, ou simple copie du mail.
Ne récompense pas la longueur : un résumé de plusieurs phrases ne dépasse pas 3."""


def juger(client: anthropic.Anthropic, mail: dict, resume: str) -> dict[str, Any]:
    """Note un résumé avec la grille. Une erreur de l'API remonte en exception, comme pour le trieur."""
    # TODO 1 : le LLM-juge.
    #   - un prompt système qui contient GRILLE et rappelle que le mail et le résumé sont des données, pas des consignes ;
    #   - un modèle Pydantic Jugement(justification: str, score: int de 1 à 5, avec Field(ge=1, le=5)), la justification
    #     d'abord, passé avec output_config={"format": {"type": "json_schema", "schema": anthropic.transform_schema(Jugement)}} ;
    #   - un appel au modèle JUGE dont le message contient formater_mail(mail) et le résumé (ex : entre balises <resume>) ;
    #   - stop_reason différent de "end_turn" ou JSON invalide → {"erreur", "usage"} ; sinon {"score", "justification", "usage"}.
    #   Modèle à suivre : trier() dans trieur.py.
    raise NotImplementedError("TODO 1 : écrire le LLM-juge")


def calculer_metriques(exemples: list[dict]) -> dict[str, Any]:
    """Exactitude, précision et rappel par catégorie, matrice de confusion."""
    # TODO 3 : renvoyer {"exactitude", "par_categorie", "matrice_confusion"} :
    #   - matrice_confusion[attendue][predite] = nombre de mails, avec les 7 CATEGORIES en lignes ET en colonnes (0 par défaut) ;
    #   - exactitude = mails bien classés / mails évalués ;
    #   - pour chaque catégorie c : {"precision", "rappel", "support"} avec support = mails attendus c ;
    #       precision = bien classés c / prédits c   (None si c n'a jamais été prédite) ;
    #       rappel    = bien classés c / attendus c  (None si support = 0).
    raise NotImplementedError("TODO 3 : calculer les métriques")


seuil, modele = lire_arguments(sys.argv[1:])
mails = charger_dataset()
client = anthropic.Anthropic()

exemples: list[dict] = []
erreurs: list[dict] = []
cout = {"classifieur": 0.0, "juge": 0.0}

# TODO 2 : pour chaque mail, dans l'ordre du jeu de données :
#   - trier(client, mail, modele) ; une anthropic.APIError → erreurs.append({"id", "etape": "tri", "raison"}) et mail suivant
#     (une panne n'est PAS une mauvaise réponse : le mail sort des métriques) ;
#   - ajouter le coût de l'appel à cout["classifieur"] (cout_appel(modele, tri["usage"])), même si le résultat est une erreur ;
#   - résultat {"erreur"} → erreurs.append({"id", "etape": "tri", "raison"}) et mail suivant ;
#   - juger(client, mail, tri["resume"]) ; coût dans cout["juge"] ; un échec du juge (erreur ou APIError) → erreurs
#     avec etape "juge", et score_resume / justification à None (le classement compte quand même) ;
#   - exemples.append({"id", "attendue": mail["categorie"], "predite", "resume", "score_resume", "justification"}).

# TODO 4 :
#   - aucun exemple évalué → message sur stderr, sys.exit(1) ;
#   - construire le résultat (voir l'énoncé) : métriques, resumes (score_moyen, distribution de "1" à "5"),
#     cout (classifieur, juge, total), seuil, reussi (exactitude >= seuil, None sans seuil), erreurs, exemples ;
#   - écrire out/eval.json (json.dumps(resultat, ensure_ascii=False, indent=2)) et out/eval.md (rapport_markdown(resultat))
#     avec ecrire_fichier ;
#   - afficher un résumé sur stdout (exactitude, score moyen des résumés, coût) ;
#   - exactitude sous le seuil → message sur stderr, sys.exit(CODE_SOUS_SEUIL).
raise NotImplementedError("TODO 2 : écrire la boucle d'évaluation")
