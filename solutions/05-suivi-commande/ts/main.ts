/**
 * Solution de référence — Exercice 05 (Agent de suivi de commande).
 * Essaie vraiment avant de lire ! pnpm verify 05 --solution pour la tester.
 */
import Anthropic from "@anthropic-ai/sdk";
import { trouverCommande, trouverExpedition } from "./commandes";

const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5";
const MAX_TOURS = 6; // nombre maximal d'appels à l'API pour une même question

const SYSTEM = `Tu es l'assistant du service client de Cordée, boutique en ligne de matériel d'escalade et de randonnée basée à Annecy. Tu réponds aux questions des clients sur leurs commandes.
- Vérifie toujours avec les outils avant d'affirmer quoi que ce soit sur une commande ou un colis. N'invente jamais un statut, une date ou un numéro.
- Quand une commande a des numéros de suivi, consulte chaque expédition pour dire où en est le colis.
- Si un numéro est introuvable, dis-le simplement et demande au client de vérifier son mail de confirmation.
- Réponds en français, en vouvoyant le client, en quelques phrases claires. Écris les dates en toutes lettres (ex : « lundi 30 novembre »).`;

// Les deux outils : un nom, une description qui dit QUOI et QUAND, un schéma JSON des arguments.
// strict: true garantit des arguments conformes au schéma (il exige additionalProperties: false).
const TOOLS: Anthropic.Tool[] = [
  {
    name: "get_order",
    description:
      "Renvoie une commande Cordée : statut, date, articles, montants, mode de livraison, numéros de suivi des colis " +
      "et note éventuelle (annulation, remboursement, paiement attendu, réapprovisionnement). " +
      "Utilise cet outil dès que le client cite un numéro de commande (de la forme CMD-1234).",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        order_id: { type: "string", description: "Numéro de commande, par exemple CMD-1042." },
      },
      required: ["order_id"],
      additionalProperties: false,
    },
  },
  {
    name: "get_shipment",
    description:
      "Renvoie le suivi d'un colis : transporteur, statut, date de livraison estimée, note du transporteur " +
      "(retard, adresse incomplète, point relais) et historique des événements. " +
      "Utilise cet outil pour chaque numéro de suivi (champ tracking_numbers) d'une commande.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        tracking_number: { type: "string", description: "Numéro de suivi du colis, par exemple CA-48219077." },
      },
      required: ["tracking_number"],
      additionalProperties: false,
    },
  },
];

/** Signale un appel d'outil sur la sortie d'erreur (stdout reste réservé à la réponse finale). */
function afficherAppel(appel: Anthropic.ToolUseBlock) {
  console.error(`[outil] ${appel.name} ${JSON.stringify(appel.input)}`);
}

/** Exécute l'outil demandé. Lève une erreur (avec un message utile au modèle) en cas d'échec. */
function lancerOutil(nom: string, input: unknown): string {
  if (nom === "get_order") {
    const { order_id } = input as { order_id: string };
    const commande = trouverCommande(order_id);
    if (!commande) {
      throw new Error(
        `Aucune commande ${order_id}. Les numéros de commande ont la forme CMD-1234 : ` +
          "demande au client de vérifier le numéro dans son mail de confirmation.",
      );
    }
    return JSON.stringify(commande);
  }
  if (nom === "get_shipment") {
    const { tracking_number } = input as { tracking_number: string };
    const expedition = trouverExpedition(tracking_number);
    if (!expedition) {
      throw new Error(
        `Aucun colis avec le numéro de suivi ${tracking_number}. ` +
          "Utilise uniquement les numéros du champ tracking_numbers renvoyé par get_order.",
      );
    }
    return JSON.stringify(expedition);
  }
  throw new Error(`Outil inconnu : ${nom}. Outils disponibles : get_order, get_shipment.`);
}

/** Transforme un bloc tool_use en tool_result. Une erreur d'outil ne tue pas le programme : elle repart chez Claude. */
function executerOutil(appel: Anthropic.ToolUseBlock): Anthropic.ToolResultBlockParam {
  afficherAppel(appel);
  try {
    return { type: "tool_result", tool_use_id: appel.id, content: lancerOutil(appel.name, appel.input) };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { type: "tool_result", tool_use_id: appel.id, content: message, is_error: true };
  }
}

const question = process.argv.slice(2).join(" ").trim();
if (!question) {
  console.error('Usage : pnpm ex 05 -- "Où en est ma commande CMD-1042 ?"');
  process.exit(1);
}

const client = new Anthropic();
// L'historique ne fait que s'allonger : on ajoute à la fin, on ne réécrit jamais un message déjà envoyé.
const messages: Anthropic.MessageParam[] = [{ role: "user", content: question }];

function demanderAClaude() {
  return client.messages.create({ model: MODEL, max_tokens: 16000, system: SYSTEM, tools: TOOLS, messages });
}

let response = await demanderAClaude();
let tours = 1;

// Tant que Claude demande des outils : on exécute, on renvoie les résultats, on rappelle.
while (response.stop_reason === "tool_use") {
  if (tours >= MAX_TOURS) {
    console.error(`Plafond de ${MAX_TOURS} tours atteint sans réponse finale : la question est transmise à un conseiller.`);
    process.exit(4);
  }
  // 1. Le message assistant COMPLET, tel quel : thinking + text + tool_use.
  messages.push({ role: "assistant", content: response.content });
  // 2. Un tool_result par tool_use, tous dans UN SEUL message user.
  const appels = response.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
  messages.push({ role: "user", content: appels.map(executerOutil) });

  response = await demanderAClaude();
  tours++;
}

if (response.stop_reason === "max_tokens") {
  // Un tool_use coupé en plein milieu aurait une entrée incomplète : on n'exécute rien.
  console.error("Réponse tronquée (max_tokens atteint) : aucune action n'a été exécutée pour ce tour.");
  process.exit(2);
}
if (response.stop_reason === "refusal") {
  const raison = response.stop_details?.explanation ?? "aucune explication fournie";
  console.error(`Claude a refusé de répondre (${raison}). La question est transmise à un conseiller.`);
  process.exit(3);
}

for (const block of response.content) {
  if (block.type === "text") console.log(block.text);
}
