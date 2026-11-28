/**
 * Exemple 06 — tool search : beaucoup d'outils, peu chargés.
 * Deux outils CRM restent chargés ; dix autres (logistique, stock, compta…) sont déclarés avec defer_loading.
 * Claude cherche ceux dont il a besoin avec l'outil serveur tool_search_tool_bm25, puis les appelle.
 * Le programme affiche les recherches, les outils découverts et les appels.
 * Lancer : pnpm example 06 recherche-outils
 */
import Anthropic from "@anthropic-ai/sdk";
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5"; // --modele opus|haiku pour changer

/** Fabrique un outil client à un seul argument texte (pour garder l'exemple court). */
function outil(name: string, description: string, argument: string, aide: string): Anthropic.Tool {
  return {
    name,
    description,
    strict: true,
    input_schema: {
      type: "object",
      properties: { [argument]: { type: "string", description: aide } },
      required: [argument],
      additionalProperties: false,
    },
  };
}

const charges = [
  outil("search_customers", "Recherche des clients du CRM par nom, e-mail ou ville. Renvoie identifiant, nom et ville. Utilise-le dès qu'un client est désigné par son nom.", "query", "Nom, e-mail ou ville."),
  outil("get_purchase_history", "Renvoie les commandes récentes d'un client et les gestes déjà accordés. Utilise-le avant toute décision commerciale.", "customer_id", "Identifiant client, forme CLI-0042."),
];
const differes = [
  outil("compute_shipping_rate", "Calcule les frais de port d'un colis selon le pays de destination et le poids (format « Belgique;6.5 »). Utilise-le pour toute question de frais de livraison.", "destination_and_weight", "Pays et poids en kg séparés par un point-virgule, par exemple « Belgique;6.5 »."),
  outil("get_stock", "Renvoie le stock disponible d'un produit dans les entrepôts d'Annecy, et la date de réapprovisionnement s'il est épuisé.", "sku", "Référence produit, par exemple PAD-BLOC-120."),
  outil("get_supplier_lead_time", "Renvoie le délai de réapprovisionnement d'un fournisseur pour un produit.", "sku", "Référence produit."),
  outil("schedule_pickup", "Planifie l'enlèvement d'un colis retour chez le client par le transporteur.", "order_id", "Numéro de commande, forme CMD-1042."),
  outil("list_open_tickets", "Liste les tickets SAV encore ouverts d'un client.", "customer_id", "Identifiant client."),
  outil("export_accounting_entries", "Exporte les écritures comptables d'un mois pour la comptabilité.", "month", "Mois au format AAAA-MM."),
  outil("list_promotions", "Liste les promotions en cours dans une catégorie du catalogue.", "category", "Catégorie : escalade, randonnee, bivouac ou vetements."),
  outil("get_store_hours", "Renvoie les horaires d'ouverture du magasin d'usine d'Annecy pour une date.", "date", "Date au format AAAA-MM-JJ."),
  outil("translate_product_sheet", "Traduit la fiche d'un produit pour le site belge ou suisse.", "sku", "Référence produit."),
  outil("send_newsletter_test", "Envoie un test de la newsletter du mois à une adresse interne.", "email", "Adresse e-mail interne."),
];

const TOOLS: Anthropic.Messages.ToolUnion[] = [
  { type: "tool_search_tool_bm25_20251119", name: "tool_search_tool_bm25" },
  ...charges,
  ...differes.map((o) => ({ ...o, defer_loading: true })), // jamais tout différer : l'API le refuse
];

/** Implémentations factices : seules deux réponses sont réalistes, le reste renvoie un accusé de réception. */
function executer(appel: Anthropic.ToolUseBlock): Anthropic.ToolResultBlockParam {
  const input = appel.input as Record<string, string>;
  let resultat: unknown = { info: `Outil ${appel.name} appelé (données d'exemple).`, input };
  if (appel.name === "compute_shipping_rate") resultat = { destination_and_weight: input.destination_and_weight, shipping_eur: 15.75, delay: "4 à 6 jours ouvrés" };
  if (appel.name === "get_stock") resultat = { sku: input.sku, quantity: 0, restock_date: "2026-12-03" };
  return { type: "tool_result", tool_use_id: appel.id, content: JSON.stringify(resultat) };
}

const client = new Anthropic();
const messages: Anthropic.MessageParam[] = [
  { role: "user", content: "Combien coûterait l'envoi d'un colis de 6,5 kg en Belgique ? Et le crash pad PAD-BLOC-120 est-il en stock ?" },
];

for (let tour = 1; tour <= 6; tour++) {
  const response = await client.messages.create({ model: MODEL, max_tokens: 16000, tools: TOOLS, messages });
  for (const block of response.content) {
    if (block.type === "server_tool_use") console.log(`(recherche d'outils : ${JSON.stringify(block.input)})`);
    if (block.type === "tool_search_tool_result" && block.content.type === "tool_search_tool_search_result") {
      console.log(`(outils découverts : ${block.content.tool_references.map((r) => r.tool_name).join(", ")})`);
    }
    if (block.type === "tool_use") console.log(`[outil] ${block.name} ${JSON.stringify(block.input)}`);
  }
  if (response.stop_reason !== "tool_use") {
    console.log();
    for (const block of response.content) if (block.type === "text") console.log(block.text);
    break;
  }
  // Les blocs de la recherche (server_tool_use, tool_search_tool_result) repartent tels quels dans response.content ;
  // on ne répond qu'aux tool_use de nos propres outils.
  messages.push({ role: "assistant", content: response.content });
  const appels = response.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
  messages.push({ role: "user", content: appels.map(executer) });
}
