/**
 * Exemple 08 — compter avant d'envoyer.
 * count_tokens mesure l'entrée d'une requête sans lancer de génération. On en déduit le coût
 * d'entrée d'un traitement de 200 questions sur les CGV, sans cache, avec cache, puis en lot.
 * Lancer : pnpm example 08 estimer-cout
 */
import fs from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5"; // --modele opus|haiku pour changer

const QUESTIONS_PAR_JOUR = 200;
const PRIX = { entree: 4, ecritureCache: 5, lectureCache: 0.2 }; // $ par million de tokens, Opus 5.5

const cgv = fs.readFileSync("cgv.md", "utf8");
const SYSTEM: Anthropic.TextBlockParam[] = [
  { type: "text", text: "Tu réponds aux questions des conseillers de Cordée à partir des CGV ci-dessous, en citant l'article." },
  { type: "text", text: cgv, cache_control: { type: "ephemeral" } },
];

const client = new Anthropic();

// Deux mesures : la question seule, puis la question avec les CGV. La différence, c'est le poids du document.
const question = "Un client suisse doit-il payer la TVA française ?";
const seule = await client.messages.countTokens({ model: MODEL, messages: [{ role: "user", content: question }] });
const complete = await client.messages.countTokens({
  model: MODEL,
  system: SYSTEM,
  messages: [{ role: "user", content: question }],
});
const prefixe = complete.input_tokens - seule.input_tokens; // ce qui se répète d'une question à l'autre

const parMillion = (tokens: number, prix: number) => (tokens * prix) / 1_000_000;
const sansCache = parMillion(complete.input_tokens * QUESTIONS_PAR_JOUR, PRIX.entree);
// Hypothèse : les questions arrivent à moins de 5 minutes d'intervalle, une seule écriture suffit.
const avecCache =
  parMillion(prefixe, PRIX.ecritureCache) +
  parMillion(prefixe * (QUESTIONS_PAR_JOUR - 1), PRIX.lectureCache) +
  parMillion(seule.input_tokens * QUESTIONS_PAR_JOUR, PRIX.entree);

console.log(`Question seule      : ${seule.input_tokens} tokens`);
console.log(`Question + CGV      : ${complete.input_tokens} tokens (préfixe répété : ${prefixe})`);
console.log(`\nEntrée pour ${QUESTIONS_PAR_JOUR} questions par jour (sortie non comprise) :`);
console.log(`  sans cache        : ${sansCache.toFixed(4)} $`);
console.log(`  avec cache        : ${avecCache.toFixed(4)} $ (${((1 - avecCache / sansCache) * 100).toFixed(0)} % de moins)`);
console.log(`  avec cache, en lot: ${(avecCache * 0.5).toFixed(4)} $ (la Batch API divise tout par deux)`);
if (prefixe < 512) console.log("\n⚠️  Préfixe sous les 512 tokens : Opus 5.5 ne le mettra pas en cache (sans erreur).");
