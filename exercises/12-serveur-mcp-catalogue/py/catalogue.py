"""
Accès au catalogue Cordée (fourni : tu n'as pas à le modifier).

Ce module ne sait rien de MCP : il charge les données de data/ et répond à des questions
simples (recherche, fiche, stock). Le serveur MCP (main.py) l'expose sous forme d'outils.
"""
import json
import re
import unicodedata
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal, get_args

# Catégories du catalogue (valeurs possibles du champ "categorie").
Categorie = Literal[
    "cordes",
    "baudriers",
    "chaussons",
    "casques",
    "mousquetons",
    "assurage",
    "sacs",
    "chaussures",
    "vetements",
    "bivouac",
]
CATEGORIES: tuple[str, ...] = get_args(Categorie)

# Lieux de stock : les deux boutiques et l'entrepôt qui sert les commandes web.
Magasin = Literal["annecy", "chamonix", "entrepot"]
MAGASINS: tuple[str, ...] = get_args(Magasin)


@dataclass
class Catalogue:
    produits: list[dict[str, Any]]
    stocks: dict[str, dict[str, int]]
    mis_a_jour: str


def charger_catalogue(dossier: str = "data") -> Catalogue:
    """Charge data/catalogue.json et data/stocks.json (chemins relatifs au dossier courant)."""
    base = Path(dossier)
    produits = json.loads((base / "catalogue.json").read_text(encoding="utf-8"))["produits"]
    donnees_stock = json.loads((base / "stocks.json").read_text(encoding="utf-8"))
    for p in produits:
        if p["categorie"] not in CATEGORIES:
            raise ValueError(f"Catégorie inconnue pour {p['sku']} : {p['categorie']}")
    return Catalogue(produits=produits, stocks=donnees_stock["stocks"], mis_a_jour=donnees_stock["mis_a_jour"])


def _normaliser(texte: str) -> str:
    """Minuscules, sans accents : « Bâche » et « bache » doivent se retrouver."""
    decompose = unicodedata.normalize("NFD", texte)
    return "".join(c for c in decompose if not unicodedata.combining(c)).lower()


def _normaliser_sku(sku: str) -> str:
    return sku.strip().upper()


def rechercher(
    catalogue: Catalogue,
    requete: str,
    categorie: str | None = None,
    prix_max: float | None = None,
    limite: int = 5,
) -> dict[str, Any]:
    """
    Recherche par mots-clés : un produit correspond si TOUS les mots de la requête apparaissent
    dans son nom, sa description ou sa catégorie. Les produits dont le nom contient le plus de
    mots de la requête passent en premier. Une requête vide correspond à tout (utile avec categorie).

    Renvoie {"total": nombre de correspondances, "produits": [résumés, au plus `limite`]}.
    """
    mots = [m for m in re.split(r"[\W_]+", _normaliser(requete)) if m]
    limite = min(max(int(limite), 1), 20)

    trouves: list[tuple[int, dict[str, Any]]] = []
    for p in catalogue.produits:
        if categorie is not None and p["categorie"] != categorie:
            continue
        if prix_max is not None and p["prix"] > prix_max:
            continue
        nom = _normaliser(p["nom"])
        texte = f"{nom} {_normaliser(p['description'])} {p['categorie']}"
        if all(m in texte for m in mots):
            trouves.append((sum(1 for m in mots if m in nom), p))
    trouves.sort(key=lambda r: r[0], reverse=True)  # tri stable : à score égal, l'ordre du catalogue est conservé

    return {
        "total": len(trouves),
        "produits": [
            {"sku": p["sku"], "nom": p["nom"], "categorie": p["categorie"], "prix": p["prix"]}
            for _, p in trouves[:limite]
        ],
    }


def trouver_produit(catalogue: Catalogue, sku: str) -> dict[str, Any] | None:
    """Fiche complète d'un produit, ou None si le SKU n'existe pas."""
    cherche = _normaliser_sku(sku)
    return next((p for p in catalogue.produits if p["sku"] == cherche), None)


def stock_du_produit(catalogue: Catalogue, sku: str, magasin: str | None = None) -> dict[str, Any] | None:
    """
    Stock d'un produit, ou None si le SKU n'existe pas.

    Renvoie {"sku", "nom", "stocks": {lieu: quantité} (un seul lieu si `magasin` est donné),
    "total": somme des quantités, "mis_a_jour": date ISO 8601}.
    """
    produit = trouver_produit(catalogue, sku)
    if produit is None:
        return None
    par_lieu = catalogue.stocks.get(produit["sku"], {m: 0 for m in MAGASINS})
    stocks = {magasin: par_lieu.get(magasin, 0)} if magasin else dict(par_lieu)
    return {
        "sku": produit["sku"],
        "nom": produit["nom"],
        "stocks": stocks,
        "total": sum(stocks.values()),
        "mis_a_jour": catalogue.mis_a_jour,
    }
