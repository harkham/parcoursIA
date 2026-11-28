/**
 * Kit de rédaction des tests d'exercices (fichiers modules/NN-xxx/spec.ts).
 *
 * Principe : chaque test lance le programme de l'apprenant (TS ou Python) avec
 * ANTHROPIC_BASE_URL pointé vers un faux serveur. Le faux serveur répond selon
 * le scénario `mock` du test et enregistre les requêtes. Le test vérifie ensuite
 * la sortie du programme ET ce qu'il a envoyé à l'API.
 */
import fs from "node:fs";
import path from "node:path";
import type { ChildProcess } from "node:child_process";
import {
  MockFailure,
  errorResponse,
  type MockResponse,
  type MockScript,
  type RecordedRequest,
} from "./lib/mock-server.ts";

export type { MockScript, MockResponse, RecordedRequest, MockHandler, MockContext } from "./lib/mock-server.ts";

// ───────────────────────────── Modèles et tarifs ─────────────────────────────

/**
 * Modèle par défaut des exercices et des exemples. Les programmes lisent la variable
 * CLAUDE_MODEL (posée par `pnpm ex … --modele opus|sonnet|haiku`) ; les tests ne la posent
 * jamais (elle est retirée de l'environnement) : ils voient donc toujours ce modèle-ci.
 */
export const DEFAULT_MODEL = "claude-sonnet-5-5";

/** Tarifs en $ par million de tokens (entrée, sortie, lecture du cache). Écriture du cache : ×1,25. */
export const MODEL_PRICES: Record<string, { input: number; output: number; cacheRead: number }> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01 },
};

// ───────────────────────────── Définition des specs ─────────────────────────────

export interface RunResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  /** Toutes les requêtes HTTP reçues par le faux serveur, dans l'ordre. */
  requests: RecordedRequest[];
  /** Dossier temporaire servant de répertoire courant (copie de data/). */
  workdir: string;
  readFile(rel: string): string;
  fileExists(rel: string): boolean;
}

export interface ProgramHandle {
  child: ChildProcess;
  stdout(): string;
  stderr(): string;
  /** Attend qu'un motif apparaisse sur stdout (depuis le début de l'exécution). */
  waitForOutput(pattern: RegExp, timeoutMs?: number): Promise<void>;
  /** Écrit une ligne sur l'entrée standard du programme. */
  writeLine(line: string): void;
  endInput(): void;
  /** Résout quand le programme se termine. */
  exited: Promise<number | null>;
  kill(): void;
}

export interface DriveContext {
  /** Lance le programme (process long : serveur HTTP, chat interactif, serveur MCP...). */
  start(opts?: { args?: string[]; env?: Record<string, string> }): ProgramHandle;
  requests: RecordedRequest[];
  workdir: string;
  baseUrl: string;
  readFile(rel: string): string;
  fileExists(rel: string): boolean;
  /** Renvoie un port TCP libre (pour les exercices serveur). */
  freePort(): Promise<number>;
  /** Remplace le scénario du faux serveur en cours de test. */
  setMock(script: MockScript): void;
  /** Concurrence maximale observée côté faux serveur (requêtes simultanées). */
  inFlightMax(): number;
}

export interface SpecTest {
  name: string;
  args?: string[];
  stdin?: string;
  env?: Record<string, string>;
  /** Fichiers supplémentaires à créer dans le workdir avant l'exécution. */
  files?: Record<string, string>;
  timeoutMs?: number;
  mock?: MockScript;
  /** Mode simple : le programme tourne jusqu'au bout, puis on vérifie. */
  check?: (r: RunResult) => void | Promise<void>;
  /** Mode piloté : le test contrôle le cycle de vie du programme. */
  drive?: (ctx: DriveContext) => Promise<void>;
}

export interface Spec {
  tests: SpecTest[];
}

export function defineSpec(spec: Spec): Spec {
  return spec;
}

// ───────────────────────────── Assertions (en français) ─────────────────────────────

export class SpecFailure extends Error {
  hint?: string;
  constructor(message: string, hint?: string) {
    super(message);
    this.hint = hint;
  }
}

const show = (v: unknown) => {
  const s = typeof v === "string" ? JSON.stringify(v) : JSON.stringify(v, null, 0);
  return s && s.length > 300 ? s.slice(0, 300) + "…" : String(s);
};

export interface Assertions {
  ok(condition: unknown, message: string, hint?: string): asserts condition;
  equal<T>(actual: T, expected: T, message: string, hint?: string): void;
  match(text: string, pattern: RegExp, message: string, hint?: string): void;
  includes(text: string, fragment: string, message: string, hint?: string): void;
  fail(message: string, hint?: string): never;
}

export const t: Assertions = {
  ok(condition: unknown, message: string, hint?: string): asserts condition {
    if (!condition) throw new SpecFailure(message, hint);
  },
  equal<T>(actual: T, expected: T, message: string, hint?: string) {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw new SpecFailure(`${message}\n   attendu : ${show(expected)}\n   obtenu  : ${show(actual)}`, hint);
    }
  },
  match(text: string, pattern: RegExp, message: string, hint?: string) {
    if (!pattern.test(text)) {
      throw new SpecFailure(`${message}\n   motif attendu : ${pattern}\n   texte obtenu  : ${show(text)}`, hint);
    }
  },
  includes(text: string, fragment: string, message: string, hint?: string) {
    if (!text.includes(fragment)) {
      throw new SpecFailure(`${message}\n   fragment attendu : ${show(fragment)}\n   texte obtenu     : ${show(text)}`, hint);
    }
  },
  fail(message: string, hint?: string): never {
    throw new SpecFailure(message, hint);
  },
};

/** À utiliser DANS un handler de mock : l'échec est remonté au test et la requête reçoit une 400. */
export function mockAssert(condition: unknown, message: string, hint?: string): asserts condition {
  if (!condition) throw new MockFailure(message, hint);
}

// ───────────────────────────── Réponses du faux serveur ─────────────────────────────

let toolCounter = 0;
let signatureCounter = 0;

export const block = {
  text(text: string, citations?: unknown[]) {
    return citations ? { type: "text", text, citations } : { type: "text", text };
  },
  toolUse(name: string, input: Record<string, unknown>, id?: string) {
    toolCounter++;
    return { type: "tool_use", id: id ?? `toolu_mock_${String(toolCounter).padStart(4, "0")}`, name, input };
  },
  /** Bloc de réflexion tel que le renvoie Opus 5.5 par défaut (texte vide + signature). */
  thinking(text = "") {
    signatureCounter++;
    return { type: "thinking", thinking: text, signature: `mock-signature-${signatureCounter}` };
  },
};

interface ReplyOpts {
  usage?: Record<string, number>;
  /** Ajoute un bloc thinking en tête (comportement réaliste d'Opus 5.5). Défaut : true. */
  thinking?: boolean;
  delayMs?: number;
  id?: string;
  model?: string;
}

function withThinking(content: any[], opts?: ReplyOpts) {
  return opts?.thinking === false ? content : [block.thinking(), ...content];
}

export const reply = {
  /** Réponse texte normale (stop_reason: end_turn). */
  text(text: string, opts?: ReplyOpts): MockResponse {
    return reply.message({ content: withThinking([block.text(text)], opts), stop_reason: "end_turn" }, opts);
  },
  /** Claude demande à appeler un ou plusieurs outils (stop_reason: tool_use). */
  toolUse(
    calls: Array<{ name: string; input: Record<string, unknown>; id?: string }>,
    opts?: ReplyOpts & { text?: string },
  ): MockResponse {
    const content: any[] = [];
    if (opts?.text) content.push(block.text(opts.text));
    for (const c of calls) content.push(block.toolUse(c.name, c.input, c.id));
    return reply.message({ content: withThinking(content, opts), stop_reason: "tool_use" }, opts);
  },
  /** Texte coupé par la limite max_tokens. */
  maxTokens(partialText: string, opts?: ReplyOpts): MockResponse {
    return reply.message({ content: withThinking([block.text(partialText)], opts), stop_reason: "max_tokens" }, opts);
  },
  /** Refus des classifieurs de sécurité (HTTP 200, stop_reason: refusal). */
  refusal(opts?: ReplyOpts & { category?: string | null; explanation?: string }): MockResponse {
    return reply.message(
      {
        content: [],
        stop_reason: "refusal",
        stop_details: {
          type: "refusal",
          category: opts?.category ?? null,
          explanation: opts?.explanation ?? "La requête a été refusée par les classifieurs de sécurité.",
        },
      },
      opts,
    );
  },
  /** JSON brut pour une sortie structurée (output_config.format) : le texte EST le JSON. */
  structured(data: unknown, opts?: ReplyOpts): MockResponse {
    return reply.message(
      { content: withThinking([block.text(JSON.stringify(data))], opts), stop_reason: "end_turn" },
      opts,
    );
  },
  /** Message entièrement personnalisé (les champs manquants sont complétés). */
  message(partial: Record<string, any>, opts?: ReplyOpts): MockResponse {
    return {
      kind: "message",
      message: { ...partial, usage: { ...(partial.usage ?? {}), ...(opts?.usage ?? {}) }, id: opts?.id, model: opts?.model },
      delayMs: opts?.delayMs,
    };
  },
  /** Erreur HTTP de l'API (ex: 400 invalid_request_error, 429 rate_limit_error, 529 overloaded_error). */
  error(status: number, type: string, message: string, opts?: { retry?: boolean; delayMs?: number }): MockResponse {
    const res = errorResponse(status, type, message) as Extract<MockResponse, { kind: "json" }>;
    if (opts?.retry === false) res.headers = { "x-should-retry": "false" };
    res.delayMs = opts?.delayMs;
    return res;
  },
  json(body: unknown, status = 200): MockResponse {
    return { kind: "json", status, body };
  },
  raw(body: string, contentType: string, status = 200): MockResponse {
    return { kind: "raw", status, body, contentType };
  },
};

// ───────────────────────────── Lecture des requêtes enregistrées ─────────────────────────────

type Block = Record<string, any>;

function asBlocks(content: unknown): Block[] {
  if (typeof content === "string") return [{ type: "text", text: content }];
  return Array.isArray(content) ? (content as Block[]) : [];
}

export const api = {
  /** Uniquement les appels POST /v1/messages (hors count_tokens, batches...). */
  messageCalls(requests: RecordedRequest[]): RecordedRequest[] {
    return requests.filter((r) => r.method === "POST" && r.path === "/v1/messages");
  },
  /** Texte complet du prompt système (string ou tableau de blocs). */
  system(req: RecordedRequest): string {
    return asBlocks(req.body?.system)
      .map((b) => b.text ?? "")
      .join("\n");
  },
  messages(req: RecordedRequest): Array<{ role: string; content: unknown }> {
    return req.body?.messages ?? [];
  },
  blocks(content: unknown): Block[] {
    return asBlocks(content);
  },
  /** Concatène tout le texte (blocs text) d'un contenu de message. */
  text(content: unknown): string {
    return asBlocks(content)
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("\n");
  },
  lastMessage(req: RecordedRequest) {
    const msgs = api.messages(req);
    return msgs[msgs.length - 1];
  },
  /** Texte de tous les messages "user" (blocs text), concaténé. */
  allUserText(req: RecordedRequest): string {
    return api
      .messages(req)
      .filter((m) => m.role === "user")
      .map((m) => api.text(m.content))
      .join("\n");
  },
  /** Blocs tool_result du DERNIER message user. */
  toolResults(req: RecordedRequest): Block[] {
    const last = api.lastMessage(req);
    if (!last || last.role !== "user") return [];
    return asBlocks(last.content).filter((b) => b.type === "tool_result");
  },
  /** Contenu textuel d'un bloc tool_result (string ou blocs). */
  toolResultText(result: Block): string {
    return typeof result.content === "string" ? result.content : api.text(result.content);
  },
  /**
   * Contenu d'un tool_result décodé comme JSON (undefined si ce n'est pas du JSON).
   * À préférer à toolResultText pour comparer des valeurs : json.dumps en Python échappe
   * les accents par défaut ("exp\u00e9di\u00e9e"), JSON.parse les décode.
   */
  toolResultJson<T = any>(result: Block): T | undefined {
    try {
      return JSON.parse(api.toolResultText(result)) as T;
    } catch {
      return undefined;
    }
  },
  tools(req: RecordedRequest): Block[] {
    return req.body?.tools ?? [];
  },
  tool(req: RecordedRequest, name: string): Block | undefined {
    return api.tools(req).find((tool) => tool.name === name);
  },
};

/**
 * À appeler DANS un handler de mock : vérifie que le message assistant renvoyé par le programme
 * reprend la réponse simulée précédente bloc pour bloc (thinking + signature, text, tool_use id/name/input).
 * `expected` = les blocs de la réponse simulée : crée-les une fois (block.thinking(), block.toolUse(..., "toolu_A"))
 * et réutilise-les dans reply.message({ content: expected, stop_reason: "tool_use" }).
 */
export function assertEchoedAssistant(
  message: { role: string; content: unknown } | undefined,
  expected: Array<Record<string, any>>,
  where: string,
) {
  mockAssert(message?.role === "assistant", `${where} : un message assistant est attendu (reçu : ${message?.role})`);
  const blocks = api.blocks(message.content);
  const got = blocks.map((b) => b.type);
  const want = expected.map((b) => b.type);
  mockAssert(
    JSON.stringify(got) === JSON.stringify(want),
    `${where} : le message assistant doit reprendre TOUS les blocs de la réponse, dans l'ordre.\n   attendu : ${JSON.stringify(want)}\n   reçu    : ${JSON.stringify(got)}`,
    "Renvoie response.content tel quel, sans filtrer : les blocs thinking (et leur signature) font partie de la conversation.",
  );
  expected.forEach((b, i) => {
    if (b.type === "thinking") {
      mockAssert(blocks[i].signature === b.signature, `${where} : la signature du bloc thinking a été modifiée ou perdue`);
    } else if (b.type === "tool_use") {
      mockAssert(
        blocks[i].id === b.id && blocks[i].name === b.name && JSON.stringify(blocks[i].input) === JSON.stringify(b.input),
        `${where} : le bloc tool_use renvoyé ne correspond pas à celui reçu (id, name, input)`,
      );
    } else if (b.type === "text") {
      mockAssert(blocks[i].text === b.text, `${where} : le texte du bloc ${i} a été modifié`);
    }
  });
}

// ───────────────────────────── Utilitaires de fichiers ─────────────────────────────

export function readJson<T = any>(r: { readFile(rel: string): string }, rel: string): T {
  const raw = r.readFile(rel);
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new SpecFailure(`Le fichier ${rel} n'est pas du JSON valide.\n   début du contenu : ${show(raw)}`);
  }
}

export function makeFileReaders(workdir: string) {
  return {
    readFile(rel: string) {
      const p = path.join(workdir, rel);
      if (!fs.existsSync(p)) throw new SpecFailure(`Le fichier attendu ${rel} n'existe pas.`);
      return fs.readFileSync(p, "utf8");
    },
    fileExists(rel: string) {
      return fs.existsSync(path.join(workdir, rel));
    },
  };
}
