/**
 * Exemple 13 — un client MCP avec le SDK officiel : connexion stdio, découverte des trois primitives,
 * lecture d'une ressource, prompt, appel d'outil (réussi puis refusé), conversion au format Claude, fermeture.
 * Aucun appel à l'API Claude : on regarde ce que l'agent recevrait du serveur.
 *
 * Lancer : pnpm example 13 client-sdk
 */
import { fileURLToPath } from "node:url";
import type Anthropic from "@anthropic-ai/sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const transport = new StdioClientTransport({
  command: process.execPath,
  // Chemins résolus depuis CE fichier : ça marche quel que soit le dossier courant.
  args: ["--import", import.meta.resolve("tsx"), fileURLToPath(new URL("./serveur-boutiques.ts", import.meta.url))],
});
const client = new Client({ name: "exemple-client-sdk", version: "1.0.0" });

try {
  await client.connect(transport); // lance le serveur, puis poignée de main initialize / initialized
  console.log("Serveur :", client.getServerVersion(), "\nCapacités :", JSON.stringify(client.getServerCapabilities()));

  // 1. Découverte : ce que le serveur expose.
  const { tools } = await client.listTools();
  const { resources } = await client.listResources();
  const { prompts } = await client.listPrompts();
  console.log("\nOutils     :", tools.map((t) => t.name).join(", "));
  console.log("Ressources :", resources.map((r) => `${r.uri} (${r.mimeType})`).join(", "));
  console.log("Prompts    :", prompts.map((p) => `${p.name}(${(p.arguments ?? []).map((a) => a.name).join(", ")})`).join(", "));

  // 2. Les outils au format de l'API Claude : c'est ce que ton agent passera dans `tools`.
  const outilsClaude: Anthropic.Tool[] = tools.map((t) => ({
    name: t.name,
    description: t.description ?? "",
    input_schema: t.inputSchema,
  }));
  console.log("\nAu format Claude :", JSON.stringify(outilsClaude, null, 2));

  // 3. Une ressource : du contenu que l'APPLICATION choisit de mettre en contexte.
  const ressource = await client.readResource({ uri: "cordee://boutiques" });
  console.log("\nRessource lue :\n" + ressource.contents.map((c) => ("text" in c ? c.text : "[binaire]")).join("\n"));

  // 4. Un prompt : un gabarit rempli par le serveur, que l'UTILISATEUR choisit.
  const prompt = await client.getPrompt({ name: "preparer_visite", arguments: { magasin: "chamonix" } });
  console.log("\nPrompt obtenu :", JSON.stringify(prompt.messages));

  // 5. Des appels d'outils : un succès, puis un argument hors schéma (erreur d'outil, pas exception).
  const ok = await client.callTool({ name: "horaires_magasin", arguments: { magasin: "annecy" } });
  console.log("\nAppel réussi :", JSON.stringify(ok));
  const refuse = await client.callTool({ name: "horaires_magasin", arguments: { magasin: "lyon" } });
  console.log("Appel refusé :", JSON.stringify(refuse));
} finally {
  // 6. Fermeture : fin de stdin pour le serveur, puis attente de sa fin (SIGTERM au bout de 2 s s'il traîne).
  await client.close();
  console.log("\nConnexion fermée.");
}
