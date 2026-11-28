/**
 * pnpm verify <module> [--py] [--solution] [-v] [--only <texte>] [--file <chemin>]
 *
 * Lance les tests automatiques d'un exercice contre un faux serveur API (aucun coût).
 * --file : teste un autre fichier (ex: une solution volontairement sabotée), sans enregistrer la progression.
 */
import path from "node:path";
import { runSpec, type TestResult } from "./lib/engine.ts";
import { LANG_LABEL, ROOT, findModule, parseFlags } from "./lib/paths.ts";
import { saveVerify } from "./lib/progress.ts";

const c = {
  green: (s: string) => `\x1b[32m${s}\x1b[0m`,
  red: (s: string) => `\x1b[31m${s}\x1b[0m`,
  dim: (s: string) => `\x1b[2m${s}\x1b[0m`,
  bold: (s: string) => `\x1b[1m${s}\x1b[0m`,
  yellow: (s: string) => `\x1b[33m${s}\x1b[0m`,
};

async function main() {
  const argv = process.argv.slice(2);
  const onlyIdx = argv.indexOf("--only");
  const only = onlyIdx >= 0 ? argv.splice(onlyIdx, 2)[1] : undefined;
  const fileIdx = argv.indexOf("--file");
  const file = fileIdx >= 0 ? argv.splice(fileIdx, 2)[1] : undefined;
  const { flags, positional, lang } = parseFlags(argv);
  if (!positional[0]) {
    console.log("Usage : pnpm verify <module> [--py] [-v]   ex: pnpm verify 05 --py");
    process.exit(1);
  }
  const mod = findModule(positional[0]);
  const source = flags.has("solution") ? "solution" : "exercise";
  const verbose = flags.has("v") || flags.has("verbose");

  console.log(
    `\n${c.bold(`🧪 Module ${mod.id} — ${mod.exercise.title}`)} ${c.dim(`(${LANG_LABEL[lang]}${source === "solution" ? ", solution de référence" : ""})`)}\n`,
  );

  const run = await runSpec(mod, lang, { source, only, file, onResult: (r) => printResult(r, verbose) });
  console.log(c.dim(`   fichier testé : ${path.relative(ROOT, run.entry)}`));

  const allOk = run.passed === run.total;
  const summary = `${run.passed}/${run.total} tests réussis`;
  console.log(`\n${allOk ? c.green(`✅ ${summary}`) : c.yellow(`◐ ${summary}`)}`);
  if (source === "exercise" && !only && !file) {
    saveVerify(run);
    if (allOk) {
      console.log(
        c.dim(`\nProchaine étape : fais relire ton code par le correcteur IA → pnpm review ${mod.id}${lang === "py" ? " --py" : ""}`),
      );
    } else if (!verbose) {
      console.log(c.dim(`Astuce : ajoute -v pour voir les requêtes que ton programme a envoyées à l'API.`));
    }
  }
  process.exit(allOk ? 0 : 1);
}

function printResult(r: TestResult, verbose: boolean) {
  const time = c.dim(`(${(r.durationMs / 1000).toFixed(1)} s)`);
  if (r.ok) {
    console.log(`  ${c.green("✔")} ${r.name} ${time}`);
  } else {
    console.log(`  ${c.red("✘")} ${r.name} ${time}`);
    console.log(indent(r.message ?? "", "     → "));
    if (r.hint) console.log(c.yellow(indent(r.hint, "     💡 ")));
    if (r.stderrTail) console.log(c.dim(indent(r.stderrTail, "     │ stderr │ ")));
    if (r.stdoutTail && (verbose || !r.stderrTail)) console.log(c.dim(indent(r.stdoutTail, "     │ stdout │ ")));
  }
  if (verbose) {
    r.requests.forEach((req, i) => {
      console.log(c.dim(`     📤 requête ${i + 1} : ${req.method} ${req.path}`));
      console.log(c.dim(indent(JSON.stringify(req.body, null, 2) ?? "", "        ")));
    });
  }
}

function indent(text: string, prefix: string) {
  const pad = " ".repeat([...prefix].length);
  return text
    .split("\n")
    .map((line, i) => (i === 0 ? prefix : pad) + line)
    .join("\n");
}

main().catch((err) => {
  console.error(c.red(`\n${err instanceof Error ? err.message : String(err)}`));
  process.exit(2);
});
