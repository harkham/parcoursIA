"""
Exercice 12 — Serveur MCP du catalogue
Énoncé : modules/12-mcp-serveur/exercice.md (ou dans la plateforme : pnpm dev)

Ce programme est un serveur MCP stdio : il ne s'utilise pas seul, c'est un client MCP
(Claude Code, les tests, ton futur agent du module 13) qui le lance et lui parle sur stdin.

Vérifier : pnpm verify 12 --py

Rappel vital : stdout est réservé aux messages JSON-RPC. Tes logs vont sur stderr
(print(..., file=sys.stderr) ou le module logging).
"""
import sys
from typing import Annotated, Any

from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.types import ToolAnnotations
from pydantic import Field

from catalogue import Categorie, Magasin, charger_catalogue, rechercher, stock_du_produit, trouver_produit

# Le catalogue est fourni : chargement, recherche, fiche et stock sont déjà écrits (voir catalogue.py).
catalogue = charger_catalogue("data")

# TODO 1 : créer le serveur : MCPServer("catalogue-cordee", version="1.0.0")
#          (dans le SDK mcp 2.x, FastMCP s'appelle désormais MCPServer)

# TODO 2 : déclarer l'outil rechercher_produits avec le décorateur @mcp.tool(...) :
#          - une description qui dit quand l'utiliser et ce qu'il renvoie ;
#          - paramètres typés : requete (requis), categorie: Categorie | None = None, prix_max, limite (1 à 20, 5 par défaut),
#            décrits avec Annotated[..., Field(description=...)] ;
#          - renvoie le dict produit par rechercher(...) (un dict, pas une liste).

# TODO 3 : déclarer l'outil fiche_produit (sku requis) avec trouver_produit(...).
#          SKU inconnu → raise ToolError("…") avec un message qui cite le SKU et suggère rechercher_produits.

# TODO 4 : déclarer l'outil verifier_stock (sku requis, magasin: Magasin | None = None) avec stock_du_produit(...).
#          Même traitement du SKU inconnu.

# TODO 5 : au démarrage, écrire sur stderr le nombre de produits chargés
#          (ex : « [catalogue-cordee] 41 produits chargés »), puis lancer le serveur : mcp.run()

raise NotImplementedError("TODO : déclarer le serveur MCP et ses trois outils (voir exercice.md)")
