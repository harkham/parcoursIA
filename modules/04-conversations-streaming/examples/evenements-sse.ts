/**
 * Exemple 04 — Les événements d'un flux, un par un
 *
 * Montre : ce que le SDK reçoit réellement en streaming (stream: true sans helper), un événement SSE
 * par ligne : message_start, content_block_start / delta / stop (thinking puis text), message_delta
 * (stop_reason, usage), message_stop. C'est ce que messages.stream() assemble pour toi.
 *
 * Lancer : pnpm example 04 evenements-sse
 */
import Anthropic from "@anthropic-ai/sdk";

// Sonnet 5.5 par défaut ; --modele opus|haiku change de modèle via CLAUDE_MODEL.
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5";

const client = new Anthropic();
let texte = "";

try {
  const flux = await client.messages.create({
    model: MODEL,
    max_tokens: 64000,
    stream: true,
    messages: [{ role: "user", content: "En une phrase : pourquoi porter un casque en falaise ?" }],
  });

  for await (const event of flux) {
    switch (event.type) {
      case "message_start":
        console.log(`message_start        id=${event.message.id} input_tokens=${event.message.usage.input_tokens}`);
        break;
      case "content_block_start":
        console.log(`content_block_start  index=${event.index} type=${event.content_block.type}`);
        break;
      case "content_block_delta":
        if (event.delta.type === "text_delta") {
          texte += event.delta.text;
          console.log(`content_block_delta  index=${event.index} text_delta ${JSON.stringify(event.delta.text)}`);
        } else {
          console.log(`content_block_delta  index=${event.index} ${event.delta.type}`); // thinking_delta, signature_delta…
        }
        break;
      case "content_block_stop":
        console.log(`content_block_stop   index=${event.index}`);
        break;
      case "message_delta":
        console.log(`message_delta        stop_reason=${event.delta.stop_reason} output_tokens=${event.usage.output_tokens}`);
        break;
      case "message_stop":
        console.log("message_stop");
        break;
    }
  }
  console.log(`\nTexte reconstitué : ${texte}`);
} catch (err) {
  if (err instanceof Anthropic.APIError) {
    console.error(`Erreur de l'API (${err.status ?? "en plein flux"}) : ${err.message}`);
    process.exit(1);
  }
  throw err;
}
