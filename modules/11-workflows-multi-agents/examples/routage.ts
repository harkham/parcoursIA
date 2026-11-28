/**
 * Exemple 11 — routage : un petit modèle trie, un grand modèle spécialisé répond.
 * Haiku 5.5 classe chaque question du chat du site (sortie structurée), puis Opus 5.5 répond
 * avec le prompt système de la route choisie. Si le tri est inexploitable (refus, JSON invalide),
 * la question part sur la route par défaut : un routeur ne doit jamais bloquer le flux.
 * Le coût de chaque étape est affiché : le tri coûte une fraction de la réponse.
 * Lancer : pnpm example 11 routage
 */
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5"; // --modele opus|haiku pour changer

const client = new Anthropic();

const ROUTES = ["technique", "commande", "autre"] as const;
type Route = (typeof ROUTES)[number];
const Tri = z.object({ route: z.enum(ROUTES) });

const SYSTEM_TRI = `Tu classes les questions posées sur le chat du site de Cordée (matériel d'escalade et de randonnée).
- technique : choix ou usage d'un matériel ;
- commande : suivi, livraison, retour, remboursement ;
- autre : tout le reste.`;

// Un spécialiste par route : même modèle, consignes différentes.
const SYSTEMS: Record<Route, string> = {
  technique:
    "Tu es conseiller technique chez Cordée. Tu aides à choisir le matériel : critères, compromis, questions à se poser. " +
    "Jamais de prix ni de référence inventés. Trois phrases au plus.",
  commande:
    "Tu réponds aux questions sur les commandes Cordée. Tu n'as pas accès aux commandes : explique où trouver l'information " +
    "(espace client, mail de confirmation) et propose de transmettre à un conseiller. Trois phrases au plus.",
  autre: "Tu es l'accueil du service client de Cordée. Réponds poliment en trois phrases au plus et oriente vers le bon service.",
};

const TARIFS: Record<string, [number, number]> = { "claude-haiku-5-5": [0.1, 0.5], "claude-sonnet-5-5": [2, 10], "claude-opus-5-5": [4, 20] };
const cout = (modele: string, u: Anthropic.Usage) =>
  (u.input_tokens * TARIFS[modele][0] + u.output_tokens * TARIFS[modele][1]) / 1_000_000;

/** Étape 1 : le tri, sur Haiku. Toute sortie inexploitable mène à la route par défaut. */
async function trier(question: string): Promise<{ route: Route; cout: number }> {
  try {
    const response = await client.messages.parse({
      model: "claude-haiku-5-5",
      max_tokens: 2000,
      system: SYSTEM_TRI,
      output_config: { effort: "low", format: zodOutputFormat(Tri) },
      messages: [{ role: "user", content: `<question>\n${question}\n</question>` }],
    });
    // Un refus n'a pas de texte : parsed_output vaut null.
    return { route: response.parsed_output?.route ?? "autre", cout: cout("claude-haiku-5-5", response.usage) };
  } catch (err) {
    if (err instanceof Anthropic.APIError) throw err; // une vraie erreur d'API remonte
    console.log("   (sortie du tri inexploitable : route par défaut)");
    return { route: "autre", cout: 0 };
  }
}

/** Étape 2 : la réponse, sur Opus, avec le system du spécialiste. */
async function repondre(question: string, route: Route): Promise<{ texte: string; cout: number }> {
  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 16000,
    system: SYSTEMS[route],
    messages: [{ role: "user", content: question }],
  });
  if (response.stop_reason === "refusal") return { texte: "(refus : question transmise à un conseiller)", cout: 0 };
  const texte = response.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n");
  return { texte, cout: cout(MODEL, response.usage) };
}

const QUESTIONS = [
  "Je débute en salle de bloc : des chaussons à velcro ou à lacets ?",
  "Mon colis CMD-2215 n'a pas bougé depuis jeudi, c'est normal ?",
  "Vous recrutez des vendeurs pour la saison d'hiver ?",
];

for (const question of QUESTIONS) {
  console.log(`\n❓ ${question}`);
  const tri = await trier(question);
  const reponse = await repondre(question, tri.route);
  console.log(`   route : ${tri.route}`);
  console.log(`   ${reponse.texte.replaceAll("\n", "\n   ")}`);
  console.log(`   coût : tri ${tri.cout.toFixed(6)} $ (Haiku) + réponse ${reponse.cout.toFixed(6)} $ (Opus)`);
}
