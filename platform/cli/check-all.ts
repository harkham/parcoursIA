/**
 * pnpm check:all [module...]  — contrôle qualité de la plateforme (pour les mainteneurs).
 *
 * Pour chaque module ayant un spec.ts, dans les deux langages :
 *   - la solution de référence doit passer TOUS les tests ;
 *   - le point de départ de l'exercice doit en échouer AU MOINS UN (sinon les tests ne discriminent rien).
 */
import fs from "node:fs";
import { loadSpec, runSpec } from "./lib/engine.ts";
import { entryFile, exerciseDir, listModules, solutionDir, type Lang } from "./lib/paths.ts";

async function main() {
  const filter = process.argv.slice(2);
  const modules = listModules().filter((m) => filter.length === 0 || filter.includes(m.id));
  let problems = 0;
  const notes: string[] = [];
  for (const mod of modules) {
    if (!(await loadSpec(mod))) {
      console.log(`– ${mod.id} : pas de spec (projet ou module sans tests)`);
      continue;
    }
    for (const lang of ["ts", "py"] as Lang[]) {
      const lines: string[] = [];
      if (!fs.existsSync(entryFile(solutionDir(mod), lang))) {
        lines.push(`solution ${lang} manquante`);
      } else {
        const sol = await runSpec(mod, lang, { source: "solution" });
        if (sol.passed !== sol.total) {
          lines.push(`solution ${lang} : ${sol.passed}/${sol.total}`);
          sol.results.filter((r) => !r.ok).forEach((r) => lines.push(`   ✘ ${r.name} → ${r.message?.split("\n")[0]}`));
        }
      }
      if (!fs.existsSync(entryFile(exerciseDir(mod), lang))) {
        lines.push(`starter ${lang} manquant`);
      } else {
        const ex = await runSpec(mod, lang, { source: "exercise" });
        if (ex.passed === ex.total) {
          // Un starter sans « TODO » qui passe tout, c'est l'apprenant qui a fini l'exercice, pas un défaut des tests.
          const completed = !fs.readFileSync(entryFile(exerciseDir(mod), lang), "utf8").includes("TODO");
          if (completed) notes.push(`${mod.id} [${lang}] : exercice déjà complété par l'apprenant (non vérifiable comme starter)`);
          else lines.push(`starter ${lang} passe tous les tests (${ex.total}) : tests non discriminants`);
        }
      }
      if (lines.length) {
        problems++;
        console.log(`✘ ${mod.id} [${lang}]\n  ${lines.join("\n  ")}`);
      } else {
        console.log(`✔ ${mod.id} [${lang}]`);
      }
    }
  }
  notes.forEach((n) => console.log(`ℹ ${n}`));
  console.log(problems ? `\n${problems} problème(s)` : "\nTout est cohérent ✅");
  process.exit(problems ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(2);
});
