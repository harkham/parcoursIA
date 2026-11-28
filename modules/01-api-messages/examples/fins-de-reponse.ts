/**
 * Exemple 01 — deux façons de s'arrêter avant end_turn : max_tokens et stop_sequence.
 * 1. Un plafond max_tokens trop bas : la réflexion le grignote, la réponse est coupée.
 * 2. Une séquence d'arrêt : la génération s'interrompt dès qu'elle apparaît.
 * Lancer : pnpm example 01 fins-de-reponse
 */
import Anthropic from "@anthropic-ai/sdk";
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5"; // --modele opus|haiku pour changer

const client = new Anthropic();

/** Décrit une réponse : pourquoi elle s'arrête, combien de réflexion, et le texte obtenu. */
function decrire(titre: string, response: Anthropic.Message) {
  const texte = response.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n");
  console.log(`\n=== ${titre} ===`);
  console.log(`stop_reason : ${response.stop_reason}`);
  if (response.stop_reason === "stop_sequence") console.log(`séquence    : ${JSON.stringify(response.stop_sequence)}`);
  console.log(`sortie      : ${response.usage.output_tokens} tokens, dont réflexion : ${response.usage.output_tokens_details?.thinking_tokens ?? "?"}`);
  console.log(`texte       : ${texte ? `${texte.length} caractères` : "AUCUN bloc text"}`);
  if (texte) console.log(texte.slice(0, 400) + (response.stop_reason === "max_tokens" ? " […] [tronqué]" : ""));
}

// 1. Un guide détaillé avec seulement 300 tokens de sortie autorisés : il sera coupé.
const coupe = await client.messages.create({
  model: MODEL,
  max_tokens: 300, // volontairement trop bas : ne fais jamais ça en vrai
  messages: [{ role: "user", content: "Rédige un guide détaillé (environ 800 mots) pour choisir sa première corde d'escalade." }],
});
decrire("max_tokens: 300", coupe);

// 2. Une réplique de conseiller dans un dialogue de formation : on s'arrête avant que Claude écrive la suite du client.
const replique = await client.messages.create({
  model: MODEL,
  max_tokens: 16000,
  system: "Tu joues un conseiller du SAV de Cordée dans un dialogue de formation. Écris la prochaine réplique du conseiller.",
  stop_sequences: ["\nClient :"],
  messages: [{ role: "user", content: "Client : Ma corde est effilochée après deux sorties.\nConseiller :" }],
});
decrire("stop_sequences: [\"\\nClient :\"]", replique);
