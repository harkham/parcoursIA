/**
 * Solution de référence — Exercice 00 (Hello Claude).
 * Essaie vraiment avant de lire ! pnpm verify 00 --solution pour la tester.
 */
import Anthropic from "@anthropic-ai/sdk";

// Sonnet 5.5 par défaut ; `pnpm ex 00 --modele opus|haiku` change de modèle via CLAUDE_MODEL.
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5";
// Tarifs en $ par million de tokens (entrée, sortie).
const TARIFS: Record<string, { entree: number; sortie: number }> = {
  "claude-opus-5-5": { entree: 4, sortie: 20 },
  "claude-sonnet-5-5": { entree: 2, sortie: 10 },
  "claude-haiku-5-5": { entree: 0.1, sortie: 0.5 },
};

const question = process.argv.slice(2).join(" ").trim();
if (!question) {
  console.error('Usage : pnpm ex 00 -- "ta question"');
  process.exit(1);
}

const client = new Anthropic();
const response = await client.messages.create({
  model: MODEL,
  max_tokens: 16000,
  messages: [{ role: "user", content: question }],
});

for (const block of response.content) {
  if (block.type === "text") console.log(block.text);
}

const { input_tokens, output_tokens } = response.usage;
const tarif = TARIFS[MODEL] ?? TARIFS["claude-sonnet-5-5"];
const cout = (input_tokens * tarif.entree + output_tokens * tarif.sortie) / 1_000_000;
console.log(`\n[tokens] entrée=${input_tokens} sortie=${output_tokens} coût=${cout.toFixed(6)}$`);
