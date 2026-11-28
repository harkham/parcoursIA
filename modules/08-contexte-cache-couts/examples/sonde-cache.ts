/**
 * Exemple 08 — la sonde de cache : deux requêtes au même préfixe, l'une après l'autre,
 * et les quatre compteurs de usage pour chacune. La seconde doit lire le cache.
 * Avec --date, la date et l'heure sont ajoutées en tête du system : l'invalidateur silencieux classique.
 * Lancer : pnpm example 08 sonde-cache        puis : pnpm example 08 sonde-cache -- --date
 */
import fs from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5"; // --modele opus|haiku pour changer

const avecDate = process.argv.slice(2).includes("--date");
const cgv = fs.readFileSync("cgv.md", "utf8");

/** Le system, reconstruit à chaque appel pour montrer ce que coûte une valeur qui change. */
function system(): Anthropic.TextBlockParam[] {
  const consigne = "Tu réponds aux questions des conseillers de Cordée à partir des CGV ci-dessous, en citant l'article.";
  const entete = avecDate ? `Horodatage : ${new Date().toISOString()}\n` : ""; // ✗ change à chaque appel
  return [
    { type: "text", text: entete + consigne },
    { type: "text", text: cgv, cache_control: { type: "ephemeral" } },
  ];
}

const client = new Anthropic();
const questions = ["Un client suisse doit-il payer la TVA française ?", "Peut-on retourner un casque déjà porté ?"];
const usages: Anthropic.Usage[] = [];

for (const question of questions) {
  // Séquentiel : la seconde requête part après la réponse à la première, sinon elle ne peut rien lire.
  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 16000,
    output_config: { effort: "low" },
    system: system(),
    messages: [{ role: "user", content: question }],
  });
  const u = response.usage;
  usages.push(u);
  console.log(
    `${question}\n  entrée=${u.input_tokens} écrits_cache=${u.cache_creation_input_tokens ?? 0} ` +
      `lus_cache=${u.cache_read_input_tokens ?? 0} sortie=${u.output_tokens}`,
  );
}

const lus = usages[1].cache_read_input_tokens ?? 0;
if (lus > 0) {
  console.log(`\n✓ La seconde requête a lu ${lus} tokens depuis le cache.`);
} else {
  console.log("\n✗ Aucune lecture de cache sur la seconde requête.");
  console.log(
    avecDate
      ? "  Normal : l'horodatage en tête du system change le préfixe à chaque appel. Relance sans --date."
      : "  Cherche ce qui diffère entre les deux requêtes (ou : préfixe sous 512 tokens, ou faux serveur avec --mock).",
  );
}
