/**
 * Solution de référence — Exercice 12 (Serveur MCP du catalogue).
 * Essaie vraiment avant de lire ! pnpm verify 12 --solution pour la tester.
 *
 * Un serveur MCP stdio : il lit des messages JSON-RPC sur stdin et répond sur stdout.
 * stdout est donc réservé au protocole : tous les logs partent sur stderr.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { CATEGORIES, MAGASINS, chargerCatalogue, rechercher, stockDuProduit, trouverProduit } from "./catalogue";

const catalogue = chargerCatalogue("data");

/** Logs sur stderr : un seul console.log sur stdout et le client reçoit une ligne illisible. */
function log(message: string) {
  console.error(`[catalogue-cordee] ${message}`);
}

/** Résultat d'outil : un bloc text contenant du JSON compact (économe en tokens). */
function resultatJson(data: unknown): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(data) }] };
}

/** Erreur d'outil : l'appel a eu lieu mais a échoué. Le modèle lit le message et peut se corriger. */
function erreurOutil(message: string): CallToolResult {
  return { content: [{ type: "text", text: message }], isError: true };
}

function skuInconnu(sku: string): CallToolResult {
  return erreurOutil(
    `Aucun produit avec le SKU « ${sku} ». Vérifie la référence (format XXX-000, ex : COR-101) ` +
      "ou utilise rechercher_produits pour la retrouver.",
  );
}

// Nos trois outils ne font que lire le catalogue : on l'annonce au client (ce sont des indices, pas des garanties).
const LECTURE_SEULE = { readOnlyHint: true, openWorldHint: false };

const server = new McpServer({ name: "catalogue-cordee", version: "1.0.0" });

server.registerTool(
  "rechercher_produits",
  {
    title: "Rechercher dans le catalogue",
    description:
      "Recherche des produits du catalogue Cordée (escalade, alpinisme, randonnée) par mots-clés, " +
      "avec filtres optionnels de catégorie et de prix. Renvoie le nombre total de correspondances et " +
      "un résumé (SKU, nom, catégorie, prix) des premiers produits. Utilise ensuite fiche_produit pour " +
      "le détail d'un produit et verifier_stock pour sa disponibilité.",
    inputSchema: {
      requete: z
        .string()
        .max(200)
        .describe("Mots-clés en français, ex : « corde 9,8 mm », « chaussons débutant ». Chaîne vide pour tout lister."),
      categorie: z.enum(CATEGORIES).optional().describe("Ne chercher que dans cette catégorie."),
      prix_max: z.number().positive().optional().describe("Prix maximum en euros TTC."),
      limite: z
        .number()
        .int()
        .min(1)
        .max(20)
        .default(5)
        .describe("Nombre maximum de produits renvoyés (1 à 20, 5 par défaut)."),
    },
    annotations: LECTURE_SEULE,
  },
  async ({ requete, categorie, prix_max, limite }) =>
    resultatJson(rechercher(catalogue, { requete, categorie, prixMax: prix_max, limite })),
);

server.registerTool(
  "fiche_produit",
  {
    title: "Fiche produit",
    description:
      "Renvoie la fiche complète d'un produit à partir de son SKU : nom, catégorie, prix TTC, " +
      "description et caractéristiques techniques. Ne donne pas le stock (voir verifier_stock).",
    inputSchema: {
      sku: z.string().max(20).describe("Référence du produit, ex : COR-101 (obtenue avec rechercher_produits)."),
    },
    annotations: LECTURE_SEULE,
  },
  async ({ sku }) => {
    const produit = trouverProduit(catalogue, sku);
    return produit ? resultatJson(produit) : skuInconnu(sku);
  },
);

server.registerTool(
  "verifier_stock",
  {
    title: "Vérifier le stock",
    description:
      "Donne le stock d'un produit dans les boutiques d'Annecy et de Chamonix et à l'entrepôt " +
      "(qui sert les commandes web), avec le total et la date de mise à jour. " +
      "Précise `magasin` pour n'interroger qu'un seul lieu.",
    inputSchema: {
      sku: z.string().max(20).describe("Référence du produit, ex : COR-101."),
      magasin: z.enum(MAGASINS).optional().describe("Lieu de stock à interroger. Absent : tous les lieux."),
    },
    annotations: LECTURE_SEULE,
  },
  async ({ sku, magasin }) => {
    const stock = stockDuProduit(catalogue, sku, magasin);
    return stock ? resultatJson(stock) : skuInconnu(sku);
  },
);

log(`${catalogue.produits.length} produits chargés`);
await server.connect(new StdioServerTransport());
log("prêt, en attente de messages sur stdin");
