/**
 * Exemple 09 — contextual retrieval : situer chaque morceau dans son document avant de l'indexer.
 * Pour chaque section de la charte du télétravail, Claude écrit une ou deux phrases de contexte,
 * que l'on indexerait AVEC le morceau. Le document complet est mis en cache (cache_control) :
 * d'un appel à l'autre, seul le morceau change.
 * Lancer : pnpm example 09 contexte-morceaux
 */
import fs from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5"; // --modele opus|haiku pour changer

const document = fs.readFileSync("charte-teletravail.md", "utf8");
const morceaux = document
  .split(/^## /m)
  .slice(1)
  .map((bloc) => bloc.trim());

const client = new Anthropic();

for (const morceau of morceaux) {
  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 16000,
    output_config: { effort: "low" }, // tâche courte et répétée sur tout le corpus : peu de réflexion suffit
    messages: [
      {
        role: "user",
        content: [
          {
            type: "text",
            text: `<document>\n${document}\n</document>`,
            cache_control: { type: "ephemeral" }, // préfixe identique à chaque appel : relu depuis le cache
          },
          {
            type: "text",
            text:
              `Voici un morceau de ce document :\n<morceau>\n${morceau}\n</morceau>\n` +
              "Écris une ou deux phrases qui situent ce morceau dans l'ensemble du document, pour améliorer " +
              "sa recherche. Réponds uniquement par ces phrases.",
          },
        ],
      },
    ],
  });

  const contexte = response.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();
  const { input_tokens, cache_creation_input_tokens, cache_read_input_tokens } = response.usage;
  console.log(`── ${morceau.split("\n")[0]}`);
  console.log(`   contexte : ${contexte}`);
  console.log(
    `   [tokens] entrée=${input_tokens} écrits en cache=${cache_creation_input_tokens ?? 0} lus du cache=${cache_read_input_tokens ?? 0}\n`,
  );
}
// À indexer ensuite : `${contexte}\n${morceau}` (BM25 et/ou embeddings). Le morceau envoyé à Claude reste le texte d'origine.
