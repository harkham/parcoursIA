"""
Exemple 11 — évaluateur-optimiseur : un rédacteur écrit, un évaluateur juge, le rédacteur corrige.
Le rédacteur écrit la description d'une corde pour le site ; l'évaluateur vérifie trois critères
(exactitude par rapport à la fiche technique, longueur, ton) en sortie structurée. Tant qu'un critère
échoue, ses corrections repartent au rédacteur, dans la même conversation. Trois tours au plus.
Lancer : pnpm example 11 evaluateur-optimiseur --py
"""
import os
import anthropic
from anthropic.types import Message, MessageParam, TextBlock
from pydantic import BaseModel, ValidationError

client = anthropic.Anthropic()
MODELE = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")  # --modele opus|haiku pour changer
MAX_TOURS = 3

FICHE = """Corde dynamique Arête 9,5 mm × 70 m — simple, double et jumelée.
Poids : 58 g/m. Traitement déperlant gaine et âme (norme UIAA Water Repellent). Chutes UIAA : 7.
Marquage du milieu. Usages : grandes voies, terrain d'aventure, falaise. Prix : 229 €."""

CONSIGNES = """Tu rédiges les descriptions produits du site de Cordée (matériel d'escalade, Annecy).
Entre 60 et 90 mots, un seul paragraphe, ton chaleureux et concret, tutoiement. Uniquement des faits de la fiche fournie."""


class Criteres(BaseModel):
    exactitude: bool
    longueur: bool
    ton: bool


class Evaluation(BaseModel):
    criteres: Criteres
    corrections: list[str]


def texte_de(r: Message) -> str:
    return "\n".join(b.text for b in r.content if isinstance(b, TextBlock))


def evaluer(description: str) -> Evaluation | None:
    """L'évaluateur : un appel séparé, avec SES consignes. Il ne voit ni la conversation du rédacteur ni son raisonnement."""
    try:
        response = client.messages.parse(
            model=MODELE,
            max_tokens=16000,
            system=(
                "Tu évalues une description produit par rapport à sa fiche technique et aux consignes de rédaction. "
                "exactitude : chaque fait figure dans la fiche, rien n'est inventé. longueur : 60 à 90 mots. ton : chaleureux, tutoiement. "
                "corrections : une consigne précise par critère non respecté, liste vide sinon."
            ),
            output_format=Evaluation,
            messages=[
                {
                    "role": "user",
                    "content": f"<consignes>\n{CONSIGNES}\n</consignes>\n<fiche>\n{FICHE}\n</fiche>\n<description>\n{description}\n</description>",
                }
            ],
        )
    except ValidationError:
        return None  # sortie inexploitable
    return response.parsed_output  # None sur un refus


# Le rédacteur garde sa conversation : les corrections arrivent comme un nouveau message user.
messages: list[MessageParam] = [{"role": "user", "content": f"<fiche>\n{FICHE}\n</fiche>\n\nRédige la description de ce produit."}]

for tour in range(1, MAX_TOURS + 1):
    response = client.messages.create(model=MODELE, max_tokens=16000, system=CONSIGNES, messages=messages)
    if response.stop_reason != "end_turn":
        print(f"Arrêt : stop_reason {response.stop_reason}")
        break
    description = texte_de(response)
    print(f"\n── Version {tour} ({len(description.split())} mots)\n{description}")

    evaluation = evaluer(description)
    if evaluation is None:
        print("\nÉvaluation inexploitable : on garde cette version, à relire par un humain.")
        break
    print(f"Évaluation : {evaluation.criteres.model_dump()}")
    if all(evaluation.criteres.model_dump().values()):
        print("✔ Tous les critères sont respectés.")
        break
    if tour == MAX_TOURS:
        print(f"Plafond de {MAX_TOURS} tours atteint : la dernière version part en relecture humaine.")
        break
    messages.append({"role": "assistant", "content": response.content})  # la réponse complète, thinking compris
    corrections = "\n".join(f"- {c}" for c in evaluation.corrections)
    messages.append({"role": "user", "content": f"Corrige ta description selon ces remarques :\n{corrections}"})
