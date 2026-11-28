/**
 * Serveur MCP du catalogue Cordée (fourni : tu n'as pas à le modifier).
 *
 * C'est le serveur de l'exercice 12, enrichi :
 *   - 3 outils : rechercher_produits, fiche_produit, verifier_stock ;
 *   - 1 ressource : cordee://conditions-vente (data/conditions-vente.md) ;
 *   - 1 prompt : conseil_client (argument : question).
 *
 * Ton agent (main.ts) le lance comme un processus enfant et lui parle en MCP sur stdin/stdout.
 * Le serveur lit data/ dans le dossier courant : celui de l'agent.
 *
 * À l'arrêt, il écrit sur stderr s'il a été fermé proprement (le client a fermé la connexion
 * puis attendu sa fin) ou abandonné (le client a quitté sans fermer : le serveur est devenu orphelin).
 */
import fs from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { CATEGORIES, MAGASINS, chargerCatalogue, rechercher, stockDuProduit, trouverProduit } from "./catalogue";

const catalogue = chargerCatalogue("data");
const conditionsVente = fs.readFileSync("data/conditions-vente.md", "utf8");

function log(message: string) {
  console.error(`[catalogue-cordee] ${message}`);
}

function resultatJson(data: unknown): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(data) }] };
}

function skuInconnu(sku: string): CallToolResult {
  return {
    content: [
      {
        type: "text",
        text:
          `Aucun produit avec le SKU « ${sku} ». Vérifie la référence (format XXX-000, ex : COR-101) ` +
          "ou utilise rechercher_produits pour la retrouver.",
      },
    ],
    isError: true,
  };
}

const LECTURE_SEULE = { readOnlyHint: true, openWorldHint: false };

const server = new McpServer({ name: "catalogue-cordee", version: "1.1.0" });

// ───────────────────────────── Outils (comme au module 12) ─────────────────────────────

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

// ───────────────────────────── Ressource : choisie par l'application ─────────────────────────────

server.registerResource(
  "conditions-vente",
  "cordee://conditions-vente",
  {
    title: "Conditions de vente Cordée",
    description: "Livraison, retours, garantie et règles de sécurité que le conseiller rappelle toujours.",
    mimeType: "text/markdown",
  },
  async (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: conditionsVente }] }),
);

// ───────────────────────────── Prompt : choisi par l'utilisateur ─────────────────────────────

server.registerPrompt(
  "conseil_client",
  {
    title: "Conseil client",
    description: "Prépare la demande de conseil d'un client : la question est placée dans des balises, avec les consignes du conseiller.",
    argsSchema: { question: z.string().describe("La question du client, telle qu'il l'a posée.") },
  },
  ({ question }) => ({
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text:
            "Un client de Cordée pose la question suivante :\n\n" +
            `<question>\n${question}\n</question>\n\n` +
            "Réponds comme un conseiller technique de la boutique :\n" +
            "- appuie-toi sur le catalogue (outils rechercher_produits, fiche_produit, verifier_stock) : n'invente ni produit, ni prix, ni stock ;\n" +
            "- propose au plus trois produits, avec leur SKU et leur prix ;\n" +
            "- précise où ils sont disponibles (Annecy, Chamonix ou commande en ligne) ;\n" +
            "- rappelle les règles de sécurité utiles s'il s'agit d'équipement de protection.",
        },
      },
    ],
  }),
);

// ───────────────────────────── Démarrage et arrêt ─────────────────────────────

const parentAuDemarrage = process.ppid;
process.stdin.on("end", () => {
  // Fin de stdin : le client a fermé la connexion. S'il a quitté sans attendre notre fin,
  // le système nous a rattachés à un autre parent : nous sommes orphelins.
  setTimeout(() => {
    if (process.ppid === parentAuDemarrage) log("arrêt propre : le client a fermé la connexion");
    else log("arrêt : processus orphelin, le client a quitté sans fermer la connexion MCP");
  }, 150);
});

log(`${catalogue.produits.length} produits chargés`);
await server.connect(new StdioServerTransport());
