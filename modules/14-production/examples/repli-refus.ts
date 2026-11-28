/**
 * Exemple 14 — refus et repli côté serveur (fallbacks, bêta).
 * Le même appel que d'habitude, mais sur client.beta.messages avec le repli "default" : si les classifieurs
 * de sécurité refusent, l'API rejoue la requête sur le modèle de repli recommandé, dans le même appel.
 * Le programme affiche les bascules, le modèle qui a servi, le coût de chaque tentative,
 * et traite le cas où toute la chaîne refuse.
 * Lancer : pnpm example 14 repli-refus
 */
import Anthropic from "@anthropic-ai/sdk";
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5"; // --modele opus|haiku pour changer

const client = new Anthropic();

const response = await client.beta.messages.create({
  model: MODEL,
  max_tokens: 16000,
  betas: ["server-side-fallback-2026-07-01"],
  fallbacks: "default", // repli choisi par Anthropic selon la catégorie du refus ; sans effet sur un modèle sans repli
  messages: [
    {
      role: "user",
      content:
        "Un client signale qu'une boucle de baudrier glisse sous charge. Quels contrôles visuels notre atelier " +
        "peut-il faire avant de renvoyer le baudrier au fabricant ? Réponds en cinq points.",
    },
  ],
});

// Une bascule = un bloc fallback, à l'endroit où un modèle a passé la main.
for (const block of response.content) {
  if (block.type === "fallback") console.log(`↪ ${block.from.model} a refusé, ${block.to.model} a pris le relais`);
}

if (response.stop_reason === "refusal") {
  // Toute la chaîne a refusé : on n'insiste pas, un humain prend le relais.
  console.log(`Refus de toute la chaîne (catégorie : ${response.stop_details?.category ?? "non précisée"}) : transmis à un humain.`);
} else {
  for (const block of response.content) {
    if (block.type === "text") console.log(block.text);
  }
  // Le signal fiable « un modèle de repli a servi » : une entrée fallback_message dans usage.iterations.
  const repli = (response.usage.iterations ?? []).some((i) => i.type === "fallback_message");
  console.log(`\nServi par ${response.model}${repli ? " (modèle de repli)" : ""}`);
}

// usage.iterations détaille chaque tentative (le modèle qui a refusé, puis celui qui a servi).
for (const i of response.usage.iterations ?? []) {
  console.log(`  tentative ${i.type} : ${i.input_tokens} tokens d'entrée, ${i.output_tokens} de sortie`);
}
console.log(`request-id : ${response._request_id ?? "?"} (à donner au support en cas de problème)`);
