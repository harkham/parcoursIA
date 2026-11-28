/**
 * Faux serveur de l'API Claude.
 *
 * Les SDK officiels (TS et Python) lisent ANTHROPIC_BASE_URL : en le pointant ici,
 * le programme de l'apprenant parle à ce serveur au lieu de l'API réelle. On peut
 * donc enregistrer chaque requête envoyée, renvoyer des réponses scénarisées
 * (tool_use, refus, erreurs 429...) et vérifier le comportement du programme,
 * gratuitement et de façon déterministe, dans les deux langages.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";

export interface RecordedRequest {
  index: number;
  method: string;
  /** Chemin sans la query string, ex: "/v1/messages". */
  path: string;
  query: Record<string, string>;
  headers: Record<string, string>;
  /** Corps JSON décodé (ou chaîne brute si ce n'était pas du JSON). */
  body: any;
  at: number;
}

export interface MockContext {
  baseUrl: string;
  /** Nombre de requêtes déjà reçues avant celle-ci. */
  count: number;
}

export type MockResponse =
  | { kind: "message"; message: Record<string, any>; delayMs?: number }
  | { kind: "json"; status: number; body: unknown; headers?: Record<string, string>; delayMs?: number }
  | { kind: "raw"; status: number; body: string; contentType: string; delayMs?: number };

export type MockHandler = (req: RecordedRequest, ctx: MockContext) => MockResponse | Promise<MockResponse>;
/** Un tableau = une réponse par requête, dans l'ordre. Une fonction = réponse dynamique. */
export type MockScript = MockHandler[] | MockHandler;

export class MockFailure extends Error {
  hint?: string;
  constructor(message: string, hint?: string) {
    super(message);
    this.hint = hint;
  }
}

export interface MockServer {
  baseUrl: string;
  requests: RecordedRequest[];
  /** Erreurs levées dans les handlers (assertions sur les requêtes). */
  failures: MockFailure[];
  inFlightMax: number;
  setScript(script: MockScript | undefined): void;
  close(): Promise<void>;
}

let messageCounter = 0;

export async function startMockServer(initial?: MockScript): Promise<MockServer> {
  let script: MockScript | undefined = initial;
  const requests: RecordedRequest[] = [];
  const failures: MockFailure[] = [];
  let inFlight = 0;
  const state = { inFlightMax: 0 };

  const server = http.createServer(async (req, res) => {
    inFlight++;
    state.inFlightMax = Math.max(state.inFlightMax, inFlight);
    try {
      const raw = await readBody(req);
      const url = new URL(req.url ?? "/", "http://mock");
      let body: any = raw;
      try {
        body = raw ? JSON.parse(raw) : undefined;
      } catch {
        /* corps non JSON : on garde la chaîne */
      }
      const recorded: RecordedRequest = {
        index: requests.length,
        method: req.method ?? "GET",
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        headers: Object.fromEntries(
          Object.entries(req.headers).map(([k, v]) => [k, Array.isArray(v) ? v.join(", ") : (v ?? "")]),
        ),
        body,
        at: Date.now(),
      };
      requests.push(recorded);
      const ctx: MockContext = { baseUrl: mock.baseUrl, count: recorded.index };

      let response: MockResponse;
      try {
        response = await pickHandler(script, recorded, ctx);
      } catch (err) {
        const failure =
          err instanceof MockFailure ? err : new MockFailure(`Erreur dans le scénario de test : ${String(err)}`);
        failures.push(failure);
        response = errorResponse(400, "invalid_request_error", `[faux serveur] ${failure.message}`);
      }
      if (response.delayMs) await new Promise((r) => setTimeout(r, response.delayMs));
      await send(res, recorded, response);
    } finally {
      inFlight--;
    }
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;

  const mock: MockServer = {
    baseUrl: `http://127.0.0.1:${port}`,
    requests,
    failures,
    get inFlightMax() {
      return state.inFlightMax;
    },
    setScript(s) {
      script = s;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
  return mock;
}

async function pickHandler(
  script: MockScript | undefined,
  req: RecordedRequest,
  ctx: MockContext,
): Promise<MockResponse> {
  if (!script) {
    throw new MockFailure(
      `Requête inattendue ${req.method} ${req.path} : ce test ne prévoyait aucun appel à l'API.`,
    );
  }
  if (typeof script === "function") return script(req, ctx);
  const handler = script[ctx.count];
  if (!handler) {
    throw new MockFailure(
      `Requête n°${ctx.count + 1} inattendue (${req.method} ${req.path}) : le scénario n'en prévoyait que ${script.length}.`,
      "Ton programme fait plus d'appels que nécessaire — vérifie la condition d'arrêt de ta boucle.",
    );
  }
  return handler(req, ctx);
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

export function errorResponse(status: number, type: string, message: string): MockResponse {
  return { kind: "json", status, body: { type: "error", error: { type, message } } };
}

/** Complète un message partiel avec les champs que renverrait l'API réelle. */
export function finalizeMessage(partial: Record<string, any>, req: RecordedRequest): Record<string, any> {
  messageCounter++;
  const content: any[] = partial.content ?? [];
  const outputChars = content.reduce(
    (n, b) => n + (b.text?.length ?? 0) + (b.input ? JSON.stringify(b.input).length : 0),
    0,
  );
  const inputChars = JSON.stringify([req.body?.system ?? "", req.body?.messages ?? [], req.body?.tools ?? []]).length;
  return {
    id: partial.id ?? `msg_mock_${String(messageCounter).padStart(4, "0")}`,
    type: "message",
    role: "assistant",
    model: partial.model ?? req.body?.model ?? "claude-opus-5-5",
    content,
    stop_reason: partial.stop_reason ?? "end_turn",
    stop_sequence: partial.stop_sequence ?? null,
    stop_details: partial.stop_details ?? null,
    usage: {
      input_tokens: Math.ceil(inputChars / 4),
      output_tokens: Math.max(1, Math.ceil(outputChars / 4)),
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
      ...(partial.usage ?? {}),
    },
  };
}

async function send(res: http.ServerResponse, req: RecordedRequest, response: MockResponse) {
  const requestId = `req_mock_${String(req.index + 1).padStart(4, "0")}`;
  if (response.kind === "json") {
    res.writeHead(response.status, {
      "content-type": "application/json",
      "request-id": requestId,
      // Ex: { "x-should-retry": "false" } empêche les SDK de rejouer une 429/5xx.
      ...(response.headers ?? {}),
    });
    res.end(JSON.stringify(response.body));
    return;
  }
  if (response.kind === "raw") {
    res.writeHead(response.status, { "content-type": response.contentType, "request-id": requestId });
    res.end(response.body);
    return;
  }
  const message = finalizeMessage(response.message, req);
  if (req.body?.stream === true) {
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      "request-id": requestId,
    });
    for (const event of toSseEvents(message)) {
      res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      await new Promise((r) => setTimeout(r, 2));
    }
    res.end();
    return;
  }
  res.writeHead(200, { "content-type": "application/json", "request-id": requestId });
  res.end(JSON.stringify(message));
}

/** Découpe un message complet en événements SSE, comme le fait l'API en streaming. */
export function toSseEvents(message: Record<string, any>): Record<string, any>[] {
  const events: Record<string, any>[] = [];
  events.push({
    type: "message_start",
    message: { ...message, content: [], stop_reason: null, usage: { ...message.usage, output_tokens: 1 } },
  });
  (message.content as any[]).forEach((block, index) => {
    if (block.type === "text") {
      events.push({ type: "content_block_start", index, content_block: { type: "text", text: "" } });
      for (const piece of chunk(block.text, 12)) {
        events.push({ type: "content_block_delta", index, delta: { type: "text_delta", text: piece } });
      }
      for (const citation of block.citations ?? []) {
        events.push({ type: "content_block_delta", index, delta: { type: "citations_delta", citation } });
      }
    } else if (block.type === "tool_use") {
      events.push({
        type: "content_block_start",
        index,
        content_block: { type: "tool_use", id: block.id, name: block.name, input: {} },
      });
      for (const piece of chunk(JSON.stringify(block.input), 16)) {
        events.push({ type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: piece } });
      }
    } else if (block.type === "thinking") {
      events.push({ type: "content_block_start", index, content_block: { type: "thinking", thinking: "", signature: "" } });
      if (block.thinking) {
        events.push({ type: "content_block_delta", index, delta: { type: "thinking_delta", thinking: block.thinking } });
      }
      events.push({ type: "content_block_delta", index, delta: { type: "signature_delta", signature: block.signature } });
    } else {
      events.push({ type: "content_block_start", index, content_block: block });
    }
    events.push({ type: "content_block_stop", index });
  });
  events.push({
    type: "message_delta",
    delta: { stop_reason: message.stop_reason, stop_sequence: message.stop_sequence, stop_details: message.stop_details },
    usage: { output_tokens: message.usage.output_tokens },
  });
  events.push({ type: "message_stop" });
  return events;
}

function chunk(text: string, size: number): string[] {
  if (!text) return [""];
  const out: string[] = [];
  for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
  return out;
}
