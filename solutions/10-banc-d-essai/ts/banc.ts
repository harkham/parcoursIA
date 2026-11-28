/**
 * Outillage du banc d'essai (fourni, rien à modifier) : jeu de données, tarifs, arguments,
 * écriture des fichiers et rendu Markdown du rapport.
 *
 * Le jeu de données est lu dans le dossier courant (data/dataset.jsonl) : `pnpm ex 10`
 * et les tests lancent le programme depuis le dossier de l'exercice.
 */
import fs from "node:fs";
import path from "node:path";

export const CATEGORIES = ["commande", "retour", "reclamation", "question_produit", "partenariat", "spam", "autre"] as const;
export type Categorie = (typeof CATEGORIES)[number];

/** Une ligne de data/dataset.jsonl : un mail et sa catégorie attendue (étiquetée par le service client). */
export interface Mail {
  id: string;
  de: string;
  objet: string;
  corps: string;
  categorie: Categorie;
  difficulte: "facile" | "difficile";
}

/** Un mail évalué (le tri a abouti). */
export interface Exemple {
  id: string;
  attendue: Categorie;
  predite: Categorie;
  resume: string;
  /** Note du juge (1 à 5), ou null si le juge a échoué sur ce mail. */
  score_resume: number | null;
  justification: string | null;
}

/** Un appel qui n'a pas produit de résultat exploitable : compté à part, jamais comme une mauvaise réponse. */
export interface ErreurEval {
  id: string;
  etape: "tri" | "juge";
  raison: string;
}

export interface MetriquesCategorie {
  /** Parmi les mails prédits dans cette catégorie, part de bien classés (null si jamais prédite). */
  precision: number | null;
  /** Parmi les mails attendus dans cette catégorie, part retrouvée (null si aucun mail attendu). */
  rappel: number | null;
  /** Nombre de mails évalués attendus dans cette catégorie. */
  support: number;
}

export interface Metriques {
  exactitude: number;
  par_categorie: Record<Categorie, MetriquesCategorie>;
  /** matrice_confusion[attendue][predite] = nombre de mails. */
  matrice_confusion: Record<Categorie, Record<Categorie, number>>;
}

/** Le contenu de out/eval.json. */
export interface ResultatEval extends Metriques {
  modele: string;
  juge: string;
  n_exemples: number;
  n_evalues: number;
  resumes: { score_moyen: number | null; distribution: Record<"1" | "2" | "3" | "4" | "5", number> };
  cout: { classifieur: number; juge: number; total: number };
  seuil: number | null;
  reussi: boolean | null;
  erreurs: ErreurEval[];
  exemples: Exemple[];
}

/** Prix en dollars par million de tokens : [entrée, sortie]. */
export const TARIFS: Record<string, [number, number]> = {
  "claude-opus-5-5": [4, 20],
  "claude-sonnet-5-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
};

/** Coût d'un appel en dollars, d'après le modèle et le champ usage de la réponse. */
export function coutAppel(modele: string, usage: { input_tokens: number; output_tokens: number }): number {
  const [entree, sortie] = TARIFS[modele];
  return (usage.input_tokens * entree + usage.output_tokens * sortie) / 1_000_000;
}

/** Lit data/dataset.jsonl : un objet JSON par ligne, dans l'ordre du fichier. */
export function chargerDataset(chemin = "data/dataset.jsonl"): Mail[] {
  return fs
    .readFileSync(chemin, "utf8")
    .split("\n")
    .filter((ligne) => ligne.trim())
    .map((ligne) => JSON.parse(ligne) as Mail);
}

/** Le mail mis en forme pour un message user, entre balises : c'est une donnée, pas une consigne. */
export function formaterMail(mail: Mail): string {
  return `<mail id="${mail.id}">\nDe : ${mail.de}\nObjet : ${mail.objet}\n\n${mail.corps}\n</mail>`;
}

/** Arguments : [--seuil 0.8] [--modele claude-haiku-5-5]. Quitte avec le code 1 si l'usage est incorrect. */
export function lireArguments(argv: string[]): { seuil: number | null; modele: string } {
  const usage = `Usage : pnpm ex 10 [-- --seuil 0.8] [--modele ${Object.keys(TARIFS).join("|")}]`;
  let seuil: number | null = null;
  let modele = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5";
  for (let i = 0; i < argv.length; i++) {
    const valeur = argv[i + 1];
    if (argv[i] === "--seuil" && valeur !== undefined && /^\d+(\.\d+)?$/.test(valeur) && Number(valeur) <= 1) {
      seuil = Number(valeur);
      i++;
    } else if (argv[i] === "--modele" && valeur !== undefined && valeur in TARIFS) {
      modele = valeur;
      i++;
    } else {
      console.error(`Argument invalide : ${argv[i]} ${valeur ?? ""}\n${usage}`);
      process.exit(1);
    }
  }
  return { seuil, modele };
}

export function ecrireFichier(chemin: string, contenu: string) {
  fs.mkdirSync(path.dirname(chemin), { recursive: true });
  fs.writeFileSync(chemin, contenu);
}

const pct = (x: number | null) => (x === null ? "–" : `${(x * 100).toFixed(1).replace(".", ",")} %`);
const dollars = (x: number) => `${x.toFixed(4).replace(".", ",")} $`;

/** Le rapport lisible (out/eval.md), construit à partir du contenu de out/eval.json. */
export function rapportMarkdown(r: ResultatEval): string {
  const lignes: string[] = ["# Banc d'essai du trieur", ""];
  const verdict = r.seuil === null ? "pas de seuil" : `seuil : ${pct(r.seuil)} → ${r.reussi ? "réussi" : "ÉCHEC"}`;
  lignes.push(
    `- Modèle évalué : ${r.modele} (juge : ${r.juge})`,
    `- Exemples : ${r.n_exemples} (évalués : ${r.n_evalues}, erreurs : ${r.erreurs.length})`,
    `- **Exactitude : ${pct(r.exactitude)}** (${verdict})`,
    `- Résumés : ${r.resumes.score_moyen === null ? "–" : r.resumes.score_moyen.toFixed(2).replace(".", ",")} / 5 en moyenne`,
    `- Coût de l'évaluation : ${dollars(r.cout.total)} (classifieur ${dollars(r.cout.classifieur)}, juge ${dollars(r.cout.juge)})`,
    "",
    "## Par catégorie",
    "",
    "| Catégorie | Précision | Rappel | Support |",
    "|---|---|---|---|",
  );
  for (const c of CATEGORIES) {
    const m = r.par_categorie[c];
    lignes.push(`| ${c} | ${pct(m.precision)} | ${pct(m.rappel)} | ${m.support} |`);
  }
  lignes.push("", "## Matrice de confusion (lignes : attendue, colonnes : prédite)", "");
  lignes.push(`| attendue \\ prédite | ${CATEGORIES.join(" | ")} |`, `|---|${CATEGORIES.map(() => "---").join("|")}|`);
  for (const a of CATEGORIES) {
    lignes.push(`| ${a} | ${CATEGORIES.map((p) => r.matrice_confusion[a][p]).join(" | ")} |`);
  }
  const malClasses = r.exemples.filter((e) => e.attendue !== e.predite);
  lignes.push("", `## Erreurs de classement (${malClasses.length})`, "");
  for (const e of malClasses) lignes.push(`- ${e.id} : attendue ${e.attendue}, prédite ${e.predite}`);
  const faibles = r.exemples.filter((e) => e.score_resume !== null && e.score_resume <= 2);
  lignes.push("", `## Résumés notés 2 ou moins (${faibles.length})`, "");
  for (const e of faibles) lignes.push(`- ${e.id} (${e.score_resume}/5) : ${e.justification}`);
  if (r.erreurs.length > 0) {
    lignes.push("", `## Erreurs d'exécution (${r.erreurs.length})`, "");
    for (const e of r.erreurs) lignes.push(`- ${e.id} (${e.etape}) : ${e.raison}`);
  }
  return lignes.join("\n") + "\n";
}
