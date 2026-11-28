/**
 * Exercice 12 — Serveur MCP du catalogue
 * Énoncé : modules/12-mcp-serveur/exercice.md (ou dans la plateforme : pnpm dev)
 *
 * Ce programme est un serveur MCP stdio : il ne s'utilise pas seul, c'est un client MCP
 * (Claude Code, les tests, ton futur agent du module 13) qui le lance et lui parle sur stdin.
 *
 * Vérifier : pnpm verify 12
 *
 * Rappel vital : stdout est réservé aux messages JSON-RPC. Tes logs vont sur stderr (console.error).
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { CATEGORIES, MAGASINS, chargerCatalogue, rechercher, stockDuProduit, trouverProduit } from "./catalogue";

// Le catalogue est fourni : chargement, recherche, fiche et stock sont déjà écrits (voir catalogue.ts).
const catalogue = chargerCatalogue("data");

// TODO 1 : écrire sur stderr une ligne de log avec le nombre de produits chargés,
//          ex : « [catalogue-cordee] 41 produits chargés ». Jamais sur stdout !

// TODO 2 : créer le serveur : new McpServer({ name: "catalogue-cordee", version: "1.0.0" })

// TODO 3 : déclarer l'outil rechercher_produits avec server.registerTool(nom, config, handler) :
//          - une description qui dit quand l'utiliser et ce qu'il renvoie ;
//          - inputSchema (forme zod) : requete (requis), categorie (enum CATEGORIES), prix_max, limite (1 à 20, 5 par défaut) ;
//          - le handler appelle rechercher(...) et renvoie le résultat en JSON dans UN bloc text.

// TODO 4 : déclarer l'outil fiche_produit (sku requis) avec trouverProduit(...).
//          SKU inconnu → résultat { content: [...], isError: true } avec un message qui cite le SKU
//          et suggère rechercher_produits.

// TODO 5 : déclarer l'outil verifier_stock (sku requis, magasin optionnel : enum MAGASINS) avec stockDuProduit(...).
//          Même traitement du SKU inconnu.

// TODO 6 : connecter le transport stdio : await server.connect(new StdioServerTransport())

throw new Error("TODO : déclarer le serveur MCP et ses trois outils (voir exercice.md)");
