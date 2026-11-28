"""
Solution de référence — Exercice 11 (Pipeline de réponse aux mails).
Essaie vraiment avant de lire ! pnpm verify 11 --py --solution pour la tester.
"""
import os
import asyncio
import sys

import anthropic
from anthropic.types import Message, TextBlock, Usage
from pydantic import BaseModel, ValidationError

from courrier import (
    SYSTEM_RELECTEUR,
    SYSTEM_ROUTEUR,
    SYSTEMS_REDACTEUR,
    TARIFS,
    Categorie,
    Mail,
    ResultatMail,
    afficher_resultat,
    ecrire_brouillon,
    ecrire_rapport,
    lister_mails,
)

MODELE_ROUTEUR = "claude-haiku-5-5"  # classer est une tâche simple : le petit modèle suffit (à mesurer, module 10)
MODELE_REDACTEUR = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")  # modèle principal ; --modele opus pour comparer
MODELE_RELECTEUR = MODELE_REDACTEUR  # le contrôle qualité garde le modèle principal
MAX_RELECTURES = 2
CONCURRENCE = 3  # mails traités en même temps, au plus


# Les deux sorties structurées du pipeline.
class Routage(BaseModel):
    categorie: Categorie


class Relecture(BaseModel):
    ok: bool
    problemes: list[str]


# Le schéma JSON envoyé dans output_config.format (pas de docstring sur les modèles : elle partirait dans le schéma).
FORMAT_ROUTAGE = {"type": "json_schema", "schema": anthropic.transform_schema(Routage)}
FORMAT_RELECTURE = {"type": "json_schema", "schema": anthropic.transform_schema(Relecture)}


class EchecEtape(Exception):
    """Un échec d'étape (refus, troncature, sortie vide) : il arrête le mail concerné, pas le pipeline."""


client = anthropic.AsyncAnthropic()

# ───────────────────────────── Comptage des tokens par modèle ─────────────────────────────

usage_par_modele: dict[str, dict[str, int]] = {}


def compter(modele: str, usage: Usage) -> None:
    """À appeler après CHAQUE réponse de l'API, réussie ou non : tout ce qui est généré est facturé."""
    u = usage_par_modele.setdefault(modele, {"appels": 0, "input_tokens": 0, "output_tokens": 0})
    u["appels"] += 1
    u["input_tokens"] += usage.input_tokens
    u["output_tokens"] += usage.output_tokens


def verifier_fin(response: Message, etape: str) -> None:
    """Vérifie stop_reason avant de lire le contenu : un refus ou une troncature n'est pas une réponse."""
    if response.stop_reason == "refusal":
        raison = (response.stop_details and response.stop_details.explanation) or "sans explication"
        raise EchecEtape(f"refus du {etape} ({raison})")
    if response.stop_reason == "max_tokens":
        raise EchecEtape(f"réponse du {etape} tronquée")


def lire_json[M: BaseModel](response: Message, modele: type[M], etape: str) -> M:
    """Lit une sortie structurée APRÈS verifier_fin, et la valide avec le modèle Pydantic.
    On n'utilise pas messages.parse : il lève une exception sur un JSON tronqué avant qu'on ait lu stop_reason."""
    texte = "".join(b.text for b in response.content if isinstance(b, TextBlock))
    try:
        return modele.model_validate_json(texte)
    except ValidationError as err:
        raise EchecEtape(f"sortie du {etape} non conforme au schéma") from err


# ───────────────────────────── Les trois étapes ─────────────────────────────


async def router(mail: Mail) -> Categorie:
    """Étape 1 : le routeur, sur Haiku, avec une sortie structurée."""
    response = await client.messages.create(
        model=MODELE_ROUTEUR,
        max_tokens=2000,  # une classification : la réponse tient en quelques tokens
        system=SYSTEM_ROUTEUR,
        output_config={"effort": "low", "format": FORMAT_ROUTAGE},
        messages=[{"role": "user", "content": f"<mail>\n{mail.texte}\n</mail>"}],
    )
    compter(MODELE_ROUTEUR, response.usage)
    verifier_fin(response, "routeur")
    return lire_json(response, Routage, "routeur").categorie


async def rediger(mail: Mail, categorie: Categorie, retour: tuple[str, list[str]] | None = None) -> str:
    """Étape 2 : le rédacteur spécialisé. Le system dépend de la catégorie ;
    les remarques éventuelles du relecteur vont dans le message user."""
    consigne = f"<mail>\n{mail.texte}\n</mail>\n\nRédige le brouillon de réponse à ce mail."
    if retour:
        brouillon_refuse, problemes = retour
        remarques = "\n".join(f"- {p}" for p in problemes)
        consigne += (
            f"\n\nUne première version a été refusée par le relecteur.\n"
            f"<brouillon_refuse>\n{brouillon_refuse}\n</brouillon_refuse>\n"
            f"<remarques>\n{remarques}\n</remarques>\n\n"
            "Réécris la réponse en corrigeant chacun de ces points, sans en introduire de nouveaux."
        )
    response = await client.messages.create(
        model=MODELE_REDACTEUR,
        max_tokens=16000,
        system=SYSTEMS_REDACTEUR[categorie],
        messages=[{"role": "user", "content": consigne}],
    )
    compter(MODELE_REDACTEUR, response.usage)
    verifier_fin(response, "rédacteur")
    texte = "\n".join(b.text for b in response.content if isinstance(b, TextBlock)).strip()
    if not texte:
        raise EchecEtape("le rédacteur n'a renvoyé aucun texte")
    return texte


async def relire(mail: Mail, brouillon: str) -> Relecture:
    """Étape 3 : le relecteur compare le brouillon à la charte et renvoie un verdict structuré."""
    response = await client.messages.create(
        model=MODELE_RELECTEUR,
        max_tokens=16000,
        system=SYSTEM_RELECTEUR,
        output_config={"format": FORMAT_RELECTURE},
        messages=[{"role": "user", "content": f"<mail>\n{mail.texte}\n</mail>\n\n<brouillon>\n{brouillon}\n</brouillon>"}],
    )
    compter(MODELE_RELECTEUR, response.usage)
    verifier_fin(response, "relecteur")
    return lire_json(response, Relecture, "relecteur")


# ───────────────────────────── Le workflow d'un mail ─────────────────────────────


async def traiter_mail(mail: Mail) -> ResultatMail:
    """Chaînage : routeur → rédacteur → relecteur, avec au plus MAX_RELECTURES relectures (évaluateur-optimiseur)."""
    categorie = await router(mail)
    brouillon = await rediger(mail, categorie)
    verdict = await relire(mail, brouillon)
    relectures = 1

    while not verdict.ok and relectures < MAX_RELECTURES:
        brouillon = await rediger(mail, categorie, (brouillon, verdict.problemes))
        verdict = await relire(mail, brouillon)
        relectures += 1

    # Refusé au dernier tour : on garde le brouillon, mais il est signalé pour un conseiller.
    ecrire_brouillon(mail, brouillon)
    return {"fichier": mail.fichier, "statut": "ok", "categorie": categorie, "relectures": relectures, "valide": verdict.ok}


async def traiter_sans_planter(mail: Mail, limite: asyncio.Semaphore) -> ResultatMail:
    """Concurrence bornée (le sémaphore) et isolation des échecs : une exception devient une ligne « echec »."""
    async with limite:
        try:
            resultat = await traiter_mail(mail)
        except Exception as err:  # frontière d'un mail : on rattrape tout pour ne pas faire tomber le lot
            resultat = {"fichier": mail.fichier, "statut": "echec", "erreur": str(err) or type(err).__name__}
    afficher_resultat(resultat)
    return resultat


# ───────────────────────────── Programme principal ─────────────────────────────


async def main() -> int:
    try:
        mails = lister_mails(sys.argv[1:])
    except ValueError as err:
        print(err, file=sys.stderr)
        print("Usage : pnpm ex 11 --py [-- fichier.txt ...]", file=sys.stderr)
        return 1

    print(f"{len(mails)} mail(s) à traiter, {CONCURRENCE} à la fois au plus.\n")
    limite = asyncio.Semaphore(CONCURRENCE)
    # gather garde l'ordre des tâches : le rapport suit l'ordre des fichiers.
    resultats = await asyncio.gather(*(traiter_sans_planter(m, limite) for m in mails))

    modeles: dict[str, dict[str, float]] = {}
    cout_total = 0.0
    for modele, u in usage_par_modele.items():
        tarif = TARIFS[modele]
        cout = (u["input_tokens"] * tarif["entree"] + u["output_tokens"] * tarif["sortie"]) / 1_000_000
        modeles[modele] = {**u, "cout_usd": cout}
        cout_total += cout
    ecrire_rapport({"mails": list(resultats), "modeles": modeles, "cout_total_usd": cout_total})

    echecs = sum(1 for r in resultats if r["statut"] == "echec")
    print(f"\nCoût total : {cout_total:.4f} $ — rapport dans out/rapport.json, brouillons dans out/brouillons/")
    if echecs:
        print(f"{echecs} mail(s) en échec : voir out/rapport.json.", file=sys.stderr)
        return 1
    return 0


sys.exit(asyncio.run(main()))
