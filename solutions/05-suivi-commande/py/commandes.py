"""
Accès aux données de Cordée : commandes et expéditions (fourni, rien à modifier).

Les fichiers sont lus dans le dossier courant (data/orders.json, data/shipments.json) :
`pnpm ex 05 --py` et les tests lancent le programme depuis le dossier de l'exercice.

Une commande et une expédition sont des dict, avec les mêmes clés que dans les fichiers JSON
(order_id, status, tracking_numbers… ; tracking_number, carrier, status, events…).
"""
import json

with open("data/orders.json", encoding="utf-8") as f:
    _commandes: list[dict] = json.load(f)

with open("data/shipments.json", encoding="utf-8") as f:
    _expeditions: list[dict] = json.load(f)


def trouver_commande(order_id: str) -> dict | None:
    """Renvoie la commande (ex : "CMD-1042", casse et espaces tolérés), ou None si elle n'existe pas."""
    identifiant = order_id.strip().upper()
    return next((c for c in _commandes if c["order_id"] == identifiant), None)


def trouver_expedition(tracking_number: str) -> dict | None:
    """Renvoie l'expédition (ex : "CA-48219077", casse et espaces tolérés), ou None si elle n'existe pas."""
    numero = tracking_number.strip().upper()
    return next((e for e in _expeditions if e["tracking_number"] == numero), None)
