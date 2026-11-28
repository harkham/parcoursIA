"""
Accès au CRM de Cordée (fourni, rien à modifier).

- Données lues dans le dossier courant : data/customers.json, orders.json, interactions.json, vouchers.json.
- Journal des gestes commerciaux créés par le programme : out/vouchers.jsonl (une ligne JSON par geste, en ajout).
- Confirmation par le conseiller : une ligne lue sur l'entrée standard (« o » ou « oui » pour accepter).

Clients, commandes, interactions et gestes sont des dict, avec les mêmes clés que dans les fichiers JSON.
"""
import base64
import json
import os
import sys
import unicodedata

MOTIFS = ("retard_livraison", "produit_defectueux", "erreur_preparation", "geste_fidelite")


class ErreurOutil(Exception):
    """Erreur PRÉVUE d'un outil : son message est écrit pour Claude et lui est renvoyé tel quel (is_error).

    Toute autre exception est traitée comme un bug (voir executer_outil dans main.py).
    """


def _lire_json(chemin: str):
    with open(chemin, encoding="utf-8") as f:
        return json.load(f)


clients: list[dict] = _lire_json("data/customers.json")
commandes: list[dict] = _lire_json("data/orders.json")
interactions: list[dict] = _lire_json("data/interactions.json")
_gestes_du_crm: list[dict] = _lire_json("data/vouchers.json")


def normaliser(texte: str) -> str:
    """Minuscules, sans accents ni espaces autour : « Lefèvre » → « lefevre »."""
    sans_accents = "".join(c for c in unicodedata.normalize("NFD", texte) if not unicodedata.combining(c))
    return sans_accents.lower().strip()


def encoder_curseur(query: str, offset: int) -> str:
    """Curseur opaque pour la pagination : encode la recherche (normalisée) et la position de la page suivante."""
    brut = json.dumps({"q": normaliser(query), "o": offset}).encode("utf-8")
    return base64.urlsafe_b64encode(brut).decode("ascii").rstrip("=")


def decoder_curseur(cursor: str) -> dict | None:
    """Décode un curseur produit par encoder_curseur : {"query": ..., "offset": ...}, ou None s'il est invalide."""
    try:
        brut = base64.urlsafe_b64decode(cursor + "=" * (-len(cursor) % 4))
        donnees = json.loads(brut.decode("utf-8"))
        q, o = donnees["q"], donnees["o"]
        if isinstance(q, str) and isinstance(o, int) and not isinstance(o, bool) and o >= 0:
            return {"query": q, "offset": o}
    except (ValueError, KeyError, TypeError):
        pass
    return None


_JOURNAL = "out/vouchers.jsonl"


def gestes_existants() -> list[dict]:
    """Tous les gestes déjà accordés : ceux du CRM (data/vouchers.json) puis ceux du journal de ce programme."""
    journal = []
    if os.path.exists(_JOURNAL):
        with open(_JOURNAL, encoding="utf-8") as f:
            journal = [json.loads(ligne) for ligne in f if ligne.strip()]
    return [*_gestes_du_crm, *journal]


def journaliser_geste(geste: dict) -> None:
    """Ajoute un geste à la fin du journal (le fichier et le dossier out/ sont créés au besoin)."""
    os.makedirs("out", exist_ok=True)
    with open(_JOURNAL, "a", encoding="utf-8") as f:
        f.write(json.dumps(geste, ensure_ascii=False) + "\n")


def demander_confirmation(question: str) -> bool:
    """Pose une question au conseiller sur la sortie d'erreur et lit sa réponse (une ligne de l'entrée standard)."""
    print(f"{question} [o/N] ", end="", file=sys.stderr, flush=True)
    reponse = sys.stdin.readline().strip().lower()
    if not sys.stdin.isatty():  # au clavier, le terminal affiche déjà la réponse ; venue d'un tube (tests), on la recopie
        print(reponse or "(pas de réponse)", file=sys.stderr)
    return reponse in ("o", "oui")
