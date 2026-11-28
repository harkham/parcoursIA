/**
 * Exemple 07 — approbation humaine avant une action sensible.
 * L'agent du SAV peut consulter une commande librement, mais un remboursement (irréversible, de l'argent
 * qui sort) passe par deux barrières : une règle métier vérifiée par le code, PUIS un « oui » de l'opérateur.
 * Un refus n'est pas un plantage : il repart chez Claude en is_error, avec la conduite à tenir.
 * Lancer : pnpm example 07 approbation
 */
import readline from "node:readline/promises";
import Anthropic from "@anthropic-ai/sdk";
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5"; // --modele opus|haiku pour changer

const COMMANDES: Record<string, { client: string; total_eur: number; statut: string; note: string }> = {
  "CMD-1047": { client: "Léa Fontaine", total_eur: 214.8, statut: "livrée", note: "Veste reçue avec une couture ouverte (photo jointe au ticket)." },
  "CMD-1051": { client: "Marc Dubois", total_eur: 64.9, statut: "livrée", note: "" },
};

const TOOLS: Anthropic.Tool[] = [
  {
    name: "get_order",
    description: "Renvoie une commande (client, montant total, statut, note du SAV). Utilise-le avant toute décision.",
    strict: true,
    input_schema: {
      type: "object",
      properties: { order_id: { type: "string" } },
      required: ["order_id"],
      additionalProperties: false,
    },
  },
  {
    name: "refund_order",
    description:
      "Rembourse tout ou partie d'une commande. Action IRRÉVERSIBLE, validée par un opérateur humain avant exécution. " +
      "N'appelle cet outil que si le remboursement est justifié par la commande et la demande du client.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        order_id: { type: "string" },
        amount_eur: { type: "number", description: "Montant à rembourser, en euros." },
        reason: { type: "string", description: "Motif, en une phrase, montré à l'opérateur." },
      },
      required: ["order_id", "amount_eur", "reason"],
      additionalProperties: false,
    },
  },
];

/** Les actions qui exigent un humain : celles qu'on ne peut pas défaire. */
const SENSIBLES = new Set(["refund_order"]);

async function demanderAccord(question: string): Promise<boolean> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
  try {
    const reponse = await rl.question(`\n⚠️  ${question} Valider ? [o/N] `);
    return reponse.trim().toLowerCase() === "o";
  } finally {
    rl.close();
  }
}

async function lancerOutil(appel: Anthropic.ToolUseBlock): Promise<string> {
  if (appel.name === "get_order") {
    const { order_id } = appel.input as { order_id: string };
    const commande = COMMANDES[order_id];
    if (!commande) throw new Error(`Aucune commande ${order_id}.`);
    return JSON.stringify({ order_id, ...commande });
  }
  if (appel.name === "refund_order") {
    const { order_id, amount_eur, reason } = appel.input as { order_id: string; amount_eur: number; reason: string };
    const commande = COMMANDES[order_id];
    // Barrière 1 : la règle métier, vérifiée par le code (strict garantit la forme, pas le sens).
    if (!commande) throw new Error(`Aucune commande ${order_id} : remboursement impossible.`);
    if (amount_eur <= 0 || amount_eur > commande.total_eur) {
      throw new Error(`Montant refusé : ${amount_eur} € pour une commande de ${commande.total_eur} €.`);
    }
    // Barrière 2 : l'humain, qui voit exactement ce qui va être exécuté.
    const accord = await demanderAccord(`Claude veut rembourser ${amount_eur.toFixed(2)} € sur ${order_id} (${commande.client}). Motif : ${reason}`);
    if (!accord) {
      throw new Error("Remboursement refusé par l'opérateur. Ne le propose plus : indique au client qu'un conseiller le recontacte sous 24 h.");
    }
    return `Remboursement de ${amount_eur.toFixed(2)} € enregistré sur ${order_id}.`;
  }
  throw new Error(`Outil inconnu : ${appel.name}.`);
}

async function executerOutil(appel: Anthropic.ToolUseBlock): Promise<Anthropic.ToolResultBlockParam> {
  try {
    return { type: "tool_result", tool_use_id: appel.id, content: await lancerOutil(appel) };
  } catch (err) {
    return { type: "tool_result", tool_use_id: appel.id, content: err instanceof Error ? err.message : String(err), is_error: true };
  }
}

const client = new Anthropic();
const messages: Anthropic.MessageParam[] = [
  {
    role: "user",
    content: "Bonjour, ma veste (commande CMD-1047) est arrivée avec une couture ouverte. Je voudrais être remboursée de la veste, 189 €.",
  },
];

for (let tour = 1; tour <= 6; tour++) {
  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 16000,
    system: "Tu es le conseiller SAV de Cordée. Vérifie la commande avant toute action. Réponds en français, en vouvoyant.",
    tools: TOOLS,
    messages,
  });
  if (response.stop_reason !== "tool_use") {
    for (const block of response.content) if (block.type === "text") console.log(`\n${block.text}`);
    if (response.stop_reason !== "end_turn") console.log(`(arrêt sur ${response.stop_reason})`);
    process.exit(0);
  }
  messages.push({ role: "assistant", content: response.content });
  const appels = response.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
  // Les actions sensibles s'exécutent une par une (une question à la fois pour l'opérateur), jamais en parallèle.
  const resultats: Anthropic.ToolResultBlockParam[] = [];
  for (const appel of appels) {
    console.log(`[${SENSIBLES.has(appel.name) ? "SENSIBLE" : "lecture"}] ${appel.name} ${JSON.stringify(appel.input)}`);
    resultats.push(await executerOutil(appel));
  }
  messages.push({ role: "user", content: resultats });
}
console.log("Plafond de 6 appels atteint.");
process.exit(4);
