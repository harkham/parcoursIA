/**
 * Exercice 06 — Boîte à outils CRM
 * Énoncé : modules/06-concevoir-outils/exercice.md (ou dans la plateforme : pnpm dev)
 *
 * Lancer pour de vrai : pnpm ex 06 -- "La cliente Léa Moreau de Lyon attend sa corde depuis une semaine, fais-lui un geste."
 * Vérifier            : pnpm verify 06
 *
 * Fourni : l'accès au CRM (./crm.ts), le prompt système, l'exécution des outils et la boucle (en bas du fichier).
 * À écrire : les trois définitions d'outils (TODO 1) et les trois fonctions d'outil (TODO 2 à 4).
 */
import Anthropic from "@anthropic-ai/sdk";
import {
  ErreurOutil,
  clients,
  commandes,
  decoderCurseur,
  demanderConfirmation,
  encoderCurseur,
  gestesExistants,
  interactions,
  journaliserGeste,
  normaliser,
  type Client,
  type Motif,
} from "./crm";

const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5";
const MAX_TOURS = 10;

const PAGE_DEFAUT = 5; // clients par page de recherche
const PAGE_MAX = 10;
const COMMANDES_AFFICHEES = 10; // commandes les plus récentes dans l'historique
const MONTANT_MIN = 5; // €
const SEUIL_CONFIRMATION = 20; // € : au-delà, le conseiller confirme
const PLAFOND = 50; // € : au-delà, refus

const CODES_MOTIF: Record<Motif, string> = {
  retard_livraison: "RET",
  produit_defectueux: "DEF",
  erreur_preparation: "PRE",
  geste_fidelite: "FID",
};

const SYSTEM = `Tu assistes les conseillers du service client de Cordée, boutique en ligne de matériel d'escalade et de randonnée basée à Annecy. Tu as accès au CRM : recherche de clients, historique d'achats, création de gestes commerciaux (bons d'achat).
- Retrouve toujours le client avec search_customers avant d'agir. S'il y a plusieurs homonymes, demande au conseiller de préciser (ville, e-mail) au lieu de choisir.
- Avant tout geste, consulte l'historique : la commande concernée doit appartenir au client, et aucun geste ne doit déjà exister pour ce motif.
- Barème indicatif : retard de livraison 10 à 15 €, erreur de préparation 10 à 20 €, produit défectueux 15 à 30 €, geste de fidélité 10 à 30 €. Jamais plus de 50 €.
- Réponds au conseiller en français, en quelques phrases : ce que tu as vérifié, ce que tu as fait (avec le code du bon), ce qui reste à faire.`;

// TODO 1 : déclarer search_customers, get_purchase_history et create_voucher (contrat : exercice.md, point 3).
//   - description d'au moins 150 caractères : ce que l'outil renvoie, quand l'utiliser, quand NE PAS l'utiliser, ses limites ;
//   - chaque propriété décrite (format, exemple, valeur par défaut), enums pour les valeurs fermées ;
//   - strict: true et additionalProperties: false ; pas de minimum / maximum / minLength / maxLength (refusés en strict) :
//     écris les bornes dans la description et vérifie-les dans le code.
const TOOLS: Anthropic.Tool[] = [];

/**
 * TODO 2 : recherche paginée (exercice.md, point 4).
 * Renvoie { total_matches, customers, next_cursor } (+ remaining et note s'il reste des résultats, note si aucun résultat).
 * Erreur prévue (query trop courte, curseur invalide) : throw new ErreurOutil("message qui dit quoi faire").
 */
function searchCustomers(input: { query: string; cursor?: string; limit?: number }): Record<string, unknown> {
  throw new Error("TODO 2 : écrire search_customers");
}

/**
 * TODO 3 : historique d'achats (exercice.md, point 5).
 * Au plus COMMANDES_AFFICHEES commandes, les plus récentes d'abord ; omitted_orders + note si on en omet.
 */
function getPurchaseHistory(input: { customer_id: string; format?: "concise" | "detailed" }): Record<string, unknown> {
  throw new Error("TODO 3 : écrire get_purchase_history");
}

/**
 * TODO 4 : création d'un bon d'achat (exercice.md, point 6). Contrôles dans cet ordre :
 * client et commande cohérents → idempotence (clé « commande:motif ») → montant (5 à 50 €)
 * → confirmation au-delà de 20 € (await demanderConfirmation(...)) → journaliserGeste(...).
 */
async function createVoucher(input: {
  customer_id: string;
  order_id: string;
  amount_eur: number;
  reason: Motif;
  comment: string;
}): Promise<Record<string, unknown>> {
  throw new Error("TODO 4 : écrire create_voucher");
}

// ───────────── À partir d'ici : l'exécution des outils et la boucle (fournies, vues au module 05) ─────────────

const OUTILS: Record<string, (input: any) => unknown> = {
  search_customers: searchCustomers,
  get_purchase_history: getPurchaseHistory,
  create_voucher: createVoucher,
};

/** Exécute un appel d'outil et construit le tool_result : erreur prévue → message pour Claude ; bug → trace pour toi. */
async function executerOutil(appel: Anthropic.ToolUseBlock): Promise<Anthropic.ToolResultBlockParam> {
  console.error(`[outil] ${appel.name} ${JSON.stringify(appel.input)}`);
  const outil = OUTILS[appel.name];
  try {
    if (!outil) throw new ErreurOutil(`Outil inconnu : ${appel.name}. Outils disponibles : ${Object.keys(OUTILS).join(", ")}.`);
    const resultat = await outil(appel.input);
    return { type: "tool_result", tool_use_id: appel.id, content: JSON.stringify(resultat) };
  } catch (err) {
    if (err instanceof ErreurOutil) {
      return { type: "tool_result", tool_use_id: appel.id, content: err.message, is_error: true };
    }
    console.error(err); // un bug : la trace est pour toi, pas pour le modèle
    return {
      type: "tool_result",
      tool_use_id: appel.id,
      content: `Erreur interne de l'outil ${appel.name}. Ne réessaie pas : indique au conseiller qu'un problème technique empêche l'action.`,
      is_error: true,
    };
  }
}

const demande = process.argv.slice(2).join(" ").trim();
if (!demande) {
  console.error('Usage : pnpm ex 06 -- "La cliente Léa Moreau de Lyon attend sa corde depuis une semaine, fais-lui un geste."');
  process.exit(1);
}

if (TOOLS.length === 0) throw new Error("TODO 1 : déclarer les trois outils dans TOOLS");

const client = new Anthropic();
const messages: Anthropic.MessageParam[] = [{ role: "user", content: demande }];

for (let tour = 1; ; tour++) {
  const response = await client.messages.create({ model: MODEL, max_tokens: 16000, system: SYSTEM, tools: TOOLS, messages });

  if (response.stop_reason === "max_tokens") {
    console.error("Réponse tronquée (max_tokens atteint) : aucune action n'a été exécutée pour ce tour.");
    process.exit(2);
  }
  if (response.stop_reason === "refusal") {
    console.error(`Claude a refusé de répondre (${response.stop_details?.explanation ?? "aucune explication fournie"}).`);
    process.exit(3);
  }
  if (response.stop_reason !== "tool_use") {
    for (const block of response.content) if (block.type === "text") console.log(block.text);
    process.exit(0); // process.exit ferme aussi la lecture du clavier ouverte pour les confirmations
  }
  if (tour === MAX_TOURS) {
    console.error(`Plafond de ${MAX_TOURS} tours atteint sans réponse finale.`);
    process.exit(4);
  }

  messages.push({ role: "assistant", content: response.content });
  // Les appels sont exécutés un par un, dans l'ordre : deux confirmations ne doivent pas s'entremêler.
  const resultats: Anthropic.ToolResultBlockParam[] = [];
  for (const block of response.content) {
    if (block.type === "tool_use") resultats.push(await executerOutil(block));
  }
  messages.push({ role: "user", content: resultats });
}
