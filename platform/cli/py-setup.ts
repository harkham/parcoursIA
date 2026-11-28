/** pnpm py:setup — crée .venv et installe les dépendances Python (requirements.txt). */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./lib/paths.ts";

const venv = path.join(ROOT, ".venv");
const run = (cmd: string, args: string[]) => execFileSync(cmd, args, { stdio: "inherit", cwd: ROOT });

if (!fs.existsSync(path.join(venv, "bin", "python"))) {
  console.log("Création de l'environnement virtuel .venv …");
  run("python3", ["-m", "venv", ".venv"]);
}
console.log("Installation des dépendances Python …");
run(path.join(venv, "bin", "pip"), ["install", "-q", "-r", "requirements.txt"]);
run(path.join(venv, "bin", "python"), ["-c", "import anthropic; print('✅ SDK Python anthropic', anthropic.__version__)"]);
