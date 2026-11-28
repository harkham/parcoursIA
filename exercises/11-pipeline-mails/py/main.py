"""
Exercice 11 — Pipeline de réponse aux mails
Énoncé : modules/11-workflows-multi-agents/exercice.md (ou dans la plateforme : pnpm dev)

Lancer pour de vrai : pnpm ex 11 --py -- 03-chaussons-premiere-salle.txt   (un seul mail : ~0,05 $)
                      pnpm ex 11 --py                                       (toute la boîte)
Vérifier            : pnpm verify 11 --py

Les mails, la charte, les prompts système, les tarifs et l'écriture des sorties sont dans courrier.py :
tu n'as pas à y toucher.

Le pipeline est asynchrone (asyncio + AsyncAnthropic) : c'est ce qui permet de traiter plusieurs mails à la fois.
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

MODELE_ROUTEUR = "claude-haiku-5-5"
MODELE_REDACTEUR = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")  # modèle principal ; --modele opus pour comparer
MODELE_RELECTEUR = MODELE_REDACTEUR  # le contrôle qualité garde le modèle principal
MAX_RELECTURES = 2
CONCURRENCE = 3  # mails traités en même temps, au plus


# TODO 1 : les deux sorties structurées (modèles Pydantic). Pas de docstring : elle partirait dans le schéma envoyé à Claude.
class Routage(BaseModel):
    pass  # → un champ categorie de type Categorie


class Relecture(BaseModel):
    pass  # → ok (bool), problemes (list[str])


class EchecEtape(Exception):
    """Un échec d'étape (refus, troncature, sortie vide) : il arrête le mail concerné, pas le pipeline."""


client = anthropic.AsyncAnthropic()

# ───────────────────────────── Comptage des tokens par modèle ─────────────────────────────

usage_par_modele: dict[str, dict[str, int]] = {}


def compter(modele: str, usage: Usage) -> None:
    """À appeler après CHAQUE réponse de l'API, réussie ou non : tout ce qui est généré est facturé."""
    # TODO 2 : dans usage_par_modele[modele], ajoute 1 appel, usage.input_tokens et usage.output_tokens.
    raise NotImplementedError("TODO 2 : compter les appels et les tokens par modèle")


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
    """Étape 1 : le routeur."""
    # TODO 3 : await client.messages.create(...) avec MODELE_ROUTEUR, SYSTEM_ROUTEUR, un max_tokens modeste,
    #   output_config={"format": {"type": "json_schema", "schema": anthropic.transform_schema(Routage)}},
    #   et le mail complet entre balises <mail> dans le message user.
    #   Puis, dans cet ordre : compter(...), verifier_fin(...), et renvoie lire_json(response, Routage, "routeur").categorie.
    raise NotImplementedError("TODO 3 : router le mail avec Haiku et une sortie structurée")


async def rediger(mail: Mail, categorie: Categorie, retour: tuple[str, list[str]] | None = None) -> str:
    """Étape 2 : le rédacteur spécialisé. `retour` = (brouillon refusé, problemes) pour une réécriture."""
    # TODO 4 : await client.messages.create(...) avec MODELE_REDACTEUR, max_tokens=16000, system=SYSTEMS_REDACTEUR[categorie].
    #   Message user : le mail entre balises <mail> et la consigne de rédiger.
    #   Réécriture (retour fourni) : ajoute dans le message user le brouillon refusé ET la liste des problemes.
    #   Puis : compter(...), verifier_fin(...), et renvoie le texte des blocs text (vide → EchecEtape).
    raise NotImplementedError("TODO 4 : rédiger le brouillon avec le system de la catégorie")


async def relire(mail: Mail, brouillon: str) -> Relecture:
    """Étape 3 : le relecteur."""
    # TODO 5 : await client.messages.create(...) avec MODELE_RELECTEUR, SYSTEM_RELECTEUR,
    #   output_config={"format": {"type": "json_schema", "schema": anthropic.transform_schema(Relecture)}},
    #   et dans le message user : le mail entre balises <mail> PUIS le brouillon entre balises <brouillon>.
    #   Puis : compter(...), verifier_fin(...), et renvoie lire_json(response, Relecture, "relecteur").
    raise NotImplementedError("TODO 5 : relire le brouillon et renvoyer le verdict")


# ───────────────────────────── Le workflow d'un mail ─────────────────────────────


async def traiter_mail(mail: Mail) -> ResultatMail:
    # TODO 6 : routeur → rédaction → relecture. Tant que le verdict refuse ET qu'on a fait moins de MAX_RELECTURES
    #   relectures : réécriture avec le retour du relecteur, puis nouvelle relecture.
    #   Écris le DERNIER brouillon (ecrire_brouillon), même refusé, et renvoie
    #   {"fichier": ..., "statut": "ok", "categorie": ..., "relectures": ..., "valide": verdict.ok}.
    raise NotImplementedError("TODO 6 : enchaîner les étapes avec au plus 2 relectures")


# ───────────────────────────── Programme principal ─────────────────────────────


async def main() -> int:
    try:
        mails = lister_mails(sys.argv[1:])
    except ValueError as err:
        print(err, file=sys.stderr)
        print("Usage : pnpm ex 11 --py [-- fichier.txt ...]", file=sys.stderr)
        return 1

    print(f"{len(mails)} mail(s) à traiter, {CONCURRENCE} à la fois au plus.\n")

    # TODO 7 : le lot.
    #   a. Traite les mails en parallèle, CONCURRENCE au plus en même temps (asyncio.Semaphore + asyncio.gather).
    #   b. Isole les échecs : une exception sur un mail donne {"fichier": ..., "statut": "echec", "erreur": message}
    #      et n'arrête pas les autres. Appelle afficher_resultat(resultat) pour chaque mail.
    #   c. Garde les résultats dans l'ordre des fichiers (gather le fait pour toi).
    #   d. Construis le rapport : pour chaque modèle de usage_par_modele, cout_usd aux TARIFS
    #      (tokens × prix / 1 000 000), puis cout_total_usd ; écris-le avec ecrire_rapport.
    #   e. Renvoie 1 si au moins un mail est en échec, 0 sinon.
    raise NotImplementedError("TODO 7 : traiter le lot en parallèle (3 au plus) et écrire le rapport")


sys.exit(asyncio.run(main()))
