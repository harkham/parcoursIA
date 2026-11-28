import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { SpecFailure, makeFileReaders, type DriveContext, type ProgramHandle, type Spec, type SpecTest } from "../kit.ts";
import { MockFailure, startMockServer, type RecordedRequest } from "./mock-server.ts";
import { entryFile, exerciseDir, solutionDir, type Lang, type ModuleMeta } from "./paths.ts";
import { freePort, sandboxEnv, startProgram } from "./process.ts";

export interface TestResult {
  name: string;
  ok: boolean;
  durationMs: number;
  message?: string;
  hint?: string;
  stderrTail?: string;
  stdoutTail?: string;
  requests: RecordedRequest[];
}

export interface SpecRun {
  module: string;
  lang: Lang;
  source: "exercise" | "solution";
  entry: string;
  results: TestResult[];
  passed: number;
  total: number;
}

export async function loadSpec(mod: ModuleMeta): Promise<Spec | null> {
  const file = path.join(mod.folder, "spec.ts");
  if (!fs.existsSync(file)) return null;
  const imported = await import(pathToFileURL(file).href);
  return imported.default as Spec;
}

export async function runSpec(
  mod: ModuleMeta,
  lang: Lang,
  opts: {
    source?: "exercise" | "solution";
    only?: string;
    /** Fichier à tester à la place du point d'entrée habituel (ex: une solution volontairement sabotée). */
    file?: string;
    onResult?: (r: TestResult) => void;
  } = {},
): Promise<SpecRun> {
  const source = opts.source ?? "exercise";
  const spec = await loadSpec(mod);
  if (!spec) throw new Error(`Le module ${mod.id} n'a pas de tests automatiques (pas de spec.ts).`);
  const entry = opts.file
    ? path.resolve(opts.file)
    : entryFile(source === "solution" ? solutionDir(mod) : exerciseDir(mod), lang);
  if (!fs.existsSync(entry)) throw new Error(`Fichier introuvable : ${path.relative(process.cwd(), entry)}`);

  const results: TestResult[] = [];
  for (const test of spec.tests) {
    if (opts.only && !test.name.toLowerCase().includes(opts.only.toLowerCase())) continue;
    const result = await runTest(mod, lang, entry, test);
    results.push(result);
    opts.onResult?.(result);
  }
  return {
    module: mod.id,
    lang,
    source,
    entry,
    results,
    passed: results.filter((r) => r.ok).length,
    total: results.length,
  };
}

async function runTest(mod: ModuleMeta, lang: Lang, entry: string, test: SpecTest): Promise<TestResult> {
  const started = Date.now();
  const mock = await startMockServer(test.mock);
  const workdir = fs.mkdtempSync(path.join(os.tmpdir(), `training-ia-${mod.id}-`));
  const dataDir = path.join(exerciseDir(mod), "data");
  if (fs.existsSync(dataDir)) fs.cpSync(dataDir, path.join(workdir, "data"), { recursive: true });
  for (const [rel, content] of Object.entries(test.files ?? {})) {
    fs.mkdirSync(path.dirname(path.join(workdir, rel)), { recursive: true });
    fs.writeFileSync(path.join(workdir, rel), content);
  }
  const readers = makeFileReaders(workdir);
  const env = sandboxEnv(mock.baseUrl, test.env);
  const timeoutMs = test.timeoutMs ?? 20_000;
  const programs: ProgramHandle[] = [];
  const launch = (o?: { args?: string[]; env?: Record<string, string> }) => {
    const handle = startProgram({ lang, entry, cwd: workdir, args: o?.args ?? test.args, env: o?.env }, env);
    programs.push(handle);
    return handle;
  };

  let failure: { message: string; hint?: string } | undefined;
  try {
    if (test.drive) {
      const ctx: DriveContext = {
        start: launch,
        requests: mock.requests,
        workdir,
        baseUrl: mock.baseUrl,
        ...readers,
        freePort,
        setMock: (s) => mock.setScript(s),
        inFlightMax: () => mock.inFlightMax,
      };
      await withTimeout(test.drive(ctx), timeoutMs);
    } else {
      const program = launch();
      if (test.stdin !== undefined) program.child.stdin?.write(test.stdin);
      program.endInput();
      const code = await withTimeout(program.exited, timeoutMs).catch((e) => {
        program.kill();
        throw e;
      });
      await test.check?.({
        stdout: program.stdout(),
        stderr: program.stderr(),
        exitCode: code,
        requests: mock.requests,
        workdir,
        ...readers,
      });
    }
  } catch (err) {
    failure =
      err instanceof SpecFailure || err instanceof MockFailure
        ? { message: err.message, hint: err.hint }
        : { message: err instanceof Error ? err.message : String(err) };
  } finally {
    programs.forEach((p) => p.kill());
    await Promise.all(programs.map((p) => p.exited));
    await mock.close();
  }

  // Une assertion échouée dans le faux serveur est presque toujours la cause racine : elle passe devant.
  if (mock.failures.length > 0) {
    failure = { message: mock.failures[0].message, hint: mock.failures[0].hint ?? failure?.hint };
  }
  const stderr = programs.map((p) => p.stderr()).join("\n");
  const stdout = programs.map((p) => p.stdout()).join("\n");
  // Le starter lève une erreur « TODO » : inutile d'afficher la stack trace complète à chaque test.
  const todo = !!failure && /(Error|NotImplementedError): TODO/.test(stderr);
  if (todo) {
    failure = { message: "Le programme s'arrête sur une erreur « TODO » : cette partie n'est pas encore écrite." };
  }
  fs.rmSync(workdir, { recursive: true, force: true });

  return {
    name: test.name,
    ok: !failure,
    durationMs: Date.now() - started,
    message: failure?.message,
    hint: failure?.hint,
    stderrTail: failure && !todo ? tail(stderr, 12) : undefined,
    stdoutTail: failure ? tail(stdout, 8) : undefined,
    requests: mock.requests,
  };
}

function tail(text: string, lines: number): string | undefined {
  const t = text.trim();
  if (!t) return undefined;
  return t.split("\n").slice(-lines).join("\n");
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Délai dépassé (${Math.round(ms / 1000)} s) : le programme ne s'est pas terminé à temps.`)),
      ms,
    );
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}
