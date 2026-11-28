/**
 * Exemple 07 — le même agent SAV que dans approbation.ts, avec le Tool Runner du SDK (bêta).
 * Le SDK écrit la boucle : appel, exécution des outils, renvoi des résultats, arrêt.
 * Tu gardes la main par ses crochets : l'approbation dans run(), un journal de chaque tour avec
 * generateToolResponse(), un plafond avec max_iterations, et la vérification du stop_reason final.
 * Lancer : pnpm example 07 tool-runner
 */
import readline from "node:readline/promises";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5"; // --modele opus|haiku pour changer

const COMMANDES: Record<string, { client: string; total_eur: number; statut: string; note: string }> = {
  "CMD-1047": { client: "Léa Fontaine", total_eur: 214.8, statut: "livrée", note: "Veste reçue avec une couture ouverte (photo jointe au ticket)." },
  "CMD-1051": { client: "Marc Dubois", total_eur: 64.9, statut: "livrée", note: "" },
};

async function demanderAccord(question: string): Promise<boolean> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
  try {
    return (await rl.question(`\n⚠️  ${question} Valider ? [o/N] `)).trim().toLowerCase() === "o";
  } finally {
    rl.close();
  }
}

// Un outil = schéma Zod + fonction run. Le SDK génère l'input_schema et valide l'entrée avant d'appeler run.
const getOrder = betaZodTool({
  name: "get_order",
  description: "Renvoie une commande (client, montant total, statut, note du SAV). Utilise-le avant toute décision.",
  strict: true,
  inputSchema: z.object({ order_id: z.string().describe("Numéro de commande, par exemple CMD-1047.") }),
  run: async ({ order_id }) => {
    const commande = COMMANDES[order_id];
    if (!commande) throw new Error(`Aucune commande ${order_id}.`); // le runner en fait un tool_result is_error
    return JSON.stringify({ order_id, ...commande });
  },
});

const refundOrder = betaZodTool({
  name: "refund_order",
  description:
    "Rembourse tout ou partie d'une commande. Action IRRÉVERSIBLE, validée par un opérateur humain avant exécution. " +
    "N'appelle cet outil que si le remboursement est justifié par la commande et la demande du client.",
  strict: true,
  inputSchema: z.object({
    order_id: z.string(),
    amount_eur: z.number().describe("Montant à rembourser, en euros."),
    reason: z.string().describe("Motif, en une phrase, montré à l'opérateur."),
  }),
  // L'approbation humaine se place DANS run : le runner n'exécute rien d'autre que ce que tu écris ici.
  run: async ({ order_id, amount_eur, reason }) => {
    const commande = COMMANDES[order_id];
    if (!commande) throw new Error(`Aucune commande ${order_id} : remboursement impossible.`);
    if (amount_eur <= 0 || amount_eur > commande.total_eur) {
      throw new Error(`Montant refusé : ${amount_eur} € pour une commande de ${commande.total_eur} €.`);
    }
    if (!(await demanderAccord(`Claude veut rembourser ${amount_eur.toFixed(2)} € sur ${order_id}. Motif : ${reason}`))) {
      throw new Error("Remboursement refusé par l'opérateur. Ne le propose plus : un conseiller recontacte le client sous 24 h.");
    }
    return `Remboursement de ${amount_eur.toFixed(2)} € enregistré sur ${order_id}.`;
  },
});

const client = new Anthropic();
const runner = client.beta.messages.toolRunner({
  model: MODEL,
  max_tokens: 16000,
  max_iterations: 6, // plafond d'appels à l'API : au-delà, la boucle s'arrête SANS erreur
  system: "Tu es le conseiller SAV de Cordée. Vérifie la commande avant toute action. Réponds en français, en vouvoyant.",
  tools: [getOrder, refundOrder],
  messages: [
    {
      role: "user",
      content: "Bonjour, ma veste (commande CMD-1047) est arrivée avec une couture ouverte. Je voudrais être remboursée de la veste, 189 €.",
    },
  ],
  // Par défaut, ce SDK fait tourner la boucle sur un « message thread » (bêta) : le serveur garde la conversation
  // quelques minutes et chaque tour n'envoie que les nouveaux messages. thread: false renvoie tout l'historique.
});

let tokens = 0;
for await (const message of runner) {
  // Chaque réponse est rendue AVANT l'exécution de ses outils : c'est ici qu'on observe, trace ou intervient.
  tokens += message.usage.input_tokens + message.usage.output_tokens;
  console.log(`Tour → ${message.stop_reason} (${tokens} tokens cumulés)`);
  // generateToolResponse() exécute les outils du tour QUEL QUE SOIT le stop_reason : on ne l'appelle que sur
  // tool_use (jamais sur max_tokens ou refusal, où l'entrée peut être coupée). Le runner réutilise ce résultat.
  if (message.stop_reason !== "tool_use") continue;
  const reponse = await runner.generateToolResponse();
  const resultats = Array.isArray(reponse?.content) ? reponse.content : [];
  for (const bloc of resultats) {
    if (bloc.type === "tool_result") console.log(`    ${bloc.is_error ? "✗" : "✓"} ${bloc.tool_use_id}`);
  }
}

const final = await runner.done();
// Le runner s'arrête aussi sur max_tokens, refusal… et en silence sur max_iterations : vérifie toujours.
if (final.stop_reason === "tool_use") console.log(`Plafond de max_iterations atteint (${tokens} tokens).`);
else if (final.stop_reason !== "end_turn") console.log(`Arrêt sur ${final.stop_reason}.`);
for (const block of final.content) if (block.type === "text") console.log(`\n${block.text}`);
