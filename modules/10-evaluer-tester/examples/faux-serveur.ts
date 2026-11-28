/**
 * Exemple 10 — tester un programme qui appelle Claude, sans appeler Claude.
 * Démarre un faux serveur HTTP qui imite l'API Messages (réponses scénarisées, requêtes enregistrées),
 * pointe le SDK dessus, exécute la fonction testée sur deux scénarios (réponse normale, refus),
 * puis vérifie ce qu'elle a envoyé et ce qu'elle a renvoyé. Gratuit, déterministe, sans réseau.
 * Lancer : pnpm example 10 faux-serveur
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import Anthropic from "@anthropic-ai/sdk";
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5"; // --modele opus|haiku pour changer

// ─── La fonction testée : un mini-trieur ──────────────────────────────────────
async function classer(client: Anthropic, mail: string): Promise<string> {
  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 16000,
    messages: [{ role: "user", content: `<mail>\n${mail}\n</mail>` }],
    output_config: {
      format: {
        type: "json_schema",
        schema: {
          type: "object",
          properties: { categorie: { type: "string", enum: ["commande", "retour", "autre"] } },
          required: ["categorie"],
          additionalProperties: false,
        },
      },
    },
  });
  if (response.stop_reason === "refusal") return "a_revoir"; // un humain prendra le relais
  const texte = response.content.find((b): b is Anthropic.TextBlock => b.type === "text")?.text ?? "{}";
  return JSON.parse(texte).categorie;
}

// ─── Le faux serveur ───────────────────────────────────────────────────────────
/** Construit un message de l'API Messages, au format JSON qu'attend le SDK. */
function message(content: object[], stop_reason: string) {
  return {
    id: "msg_faux",
    type: "message",
    role: "assistant",
    model: MODEL,
    content,
    stop_reason,
    stop_sequence: null,
    usage: { input_tokens: 420, output_tokens: 12 },
  };
}

const scenario = [
  message([{ type: "text", text: '{"categorie": "retour"}' }], "end_turn"),
  message([], "refusal"),
];
const requetes: any[] = [];

const serveur = http.createServer((req, res) => {
  let corps = "";
  req.on("data", (morceau) => (corps += morceau));
  req.on("end", () => {
    requetes.push({ methode: req.method, chemin: req.url, corps: JSON.parse(corps) }); // on garde tout pour vérifier
    const reponse = scenario[requetes.length - 1];
    res.writeHead(reponse ? 200 : 500, { "content-type": "application/json", "x-should-retry": "false" });
    res.end(JSON.stringify(reponse ?? { type: "error", error: { type: "api_error", message: "requête inattendue" } }));
  });
});
await new Promise<void>((resolve) => serveur.listen(0, "127.0.0.1", resolve));
const { port } = serveur.address() as AddressInfo;

// En production, le SDK lit ANTHROPIC_BASE_URL : c'est par là que la plateforme branche son faux serveur.
// Ici, on passe l'adresse explicitement.
const client = new Anthropic({ baseURL: `http://127.0.0.1:${port}`, apiKey: "cle-de-test" });

// ─── Les tests ─────────────────────────────────────────────────────────────────
let echecs = 0;
function verifier(description: string, condition: boolean) {
  console.log(`${condition ? "✔" : "✘"} ${description}`);
  if (!condition) echecs++;
}

const categorie = await classer(client, "Bonjour, je voudrais renvoyer ma veste, commande CMD-2187.");
const envoye = requetes[0].corps;
verifier("appel sur /v1/messages", requetes[0].chemin === "/v1/messages");
verifier("modèle claude-sonnet-5-5", envoye.model === "claude-sonnet-5-5");
verifier("sortie structurée demandée", envoye.output_config?.format?.type === "json_schema");
verifier("le mail est envoyé entre balises", envoye.messages[0].content.includes("<mail>"));
verifier("la catégorie renvoyée est lue", categorie === "retour");

const surRefus = await classer(client, "Message ambigu.");
verifier("un refus donne « a_revoir » au lieu d'une catégorie inventée", surRefus === "a_revoir");
verifier("exactement 2 requêtes, aucune requête en trop", requetes.length === 2);

serveur.close();
console.log(echecs === 0 ? "\nTous les tests passent." : `\n${echecs} test(s) en échec.`);
process.exitCode = echecs === 0 ? 0 : 1;
