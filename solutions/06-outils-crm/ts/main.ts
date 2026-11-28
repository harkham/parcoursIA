/**
 * Solution de référence — Exercice 06 (Boîte à outils CRM).
 * Essaie vraiment avant de lire ! pnpm verify 06 --solution pour la tester.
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

// Les définitions : un nom verbe_objet, une description qui dit quoi, quand, quand ne pas, et les limites ;
// chaque propriété décrite avec son format et un exemple ; enums pour les valeurs fermées ; strict partout.
// Les bornes (5 à 50 €, 1 à 10 résultats) sont écrites dans les descriptions et vérifiées dans le code :
// minimum / maximum ne sont pas acceptés par le mode strict.
const TOOLS: Anthropic.Tool[] = [
  {
    name: "search_customers",
    description:
      "Recherche des clients dans le CRM de Cordée par nom, e-mail ou ville, sans tenir compte des majuscules ni des accents. " +
      "Renvoie pour chaque client son identifiant (CLI-0001…), son nom, son e-mail, sa ville et son nombre de commandes, 5 par page par défaut. " +
      "Utilise cet outil dès que le conseiller désigne un client autrement que par son identifiant, et pour départager des homonymes. " +
      "Ne l'utilise pas pour parcourir tout le fichier client : si la recherche renvoie beaucoup de résultats, affine-la (nom de famille, ville, e-mail). " +
      "Quand il reste des résultats, la réponse contient next_cursor : rappelle l'outil avec la même query et ce cursor pour obtenir la page suivante.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Texte cherché dans le nom, l'e-mail ou la ville, au moins 2 caractères. Exemples : « Moreau », « lea.moreau@ », « Grenoble ».",
        },
        cursor: {
          type: "string",
          description: "Valeur next_cursor renvoyée par l'appel précédent, pour obtenir la page suivante de la même recherche. Omets-le pour une nouvelle recherche.",
        },
        limit: {
          type: "integer",
          description: "Nombre de clients par page, de 1 à 10. Par défaut : 5.",
        },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "get_purchase_history",
    description:
      "Renvoie l'historique d'achats d'un client : nombre de commandes, total dépensé, ses 10 commandes les plus récentes " +
      "(numéro, date, statut, montant) et les gestes commerciaux déjà accordés. " +
      "Utilise cet outil avant tout geste commercial, pour vérifier que la commande concernée appartient au client et qu'aucun geste n'a déjà été fait pour le même motif. " +
      "Le format concise (par défaut) suffit presque toujours ; demande detailed seulement si tu as besoin des articles commandés ou des échanges passés avec le service client. " +
      "Ne l'utilise pas pour retrouver un client : il faut son identifiant, donné par search_customers.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        customer_id: {
          type: "string",
          description: "Identifiant du client, de la forme CLI-0042, tel que renvoyé par search_customers.",
        },
        format: {
          type: "string",
          enum: ["concise", "detailed"],
          description:
            "concise (par défaut) : une ligne par commande et par geste. detailed : ajoute les articles de chaque commande et l'historique des échanges avec le service client.",
        },
      },
      required: ["customer_id"],
      additionalProperties: false,
    },
  },
  {
    name: "create_voucher",
    description:
      "Crée un bon d'achat (geste commercial) pour un client, rattaché à l'une de ses commandes, et l'inscrit au journal des gestes. " +
      "C'est une action réelle qui coûte de l'argent à Cordée : utilise-la seulement quand le conseiller demande ou accepte un geste, après avoir vérifié l'historique avec get_purchase_history. " +
      "Montant entier de 5 à 50 € : au-delà de 20 €, le conseiller doit confirmer à l'écran ; au-delà de 50 €, le geste est refusé. " +
      "Un seul geste par commande et par motif : rappeler l'outil avec la même commande et le même motif renvoie le bon existant sans en créer un second.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        customer_id: { type: "string", description: "Identifiant du client, de la forme CLI-0042." },
        order_id: {
          type: "string",
          description: "Commande concernée par le geste, de la forme CMD-1042. Elle doit appartenir au client.",
        },
        amount_eur: { type: "integer", description: "Montant du bon en euros : nombre entier de 5 à 50." },
        reason: {
          type: "string",
          enum: ["retard_livraison", "produit_defectueux", "erreur_preparation", "geste_fidelite"],
          description:
            "Motif du geste : retard_livraison, produit_defectueux, erreur_preparation (article manquant ou erroné) ou geste_fidelite.",
        },
        comment: {
          type: "string",
          description: "Justification courte pour le journal, en une phrase. Exemple : « Corde livrée avec 5 jours de retard ».",
        },
      },
      required: ["customer_id", "order_id", "amount_eur", "reason", "comment"],
      additionalProperties: false,
    },
  },
];

const arrondi = (montant: number) => Math.round(montant * 100) / 100;
const parOrdre = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0); // ordre des caractères, identique en Python

function trouverClient(customerId: string): Client {
  const id = customerId.trim().toUpperCase();
  const client = clients.find((c) => c.customer_id === id);
  if (!client) {
    throw new ErreurOutil(
      `Aucun client ${customerId}. Les identifiants ont la forme CLI-0042 : retrouve le bon avec search_customers (nom, e-mail ou ville).`,
    );
  }
  return client;
}

function searchCustomers(input: { query: string; cursor?: string; limit?: number }) {
  const q = normaliser(input.query);
  if (q.length < 2) {
    throw new ErreurOutil("La recherche doit contenir au moins 2 caractères : donne un nom, une partie d'e-mail ou une ville.");
  }
  let offset = 0;
  if (input.cursor !== undefined) {
    const position = decoderCurseur(input.cursor);
    if (!position || position.query !== q) {
      throw new ErreurOutil(
        `Curseur invalide pour la recherche « ${input.query} ». Relance search_customers sans cursor pour repartir de la première page.`,
      );
    }
    offset = position.offset;
  }
  const taille = Math.min(Math.max(Math.trunc(input.limit ?? PAGE_DEFAUT), 1), PAGE_MAX);

  const trouves = clients
    .filter((c) => [c.name, c.email, c.city].some((champ) => normaliser(champ).includes(q)))
    .sort((a, b) => parOrdre(a.customer_id, b.customer_id));
  const page = trouves.slice(offset, offset + taille);
  const restants = trouves.length - (offset + page.length);

  // Seulement les champs utiles pour choisir le bon client : ni téléphone, ni adresse, ni historique.
  const resultat: Record<string, unknown> = {
    total_matches: trouves.length,
    customers: page.map((c) => ({
      customer_id: c.customer_id,
      name: c.name,
      email: c.email,
      city: c.city,
      orders_count: commandes.filter((o) => o.customer_id === c.customer_id).length,
    })),
    next_cursor: restants > 0 ? encoderCurseur(input.query, offset + page.length) : null,
  };
  if (restants > 0) {
    resultat.remaining = restants;
    resultat.note = `Il reste ${restants} résultat(s) après cette page : rappelle search_customers avec la même query et cursor=next_cursor, ou affine la recherche.`;
  } else if (trouves.length === 0) {
    resultat.note =
      "Aucun client ne correspond. Essaie le nom de famille seul, une partie de l'e-mail ou la ville ; sinon, demande au conseiller de vérifier l'orthographe.";
  }
  return resultat;
}

function getPurchaseHistory(input: { customer_id: string; format?: "concise" | "detailed" }) {
  const client = trouverClient(input.customer_id);
  const detaille = input.format === "detailed";
  const toutes = commandes
    .filter((o) => o.customer_id === client.customer_id)
    .sort((a, b) => parOrdre(b.date, a.date)); // plus récentes d'abord
  const affichees = toutes.slice(0, COMMANDES_AFFICHEES);

  const resultat: Record<string, unknown> = {
    customer_id: client.customer_id,
    name: client.name,
    orders_count: toutes.length,
    total_spent_eur: arrondi(
      toutes.filter((o) => o.status !== "cancelled" && o.status !== "returned").reduce((s, o) => s + o.total_eur, 0),
    ),
    orders: affichees.map((o) => ({
      order_id: o.order_id,
      date: o.date,
      status: o.status,
      total_eur: o.total_eur,
      ...(detaille && { items: o.items.map((i) => ({ name: i.name, quantity: i.quantity, unit_price_eur: i.unit_price_eur })) }),
    })),
    vouchers: gestesExistants()
      .filter((g) => g.customer_id === client.customer_id)
      .map((g) => ({ code: g.code, order_id: g.order_id, amount_eur: g.amount_eur, reason: g.reason })),
  };
  if (detaille) {
    resultat.interactions = interactions
      .filter((i) => i.customer_id === client.customer_id)
      .sort((a, b) => parOrdre(b.date, a.date))
      .map((i) => ({ date: i.date, channel: i.channel, order_id: i.order_id, summary: i.summary }));
  }
  // Troncature ANNONCÉE : sans cette note, Claude conclurait que le client n'a que 10 commandes.
  const omises = toutes.length - affichees.length;
  if (omises > 0) {
    resultat.omitted_orders = omises;
    resultat.note = `Seules les ${COMMANDES_AFFICHEES} commandes les plus récentes sont listées : ${omises} commande(s) antérieure(s) au ${affichees.at(-1)!.date} sont omises (elles restent comptées dans orders_count et total_spent_eur).`;
  }
  return resultat;
}

async function createVoucher(input: {
  customer_id: string;
  order_id: string;
  amount_eur: number;
  reason: Motif;
  comment: string;
}) {
  // 1. Les entités existent et sont cohérentes.
  const client = trouverClient(input.customer_id);
  const commande = commandes.find((o) => o.order_id === input.order_id.trim().toUpperCase());
  if (!commande || commande.customer_id !== client.customer_id) {
    throw new ErreurOutil(
      `La commande ${input.order_id} n'appartient pas au client ${client.customer_id}. Vérifie ses commandes avec get_purchase_history avant de créer un geste.`,
    );
  }

  // 2. Idempotence : la clé métier (commande + motif) est calculée par le code, pas confiée au modèle.
  const cle = `${commande.order_id}:${input.reason}`;
  const existant = gestesExistants().find((g) => g.idempotency_key === cle);
  if (existant) {
    return {
      status: "already_exists",
      code: existant.code,
      customer_id: existant.customer_id,
      order_id: existant.order_id,
      amount_eur: existant.amount_eur,
      reason: existant.reason,
      note: "Un geste existe déjà pour cette commande et ce motif : aucun nouveau bon n'a été créé.",
    };
  }

  // 3. Les règles d'argent sont dans le code, pas seulement dans le prompt.
  if (!Number.isInteger(input.amount_eur) || input.amount_eur < MONTANT_MIN) {
    throw new ErreurOutil(
      `Montant invalide (${input.amount_eur} €) : un geste est un nombre entier d'euros, de ${MONTANT_MIN} à ${PLAFOND} €.`,
    );
  }
  if (input.amount_eur > PLAFOND) {
    throw new ErreurOutil(
      `Plafond dépassé : un geste est limité à ${PLAFOND} € (demandé : ${input.amount_eur} €). Propose ${PLAFOND} € au maximum, ou indique au conseiller de transmettre la demande au responsable du service client.`,
    );
  }

  // 4. Au-delà du seuil, un humain décide.
  let confirme = false;
  if (input.amount_eur > SEUIL_CONFIRMATION) {
    confirme = await demanderConfirmation(
      `Confirmer le bon de ${input.amount_eur} € pour ${client.name} (${commande.order_id}, ${input.reason}) ?`,
    );
    if (!confirme) {
      throw new ErreurOutil(
        `Le conseiller a refusé le bon de ${input.amount_eur} €. Ne le recrée pas : demande-lui quel geste il souhaite (montant plus bas, ou aucun).`,
      );
    }
  }

  // 5. Écriture, puis journal : qui, quoi, pourquoi, confirmé ou non.
  const code = `BON-${commande.order_id.slice(4)}-${CODES_MOTIF[input.reason]}`;
  journaliserGeste({
    code,
    customer_id: client.customer_id,
    order_id: commande.order_id,
    amount_eur: input.amount_eur,
    reason: input.reason,
    comment: input.comment,
    idempotency_key: cle,
    confirmed_by_human: confirme,
    created_at: new Date().toISOString(),
  });
  return { status: "created", code, customer_id: client.customer_id, order_id: commande.order_id, amount_eur: input.amount_eur, reason: input.reason };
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
