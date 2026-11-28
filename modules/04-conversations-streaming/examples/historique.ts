/**
 * Exemple 04 — Une conversation à la main : l'historique et son coût
 *
 * Montre : l'API sans état (on renvoie tout l'historique à chaque tour), la réponse COMPLÈTE de
 * l'assistant ajoutée à l'historique (blocs thinking compris), et input_tokens qui grossit à chaque tour.
 *
 * Lancer : pnpm example 04 historique
 */
import Anthropic from "@anthropic-ai/sdk";

// Sonnet 5.5 par défaut ; --modele opus|haiku change de modèle via CLAUDE_MODEL.
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5";

const SYSTEM =
  "Tu es le conseiller vendeur de Cordée, boutique de matériel d'escalade et de randonnée à Annecy. " +
  "Réponds en deux phrases au plus.";
const QUESTIONS = [
  "Je débute l'escalade en salle : de quoi ai-je besoin ?",
  "Et si je veux aller en falaise cet été ?",
  "Récapitule-moi la liste complète, salle et falaise.", // n'a de sens que si Claude « se souvient »
];

const client = new Anthropic();
const messages: Anthropic.MessageParam[] = [];

try {
  for (const [i, question] of QUESTIONS.entries()) {
    messages.push({ role: "user", content: question });
    const response = await client.messages.create({ model: MODEL, max_tokens: 16000, system: SYSTEM, messages });

    if (response.stop_reason === "refusal" || response.stop_reason === "max_tokens") {
      console.error(`Tour ${i + 1} interrompu (${response.stop_reason}) : fin de la démonstration.`);
      break;
    }
    // La réponse complète, telle quelle : c'est la suite exacte de la conversation.
    messages.push({ role: "assistant", content: response.content });

    const texte = response.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join("\n");
    console.log(`\n— Tour ${i + 1} : ${messages.length - 1} message(s) envoyé(s), ${response.usage.input_tokens} tokens en entrée`);
    console.log(`Client : ${question}`);
    console.log(`Claude : ${texte}`);
  }
} catch (err) {
  if (err instanceof Anthropic.APIError) {
    console.error(`Erreur de l'API (${err.status ?? "réseau"}) : ${err.message}`);
    process.exit(1);
  }
  throw err;
}
