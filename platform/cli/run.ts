/**
 * pnpm ex <module> [--py] [--solution] [-- args...]      → lance TON exercice contre la vraie API
 * pnpm example <module> <nom> [--py] [-- args...]         → lance un exemple du cours
 *
 * Charge la clé depuis .env (à la racine) et exécute le programme avec le bon interpréteur.
 * --mock : utilise le faux serveur (réponse texte générique, sans clé ni coût) pour vérifier que le programme tourne.
 * --modele opus|sonnet|haiku (ou un identifiant complet) : change le modèle (défaut : claude-sonnet-5-5),
 *   transmis au programme par la variable d'environnement CLAUDE_MODEL.
 */
import { spawn } from "node:child_process";
import { DEFAULT_MODEL, reply } from "./kit.ts";
import { startMockServer } from "./lib/mock-server.ts";
import fs from "node:fs";
import path from "node:path";
import {
  LANG_LABEL,
  ROOT,
  entryFile,
  exerciseDir,
  findModule,
  interpreter,
  parseFlags,
  readDotEnv,
  solutionDir,
} from "./lib/paths.ts";

const MODEL_ALIASES: Record<string, string> = {
  opus: "claude-opus-5-5",
  sonnet: "claude-sonnet-5-5",
  haiku: "claude-haiku-5-5",
};

async function main() {
  const [mode, ...all] = process.argv.slice(2);
  // --modele <valeur> : extrait avant l'analyse des autres options
  const rest = [...all];
  const modelIdx = rest.findIndex((a) => a === "--modele" || a === "--model");
  let model: string | undefined;
  if (modelIdx >= 0 && modelIdx < (rest.indexOf("--") === -1 ? Infinity : rest.indexOf("--"))) {
    const value = rest.splice(modelIdx, 2)[1];
    if (!value) {
      console.error("--modele attend une valeur : opus, sonnet, haiku ou un identifiant complet.");
      process.exit(1);
    }
    model = MODEL_ALIASES[value.toLowerCase()] ?? value;
  }
  const { flags, positional, passthrough, lang } = parseFlags(rest);
  if (!positional[0]) {
    console.log(
      mode === "example"
        ? "Usage : pnpm example <module> <nom-exemple> [--py] [-- arguments]"
        : "Usage : pnpm ex <module> [--py] [-- arguments]",
    );
    process.exit(1);
  }
  const mod = findModule(positional[0]);
  let entry: string;
  let cwd: string;
  let args = passthrough.length ? passthrough : positional.slice(mode === "example" ? 2 : 1);

  if (mode === "example") {
    const examplesDir = path.join(mod.folder, "examples");
    const name = positional[1];
    const available = fs.existsSync(examplesDir)
      ? [...new Set(fs.readdirSync(examplesDir).filter((f) => /\.(ts|py)$/.test(f)).map((f) => f.replace(/\.(ts|py)$/, "")))]
      : [];
    if (!name) {
      console.log(`Exemples du module ${mod.id} : ${available.join(", ") || "(aucun)"}`);
      process.exit(0);
    }
    const file = path.join(examplesDir, `${name}.${lang}`);
    if (!fs.existsSync(file)) {
      console.error(`Exemple introuvable : ${path.relative(ROOT, file)}\nDisponibles : ${available.join(", ")}`);
      process.exit(1);
    }
    entry = file;
    cwd = examplesDir;
  } else {
    const base = flags.has("solution") ? solutionDir(mod) : exerciseDir(mod);
    entry = entryFile(base, lang);
    cwd = exerciseDir(mod);
  }

  let env: NodeJS.ProcessEnv;
  let mock: Awaited<ReturnType<typeof startMockServer>> | undefined;
  if (flags.has("mock")) {
    mock = await startMockServer((req) =>
      req.path === "/v1/messages/count_tokens"
        ? reply.json({ input_tokens: 1234 })
        : reply.text("[Réponse simulée par le faux serveur : lance sans --mock pour interroger Claude.]"),
    );
    env = { ...process.env, ANTHROPIC_API_KEY: "sk-ant-mock-key", ANTHROPIC_BASE_URL: mock.baseUrl };
  } else {
    const dotenv = readDotEnv();
    if (!dotenv.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_API_KEY) {
      // Pas bloquant : certains programmes (serveur MCP…) n'appellent pas l'API.
      console.error("⚠️  Aucune clé ANTHROPIC_API_KEY trouvée (.env) : tout appel à l'API échouera. Voir le module 00, ou ajoute --mock.");
    }
    env = { ...process.env, ...dotenv };
  }
  if (model) env = { ...env, CLAUDE_MODEL: model };
  const { cmd, args: interpArgs } = interpreter(lang);
  const target = mock ? "faux serveur, gratuit" : "API réelle : chaque appel consomme des crédits";
  const modelInfo = model ?? env.CLAUDE_MODEL ?? `${DEFAULT_MODEL} par défaut`;
  console.error(`\x1b[2m▶ ${path.relative(ROOT, entry)} (${LANG_LABEL[lang]}, ${modelInfo}, ${target})\x1b[0m\n`);
  const child = spawn(cmd, [...interpArgs, entry, ...args], { cwd, stdio: "inherit", env: { ...env, PYTHONIOENCODING: "utf-8", PYTHONDONTWRITEBYTECODE: "1" } });
  child.on("close", async (code) => {
    if (mock) {
      console.error(`\x1b[2m[--mock] ${mock.requests.length} requête(s) reçue(s) par le faux serveur\x1b[0m`);
      await mock.close();
    }
    process.exit(code ?? 1);
  });
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
