/**
 * Exemple 08 — la Batch API : classer des avis clients en lot, à moitié prix.
 * Une tâche simple et vérifiable : Haiku 5.5 avec un effort bas suffit (la qualité se mesure, module 10).
 * Les résultats arrivent dans n'importe quel ordre : on les range par custom_id.
 * La plupart des lots finissent en moins d'une heure ; l'exemple sonde toutes les 30 secondes.
 * Lancer : pnpm example 08 lot
 */
import Anthropic from "@anthropic-ai/sdk";

const AVIS: Record<string, string> = {
  "avis-0412": "Corde reçue en 48 h, souple et légère, rien à redire. Je recommande Cordée.",
  "avis-0413": "Le baudrier taille petit et l'échange a pris trois semaines. Déçu.",
  "avis-0414": "Frontale correcte, sans plus. L'autonomie annoncée est un peu optimiste.",
  "avis-0415": "Conseil au téléphone excellent pour choisir mes premiers chaussons, merci !",
  "avis-0416": "Colis arrivé ouvert, il manquait une dégaine. Le SAV a renvoyé la pièce, mais quelle attente.",
};

const client = new Anthropic();
const lot = await client.messages.batches.create({
  requests: Object.entries(AVIS).map(([custom_id, texte]) => ({
    custom_id, // c'est lui qui relie chaque résultat à sa requête
    params: {
      model: "claude-haiku-5-5",
      max_tokens: 1024, // la réflexion compte dans max_tokens, même sur une réponse d'un mot
      output_config: { effort: "low" },
      messages: [{ role: "user", content: `Classe cet avis client : positif, négatif ou neutre. Réponds par un seul mot.\n\n${texte}` }],
    },
  })),
});
if (!lot.processing_status) {
  console.log("Réponse inattendue : ce n'est pas un lot. Le faux serveur (--mock) ne simule pas la Batch API.");
  process.exit(0);
}
console.log(`Lot ${lot.id} créé (${lot.request_counts.processing} requêtes).`);

let etat = lot;
while (etat.processing_status !== "ended") {
  await new Promise((resolve) => setTimeout(resolve, 30_000));
  etat = await client.messages.batches.retrieve(lot.id);
  console.log(`  ${etat.processing_status} : ${etat.request_counts.succeeded} réussies, ${etat.request_counts.processing} en cours`);
}

const classes = new Map<string, string>();
for await (const ligne of await client.messages.batches.results(lot.id)) {
  if (ligne.result.type === "succeeded") {
    const texte = ligne.result.message.content.find((b): b is Anthropic.TextBlock => b.type === "text")?.text ?? "";
    classes.set(ligne.custom_id, texte.trim());
  } else {
    classes.set(ligne.custom_id, `(${ligne.result.type})`); // errored, canceled, expired : à renvoyer dans un autre lot
  }
}
// L'ordre d'affichage est le nôtre, pas celui d'arrivée des résultats.
for (const [id, texte] of Object.entries(AVIS)) console.log(`${id} → ${classes.get(id) ?? "(absent)"} : ${texte}`);
