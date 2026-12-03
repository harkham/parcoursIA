/** Contenu du parcours, lu directement depuis modules/ (rechargé à chaud par Vite). */

export interface ModuleMeta {
  id: string;
  kind: "module" | "projet";
  title: string;
  summary: string;
  duration: string;
  objectives: string[];
  exercise: { dir: string; title: string; pitch: string };
}

/** Une question du QCM de fin de cours (modules/NN-slug/qcm.json, validé par pnpm check:qcm). */
export interface QcmQuestion {
  question: string;
  choices: string[];
  /** Index de la bonne réponse dans `choices`. */
  answer: number;
  explanation: string;
  /** Titre exact de la section ## du cours à relire en cas d'erreur. */
  section: string;
}

export interface ModuleContent extends ModuleMeta {
  folder: string;
  cours: string;
  exercice: string;
  qcm: QcmQuestion[];
}

const metas = import.meta.glob<ModuleMeta>("../../../modules/*/module.json", { eager: true, import: "default" });
const qcms = import.meta.glob<{ questions: QcmQuestion[] }>("../../../modules/*/qcm.json", {
  eager: true,
  import: "default",
});
const cours = import.meta.glob<string>("../../../modules/*/cours.md", { eager: true, query: "?raw", import: "default" });
const exercices = import.meta.glob<string>("../../../modules/*/exercice.md", {
  eager: true,
  query: "?raw",
  import: "default",
});

const folderOf = (p: string) => p.split("/").slice(-2, -1)[0];

export const MODULES: ModuleContent[] = Object.entries(metas)
  .map(([p, meta]) => {
    const folder = folderOf(p);
    const base = `../../../modules/${folder}`;
    return {
      ...meta,
      folder,
      cours: cours[`${base}/cours.md`] ?? "",
      exercice: exercices[`${base}/exercice.md`] ?? "",
      qcm: qcms[`${base}/qcm.json`]?.questions ?? [],
    };
  })
  .sort((a, b) => a.id.localeCompare(b.id, "fr", { numeric: true }));

// ─── Progression (écrite par pnpm verify / pnpm review dans .progress/) ───

export type Lang = "ts" | "py";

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

export type Status = "todo" | "started" | "tested" | "validated";

export function statusOf(p: ModuleProgress | undefined): Status {
  if (!p) return "todo";
  if (p.review?.verdict === "valide") return "validated";
  const runs = Object.values(p.verify ?? {});
  if (runs.some((r) => r && r.total > 0 && r.passed === r.total)) return "tested";
  if (runs.length > 0 || p.review) return "started";
  return "todo";
}

export const STATUS_LABEL: Record<Status, string> = {
  todo: "À faire",
  started: "En cours",
  tested: "Tests réussis",
  validated: "Validé par le correcteur",
};
