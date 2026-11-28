import { spawn } from "node:child_process";
import net from "node:net";
import type { ProgramHandle } from "../kit.ts";
import { interpreter, type Lang } from "./paths.ts";

export interface StartOptions {
  lang: Lang;
  entry: string;
  cwd: string;
  args?: string[];
  env?: Record<string, string>;
}

/** Variables d'environnement d'un programme testé : jamais la vraie clé, toujours le faux serveur. */
export function sandboxEnv(baseUrl: string, extra?: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    // Ni clé réelle ni choix de modèle : les tests voient toujours DEFAULT_MODEL.
    if (v !== undefined && !k.startsWith("ANTHROPIC_") && k !== "CLAUDE_MODEL") env[k] = v;
  }
  return {
    ...env,
    ANTHROPIC_BASE_URL: baseUrl,
    ANTHROPIC_API_KEY: "sk-ant-mock-key",
    PYTHONUNBUFFERED: "1",
    PYTHONIOENCODING: "utf-8",
    PYTHONDONTWRITEBYTECODE: "1",
    FORCE_COLOR: "0",
    NO_COLOR: "1",
    ...(extra ?? {}),
  };
}

// tsx lance un processus node enfant : on démarre chaque programme dans son propre groupe
// de processus pour pouvoir tuer TOUT le groupe (sinon l'enfant orphelin garde les pipes ouverts).
const liveGroups = new Set<number>();
const killGroup = (pid: number) => {
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    /* groupe déjà terminé */
  }
};
process.on("exit", () => liveGroups.forEach(killGroup));
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    liveGroups.forEach(killGroup);
    process.exit(130);
  });
}

export function startProgram(opts: StartOptions, env: Record<string, string>): ProgramHandle {
  const { cmd, args } = interpreter(opts.lang);
  const child = spawn(cmd, [...args, opts.entry, ...(opts.args ?? [])], {
    cwd: opts.cwd,
    env: { ...env, ...(opts.env ?? {}) },
    stdio: ["pipe", "pipe", "pipe"],
    detached: true,
  });
  const pid = child.pid;
  if (pid) liveGroups.add(pid);
  let out = "";
  let err = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (d: string) => {
    out += d;
  });
  child.stderr.on("data", (d: string) => {
    err += d;
  });
  child.stdin.on("error", () => {
    /* le programme a pu fermer stdin : sans importance */
  });

  const exited = new Promise<number | null>((resolve) => {
    child.on("close", (code) => {
      if (pid) {
        killGroup(pid); // nettoie d'éventuels sous-processus restants
        liveGroups.delete(pid);
      }
      resolve(code);
    });
    child.on("error", (e) => {
      err += `\n[impossible de lancer le programme] ${e.message}`;
      resolve(null);
    });
  });
  let done = false;
  exited.then(() => (done = true));

  return {
    child,
    stdout: () => out,
    stderr: () => err,
    exited,
    writeLine(line: string) {
      if (!child.stdin.destroyed) child.stdin.write(line + "\n");
    },
    endInput() {
      if (!child.stdin.destroyed) child.stdin.end();
    },
    kill() {
      if (!done && pid) killGroup(pid);
    },
    waitForOutput(pattern: RegExp, timeoutMs = 10_000) {
      return new Promise<void>((resolve, reject) => {
        const started = Date.now();
        const timer = setInterval(() => {
          if (pattern.test(out)) {
            clearInterval(timer);
            resolve();
          } else if (done) {
            clearInterval(timer);
            reject(new Error(`Le programme s'est arrêté avant d'afficher ${pattern}`));
          } else if (Date.now() - started > timeoutMs) {
            clearInterval(timer);
            reject(new Error(`Délai dépassé (${timeoutMs} ms) en attendant ${pattern} sur la sortie`));
          }
        }, 25);
      });
    },
  };
}

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address() as net.AddressInfo;
      srv.close(() => resolve(port));
    });
    srv.on("error", reject);
  });
}
