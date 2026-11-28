/**
 * pnpm review <module> [--py]
 *
 * Le correcteur IA : envoie ton code, l'énoncé et les résultats des tests à Claude,
 * qui renvoie un retour pédagogique structuré (sortie JSON validée par un schéma Zod).
 * Utilise la VRAIE API (environ 0,02 à 0,10 $ par relecture selon la taille du code, sur Sonnet 5.5).
 *
 * C'est lui-même un petit service IA : lis-le une fois le module 03 terminé !
 */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { LANG_LABEL, ROOT, exerciseDir, findModule, parseFlags, readDotEnv, type Lang } from "./lib/paths.ts";
import { readProgress, saveReview, type ReviewRecord } from "./lib/progress.ts";

const MODEL = "claude-sonnet-5-5";
const PRICE_PER_MTOK = { input: 2, output: 10, cacheRead: 0.1 };

const ReviewSchema = z.object({
  verdict: z.enum(["valide", "a_retravailler"]),
  note: z.number().int().describe("Note sur 20"),
  resume: z.string().describe("2 à 4 phrases : impression générale"),
  points_forts: z.array(z.string()),
  ameliorations: z.array(
    z.object({
      titre: z.string(),
      gravite: z.enum(["bloquant", "important", "suggestion"]),
      explication: z.string().describe("Pourquoi c'est un problème, concrètement"),
      piste: z.string().describe("Une piste pour corriger, SANS donner la solution complète"),
    }),
  ),
  concepts_a_revoir: z.array(z.string()),
  defi_bonus: z.string().describe("Une extension pour aller plus loin"),
});

const SYSTEM = `Tu es le correcteur d'une plateforme de formation à la construction de services IA avec l'API Claude.
L'apprenant est un développeur qui veut devenir autonome. Tu le tutoies, tu es direct, précis et encourageant.

Ta mission : relire le code de son exercice et lui faire un retour qui le fait progresser.

Règles :
- Ne donne JAMAIS la solution complète. Au plus un extrait de 5 lignes quand c'est indispensable pour débloquer.
- Appuie-toi sur l'énoncé et les objectifs du module : c'est la grille d'évaluation principale.
- Tiens compte des résultats des tests automatiques fournis (ils ont tourné contre un faux serveur API).
- Vérifie l'usage ACTUEL de l'API Claude. Sur les modèles 5.5 (Opus, Sonnet, Haiku) : pas de temperature/top_p/top_k, pas de prefill
  d'assistant, pas de tool_choice forcé (any/tool), thinking adaptatif uniquement (profondeur réglée par
  output_config.effort). Signale toute réponse lue sans vérifier stop_reason (end_turn, max_tokens, tool_use,
  refusal...), tout content[0] supposé être du texte, toute boucle d'agent sans limite d'itérations, des
  tool_result éclatés sur plusieurs messages, un contenu d'assistant tronqué au lieu de response.content complet.
- Regarde aussi : robustesse (erreurs API typées, limites), sécurité (clé en dur, entrées non fiables,
  chemins de fichiers fournis par le modèle, injection de prompt), lisibilité, coût (tokens gaspillés).
- La note est sur 20. verdict = "valide" si la note est >= 14 ET qu'il n'y a aucune amélioration "bloquant".
- Les améliorations sont triées de la plus grave à la moins grave. 0 à 6 éléments, pas de remplissage.`;

async function main() {
  const { positional, lang } = parseFlags(process.argv.slice(2));
  if (!positional[0]) {
    console.log("Usage : pnpm review <module> [--py]");
    process.exit(1);
  }
  const mod = findModule(positional[0]);
  const dotenv = readDotEnv();
  const apiKey = process.env.ANTHROPIC_API_KEY ?? dotenv.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.error("⚠️  Aucune clé ANTHROPIC_API_KEY (fichier .env). Le correcteur utilise la vraie API.");
    process.exit(1);
  }

  const files = collectCode(exerciseDir(mod), lang, mod.kind === "projet");
  if (files.length === 0) {
    console.error(`Aucun fichier de code trouvé dans ${path.relative(ROOT, exerciseDir(mod))}/${lang}`);
    process.exit(1);
  }
  const enonce = fs.readFileSync(path.join(mod.folder, "exercice.md"), "utf8");
  const tests = readProgress(mod.id).verify?.[lang];
  const testsText = tests
    ? `${tests.passed}/${tests.total} réussis (le ${tests.at})\n` +
      tests.tests.map((t) => `- ${t.ok ? "OK" : "ÉCHEC"} : ${t.name}${t.message ? ` — ${t.message}` : ""}`).join("\n")
    : mod.kind === "projet"
      ? "Projet libre : pas de tests automatiques."
      : "Les tests n'ont pas encore été lancés (pnpm verify).";

  const userContent =
    `<module id="${mod.id}" titre="${mod.title}" langage="${LANG_LABEL[lang]}">\n` +
    `<objectifs>\n${mod.objectives.map((o) => `- ${o}`).join("\n")}\n</objectifs>\n` +
    `<enonce>\n${enonce}\n</enonce>\n` +
    `<resultats_tests>\n${testsText}\n</resultats_tests>\n` +
    files.map((f) => `<code fichier="${f.rel}">\n${f.content}\n</code>`).join("\n") +
    `\n</module>\n\nFais ta relecture.`;

  console.log(`\n🧑‍🏫 Relecture du module ${mod.id} (${LANG_LABEL[lang]}, ${files.length} fichier(s)) par ${MODEL}…\n`);
  const client = new Anthropic({ apiKey });
  const response = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    // Si un classifieur de sécurité refuse (faux positif sur du code « sécurité »), l'API rejoue
    // automatiquement la requête sur un modèle de repli adapté — cf. module 14.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "high", format: betaZodOutputFormat(ReviewSchema) },
    system: SYSTEM,
    messages: [{ role: "user", content: userContent }],
  });

  if (response.stop_reason === "refusal") {
    console.error("Le correcteur a refusé la requête (classifieur de sécurité). Réessaie ou reformule tes commentaires.");
    process.exit(1);
  }
  if (response.stop_reason === "max_tokens" || !response.parsed_output) {
    console.error(`Réponse incomplète (stop_reason=${response.stop_reason}). Relance la commande.`);
    process.exit(1);
  }
  const review = response.parsed_output;
  const u = response.usage;
  const cost =
    ((u.input_tokens + (u.cache_creation_input_tokens ?? 0) * 1.25) * PRICE_PER_MTOK.input +
      (u.cache_read_input_tokens ?? 0) * PRICE_PER_MTOK.cacheRead +
      u.output_tokens * PRICE_PER_MTOK.output) /
    1_000_000;

  const record: ReviewRecord = { ...review, at: new Date().toISOString(), lang, model: response.model, cout_usd: cost };
  saveReview(mod.id, record);
  print(record);
}

function collectCode(dir: string, lang: Lang, wholeProject: boolean) {
  const root = wholeProject ? dir : path.join(dir, lang);
  const ext = lang === "ts" ? /\.(ts|tsx|json|md)$/ : /\.(py|txt|toml|json|md)$/;
  const out: Array<{ rel: string; content: string }> = [];
  const walk = (d: string) => {
    if (!fs.existsSync(d)) return;
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      if (["node_modules", "data", "out", "__pycache__", ".venv"].includes(entry.name)) continue;
      const p = path.join(d, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (ext.test(entry.name) && fs.statSync(p).size < 60_000) {
        out.push({ rel: path.relative(dir, p), content: fs.readFileSync(p, "utf8") });
      }
    }
  };
  walk(root);
  return out;
}

function print(r: ReviewRecord) {
  const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;
  const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
  const icon = { bloquant: "🔴", important: "🟠", suggestion: "🔵" } as Record<string, string>;
  console.log(bold(`${r.verdict === "valide" ? "✅ Validé" : "🔁 À retravailler"} — ${r.note}/20\n`));
  console.log(r.resume + "\n");
  if (r.points_forts.length) {
    console.log(bold("Points forts"));
    r.points_forts.forEach((p) => console.log(`  👍 ${p}`));
    console.log();
  }
  if (r.ameliorations.length) {
    console.log(bold("À améliorer"));
    for (const a of r.ameliorations) {
      console.log(`  ${icon[a.gravite] ?? "•"} ${bold(a.titre)} ${dim(`(${a.gravite})`)}`);
      console.log(`     ${a.explication}`);
      console.log(`     💡 ${a.piste}`);
    }
    console.log();
  }
  if (r.concepts_a_revoir.length) console.log(`${bold("À revoir :")} ${r.concepts_a_revoir.join(", ")}\n`);
  console.log(`${bold("Défi bonus :")} ${r.defi_bonus}\n`);
  console.log(dim(`Coût de cette relecture : ~${r.cout_usd.toFixed(3)} $ — retour enregistré, visible dans la plateforme (pnpm dev).`));
}

main().catch((err) => {
  if (err instanceof Anthropic.AuthenticationError) console.error("Clé API invalide (vérifie .env).");
  else if (err instanceof Anthropic.RateLimitError) console.error("Limite de débit atteinte, réessaie dans une minute.");
  else if (err instanceof Anthropic.APIError) console.error(`Erreur API ${err.status} : ${err.message}`);
  // parse() lève une exception (et non parsed_output = null) si le JSON est tronqué ou non conforme.
  else if (err instanceof Anthropic.AnthropicError) console.error(`Réponse du correcteur illisible (${err.message}). Relance la commande.`);
  else console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
