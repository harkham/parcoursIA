"""
Serveur MCP du catalogue Cordée (fourni : tu n'as pas à le modifier).

C'est le serveur de l'exercice 12, enrichi :
  - 3 outils : rechercher_produits, fiche_produit, verifier_stock ;
  - 1 ressource : cordee://conditions-vente (data/conditions-vente.md) ;
  - 1 prompt : conseil_client (argument : question).

Ton agent (main.py) le lance comme un processus enfant et lui parle en MCP sur stdin/stdout.
Le serveur lit data/ dans le dossier courant : celui de l'agent.

À l'arrêt, il écrit sur stderr s'il a été fermé proprement (le client a fermé la connexion
puis attendu sa fin) ou abandonné (le client a quitté sans fermer : le serveur est devenu orphelin).
"""
import os
import sys
import time
from pathlib import Path
from typing import Annotated, Any

from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.types import ToolAnnotations
from pydantic import Field

# Lancé par un client MCP avec un environnement minimal : on évite d'écrire des __pycache__ à côté du code.
sys.dont_write_bytecode = True
from catalogue import Categorie, Magasin, charger_catalogue, rechercher, stock_du_produit, trouver_produit  # noqa: E402

catalogue = charger_catalogue("data")
CONDITIONS_VENTE = Path("data/conditions-vente.md").read_text(encoding="utf-8")


def log(message: str) -> None:
    print(f"[catalogue-cordee] {message}", file=sys.stderr)


def sku_inconnu(sku: str) -> ToolError:
    return ToolError(
        f"Aucun produit avec le SKU « {sku} ». Vérifie la référence (format XXX-000, ex : COR-101) "
        "ou utilise rechercher_produits pour la retrouver."
    )


LECTURE_SEULE = ToolAnnotations(read_only_hint=True, open_world_hint=False)

mcp = MCPServer("catalogue-cordee", version="1.1.0")


# ───────────────────────────── Outils (comme au module 12) ─────────────────────────────


@mcp.tool(
    title="Rechercher dans le catalogue",
    description=(
        "Recherche des produits du catalogue Cordée (escalade, alpinisme, randonnée) par mots-clés, "
        "avec filtres optionnels de catégorie et de prix. Renvoie le nombre total de correspondances et "
        "un résumé (SKU, nom, catégorie, prix) des premiers produits. Utilise ensuite fiche_produit pour "
        "le détail d'un produit et verifier_stock pour sa disponibilité."
    ),
    annotations=LECTURE_SEULE,
)
def rechercher_produits(
    requete: Annotated[
        str,
        Field(
            max_length=200,
            description="Mots-clés en français, ex : « corde 9,8 mm », « chaussons débutant ». Chaîne vide pour tout lister.",
        ),
    ],
    categorie: Annotated[Categorie | None, Field(description="Ne chercher que dans cette catégorie.")] = None,
    prix_max: Annotated[float | None, Field(gt=0, description="Prix maximum en euros TTC.")] = None,
    limite: Annotated[
        int, Field(ge=1, le=20, description="Nombre maximum de produits renvoyés (1 à 20, 5 par défaut).")
    ] = 5,
) -> dict[str, Any]:
    return rechercher(catalogue, requete, categorie, prix_max, limite)


@mcp.tool(
    title="Fiche produit",
    description=(
        "Renvoie la fiche complète d'un produit à partir de son SKU : nom, catégorie, prix TTC, "
        "description et caractéristiques techniques. Ne donne pas le stock (voir verifier_stock)."
    ),
    annotations=LECTURE_SEULE,
)
def fiche_produit(
    sku: Annotated[
        str, Field(max_length=20, description="Référence du produit, ex : COR-101 (obtenue avec rechercher_produits).")
    ],
) -> dict[str, Any]:
    produit = trouver_produit(catalogue, sku)
    if produit is None:
        raise sku_inconnu(sku)
    return produit


@mcp.tool(
    title="Vérifier le stock",
    description=(
        "Donne le stock d'un produit dans les boutiques d'Annecy et de Chamonix et à l'entrepôt "
        "(qui sert les commandes web), avec le total et la date de mise à jour. "
        "Précise `magasin` pour n'interroger qu'un seul lieu."
    ),
    annotations=LECTURE_SEULE,
)
def verifier_stock(
    sku: Annotated[str, Field(max_length=20, description="Référence du produit, ex : COR-101.")],
    magasin: Annotated[
        Magasin | None, Field(description="Lieu de stock à interroger. Absent : tous les lieux.")
    ] = None,
) -> dict[str, Any]:
    stock = stock_du_produit(catalogue, sku, magasin)
    if stock is None:
        raise sku_inconnu(sku)
    return stock


# ───────────────────────────── Ressource : choisie par l'application ─────────────────────────────


@mcp.resource(
    "cordee://conditions-vente",
    name="conditions-vente",
    title="Conditions de vente Cordée",
    description="Livraison, retours, garantie et règles de sécurité que le conseiller rappelle toujours.",
    mime_type="text/markdown",
)
def conditions_vente() -> str:
    return CONDITIONS_VENTE


# ───────────────────────────── Prompt : choisi par l'utilisateur ─────────────────────────────


@mcp.prompt(
    name="conseil_client",
    title="Conseil client",
    description="Prépare la demande de conseil d'un client : la question est placée dans des balises, avec les consignes du conseiller.",
)
def conseil_client(
    question: Annotated[str, Field(description="La question du client, telle qu'il l'a posée.")],
) -> str:
    # Une chaîne renvoyée devient un message de rôle user.
    return (
        "Un client de Cordée pose la question suivante :\n\n"
        f"<question>\n{question}\n</question>\n\n"
        "Réponds comme un conseiller technique de la boutique :\n"
        "- appuie-toi sur le catalogue (outils rechercher_produits, fiche_produit, verifier_stock) : n'invente ni produit, ni prix, ni stock ;\n"
        "- propose au plus trois produits, avec leur SKU et leur prix ;\n"
        "- précise où ils sont disponibles (Annecy, Chamonix ou commande en ligne) ;\n"
        "- rappelle les règles de sécurité utiles s'il s'agit d'équipement de protection."
    )


# ───────────────────────────── Démarrage et arrêt ─────────────────────────────

if __name__ == "__main__":
    parent_au_demarrage = os.getppid()
    log(f"{len(catalogue.produits)} produits chargés")
    mcp.run()  # rend la main quand le client ferme stdin
    # S'il a quitté sans attendre notre fin, le système nous a rattachés à un autre parent : nous sommes orphelins.
    time.sleep(0.15)
    if os.getppid() == parent_au_demarrage:
        log("arrêt propre : le client a fermé la connexion")
    else:
        log("arrêt : processus orphelin, le client a quitté sans fermer la connexion MCP")
