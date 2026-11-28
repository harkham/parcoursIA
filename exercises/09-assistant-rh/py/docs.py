"""
Base documentaire RH de Cordée : chargement, découpage et tokenisation (fourni, rien à modifier).

Les fichiers sont lus dans le dossier courant (data/docs/*.md, par ordre alphabétique) :
`pnpm ex 09 --py` et les tests lancent le programme depuis le dossier de l'exercice.

Format d'un document : une ligne « # Titre », puis des sections « ## Titre de section ».
Chaque section devient un morceau (chunk) : c'est l'unité que l'on indexe, que l'on retrouve
et que l'on envoie à Claude.
"""
import re
import sys
import unicodedata
from dataclasses import dataclass
from pathlib import Path


@dataclass
class Morceau:
    id: str  # identifiant unique, ex : "notes-de-frais.md#2" (2e section du fichier)
    fichier: str
    document: str  # titre du document, ex : "Notes de frais et frais kilométriques"
    section: str  # titre de la section, ex : "Frais kilométriques"
    titre: str  # titre à afficher et à envoyer à Claude : "Document › Section"
    texte: str  # texte de la section, sans son titre : c'est lui qui part dans le bloc document
    tokens: list[str]  # termes indexés : titre du document + titre de section + texte, passés par tokeniser()


@dataclass
class Resultat:
    morceau: Morceau
    score: float


# Mots trop fréquents pour aider à la recherche (sans accents, comme après tokenisation).
MOTS_VIDES = set(
    (
        "a ai au aux avec ce ces cet cette comme dans de des du elle elles en est et etre il ils je la le les leur leurs "
        "lui ma mais me mes moi mon ne nos notre nous on ou par pas plus pour qu que qui sa se ses si son sont sur ta te "
        "tes toi ton tu un une vos votre vous combien comment quel quelle quels quelles quand quoi dois doit peut peux "
        "puis faut ont as suis fait faire"
    ).split()
)


def tokeniser(texte: str) -> list[str]:
    """
    Découpe un texte en termes comparables :
    minuscules, accents retirés, mots vides et lettres isolées écartés,
    puis une racinisation grossière : on retire le pluriel (s, x final) et on garde les 6 premières lettres.
    « kilomètres » et « kilométriques » deviennent tous les deux « kilome ».
    """
    normalise = texte.lower().replace("œ", "oe").replace("æ", "ae")
    normalise = "".join(c for c in unicodedata.normalize("NFD", normalise) if not unicodedata.combining(c))
    termes: list[str] = []
    for mot in re.split(r"[^a-z0-9]+", normalise):
        if len(mot) < 2 or mot in MOTS_VIDES:
            continue
        singulier = mot[:-1] if len(mot) > 3 and mot[-1] in "sx" else mot
        termes.append(singulier[:6])
    return termes


def charger_morceaux(dossier: str = "data/docs") -> list[Morceau]:
    """Lit tous les documents de data/docs (ordre alphabétique des fichiers) et les découpe par section."""
    morceaux: list[Morceau] = []
    for chemin in sorted(Path(dossier).glob("*.md")):
        contenu = chemin.read_text(encoding="utf-8")
        titre_doc = re.search(r"^# (.+)$", contenu, re.MULTILINE)
        document = titre_doc.group(1).strip() if titre_doc else chemin.name
        # Tout ce qui précède la première section (titre, ligne de version) n'est pas indexé.
        sections = re.split(r"^## ", contenu, flags=re.MULTILINE)[1:]
        for i, bloc in enumerate(sections, start=1):
            premiere_ligne, _, reste = bloc.partition("\n")
            section = premiere_ligne.strip()
            texte = reste.strip()
            morceaux.append(
                Morceau(
                    id=f"{chemin.name}#{i}",
                    fichier=chemin.name,
                    document=document,
                    section=section,
                    titre=f"{document} › {section}",
                    texte=texte,
                    tokens=tokeniser(f"{document} {section} {texte}"),
                )
            )
    return morceaux


def afficher_resultats(resultats: list[Resultat]) -> None:
    """Affiche les 5 meilleurs résultats de la recherche sur la sortie d'erreur (stdout reste réservé à la réponse)."""
    if not resultats:
        print("[recherche] aucun morceau ne contient les mots de la question", file=sys.stderr)
        return
    for r in resultats[:5]:
        print(f"[recherche] {r.score:.2f}  {r.morceau.titre}", file=sys.stderr)
