/**
 * Exemple 00 — premier appel à l'API Claude.
 * Lancer : pnpm example 00 premier-appel
 */
import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic(); // lit ANTHROPIC_API_KEY dans l'environnement
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5"; // --modele opus|haiku pour changer
const TARIFS: Record<string, [number, number]> = {
  "claude-opus-5-5": [4, 20],
  "claude-sonnet-5-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
};

const response = await client.messages.create({
  model: MODEL,
  max_tokens: 16000,
  messages: [{ role: "user", content: "Donne-moi 3 conseils pour une première grande voie, en 3 lignes." }],
});

// content est une LISTE de blocs typés : on n'affiche que le texte.
for (const block of response.content) {
  if (block.type === "text") console.log(block.text);
}

console.log("\n--- Métadonnées ---");
console.log("modèle       :", response.model);
console.log("blocs reçus  :", response.content.map((b) => b.type).join(", "));
console.log("stop_reason  :", response.stop_reason);
console.log("tokens       :", response.usage.input_tokens, "en entrée,", response.usage.output_tokens, "en sortie");
const [prixEntree, prixSortie] = TARIFS[MODEL] ?? TARIFS["claude-sonnet-5-5"];
const cost = (response.usage.input_tokens * prixEntree + response.usage.output_tokens * prixSortie) / 1_000_000;
console.log("coût estimé  :", cost.toFixed(6), "$");
