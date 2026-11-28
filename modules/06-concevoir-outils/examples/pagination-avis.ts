/**
 * Exemple 06 — un outil paginé par curseur, et l'observation de son usage.
 * Claude doit lire tous les avis d'un baudrier (13 avis, 5 par page) pour en dégager les défauts récurrents.
 * Chaque page annonce ce qui reste ; à la fin, le programme affiche combien d'appels et de caractères chaque outil a coûté.
 * Lancer : pnpm example 06 pagination-avis
 */
import Anthropic from "@anthropic-ai/sdk";
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5"; // --modele opus|haiku pour changer

const AVIS = [
  { date: "2026-11-21", note: 5, texte: "Très confortable en grande voie, les porte-matériels sont bien placés." },
  { date: "2026-11-09", note: 3, texte: "Bon baudrier mais la boucle de réglage des cuisses glisse un peu à l'usage." },
  { date: "2026-10-30", note: 4, texte: "Léger et agréable. Taille un peu petit, prendre la taille au-dessus." },
  { date: "2026-10-12", note: 2, texte: "Boucle des cuisses qui se desserre pendant la séance, je dois la resserrer souvent." },
  { date: "2026-09-28", note: 5, texte: "Parfait pour la salle et la falaise, rien à redire." },
  { date: "2026-09-15", note: 4, texte: "Bonne finition. Taille petit : j'ai dû l'échanger contre un L." },
  { date: "2026-08-30", note: 3, texte: "Ceinture confortable, mais les tours de cuisse glissent quand on grimpe longtemps." },
  { date: "2026-08-02", note: 5, texte: "Mon troisième Ascension, toujours aussi fiable." },
  { date: "2026-07-19", note: 4, texte: "Rapport qualité-prix excellent. Le pontet s'use vite si on moulinette beaucoup." },
  { date: "2026-06-25", note: 2, texte: "Taille vraiment petit et réglage des cuisses qui glisse. Retourné." },
  { date: "2026-06-03", note: 5, texte: "Livré vite, très bon baudrier pour débuter." },
  { date: "2026-05-14", note: 4, texte: "Bien, mais prévoir une taille au-dessus de d'habitude." },
  { date: "2026-04-28", note: 4, texte: "Confortable, porte-matériels un peu rigides au début." },
];
const PAGE = 5;

const TOOLS: Anthropic.Tool[] = [
  {
    name: "list_reviews",
    description:
      "Liste les avis clients d'un produit Cordée, du plus récent au plus ancien, 5 par page : date, note sur 5 et texte. " +
      "Utilise cet outil pour analyser ce que les clients disent d'un produit. Ne l'utilise pas pour la note moyenne seule : elle est donnée dès la première page. " +
      "Quand il reste des avis, la réponse contient next_cursor : rappelle l'outil avec le même sku et ce cursor pour la page suivante.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        sku: { type: "string", description: "Référence du produit, par exemple BAU-ASC-M." },
        cursor: { type: "string", description: "Valeur next_cursor de l'appel précédent. Omets-le pour la première page." },
      },
      required: ["sku"],
      additionalProperties: false,
    },
  },
];

function listReviews(input: { sku: string; cursor?: string }) {
  if (input.sku !== "BAU-ASC-M") throw new Error(`Aucun avis pour ${input.sku}. Seul BAU-ASC-M a des avis dans cet exemple.`);
  const debut = input.cursor ? Number(input.cursor.replace("p", "")) : 0;
  if (!Number.isInteger(debut) || debut < 0) throw new Error("Curseur invalide : relance list_reviews sans cursor.");
  const page = AVIS.slice(debut, debut + PAGE);
  const restants = AVIS.length - debut - page.length;
  return {
    total: AVIS.length,
    average_rating: Math.round((AVIS.reduce((s, a) => s + a.note, 0) / AVIS.length) * 10) / 10,
    reviews: page,
    next_cursor: restants > 0 ? `p${debut + page.length}` : null,
    ...(restants > 0 && { remaining: restants, note: `Il reste ${restants} avis : rappelle list_reviews avec cursor=next_cursor.` }),
  };
}

// Observation de l'usage des outils : appels, erreurs, taille des résultats.
const stats = new Map<string, { appels: number; erreurs: number; caracteres: number }>();

function executerOutil(appel: Anthropic.ToolUseBlock): Anthropic.ToolResultBlockParam {
  const s = stats.get(appel.name) ?? { appels: 0, erreurs: 0, caracteres: 0 };
  stats.set(appel.name, s);
  s.appels++;
  console.log(`  [outil] ${appel.name} ${JSON.stringify(appel.input)}`);
  try {
    if (appel.name !== "list_reviews") throw new Error(`Outil inconnu : ${appel.name}.`);
    const content = JSON.stringify(listReviews(appel.input as { sku: string; cursor?: string }));
    s.caracteres += content.length;
    return { type: "tool_result", tool_use_id: appel.id, content };
  } catch (err) {
    s.erreurs++;
    return { type: "tool_result", tool_use_id: appel.id, content: (err as Error).message, is_error: true };
  }
}

const MAX_TOURS = 8;
const client = new Anthropic();
const messages: Anthropic.MessageParam[] = [
  { role: "user", content: "Lis tous les avis du baudrier BAU-ASC-M et donne-moi, en 4 lignes, les défauts qui reviennent le plus." },
];

for (let tour = 1; tour <= MAX_TOURS; tour++) {
  const response = await client.messages.create({ model: MODEL, max_tokens: 16000, tools: TOOLS, messages });
  if (response.stop_reason !== "tool_use") {
    console.log();
    for (const block of response.content) if (block.type === "text") console.log(block.text);
    break;
  }
  if (tour === MAX_TOURS) {
    console.log(`Plafond de ${MAX_TOURS} tours atteint.`);
    break;
  }
  messages.push({ role: "assistant", content: response.content });
  const appels = response.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
  messages.push({ role: "user", content: appels.map(executerOutil) });
}

console.log("\nUsage des outils :");
for (const [nom, s] of stats) console.log(`  ${nom} : ${s.appels} appel(s), ${s.erreurs} erreur(s), ${s.caracteres} caractères renvoyés`);
