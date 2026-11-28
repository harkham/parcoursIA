/**
 * Exercice 05 — Agent de suivi de commande
 * Énoncé : modules/05-tool-use/exercice.md (ou dans la plateforme : pnpm dev)
 *
 * Lancer pour de vrai : pnpm ex 05 -- "Où en est ma commande CMD-1042 ?"
 * Vérifier            : pnpm verify 05
 *
 * Les données (data/orders.json, data/shipments.json) sont lues par ./commandes.ts : tu n'as pas à y toucher.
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

// TODO 1 : déclarer les deux outils, get_order (argument order_id) et get_shipment (argument tracking_number).
//          Pour chacun : name, description (ce que fait l'outil ET quand l'utiliser), input_schema
//          (type "object", properties, required, additionalProperties: false) et strict: true.
const TOOLS: Anthropic.Tool[] = [];

/** Signale un appel d'outil sur la sortie d'erreur (stdout reste réservé à la réponse finale). */
function afficherAppel(appel: Anthropic.ToolUseBlock) {
  console.error(`[outil] ${appel.name} ${JSON.stringify(appel.input)}`);
}

/** Transforme un bloc tool_use en tool_result. */
function executerOutil(appel: Anthropic.ToolUseBlock): Anthropic.ToolResultBlockParam {
  afficherAppel(appel);
  // TODO 2 : selon appel.name, appeler trouverCommande ou trouverExpedition avec l'argument de appel.input.
  //   - trouvé     → { type: "tool_result", tool_use_id: appel.id, content: JSON.stringify(enregistrement) }
  //   - introuvable, outil inconnu ou exception → même bloc avec is_error: true et un message
  //     qui cite l'identifiant demandé et dit à Claude quoi faire.
  throw new Error("TODO 2 : exécuter l'outil demandé et construire le tool_result");
}

const question = process.argv.slice(2).join(" ").trim();
if (!question) {
  console.error('Usage : pnpm ex 05 -- "Où en est ma commande CMD-1042 ?"');
  process.exit(1);
}

const client = new Anthropic();
const messages: Anthropic.MessageParam[] = [{ role: "user", content: question }];

// TODO 3 : la boucle. Appelle Claude (model, max_tokens, system, tools, messages).
//   Tant que response.stop_reason === "tool_use" :
//     - si c'était le MAX_TOURS-ième appel : message contenant « plafond » sur stderr, code de sortie 4 ;
//     - ajoute TOUT response.content comme message assistant (blocs thinking compris) ;
//     - exécute chaque bloc tool_use avec executerOutil et ajoute TOUS les résultats dans UN SEUL message user ;
//     - rappelle Claude.

// TODO 4 : la fin.
//   - stop_reason "max_tokens" → message sur stderr, code 2 (n'exécute aucun outil de ce tour) ;
//   - stop_reason "refusal"    → message sur stderr (response.stop_details?.explanation), code 3 ;
//   - sinon                    → affiche tous les blocs text de la réponse finale sur stdout.

throw new Error("TODO 3 : écrire la boucle d'outils");
