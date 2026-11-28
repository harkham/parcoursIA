/**
 * pnpm check:mermaid [module...] — valide la syntaxe de tous les schémas Mermaid des cours et énoncés.
 *
 * Un schéma invalide s'affiche en texte brut dans la plateforme : ce contrôle l'attrape avant.
 * Mermaid tourne ici sans navigateur : on neutralise DOMPurify (inutile pour un simple parse).
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, listModules } from "./lib/paths.ts";

const require = createRequire(path.join(ROOT, "node_modules", "mermaid", "package.json"));
const mermaidEntry = path.join(path.dirname(require.resolve("mermaid/package.json")), "dist", "mermaid.core.mjs");
const purifyEsm = path.join(path.dirname(createRequire(mermaidEntry).resolve("dompurify")), "purify.es.mjs");

const purify: any = (await import(pathToFileURL(purifyEsm).href)).default;
purify.addHook = () => {};
purify.removeHook = () => {};
purify.removeHooks = () => {};
purify.sanitize = (s: string) => s;
const { default: mermaid } = await import(pathToFileURL(mermaidEntry).href);
mermaid.initialize({ startOnLoad: false });

const filter = process.argv.slice(2);
let errors = 0;
let total = 0;
for (const mod of listModules().filter((m) => filter.length === 0 || filter.includes(m.id))) {
  for (const name of ["cours.md", "exercice.md"]) {
    const file = path.join(mod.folder, name);
    if (!fs.existsSync(file)) continue;
    const charts = [...fs.readFileSync(file, "utf8").matchAll(/```mermaid\n([\s\S]*?)```/g)].map((m) => m[1]);
    for (const [i, chart] of charts.entries()) {
      total++;
      try {
        await mermaid.parse(chart);
      } catch (e) {
        errors++;
        console.log(`✘ ${path.relative(ROOT, file)} — schéma ${i + 1}\n   ${String(e).split("\n").slice(0, 4).join("\n   ")}`);
      }
    }
  }
}
// Contrôle négatif : prouve que le validateur rejette bien une syntaxe cassée.
const broken = await mermaid.parse("flowchart TD\n A[ok] --> B{cassé").then(
  () => true,
  () => false,
);
if (broken) {
  console.log("✘ Le validateur accepte une syntaxe cassée : contrôle non fiable.");
  process.exit(2);
}
console.log(errors ? `\n${errors} schéma(s) invalide(s) sur ${total}` : `✔ ${total} schéma(s) Mermaid valides`);
process.exit(errors ? 1 : 0);
