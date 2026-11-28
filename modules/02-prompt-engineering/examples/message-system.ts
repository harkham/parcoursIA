/**
 * Exemple 02 — changer une consigne en cours de conversation avec un message { role: "system" }.
 * Le system initial ne change pas (cache et historique intacts) : la nouvelle consigne est ajoutée
 * à la suite des messages, avec l'autorité de l'opérateur.
 * Lancer : pnpm example 02 message-system
 */
import Anthropic from "@anthropic-ai/sdk";
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5"; // --modele opus|haiku pour changer

const client = new Anthropic();

const SYSTEM = `Tu aides un conseiller du service client de Cordée, boutique de matériel d'escalade et de randonnée, à rédiger ses réponses aux clients. Nous vouvoyons toujours nos clients et signons « L'équipe du service client Cordée ».`;

function texte(response: Anthropic.Message): string {
  return response.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n");
}

const messages: Anthropic.MessageParam[] = [
  {
    role: "user",
    content: "Un client demande s'il peut échanger ses chaussures Sentier en 41 contre du 42. Rédige une réponse courte.",
  },
];

const premier = await client.messages.create({ model: MODEL, max_tokens: 16000, system: SYSTEM, messages });
console.log("=== Premier brouillon ===\n" + texte(premier));

// L'historique ne fait que s'allonger : on ajoute la réponse complète (blocs thinking compris), puis la suite.
messages.push({ role: "assistant", content: premier.content });
messages.push({ role: "user", content: "Le client est un club d'escalade partenaire. Reprends le brouillon." });
// La nouvelle consigne de l'opérateur : après un message user, en dernière position.
messages.push({ role: "system", content: "Le conseiller passe en mode partenaires : ton plus formel, et propose au client un rendez-vous téléphonique avec son conseiller." });

const second = await client.messages.create({ model: MODEL, max_tokens: 16000, system: SYSTEM, messages });
console.log("\n=== Après le message system ===\n" + texte(second));
