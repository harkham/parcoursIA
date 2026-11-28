/**
 * Exemple 04 — Interrompre un flux
 *
 * Montre : couper une réponse en cours de génération (ici au-delà de 60 caractères, comme un client
 * qui clique sur « Stop » ; dans un terminal, ce serait Ctrl+C), récupérer le texte déjà reçu, et ce
 * qu'on fait de l'historique. Les tokens générés avant la coupure sont facturés.
 *
 * Lancer : pnpm example 04 interrompre
 */
import Anthropic from "@anthropic-ai/sdk";

// Sonnet 5.5 par défaut ; --modele opus|haiku change de modèle via CLAUDE_MODEL.
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5";

const LIMITE = 60; // caractères affichés avant de couper

const client = new Anthropic();
const stream = client.messages.stream({
  model: MODEL,
  max_tokens: 64000,
  messages: [{ role: "user", content: "Raconte en détail l'histoire de la première ascension du mont Blanc." }],
});

let recus = 0;
stream.on("text", (morceau) => {
  process.stdout.write(morceau);
  recus += morceau.length;
  if (recus >= LIMITE && !stream.aborted) stream.abort(); // ferme la connexion : la génération s'arrête
});

try {
  const message = await stream.finalMessage();
  console.log(`\n\n(réponse complète, ${message.usage.output_tokens} tokens : la limite n'a pas été atteinte)`);
} catch (err) {
  if (err instanceof Anthropic.APIUserAbortError) {
    // finalMessage() a échoué, mais l'instantané du message en cours reste lisible.
    const partiel = stream.currentMessage;
    const texte = (partiel?.content ?? [])
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("");
    console.log(`\n\n(flux interrompu : ${texte.length} caractères reçus, stop_reason=${partiel?.stop_reason ?? "aucun"})`);
    console.log("Historique : on retire la question, ou on garde le texte partiel dans un simple bloc text.");
  } else if (err instanceof Anthropic.APIError) {
    console.error(`\nErreur de l'API : ${err.message}`);
    process.exit(1);
  } else {
    throw err;
  }
}
