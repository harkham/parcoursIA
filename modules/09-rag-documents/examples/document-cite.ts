/**
 * Exemple 09 — un document texte, des citations.
 * Envoie la charte du télétravail en bloc document (citations activées), pose une question,
 * puis affiche la réponse avec des renvois [1], [2]… et la liste des passages cités.
 * Lancer : pnpm example 09 document-cite [-- "ta question"]
 */
import fs from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5"; // --modele opus|haiku pour changer

const charte = fs.readFileSync("charte-teletravail.md", "utf8");
const question =
  process.argv.slice(2).join(" ").trim() ||
  "Je suis au service client : combien de jours de télétravail puis-je prendre en décembre ?";

const client = new Anthropic();
const response = await client.messages.create({
  model: MODEL,
  max_tokens: 16000,
  messages: [
    {
      role: "user",
      content: [
        {
          type: "document",
          source: { type: "text", media_type: "text/plain", data: charte },
          title: "Charte du télétravail",
          citations: { enabled: true },
        },
        { type: "text", text: question },
      ],
    },
  ],
});

if (response.stop_reason === "max_tokens") {
  console.error("Réponse tronquée (max_tokens).");
  process.exit(2);
}
if (response.stop_reason === "refusal") {
  console.error(`Refus : ${response.stop_details?.explanation ?? "sans explication"}`);
  process.exit(3);
}

// La réponse arrive en plusieurs blocs text : on les recolle, en ajoutant un renvoi [n] après chaque bloc cité.
const passages: string[] = [];
let texte = "";
for (const block of response.content) {
  if (block.type !== "text") continue;
  texte += block.text;
  for (const citation of block.citations ?? []) {
    if (citation.type !== "char_location") continue; // document texte → positions en caractères
    const passage =
      `${citation.document_title} (caractères ${citation.start_char_index} à ${citation.end_char_index}) : ` +
      `« ${citation.cited_text.trim()} »`;
    let n = passages.indexOf(passage) + 1;
    if (n === 0) n = passages.push(passage);
    texte += `[${n}]`;
  }
}

console.log(texte.trim());
console.log("\nPassages cités :");
if (passages.length === 0) console.log("  (aucun)");
passages.forEach((passage, i) => console.log(`  [${i + 1}] ${passage}`));
console.log(`\n[tokens] entrée=${response.usage.input_tokens} sortie=${response.usage.output_tokens}`);
