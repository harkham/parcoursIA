/**
 * Exemple 01 — erreurs typées, rejeux et délais.
 * Trois appels : un modèle qui n'existe pas (404), un paramètre retiré (400), puis un appel normal.
 * Le client est réglé avec un délai et un nombre de rejeux explicites ; chaque échec affiche
 * statut, type, message de l'API et request-id, sans trace de pile.
 * Lancer : pnpm example 01 erreurs-et-rejeux
 * (Avec --mock, le faux serveur accepte tout : les trois appels réussissent.)
 */
import Anthropic from "@anthropic-ai/sdk";
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5"; // --modele opus|haiku pour changer

// 30 s par essai, 3 rejeux au plus pour les erreurs passagères (429, 5xx, réseau) : le SDK s'en charge.
const client = new Anthropic({ timeout: 30_000, maxRetries: 3 });

async function essayer(titre: string, params: Anthropic.MessageCreateParamsNonStreaming) {
  console.log(`\n=== ${titre} ===`);
  try {
    const response = await client.messages.create(params);
    const texte = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join(" ");
    console.log(`OK (${response.stop_reason}, request-id ${response._request_id}) : ${texte.slice(0, 120)}`);
  } catch (err) {
    // Du plus précis au plus général. APIConnectionError hérite de APIError : elle passe avant.
    if (err instanceof Anthropic.NotFoundError) {
      console.log(`404 : modèle ou route introuvable. ${err.apiMessage} (request-id ${err.requestID})`);
    } else if (err instanceof Anthropic.BadRequestError) {
      console.log(`400 : requête invalide, inutile de la rejouer. ${err.apiMessage} (request-id ${err.requestID})`);
    } else if (err instanceof Anthropic.APIConnectionError) {
      console.log(`Réseau : ${err.message} (après ${client.maxRetries} rejeux)`);
    } else if (err instanceof Anthropic.APIError) {
      console.log(`${err.status} ${err.type} : ${err.apiMessage} (request-id ${err.requestID}, après ${client.maxRetries} rejeux)`);
    } else {
      throw err; // pas une erreur de l'API : un bug, qu'on laisse remonter
    }
  }
}

const question: Anthropic.MessageParam[] = [{ role: "user", content: "En une phrase : à quoi sert un mousqueton à vis ?" }];

await essayer("Modèle inexistant", { model: "claude-opus-9-9", max_tokens: 16000, messages: question });

await essayer("Paramètre retiré (temperature)", {
  model: MODEL,
  max_tokens: 16000,
  messages: question,
  // @ts-expect-error temperature n'existe plus dans les types du SDK : on le force pour voir la réponse de l'API.
  temperature: 0.2,
});

await essayer("Appel normal", {
  model: MODEL,
  max_tokens: 16000,
  output_config: { effort: "low" },
  messages: question,
});
