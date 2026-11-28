/**
 * Petit client MCP pour les tests (modules 12 et 13) : il écrit des requêtes JSON-RPC sur l'entrée
 * standard d'un programme, une par ligne, et associe les réponses lues sur sa sortie par leur id.
 *
 * Ce n'est pas un fichier de cours : c'est un outil des specs. Il fait échouer le test dès que le
 * programme s'arrête, pour qu'un serveur qui plante ne coûte pas 20 s d'attente par test.
 */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { t, type ProgramHandle } from "../../platform/cli/kit.ts";

/** La plus récente version du protocole parlée par les deux SDK installés. */
export const VERSION_PROTOCOLE = "2025-11-25";

type Json = any;
export interface MessageJsonRpc {
  jsonrpc?: string;
  id?: number | string | null;
  method?: string;
  params?: Json;
  result?: Json;
  error?: { code: number; message: string; data?: unknown };
}

/** Ce dont le client a besoin d'un programme lancé (un ProgramHandle du kit convient). */
export type FluxProgramme = Pick<ProgramHandle, "stdout" | "writeLine" | "exited">;

export const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Les lignes de stdout qui sont des objets JSON (les autres sont ignorées ici, et traquées par un test dédié). */
export function messagesRecus(app: FluxProgramme): MessageJsonRpc[] {
  return app
    .stdout()
    .split("\n")
    .flatMap((ligne) => {
      try {
        const m = JSON.parse(ligne);
        return m && typeof m === "object" && !Array.isArray(m) ? [m] : [];
      } catch {
        return [];
      }
    });
}

export function clientMcp(app: FluxProgramme) {
  let termine = false;
  void app.exited.then(() => (termine = true));
  let prochainId = 1;

  /** Envoie une requête et attend LA réponse qui porte le même id (les réponses peuvent arriver dans le désordre). */
  async function requete(method: string, params?: Json, delaiMs = 8000): Promise<MessageJsonRpc> {
    const id = prochainId++;
    app.writeLine(JSON.stringify({ jsonrpc: "2.0", id, method, ...(params !== undefined ? { params } : {}) }));
    const debut = Date.now();
    for (;;) {
      const reponse = messagesRecus(app).find(
        (m) => m.id === id && m.method === undefined && ("result" in m || "error" in m),
      );
      if (reponse) return reponse;
      if (termine) {
        t.fail(
          `Le serveur s'est arrêté avant de répondre à « ${method} ».`,
          "Regarde la sortie d'erreur ci-dessous : exception au démarrage, fichier de data/ introuvable, TODO restant ?",
        );
      }
      if (Date.now() - debut > delaiMs) {
        t.fail(
          `Aucune réponse à « ${method} » (id ${id}) au bout de ${delaiMs / 1000} s.`,
          "Le transport stdio est-il connecté (await server.connect(transport) / mcp.run()) ? " +
            "Chaque réponse doit être un objet JSON sur UNE ligne de stdout.",
        );
      }
      await pause(20);
    }
  }

  function notifier(method: string, params?: Json) {
    app.writeLine(JSON.stringify({ jsonrpc: "2.0", method, ...(params !== undefined ? { params } : {}) }));
  }

  /** Poignée de main : initialize, puis la notification initialized. Renvoie le résultat d'initialize. */
  async function initialiser(): Promise<Json> {
    const rep = await requete("initialize", {
      protocolVersion: VERSION_PROTOCOLE,
      capabilities: {},
      clientInfo: { name: "verify-cordee", version: "1.0.0" },
    });
    if (rep.error) {
      t.fail(`initialize a renvoyé une erreur JSON-RPC : ${rep.error.code} ${rep.error.message}`);
    }
    notifier("notifications/initialized");
    return rep.result;
  }

  async function listerOutils(): Promise<Json[]> {
    const rep = await requete("tools/list", {});
    if (rep.error) t.fail(`tools/list a renvoyé une erreur JSON-RPC : ${rep.error.code} ${rep.error.message}`);
    t.ok(Array.isArray(rep.result?.tools), "La réponse à tools/list doit contenir un tableau `tools`.");
    return rep.result.tools;
  }

  /** tools/call : renvoie le RÉSULTAT d'outil ({ content, isError? }). Une erreur JSON-RPC fait échouer le test. */
  async function appeler(nom: string, args: Json): Promise<Json> {
    const rep = await requete("tools/call", { name: nom, arguments: args });
    if (rep.error) {
      t.fail(
        `tools/call ${nom}(${JSON.stringify(args)}) a renvoyé une erreur de PROTOCOLE (${rep.error.code} ${rep.error.message}) au lieu d'un résultat.`,
        "Un échec d'outil (produit introuvable…) se signale DANS le résultat : { content: [...], isError: true }. " +
          "Les erreurs JSON-RPC sont réservées aux requêtes mal formées.",
      );
    }
    t.ok(
      Array.isArray(rep.result?.content),
      `Le résultat de ${nom} doit contenir un tableau \`content\`.\n   reçu : ${JSON.stringify(rep.result).slice(0, 300)}`,
    );
    return rep.result;
  }

  /** resources/read : renvoie le résultat ({ contents: [...] }). */
  async function lireRessource(uri: string): Promise<Json> {
    const rep = await requete("resources/read", { uri });
    if (rep.error) t.fail(`resources/read ${uri} a renvoyé une erreur JSON-RPC : ${rep.error.code} ${rep.error.message}`);
    return rep.result;
  }

  /** prompts/get : renvoie le résultat ({ messages: [...] }). */
  async function obtenirPrompt(nom: string, args: Record<string, string>): Promise<Json> {
    const rep = await requete("prompts/get", { name: nom, arguments: args });
    if (rep.error) t.fail(`prompts/get ${nom} a renvoyé une erreur JSON-RPC : ${rep.error.code} ${rep.error.message}`);
    return rep.result;
  }

  return { requete, notifier, initialiser, listerOutils, appeler, lireRessource, obtenirPrompt };
}

// ───────────────────────────── Lancer un serveur MCP hors du moteur de tests ─────────────────────────────

const RACINE = fileURLToPath(new URL("../../", import.meta.url));

export interface ServeurLance extends FluxProgramme {
  stderr(): string;
  endInput(): void;
  kill(): void;
}

/**
 * Lance un serveur MCP (fichier .ts avec tsx, fichier .py avec le Python du venv), par exemple pour
 * obtenir une référence à comparer à ce qu'un agent envoie. Jamais de variable ANTHROPIC_* transmise.
 */
export function lancerServeurMcp(fichier: string, cwd: string): ServeurLance {
  const [commande, args] = fichier.endsWith(".py")
    ? [`${RACINE}.venv/bin/python`, ["-u", fichier]]
    : [`${RACINE}node_modules/.bin/tsx`, [fichier]];
  const env: Record<string, string> = { PYTHONDONTWRITEBYTECODE: "1", PYTHONIOENCODING: "utf-8" };
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith("ANTHROPIC_")) env[k] ??= v;
  const enfant = spawn(commande, args, { cwd, env, stdio: ["pipe", "pipe", "pipe"], detached: true });
  let out = "";
  let err = "";
  enfant.stdout.setEncoding("utf8").on("data", (d: string) => (out += d));
  enfant.stderr.setEncoding("utf8").on("data", (d: string) => (err += d));
  enfant.stdin.on("error", () => {});
  const exited = new Promise<number | null>((resolve) => {
    enfant.on("close", (code) => resolve(code));
    enfant.on("error", () => resolve(null));
  });
  return {
    stdout: () => out,
    stderr: () => err,
    exited,
    writeLine: (ligne) => void (!enfant.stdin.destroyed && enfant.stdin.write(ligne + "\n")),
    endInput: () => void (!enfant.stdin.destroyed && enfant.stdin.end()),
    kill: () => {
      try {
        if (enfant.pid) process.kill(-enfant.pid, "SIGKILL");
      } catch {
        /* déjà terminé */
      }
    },
  };
}
