/**
 * Exemple 05 — une boucle d'outils bornée : enchaînement, appels parallèles et is_error.
 * Pour chiffrer une commande livrée, Claude doit d'abord lire la fiche produit (poids, prix),
 * puis demander les frais de port, dont un pour un pays non desservi (erreur exploitable).
 * Lancer : pnpm example 05 boucle-outils
 */
import Anthropic from "@anthropic-ai/sdk";
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5"; // --modele opus|haiku pour changer

const PRODUITS: Record<string, { name: string; price_eur: number; weight_kg: number }> = {
  "CRD-DYN-98-60": { name: "Corde dynamique 9,8 mm × 60 m", price_eur: 149.0, weight_kg: 3.7 },
  "PAD-BLOC-120": { name: "Crash pad Bloc 120", price_eur: 189.0, weight_kg: 6.5 },
  "DEG-SPORT-6": { name: "Dégaines Sport (lot de 6)", price_eur: 64.9, weight_kg: 0.6 },
};
const TARIFS: Record<string, { base_eur: number; per_kg_eur: number; delay: string }> = {
  France: { base_eur: 4.9, per_kg_eur: 0.5, delay: "2 à 4 jours ouvrés" },
  Belgique: { base_eur: 9.9, per_kg_eur: 0.9, delay: "4 à 6 jours ouvrés" },
  Luxembourg: { base_eur: 9.9, per_kg_eur: 0.9, delay: "4 à 6 jours ouvrés" },
  Espagne: { base_eur: 12.9, per_kg_eur: 1.1, delay: "5 à 7 jours ouvrés" },
  Italie: { base_eur: 12.9, per_kg_eur: 1.1, delay: "5 à 7 jours ouvrés" },
  Suisse: { base_eur: 14.9, per_kg_eur: 1.2, delay: "4 à 6 jours ouvrés, plus le dédouanement" },
};

const TOOLS: Anthropic.Tool[] = [
  {
    name: "get_product",
    description: "Renvoie la fiche d'un produit Cordée (nom, prix TTC en euros, poids en kg) à partir de sa référence. Utilise-le avant tout calcul de prix ou de frais de port.",
    strict: true,
    input_schema: {
      type: "object",
      properties: { sku: { type: "string", description: "Référence produit, par exemple CRD-DYN-98-60." } },
      required: ["sku"],
      additionalProperties: false,
    },
  },
  {
    name: "get_shipping_rate",
    description: "Calcule les frais de port Cordée pour un pays et un poids total. Utilise-le pour toute question de livraison ; le poids vient des fiches produits.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        country: { type: "string", description: "Pays de livraison, en français (ex : France, Belgique)." },
        weight_kg: { type: "number", description: "Poids total du colis en kilogrammes." },
      },
      required: ["country", "weight_kg"],
      additionalProperties: false,
    },
  },
];

/** Exécute un outil ; lève une erreur au message exploitable en cas d'échec. */
function lancerOutil(nom: string, input: unknown): string {
  if (nom === "get_product") {
    const { sku } = input as { sku: string };
    const produit = PRODUITS[sku];
    if (!produit) throw new Error(`Référence ${sku} inconnue. Références valides : ${Object.keys(PRODUITS).join(", ")}.`);
    return JSON.stringify({ sku, ...produit });
  }
  if (nom === "get_shipping_rate") {
    const { country, weight_kg } = input as { country: string; weight_kg: number };
    const tarif = TARIFS[country];
    if (!tarif) {
      throw new Error(`Cordée ne livre pas vers ce pays (« ${country} »). Pays desservis : ${Object.keys(TARIFS).join(", ")}. Propose au client une adresse dans l'un de ces pays.`);
    }
    const prix = Math.round((tarif.base_eur + tarif.per_kg_eur * weight_kg) * 100) / 100;
    return JSON.stringify({ country, weight_kg, shipping_eur: prix, delay: tarif.delay });
  }
  throw new Error(`Outil inconnu : ${nom}.`);
}

function executerOutil(appel: Anthropic.ToolUseBlock): Anthropic.ToolResultBlockParam {
  try {
    const content = lancerOutil(appel.name, appel.input);
    console.log(`    ✓ ${appel.name} ${JSON.stringify(appel.input)}`);
    return { type: "tool_result", tool_use_id: appel.id, content };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.log(`    ✗ ${appel.name} ${JSON.stringify(appel.input)} → ${message}`);
    return { type: "tool_result", tool_use_id: appel.id, content: message, is_error: true };
  }
}

const MAX_TOURS = 6;
const client = new Anthropic();
const messages: Anthropic.MessageParam[] = [
  {
    role: "user",
    content: "J'habite à Bruxelles : combien me coûteraient deux cordes CRD-DYN-98-60, livraison comprise ? Et si je me faisais livrer chez ma sœur à Londres ?",
  },
];

for (let tour = 1; tour <= MAX_TOURS; tour++) {
  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 16000,
    system: "Tu es le conseiller de vente de Cordée. Vérifie prix et frais de port avec les outils, ne les invente jamais.",
    tools: TOOLS,
    messages,
  });
  const appels = response.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
  console.log(`Tour ${tour} → stop_reason : ${response.stop_reason}, ${appels.length} appel(s) d'outil`);

  if (response.stop_reason !== "tool_use") {
    console.log();
    for (const block of response.content) if (block.type === "text") console.log(block.text);
    if (response.stop_reason !== "end_turn") console.log(`(arrêt sur ${response.stop_reason})`);
    process.exit(0);
  }
  if (tour === MAX_TOURS) break;

  messages.push({ role: "assistant", content: response.content });
  messages.push({ role: "user", content: appels.map(executerOutil) });
}
console.log(`Plafond de ${MAX_TOURS} tours atteint sans réponse finale.`);
process.exit(4);
