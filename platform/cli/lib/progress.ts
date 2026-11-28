import fs from "node:fs";
import path from "node:path";
import type { SpecRun } from "./engine.ts";
import { PROGRESS_DIR, type Lang } from "./paths.ts";

export interface VerifyRecord {
  passed: number;
  total: number;
  at: string;
  tests: Array<{ name: string; ok: boolean; message?: string; hint?: string }>;
}

export interface ReviewRecord {
  at: string;
  lang: Lang;
  model: string;
  verdict: "valide" | "a_retravailler";
  note: number;
  resume: string;
  points_forts: string[];
  ameliorations: Array<{ titre: string; gravite: string; explication: string; piste: string }>;
  concepts_a_revoir: string[];
  defi_bonus: string;
  cout_usd: number;
}

export interface ModuleProgress {
  module: string;
  verify?: Partial<Record<Lang, VerifyRecord>>;
  review?: ReviewRecord;
}

function file(id: string) {
  return path.join(PROGRESS_DIR, `${id}.json`);
}

export function readProgress(id: string): ModuleProgress {
  try {
    return JSON.parse(fs.readFileSync(file(id), "utf8"));
  } catch {
    return { module: id };
  }
}

function write(p: ModuleProgress) {
  fs.mkdirSync(PROGRESS_DIR, { recursive: true });
  fs.writeFileSync(file(p.module), JSON.stringify(p, null, 2));
}

export function saveVerify(run: SpecRun) {
  const p = readProgress(run.module);
  p.verify = {
    ...(p.verify ?? {}),
    [run.lang]: {
      passed: run.passed,
      total: run.total,
      at: new Date().toISOString(),
      tests: run.results.map((r) => ({ name: r.name, ok: r.ok, message: r.message, hint: r.hint })),
    },
  };
  write(p);
}

export function saveReview(id: string, review: ReviewRecord) {
  const p = readProgress(id);
  p.review = review;
  write(p);
}
