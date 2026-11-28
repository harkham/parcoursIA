/**
 * Exercice 08 — FAQ économique
 * Énoncé : modules/08-contexte-cache-couts/exercice.md (ou dans la plateforme : pnpm dev)
 *
 * Lancer pour de vrai : pnpm ex 08                 (les 10 questions de data/questions.txt, quelques centimes)
 *                       pnpm ex 08 -- --batch      (la même chose avec la Batch API : à moitié prix, résultat différé)
 * Vérifier            : pnpm verify 08
 *
 * Fourni : la lecture du manuel et des questions, les instructions, les tarifs, l'affichage.
 * À toi d'écrire : le préfixe mis en cache, le comptage préalable, les appels, le mode --batch et le rapport de coût.
 */
import fs from "node:fs";
import Anthropic from "@anthropic-ai/sdk";

const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5";
// Tarifs d'Opus 5.5, en dollars par million de tokens.
// $ par million de tokens, selon le modèle utilisé (écriture du cache = 1,25 × l'entrée).
const PRIX_PAR_MODELE: Record<string, { entree: number; ecritureCache: number; lectureCache: number; sortie: number }> = {
  "claude-opus-5-5": { entree: 4, ecritureCache: 5, lectureCache: 0.2, sortie: 20 },
  "claude-sonnet-5-5": { entree: 2, ecritureCache: 2.5, lectureCache: 0.1, sortie: 10 },
  "claude-haiku-5-5": { entree: 0.1, ecritureCache: 0.125, lectureCache: 0.01, sortie: 0.5 },
};
const PRIX = PRIX_PAR_MODELE[MODEL] ?? PRIX_PAR_MODELE["claude-sonnet-5-5"];
const REMISE_BATCH = 0.5; // la Batch API facture tous les tokens à 50 %, cache compris
const POLL_INTERVAL_MS = Number(process.env.POLL_INTERVAL_MS ?? 10_000);

const INSTRUCTIONS = `Tu es l'assistant interne du service client de Cordée. Les conseillers te posent des questions pendant qu'ils traitent une demande client.
- Réponds uniquement à partir du manuel ci-dessous, et cite la section qui fonde ta réponse (par exemple « § 4.2 »).
- Si le manuel ne permet pas de répondre, dis-le clairement et indique à qui transmettre la question (§ 11.2).
- Réponds en français, en 2 à 5 phrases, sans formule de politesse : le conseiller reformulera pour le client.`;

const batch = process.argv.slice(2).includes("--batch");
if (!fs.existsSync("data/manuel.md") || !fs.existsSync("data/questions.txt")) {
  console.error("Fichiers introuvables : data/manuel.md et data/questions.txt sont attendus.");
  process.exit(1);
}
const manuel = fs.readFileSync("data/manuel.md", "utf8");
const questions = fs
  .readFileSync("data/questions.txt", "utf8")
  .split("\n")
  .map((ligne) => ligne.trim())
  .filter(Boolean);

// TODO 1 : le préfixe commun à TOUTES les requêtes, construit une seule fois.
//   Une liste de blocs texte : INSTRUCTIONS, puis le manuel complet, ce dernier bloc portant
//   cache_control: { type: "ephemeral" }. Rien de variable dedans (ni date, ni numéro, ni question).
const SYSTEM: Anthropic.TextBlockParam[] = [];

// TODO 2 : les paramètres d'une question (réutilisés tels quels en mode --batch) :
//   model, max_tokens (16 000), system: SYSTEM, et un seul message user : la question.
function parametres(question: string): Anthropic.MessageCreateParamsNonStreaming {
  throw new Error(`TODO 2 : construire les paramètres de la question « ${question} »`);
}

const total = { entree: 0, ecrits: 0, lus: 0, sortie: 0 };

// TODO 3 : additionner les QUATRE compteurs de usage dans total :
//   input_tokens, cache_creation_input_tokens, cache_read_input_tokens (ces deux-là peuvent valoir null), output_tokens.
function compter(usage: Anthropic.Usage) {
  throw new Error("TODO 3 : additionner les compteurs de usage");
}

/** Affiche une question et sa réponse (ou la raison de son absence). */
function afficher(question: string, message: Anthropic.Message | null, raison?: string) {
  console.log(`## ${question}`);
  if (message && message.stop_reason !== "refusal" && message.stop_reason !== "max_tokens") {
    for (const block of message.content) if (block.type === "text") console.log(block.text);
  } else {
    console.log(`(pas de réponse : ${message?.stop_reason ?? raison})`);
  }
  console.log();
}

function afficherUsage(numero: number, usage: Anthropic.Usage) {
  console.error(
    `[Q${numero}] entrée=${usage.input_tokens} écrits_cache=${usage.cache_creation_input_tokens ?? 0} ` +
      `lus_cache=${usage.cache_read_input_tokens ?? 0} sortie=${usage.output_tokens}`,
  );
}

const client = new Anthropic();

// TODO 4 : compter AVANT d'envoyer. Un seul appel à client.messages.countTokens, avec le même modèle,
//   le même SYSTEM et la première question, puis une ligne sur stdout qui commence par « [estimation] »
//   et contient input_tokens (et, si tu veux, le coût d'entrée estimé avec et sans cache).

// TODO 5 : le mode normal (sans --batch). Pour chaque question, DANS L'ORDRE et UNE PAR UNE (pas de Promise.all :
//   une entrée de cache n'est lisible qu'après le début de la réponse qui l'écrit) :
//   client.messages.create(parametres(question)), puis compter, afficherUsage et afficher.

// TODO 6 : le mode --batch. Un lot (client.messages.batches.create) avec une requête par question
//   { custom_id: "q01", params: parametres(question) } ; sonde client.messages.batches.retrieve toutes les
//   POLL_INTERVAL_MS ms jusqu'à processing_status === "ended" ; lis client.messages.batches.results(id), range les
//   résultats par custom_id (ils arrivent dans n'importe quel ordre) et affiche-les dans l'ordre des questions.
//   Les coûts du rapport sont alors multipliés par REMISE_BATCH.

// TODO 7 : le rapport, les deux DERNIÈRES lignes de stdout :
//   [tokens] entrée=<n> écrits_cache=<n> lus_cache=<n> sortie=<n>
//   [coût] réel=<x>$ sans_cache=<y>$ économie=<z>%
//   réel       = entrée × PRIX.entree + écrits × PRIX.ecritureCache + lus × PRIX.lectureCache + sortie × PRIX.sortie (par million)
//   sans_cache = (entrée + écrits + lus) × PRIX.entree + sortie × PRIX.sortie (par million)
//   économie   = (1 − réel / sans_cache) × 100 ; x et y avec 6 décimales, z avec 1 décimale.

throw new Error("TODO 4 : compter les tokens, puis envoyer les questions");
