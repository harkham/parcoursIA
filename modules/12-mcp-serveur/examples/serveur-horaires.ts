/**
 * Exemple 12 — le plus petit serveur MCP utile : les horaires des boutiques Cordée.
 *
 * C'est un serveur stdio : lancé seul, il attend des messages JSON-RPC sur stdin (Ctrl+D pour quitter).
 * Pour le voir travailler, lance le client qui l'interroge et affiche chaque message :
 *   pnpm example 12 client-brut
 * Pour le brancher à Claude Code : voir la section « Brancher le serveur à Claude Code » du cours.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const JOURS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"] as const;

const HORAIRES: Record<"annecy" | "chamonix", { nom: string; semaine: Record<(typeof JOURS)[number], string> }> = {
  annecy: {
    nom: "Boutique d'Annecy",
    semaine: {
      lundi: "fermé",
      mardi: "10 h – 19 h",
      mercredi: "10 h – 19 h",
      jeudi: "10 h – 19 h",
      vendredi: "10 h – 19 h",
      samedi: "9 h 30 – 19 h",
      dimanche: "fermé",
    },
  },
  chamonix: {
    nom: "Boutique de Chamonix",
    semaine: {
      lundi: "9 h – 19 h 30",
      mardi: "9 h – 19 h 30",
      mercredi: "9 h – 19 h 30",
      jeudi: "9 h – 19 h 30",
      vendredi: "9 h – 19 h 30",
      samedi: "8 h 30 – 19 h 30",
      dimanche: "9 h – 18 h",
    },
  },
};

const server = new McpServer({ name: "horaires-cordee", version: "1.0.0" });

server.registerTool(
  "horaires_magasin",
  {
    description:
      "Horaires d'ouverture d'une boutique Cordée (Annecy ou Chamonix), pour un jour précis ou pour toute la semaine.",
    inputSchema: {
      magasin: z.enum(["annecy", "chamonix"]).describe("Boutique concernée."),
      jour: z.enum(JOURS).optional().describe("Jour de la semaine. Absent : toute la semaine."),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ magasin, jour }) => {
    // Pas besoin de vérifier magasin et jour : le SDK a déjà validé les arguments avec le schéma.
    const { nom, semaine } = HORAIRES[magasin];
    const lignes = jour ? [`${jour} : ${semaine[jour]}`] : JOURS.map((j) => `${j} : ${semaine[j]}`);
    return { content: [{ type: "text", text: `${nom}\n${lignes.join("\n")}` }] };
  },
);

console.error("[horaires-cordee] démarrage"); // stderr : stdout appartient au protocole
await server.connect(new StdioServerTransport());
