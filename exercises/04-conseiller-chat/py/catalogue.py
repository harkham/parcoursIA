"""
Échafaudage de l'exercice 04 : chargement du catalogue et mise en texte pour le system prompt.
Tu n'as pas à modifier ce fichier : ton travail est dans main.py.
"""
import json
from typing import Any

Produit = dict[str, Any]  # sku, nom, categorie, prix, description, caracteristiques, disponibilite


def charger_catalogue(chemin: str) -> list[Produit]:
    with open(chemin, encoding="utf-8") as f:
        return json.load(f)["produits"]


def catalogue_en_texte(produits: list[Produit]) -> str:
    """Une ligne par produit, lisible par Claude : SKU, nom, catégorie, prix, disponibilité, description, caractéristiques."""
    lignes = []
    for p in produits:
        prix = f"{p['prix']:.2f}".replace(".", ",") + " €"
        caracteristiques = ", ".join(
            f"{cle}: {valeur if isinstance(valeur, str) else json.dumps(valeur)}"
            for cle, valeur in p["caracteristiques"].items()
        )
        lignes.append(
            f"- {p['sku']} | {p['nom']} | {p['categorie']} | {prix} | {p['disponibilite']} | {p['description']} | {caracteristiques}"
        )
    return "\n".join(lignes)
