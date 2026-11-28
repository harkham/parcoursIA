/**
 * Exemple 06 — mesurer le coût en tokens d'un résultat d'outil selon son format.
 * Le même historique client, sous trois formes : export brut, detailed, concise.
 * L'endpoint count_tokens (gratuit, module 08) donne le nombre exact de tokens d'entrée de chaque version.
 * Lancer : pnpm example 06 mesurer-sorties
 */
import Anthropic from "@anthropic-ai/sdk";
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5"; // --modele opus|haiku pour changer

// Un extrait du CRM, tel qu'on pourrait être tenté de le renvoyer tel quel.
const fiche = {
  customer_id: "CLI-0004",
  name: "Julien Fabre",
  email: "contact@fabre-escalade.exemple",
  phone: "06 33 81 45 12",
  address: "9 avenue de Royat, 63000 Clermont-Ferrand",
  segment: "professionnel",
  customer_since: "2023-11-03",
  newsletter: true,
  internal_score: 0.87,
  last_sync: "2026-11-28T03:12:44Z",
};
const commandes = [
  { order_id: "CMD-1041", date: "2026-11-14", status: "partially_shipped", total_eur: 257.8, warehouse: "ANN-01", items: [
    { sku: "PAD-BLOC-120", name: "Crash pad Bloc 120", quantity: 1, unit_price_eur: 189.0, vat_rate: 0.2 },
    { sku: "CAS-PAROI", name: "Casque d'escalade Paroi", quantity: 1, unit_price_eur: 59.9, vat_rate: 0.2 },
    { sku: "MAG-BLOC-250", name: "Magnésie en bloc 250 g", quantity: 1, unit_price_eur: 8.9, vat_rate: 0.2 } ] },
  { order_id: "CMD-1036", date: "2026-10-28", status: "delivered", total_eur: 389.4, warehouse: "ANN-01", items: [
    { sku: "BAU-ASC-L", name: "Baudrier Ascension, taille L", quantity: 3, unit_price_eur: 69.9, vat_rate: 0.2 },
    { sku: "CAS-PAROI", name: "Casque d'escalade Paroi", quantity: 3, unit_price_eur: 59.9, vat_rate: 0.2 } ] },
  { order_id: "CMD-1024", date: "2026-08-19", status: "delivered", total_eur: 318.8, warehouse: "ANN-02", items: [
    { sku: "CRD-DYN-92-70", name: "Corde dynamique 9,2 mm × 70 m", quantity: 1, unit_price_eur: 189.0, vat_rate: 0.2 },
    { sku: "DEG-SPORT-6", name: "Dégaines Sport (lot de 6)", quantity: 2, unit_price_eur: 64.9, vat_rate: 0.2 } ] },
];
const echanges = [
  { date: "2026-11-17", channel: "mail", order_id: "CMD-1041", agent: "agent_07", summary: "Informé de l'expédition en deux fois : crash pad en réapprovisionnement." },
  { date: "2026-02-20", channel: "téléphone", order_id: null, agent: "agent_03", summary: "Demande de tarif professionnel, transmis au service commercial." },
];

const formats: Record<string, string> = {
  // Export brut : tout, joliment indenté. Pratique à lire pour un humain, coûteux pour un modèle.
  brut: JSON.stringify({ client: fiche, commandes, echanges }, null, 2),
  // detailed : champs utiles seulement, JSON compact.
  detailed: JSON.stringify({
    customer_id: fiche.customer_id,
    name: fiche.name,
    orders: commandes.map((o) => ({
      order_id: o.order_id, date: o.date, status: o.status, total_eur: o.total_eur,
      items: o.items.map((i) => ({ name: i.name, quantity: i.quantity, unit_price_eur: i.unit_price_eur })),
    })),
    interactions: echanges.map((e) => ({ date: e.date, channel: e.channel, order_id: e.order_id, summary: e.summary })),
  }),
  // concise : une ligne par commande, de quoi décider d'un geste.
  concise: JSON.stringify({
    customer_id: fiche.customer_id,
    name: fiche.name,
    orders: commandes.map((o) => ({ order_id: o.order_id, date: o.date, status: o.status, total_eur: o.total_eur })),
  }),
};

const client = new Anthropic();
for (const [nom, texte] of Object.entries(formats)) {
  const { input_tokens } = await client.messages.countTokens({
    model: MODEL,
    messages: [{ role: "user", content: texte }],
  });
  console.log(`${nom.padEnd(9)} ${String(texte.length).padStart(5)} caractères  ${String(input_tokens).padStart(5)} tokens`);
}
console.log("\nChaque tour suivant renvoie ce résultat dans l'historique : l'écart se paie à chaque appel.");
