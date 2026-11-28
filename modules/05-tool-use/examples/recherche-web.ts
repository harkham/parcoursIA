/**
 * Exemple 05 — un outil serveur : la recherche web.
 * Aucun code d'exécution de ton côté : Anthropic lance les recherches pendant la génération.
 * Le programme affiche les recherches faites, la réponse et ses sources, et gère pause_turn.
 * Coût : tokens + facturation par recherche (max_uses la plafonne).
 * Lancer : pnpm example 05 recherche-web
 */
import Anthropic from "@anthropic-ai/sdk";
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5"; // --modele opus|haiku pour changer

const client = new Anthropic();
const MAX_REPRISES = 3; // reprises après pause_turn

const messages: Anthropic.MessageParam[] = [
  {
    role: "user",
    content: "Quelles normes encadrent les cordes d'escalade dynamiques vendues en Europe, et que doit vérifier un magasin avant de les mettre en vente ? Réponds en 5 lignes.",
  },
];

function demander() {
  return client.messages.create({
    model: MODEL,
    max_tokens: 16000,
    // Un outil serveur se déclare par son type versionné : pas de description ni de schéma.
    tools: [{ type: "web_search_20260209", name: "web_search", max_uses: 3 }],
    messages,
  });
}

let response = await demander();
const blocs: Anthropic.ContentBlock[] = [...response.content];

// pause_turn : la boucle côté serveur a besoin de plus de temps. On renvoie la réponse telle quelle,
// sans message « continue », et le serveur reprend là où il en était.
for (let reprise = 1; response.stop_reason === "pause_turn" && reprise <= MAX_REPRISES; reprise++) {
  messages.push({ role: "assistant", content: response.content });
  response = await demander();
  blocs.push(...response.content);
}

const sources = new Map<string, string>();
for (const block of blocs) {
  if (block.type === "server_tool_use") console.log(`(recherche : ${JSON.stringify(block.input)})`);
  if (block.type === "text") {
    process.stdout.write(block.text);
    for (const citation of block.citations ?? []) {
      if (citation.type === "web_search_result_location") sources.set(citation.url, citation.title ?? citation.url);
    }
  }
}
console.log(`\n\nstop_reason : ${response.stop_reason}`);
if (sources.size > 0) {
  console.log("Sources :");
  for (const [url, titre] of sources) console.log(`  - ${titre} : ${url}`);
}
