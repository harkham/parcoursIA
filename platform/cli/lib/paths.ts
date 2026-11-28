import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
export const MODULES_DIR = path.join(ROOT, "modules");
export const EXERCISES_DIR = path.join(ROOT, "exercises");
export const SOLUTIONS_DIR = path.join(ROOT, "solutions");
export const PROGRESS_DIR = path.join(ROOT, ".progress");

export type Lang = "ts" | "py";

export interface ModuleMeta {
  id: string;
  kind: "module" | "projet";
  title: string;
  summary: string;
  duration: string;
  objectives: string[];
  exercise: { dir: string; title: string; pitch: string };
  /** Dossier du module (ex: modules/05-tool-use) — calculé, pas dans le JSON. */
  folder: string;
}

export function listModules(): ModuleMeta[] {
  return fs
    .readdirSync(MODULES_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(MODULES_DIR, d.name, "module.json")))
    .map((d) => {
      const meta = JSON.parse(fs.readFileSync(path.join(MODULES_DIR, d.name, "module.json"), "utf8"));
      return { ...meta, folder: path.join(MODULES_DIR, d.name) } as ModuleMeta;
    })
    .sort((a, b) => a.id.localeCompare(b.id, "fr", { numeric: true }));
}

/** Retrouve un module par son id ("05", "5", "P1") ou par le nom de son dossier. */
export function findModule(query: string): ModuleMeta {
  const q = query.trim().toUpperCase();
  const normalized = /^\d$/.test(q) ? `0${q}` : q;
  const mod = listModules().find(
    (m) => m.id.toUpperCase() === normalized || path.basename(m.folder).toUpperCase() === q,
  );
  if (!mod) {
    const ids = listModules().map((m) => m.id).join(", ");
    throw new Error(`Module « ${query} » introuvable. Modules disponibles : ${ids}`);
  }
  return mod;
}

export function entryFile(baseDir: string, lang: Lang): string {
  return lang === "ts" ? path.join(baseDir, "ts", "main.ts") : path.join(baseDir, "py", "main.py");
}

export function exerciseDir(mod: ModuleMeta): string {
  return path.join(EXERCISES_DIR, mod.exercise.dir);
}

export function solutionDir(mod: ModuleMeta): string {
  return path.join(SOLUTIONS_DIR, mod.exercise.dir);
}

/** Commande pour exécuter un fichier TS ou Python avec les outils du projet. */
export function interpreter(lang: Lang): { cmd: string; args: string[] } {
  if (lang === "ts") {
    return { cmd: path.join(ROOT, "node_modules", ".bin", "tsx"), args: [] };
  }
  const py = path.join(ROOT, ".venv", "bin", "python");
  if (!fs.existsSync(py)) {
    throw new Error("Environnement Python absent. Lance d'abord : pnpm py:setup");
  }
  return { cmd: py, args: ["-u"] };
}

/** Lit le .env à la racine (s'il existe) sans toucher à process.env. */
export function readDotEnv(): Record<string, string> {
  const file = path.join(ROOT, ".env");
  if (!fs.existsSync(file)) return {};
  const { parseEnv } = require_util();
  return parseEnv(fs.readFileSync(file, "utf8")) as Record<string, string>;
}

function require_util(): { parseEnv: (s: string) => object } {
  // util.parseEnv existe depuis Node 21.7 ; import dynamique évité pour rester synchrone.
  return process.getBuiltinModule("node:util") as unknown as { parseEnv: (s: string) => object };
}

export function parseFlags(argv: string[]) {
  const flags = new Set<string>();
  const positional: string[] = [];
  let passthrough: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") {
      passthrough = argv.slice(i + 1);
      break;
    }
    if (a.startsWith("-")) flags.add(a.replace(/^-+/, ""));
    else positional.push(a);
  }
  const lang: Lang = flags.has("py") || flags.has("python") ? "py" : "ts";
  return { flags, positional, passthrough, lang };
}

export const LANG_LABEL: Record<Lang, string> = { ts: "TypeScript", py: "Python" };
