"""
Données de Cordée et affichage du brouillon (fourni, rien à modifier).

Les fichiers sont lus dans le dossier courant (data/...) : `pnpm ex 02 --py` et les tests
lancent le programme depuis le dossier de l'exercice.
"""
import json
import re
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any, NoReturn

import anthropic
from anthropic.types import Message

# Une fiche client de data/clients.json : id, civilite, prenom, nom, email, langue, client_depuis,
# nombre_commandes, commandes_recentes, notes_internes (réservées à l'équipe, jamais montrées au client).
Client = dict[str, Any]


@dataclass
class Exemple:
    nom: str
    mail: str
    reponse: str
    pourquoi: str


@dataclass
class Mail:
    texte: str  # le fichier complet : en-tête (De, Client, Reçu le, Objet) et corps
    client_id: str | None  # l'identifiant de l'en-tête « Client : », ou None s'il vaut « aucun » ou s'il manque


def lire_charte() -> str:
    """La charte éditoriale (data/charte.md), telle quelle."""
    return Path("data/charte.md").read_text(encoding="utf-8").strip()


def _sections(brut: str) -> dict[str, str]:
    """Découpe un fichier d'exemple en sections « === TITRE === »."""
    morceaux = re.split(r"^=== (.+?) ===$", brut, flags=re.M)  # ["", "MAIL", "…", "RÉPONSE", "…", "POURQUOI", "…"]
    return {morceaux[i]: morceaux[i + 1].strip() for i in range(1, len(morceaux), 2)}


def charger_exemples() -> list[Exemple]:
    """Les exemples de bonnes réponses (data/exemples/*.txt), triés par nom de fichier."""
    exemples = []
    for fichier in sorted(Path("data/exemples").glob("*.txt")):
        s = _sections(fichier.read_text(encoding="utf-8"))
        exemples.append(Exemple(nom=fichier.name, mail=s["MAIL"], reponse=s["RÉPONSE"], pourquoi=s["POURQUOI"]))
    return exemples


def lire_mail(chemin: str) -> Mail:
    """Lit un mail de data/mails/ et repère l'identifiant client de l'en-tête."""
    texte = Path(chemin).read_text(encoding="utf-8").strip()
    trouve = re.search(r"^Client\s*:\s*(\S+)", texte, flags=re.M)
    client_id = trouve.group(1) if trouve and trouve.group(1).lower() != "aucun" else None
    return Mail(texte=texte, client_id=client_id)


def trouver_client(client_id: str | None) -> Client | None:
    """La fiche du client (data/clients.json), ou None si l'identifiant est absent ou inconnu."""
    if not client_id:
        return None
    clients = json.loads(Path("data/clients.json").read_text(encoding="utf-8"))
    return next((c for c in clients if c["id"] == client_id), None)


def afficher_brouillon(response: Message) -> None:
    """Affiche le brouillon selon stop_reason (module 01) et fixe le code de sortie."""
    texte = "\n".join(b.text for b in response.content if b.type == "text").strip()
    if response.stop_reason == "max_tokens":
        if texte:
            print(texte)
        print("[tronqué]")
        print("Brouillon tronqué : la limite max_tokens a été atteinte.", file=sys.stderr)
        sys.exit(2)
    if response.stop_reason == "refusal":
        categorie = (response.stop_details and response.stop_details.category) or "non précisée"
        print(f"Claude a refusé de rédiger ce brouillon (catégorie : {categorie}) : à traiter manuellement.", file=sys.stderr)
        sys.exit(3)
    if response.stop_reason != "end_turn":
        print(f"Fin de réponse inattendue (stop_reason : {response.stop_reason}).", file=sys.stderr)
        sys.exit(1)
    print(texte)


def signaler_erreur_api(err: anthropic.APIError) -> NoReturn:
    """Affiche proprement une erreur de l'API (module 01) et quitte avec le code 1."""
    if isinstance(err, anthropic.APIStatusError):
        print(f"Erreur de l'API Claude : {err.status_code} {err.type or ''} — {err.api_message or err.message}", file=sys.stderr)
        print(f"Identifiant de requête : {err.request_id or 'inconnu'}", file=sys.stderr)
    else:
        print(f"Impossible de joindre l'API Claude ({err.message}).", file=sys.stderr)
    sys.exit(1)
