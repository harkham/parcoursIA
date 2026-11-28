/**
 * Exemple 05 — un aller-retour d'outil, décortiqué.
 * Claude demande le stock de deux produits, le programme exécute les demandes,
 * renvoie les résultats dans un seul message, puis Claude rédige la réponse.
 * Lancer : pnpm example 05 premier-outil
 */
import Anthropic from "@anthropic-ai/sdk";
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5"; // --modele opus|haiku pour changer

// Le « back-office » de l'exemple : un stock en mémoire.
const STOCK: Record<string, { name: string; quantity: number; restock_date: string | null }> = {
  "CRD-DYN-98-60": { name: "Corde dynamique 9,8 mm × 60 m", quantity: 12, restock_date: null },
  "PAD-BLOC-120": { name: "Crash pad Bloc 120", quantity: 0, restock_date: "2026-12-03" },
  "CHA-GRIP-41": { name: "Chaussons d'escalade Grip, pointure 41", quantity: 3, restock_date: null },
};

const TOOLS: Anthropic.Tool[] = [
  {
    name: "get_stock",
    description:
      "Renvoie le stock disponible d'un produit Cordée à partir de sa référence (SKU), avec la date de " +
      "réapprovisionnement s'il est épuisé. Utilise cet outil dès qu'une question porte sur la disponibilité d'un produit.",
    strict: true,
    input_schema: {
      type: "object",
      properties: { sku: { type: "string", description: "Référence produit, par exemple CRD-DYN-98-60." } },
      required: ["sku"],
      additionalProperties: false,
    },
  },
];

const client = new Anthropic();
const messages: Anthropic.MessageParam[] = [
  { role: "user", content: "Avez-vous la corde CRD-DYN-98-60 et le crash pad PAD-BLOC-120 en stock ?" },
];

// ── Appel 1 : la question et les outils disponibles ──
const response = await client.messages.create({ model: MODEL, max_tokens: 16000, tools: TOOLS, messages });
console.log("Appel 1 → stop_reason :", response.stop_reason);
console.log("  blocs reçus :", response.content.map((b) => b.type).join(", "));

if (response.stop_reason !== "tool_use") {
  // Claude a répondu sans outil (c'est aussi ce que fait le faux serveur de --mock).
  for (const block of response.content) if (block.type === "text") console.log(block.text);
  process.exit(0);
}

// ── Exécution : un tool_result par tool_use, tous dans UN message user ──
messages.push({ role: "assistant", content: response.content }); // la réponse COMPLÈTE, thinking compris
const resultats: Anthropic.ToolResultBlockParam[] = [];
for (const block of response.content) {
  if (block.type !== "tool_use") continue;
  console.log(`  demande ${block.id} : ${block.name} ${JSON.stringify(block.input)}`);
  const { sku } = block.input as { sku: string };
  const produit = STOCK[sku];
  resultats.push(
    produit
      ? { type: "tool_result", tool_use_id: block.id, content: JSON.stringify({ sku, ...produit }) }
      : { type: "tool_result", tool_use_id: block.id, content: `Référence ${sku} inconnue au catalogue.`, is_error: true },
  );
}
messages.push({ role: "user", content: resultats });
console.log("\nMessage user renvoyé :\n" + JSON.stringify(messages.at(-1), null, 2));

// ── Appel 2 : l'historique complet, résultats compris ──
const suite = await client.messages.create({ model: MODEL, max_tokens: 16000, tools: TOOLS, messages });
console.log(`\nAppel 2 → stop_reason : ${suite.stop_reason}\n`);
for (const block of suite.content) if (block.type === "text") console.log(block.text);
if (suite.stop_reason === "tool_use") console.log("(Claude demande encore un outil : il faut une boucle, voir l'exemple boucle-outils.)");
