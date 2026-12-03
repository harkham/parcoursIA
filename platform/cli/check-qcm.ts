/**
 * pnpm check:qcm [module...] — valide les QCM de fin de cours (modules/NN-slug/qcm.json).
 *
 * Format d'un qcm.json :
 *   {
 *     "questions": [
 *       {
 *         "question": "Texte (les `backticks` s'affichent en code)",
 *         "choices": ["A", "B", "C", "D"],
 *         "answer": 2,                       // index (à partir de 0) de la seule bonne réponse
 *         "explanation": "Pourquoi c'est la bonne réponse, et pourquoi les autres pièges sont faux.",
 *         "section": "Titre exact d'une section ## du cours, à relire en cas d'erreur"
 *       }
 *     ]
 *   }
 *
 * Contrôles : chaque module (pas les projets) a un QCM de 6 à 10 questions, 3 à 5 choix distincts,
 * une seule bonne réponse, une explication, une section qui existe dans cours.md, et pas de biais
 * qui donnerait la réponse sans avoir lu le cours (bonne réponse toujours au même rang, ou presque
 * toujours la plus longue).
 */
import fs from "node:fs";
import path from "node:path";
import { ROOT, listModules } from "./lib/paths.ts";

export interface QcmQuestion {
  question: string;
  choices: string[];
  answer: number;
  explanation: string;
  section: string;
}

const filter = process.argv.slice(2);
let errors = 0;
let totalQuestions = 0;
let modulesChecked = 0;

const fail = (file: string, msg: string) => {
  errors++;
  console.log(`✘ ${file} — ${msg}`);
};

for (const mod of listModules().filter((m) => filter.length === 0 || filter.includes(m.id))) {
  const file = path.join(mod.folder, "qcm.json");
  const rel = path.relative(ROOT, file);
  if (!fs.existsSync(file)) {
    if (mod.kind === "module") fail(rel, "QCM manquant (obligatoire pour un module)");
    continue;
  }
  modulesChecked++;
  let data: { questions?: QcmQuestion[] };
  try {
    data = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    fail(rel, `JSON invalide : ${String(e)}`);
    continue;
  }
  const questions = data.questions;
  if (!Array.isArray(questions)) {
    fail(rel, "la clé « questions » doit être un tableau");
    continue;
  }
  if (questions.length < 6 || questions.length > 10) fail(rel, `${questions.length} questions (attendu : 6 à 10)`);

  const cours = fs.readFileSync(path.join(mod.folder, "cours.md"), "utf8");
  const sections = new Set([...cours.matchAll(/^## (.+)$/gm)].map((m) => m[1].trim()));

  const rangs = new Map<number, number>();
  let plusLongue = 0;
  questions.forEach((q, i) => {
    const where = `question ${i + 1}`;
    if (typeof q.question !== "string" || q.question.trim().length < 10) fail(rel, `${where} : énoncé manquant ou trop court`);
    if (!Array.isArray(q.choices) || q.choices.length < 3 || q.choices.length > 5) {
      fail(rel, `${where} : 3 à 5 choix attendus`);
      return;
    }
    if (q.choices.some((c) => typeof c !== "string" || !c.trim())) fail(rel, `${where} : choix vide`);
    if (new Set(q.choices.map((c) => c.trim().toLowerCase())).size !== q.choices.length) fail(rel, `${where} : choix en double`);
    if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.choices.length) {
      fail(rel, `${where} : « answer » doit être l'index d'un choix (0 à ${q.choices.length - 1})`);
      return;
    }
    if (typeof q.explanation !== "string" || q.explanation.trim().length < 20) fail(rel, `${where} : explication manquante ou trop courte`);
    if (typeof q.section !== "string" || !sections.has(q.section.trim())) {
      fail(rel, `${where} : section « ${q.section} » absente du cours (titres ## disponibles : ${[...sections].join(" | ")})`);
    }
    rangs.set(q.answer, (rangs.get(q.answer) ?? 0) + 1);
    const longueurs = q.choices.map((c) => c.length);
    const max = Math.max(...longueurs);
    if (longueurs[q.answer] === max && longueurs.filter((l) => l === max).length === 1) plusLongue++;
  });

  totalQuestions += questions.length;
  const maxRang = Math.max(0, ...rangs.values());
  if (questions.length >= 6 && maxRang > questions.length / 2) {
    fail(rel, `la bonne réponse est au même rang dans ${maxRang} questions sur ${questions.length} : varie sa position`);
  }
  if (questions.length >= 6 && plusLongue > questions.length / 2) {
    fail(rel, `la bonne réponse est la plus longue dans ${plusLongue} questions sur ${questions.length} : équilibre la longueur des choix`);
  }
}

console.log(
  errors
    ? `\n${errors} problème(s) dans les QCM`
    : `✔ ${modulesChecked} QCM valides, ${totalQuestions} questions au total`,
);
process.exit(errors ? 1 : 0);
