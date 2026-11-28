/**
 * Solution de référence — Exercice 08 (FAQ économique).
 * Essaie vraiment avant de lire ! pnpm verify 08 --solution pour la tester.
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

// Le préfixe commun à TOUTES les requêtes : instructions puis manuel, construit UNE fois.
// Le point de cache (cache_control) est posé sur le dernier bloc : tout ce qui précède est mis en cache.
// Rien de variable ici (date, numéro de question, identifiant) : un seul octet de différence et le cache est perdu.
const SYSTEM: Anthropic.TextBlockParam[] = [
  { type: "text", text: INSTRUCTIONS },
  { type: "text", text: manuel, cache_control: { type: "ephemeral" } },
];

/** Les paramètres d'une question : seul le message user change d'une question à l'autre. */
function parametres(question: string): Anthropic.MessageCreateParamsNonStreaming {
  return {
    model: MODEL,
    max_tokens: 16000,
    output_config: { effort: "low" }, // questions factuelles : effort bas, identique à chaque appel (à valider par une éval)
    system: SYSTEM,
    messages: [{ role: "user", content: question }],
  };
}

const total = { entree: 0, ecrits: 0, lus: 0, sortie: 0 };
function compter(usage: Anthropic.Usage) {
  total.entree += usage.input_tokens;
  total.ecrits += usage.cache_creation_input_tokens ?? 0;
  total.lus += usage.cache_read_input_tokens ?? 0;
  total.sortie += usage.output_tokens;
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

// 1. Compter AVANT d'envoyer : count_tokens mesure l'entrée sans lancer de génération.
const { input_tokens: parQuestion } = await client.messages.countTokens({
  model: MODEL,
  system: SYSTEM,
  messages: [{ role: "user", content: questions[0] }],
});
const n = questions.length;
const estimeSansCache = (parQuestion * n * PRIX.entree) / 1_000_000;
const estimeAvecCache = (parQuestion * PRIX.ecritureCache + parQuestion * (n - 1) * PRIX.lectureCache) / 1_000_000;
console.log(
  `[estimation] ${parQuestion} tokens d'entrée par question, ${n} questions : ` +
    `entrée ≈ ${estimeSansCache.toFixed(4)}$ sans cache, ≈ ${estimeAvecCache.toFixed(4)}$ avec cache\n`,
);

let facteur = 1;
if (!batch) {
  // 2. Une question après l'autre : une entrée de cache n'est lisible qu'une fois la réponse précédente commencée.
  for (const [i, question] of questions.entries()) {
    const response = await client.messages.create(parametres(question));
    compter(response.usage);
    afficherUsage(i + 1, response.usage);
    afficher(question, response);
  }
} else {
  // 2 bis. Batch API : toutes les questions dans un lot, traité de façon asynchrone, à moitié prix.
  const idPour = (i: number) => `q${String(i + 1).padStart(2, "0")}`;
  let lot = await client.messages.batches.create({
    requests: questions.map((question, i) => ({ custom_id: idPour(i), params: parametres(question) })),
  });
  if (!lot.processing_status) throw new Error("Réponse inattendue de l'API : ce n'est pas un lot de messages.");
  console.error(`Lot ${lot.id} créé, sondage toutes les ${POLL_INTERVAL_MS} ms…`);
  while (lot.processing_status !== "ended") {
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    lot = await client.messages.batches.retrieve(lot.id);
  }
  // Les résultats arrivent dans N'IMPORTE QUEL ordre : on les range par custom_id.
  const resultats = new Map<string, Anthropic.Messages.MessageBatchResult>();
  for await (const ligne of await client.messages.batches.results(lot.id)) resultats.set(ligne.custom_id, ligne.result);
  questions.forEach((question, i) => {
    const resultat = resultats.get(idPour(i));
    if (resultat?.type === "succeeded") {
      compter(resultat.message.usage);
      afficherUsage(i + 1, resultat.message.usage);
      afficher(question, resultat.message);
    } else {
      afficher(question, null, resultat?.type ?? "résultat absent");
    }
  });
  facteur = REMISE_BATCH;
}

// 3. Le rapport : input_tokens ne compte QUE la partie non cachée ; le prompt complet = entrée + écrits + lus.
const reel = ((total.entree * PRIX.entree + total.ecrits * PRIX.ecritureCache + total.lus * PRIX.lectureCache + total.sortie * PRIX.sortie) / 1_000_000) * facteur;
const sansCache = (((total.entree + total.ecrits + total.lus) * PRIX.entree + total.sortie * PRIX.sortie) / 1_000_000) * facteur;
const economie = sansCache > 0 ? (1 - reel / sansCache) * 100 : 0;
if (batch) console.log("[batch] remise de 50 % incluse dans les deux coûts ci-dessous");
console.log(`[tokens] entrée=${total.entree} écrits_cache=${total.ecrits} lus_cache=${total.lus} sortie=${total.sortie}`);
console.log(`[coût] réel=${reel.toFixed(6)}$ sans_cache=${sansCache.toFixed(6)}$ économie=${economie.toFixed(1)}%`);
