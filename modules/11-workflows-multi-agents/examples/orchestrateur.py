"""
Exemple 11 — orchestrateur-travailleurs : un modèle découpe le travail, d'autres l'exécutent, un dernier assemble.
Opus 5.5 planifie un guide d'achat (sortie structurée : les sections et leur consigne). Chaque section est
confiée à un travailleur Sonnet 5.5, en parallèle (trois à la fois au plus), puis Opus assemble le guide.
Contrairement à un workflow figé, c'est le modèle qui décide du découpage. Si le plan est inexploitable,
on se rabat sur un plan par défaut. Le coût est affiché par rôle.
Lancer : pnpm example 11 orchestrateur --py
"""
import os
import asyncio

import anthropic
from anthropic.types import Message, TextBlock, Usage
from pydantic import BaseModel, ValidationError
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")  # --modele opus|haiku pour changer

client = anthropic.AsyncAnthropic()
SUJET = "S'équiper pour sa première via ferrata dans les Alpes"
MAX_SECTIONS = 5
TARIFS = {"claude-opus-5-5": (4.0, 20.0), "claude-sonnet-5-5": (2.0, 10.0), "claude-haiku-5-5": (0.10, 0.50)}
cout_par_role: dict[str, float] = {}


def compter(role: str, modele: str, u: Usage) -> None:
    entree, sortie = TARIFS[modele]
    cout_par_role[role] = cout_par_role.get(role, 0.0) + (u.input_tokens * entree + u.output_tokens * sortie) / 1_000_000


def texte_de(r: Message) -> str:
    return "\n".join(b.text for b in r.content if isinstance(b, TextBlock))


class Section(BaseModel):
    titre: str
    consigne: str


class Plan(BaseModel):
    sections: list[Section]


PLAN_PAR_DEFAUT = [
    Section(titre="Le matériel indispensable", consigne="Baudrier, longe spécifique via ferrata avec absorbeur, casque : à quoi sert chaque pièce."),
    Section(titre="Bien choisir sa longe", consigne="Pourquoi une longe via ferrata normée et pas deux sangles : le rôle de l'absorbeur d'énergie."),
    Section(titre="Avant de partir", consigne="Vérifications du matériel, conditions, accompagnement par un guide pour une première fois."),
]


async def planifier() -> list[Section]:
    """1. L'orchestrateur planifie."""
    try:
        response = await client.messages.parse(
            model=MODEL,
            max_tokens=16000,
            system=(
                "Tu es rédacteur en chef du blog de Cordée (matériel d'escalade et de randonnée). Découpe le guide demandé "
                f"en 3 à {MAX_SECTIONS} sections indépendantes : un titre et une consigne précise pour le rédacteur de chaque section."
            ),
            output_format=Plan,
            messages=[{"role": "user", "content": f"Guide d'achat : {SUJET}"}],
        )
        compter("orchestrateur", MODEL, response.usage)
        sections = response.parsed_output.sections if response.parsed_output else []
        # Le schéma ne borne pas la taille d'une liste : on la vérifie dans le code.
        if len(sections) >= 2:
            return sections[:MAX_SECTIONS]
    except ValidationError:
        pass
    print("(plan inexploitable : plan par défaut)")
    return PLAN_PAR_DEFAUT


async def rediger(section: Section, limite: asyncio.Semaphore) -> str:
    """2. Un travailleur rédige UNE section, sans voir les autres : c'est ce qui permet le parallélisme."""
    async with limite:
        response = await client.messages.create(
            model="claude-haiku-5-5",  # travailleurs : le petit modèle suffit pour une sous-tâche ciblée
            max_tokens=16000,
            system="Tu rédiges une section d'un guide d'achat de Cordée : 80 à 120 mots, concret, tutoiement, sans marque ni prix.",
            messages=[{"role": "user", "content": f"Guide : {SUJET}\nSection : {section.titre}\nConsigne : {section.consigne}"}],
        )
    compter("travailleurs", "claude-haiku-5-5", response.usage)
    return f"## {section.titre}\n\n{texte_de(response)}"


async def main() -> None:
    sections = await planifier()
    print("Plan : " + " | ".join(s.titre for s in sections) + "\n")
    limite = asyncio.Semaphore(3)
    morceaux = await asyncio.gather(*(rediger(s, limite) for s in sections))

    # 3. L'orchestrateur assemble : introduction, transitions, cohérence d'ensemble.
    synthese = await client.messages.create(
        model=MODEL,
        max_tokens=16000,
        system="Tu assembles un guide d'achat du blog de Cordée : ajoute une courte introduction, harmonise le ton, supprime les redites. Garde les titres de section.",
        messages=[{"role": "user", "content": "<sections>\n" + "\n\n".join(morceaux) + "\n</sections>"}],
    )
    compter("orchestrateur", MODEL, synthese.usage)

    print(texte_de(synthese))
    print("\nCoût par rôle :")
    for role, cout in cout_par_role.items():
        print(f"  {role:<14} {cout:.6f} $")


asyncio.run(main())
