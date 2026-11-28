"""
Solution de référence — Exercice 12 (Serveur MCP du catalogue).
Essaie vraiment avant de lire ! pnpm verify 12 --py --solution pour la tester.

Un serveur MCP stdio : il lit des messages JSON-RPC sur stdin et répond sur stdout.
stdout est donc réservé au protocole : tous les logs partent sur stderr.
"""
import sys
from typing import Annotated, Any

from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.types import ToolAnnotations
from pydantic import Field

from catalogue import Categorie, Magasin, charger_catalogue, rechercher, stock_du_produit, trouver_produit

catalogue = charger_catalogue("data")


def log(message: str) -> None:
    """Logs sur stderr : un seul print() sur stdout et le client reçoit une ligne illisible."""
    print(f"[catalogue-cordee] {message}", file=sys.stderr)


def sku_inconnu(sku: str) -> ToolError:
    # ToolError = erreur d'outil prévue : le SDK renvoie isError: true avec ce message,
    # que le modèle lit pour se corriger. Toute autre exception est traitée comme un plantage
    # et le client ne reçoit que « Error executing tool … », sans le détail.
    return ToolError(
        f"Aucun produit avec le SKU « {sku} ». Vérifie la référence (format XXX-000, ex : COR-101) "
        "ou utilise rechercher_produits pour la retrouver."
    )


# Nos trois outils ne font que lire le catalogue : on l'annonce au client (ce sont des indices, pas des garanties).
LECTURE_SEULE = ToolAnnotations(read_only_hint=True, open_world_hint=False)

mcp = MCPServer("catalogue-cordee", version="1.0.0")


# Le nom de la fonction devient le nom de l'outil, les annotations de type deviennent le schéma
# d'entrée. On passe la description explicitement (une docstring garderait son indentation).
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
    # On renvoie un dict (jamais une liste : le SDK ferait un bloc de contenu par élément).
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


if __name__ == "__main__":
    log(f"{len(catalogue.produits)} produits chargés")
    mcp.run()  # transport stdio par défaut ; rend la main quand stdin se ferme
