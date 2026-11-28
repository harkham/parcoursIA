/**
 * Exemple 09 — un PDF téléversé une fois avec la Files API, puis cité page par page.
 * Téléverse livret-accueil.pdf, pose une question en référençant le file_id (citations activées),
 * affiche les citations page_location, puis supprime le fichier (il resterait stocké sinon).
 * Lancer : pnpm example 09 pdf-files-api [-- "ta question"]
 */
import fs from "node:fs";
import Anthropic, { toFile } from "@anthropic-ai/sdk";
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5"; // --modele opus|haiku pour changer

const question = process.argv.slice(2).join(" ").trim() || "J'ai perdu mon badge : que dois-je faire, et qui contacter ?";

const client = new Anthropic();

// 1. Téléversement : une seule fois, quel que soit le nombre de questions posées ensuite.
const fichier = await client.files.upload({
  file: await toFile(fs.createReadStream("livret-accueil.pdf"), "livret-accueil.pdf", { type: "application/pdf" }),
});
console.log(`Fichier téléversé : ${fichier.id}\n`);

try {
  // 2. Le document est référencé par son file_id : la requête ne transporte plus le PDF.
  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 16000,
    messages: [
      {
        role: "user",
        content: [
          {
            type: "document",
            source: { type: "file", file_id: fichier.id },
            title: "Livret d'accueil",
            citations: { enabled: true },
          },
          { type: "text", text: question },
        ],
      },
    ],
  });

  if (response.stop_reason === "refusal") {
    console.error(`Refus : ${response.stop_details?.explanation ?? "sans explication"}`);
    process.exitCode = 3;
  } else {
    let texte = "";
    const sources: string[] = [];
    for (const block of response.content) {
      if (block.type !== "text") continue;
      texte += block.text;
      for (const citation of block.citations ?? []) {
        // Un PDF est cité par pages (numérotées à partir de 1).
        if (citation.type === "page_location") {
          sources.push(`p. ${citation.start_page_number} à ${citation.end_page_number} : « ${citation.cited_text.trim()} »`);
        }
      }
    }
    console.log(texte.trim());
    console.log("\nSources :");
    console.log(sources.length ? [...new Set(sources)].map((s) => `  - ${s}`).join("\n") : "  (aucune citation)");
  }
} finally {
  // 3. Les fichiers restent stockés jusqu'à leur suppression.
  await client.files.delete(fichier.id);
  console.log(`\nFichier ${fichier.id} supprimé.`);
}
