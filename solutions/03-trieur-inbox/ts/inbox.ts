/**
 * Échafaudage de l'exercice 03 : lecture des mails, écriture du fichier de sortie et récapitulatif.
 * Tu n'as pas à modifier ce fichier : ton travail est dans main.ts.
 */
import fs from "node:fs";
import path from "node:path";

/** Les catégories de triage, dans l'ordre du récapitulatif. Source unique : le schéma les réutilise. */
export const CATEGORIES = [
  "commande",
  "retour",
  "reclamation",
  "question_produit",
  "partenariat",
  "spam",
  "autre",
] as const;
export type Categorie = (typeof CATEGORIES)[number];

export interface Mail {
  /** Nom du fichier, sans dossier (ex : "mail-2026-11-27-0712.eml"). */
  fichier: string;
  expediteur: string;
  objet: string;
  date: string;
  corps: string;
}

/** Une fiche de triage réussie : `fichier` est ajouté par le programme, le reste vient de Claude. */
export interface EntreeTriee {
  fichier: string;
  categorie: Categorie;
  urgence: number;
  langue: string;
  resume: string;
  actions: string[];
}

/** Un mail que le programme n'a pas pu trier : le lot continue, l'entrée le signale. */
export interface EntreeEnErreur {
  fichier: string;
  erreur: "refus" | "tronquee" | "invalide";
  /** Explication lisible par un humain (raison du refus, champ invalide…). */
  detail: string;
}

export type Entree = EntreeTriee | EntreeEnErreur;

/** Lit tous les fichiers .eml d'un dossier, triés par nom (ordre alphabétique). */
export function lireMails(dossier: string): Mail[] {
  return fs
    .readdirSync(dossier)
    .filter((f) => f.endsWith(".eml"))
    .sort()
    .map((fichier) => analyserMail(fichier, fs.readFileSync(path.join(dossier, fichier), "utf8")));
}

/** Découpe un .eml simple : en-têtes « Nom: valeur », une ligne vide, puis le corps. */
function analyserMail(fichier: string, brut: string): Mail {
  const texte = brut.replace(/\r\n/g, "\n");
  const separation = texte.indexOf("\n\n");
  const enTete = separation === -1 ? texte : texte.slice(0, separation);
  const corps = separation === -1 ? "" : texte.slice(separation + 2).trim();
  const champs: Record<string, string> = {};
  let dernier = "";
  for (const ligne of enTete.split("\n")) {
    if (/^\s/.test(ligne) && dernier) {
      champs[dernier] += " " + ligne.trim(); // en-tête replié sur plusieurs lignes
      continue;
    }
    const deuxPoints = ligne.indexOf(":");
    if (deuxPoints > 0) {
      dernier = ligne.slice(0, deuxPoints).trim().toLowerCase();
      champs[dernier] = ligne.slice(deuxPoints + 1).trim();
    }
  }
  return {
    fichier,
    expediteur: champs["from"] ?? "",
    objet: champs["subject"] ?? "",
    date: champs["date"] ?? "",
    corps,
  };
}

/** Le mail mis en forme pour le message user, entre balises : c'est une donnée à analyser, pas une consigne. */
export function formaterMail(mail: Mail): string {
  return `<mail>\nDe : ${mail.expediteur}\nDate : ${mail.date}\nObjet : ${mail.objet}\n\n${mail.corps}\n</mail>`;
}

export function ecrireJson(chemin: string, donnees: unknown) {
  fs.mkdirSync(path.dirname(chemin), { recursive: true });
  fs.writeFileSync(chemin, JSON.stringify(donnees, null, 2) + "\n");
}

/** Affiche le récapitulatif du lot sur stdout (format fixé par l'énoncé). */
export function afficherRecapitulatif(entrees: Entree[], chemin: string) {
  const triees = entrees.filter((e): e is EntreeTriee => !("erreur" in e));
  const enErreur = entrees.filter((e): e is EntreeEnErreur => "erreur" in e);

  console.log(`${entrees.length} mails traités : ${triees.length} triés, ${enErreur.length} en erreur → ${chemin}`);
  console.log("");
  console.log("Par catégorie :");
  for (const categorie of CATEGORIES) {
    console.log(`  ${categorie} : ${triees.filter((e) => e.categorie === categorie).length}`);
  }
  const urgents = triees.filter((e) => e.urgence === 3);
  console.log("");
  console.log(`Urgence 3 : ${urgents.length}`);
  for (const e of urgents) console.log(`  ! ${e.fichier} : ${e.resume}`);
  console.log("");
  console.log(`En erreur : ${enErreur.length}`);
  for (const e of enErreur) console.log(`  x ${e.fichier} : ${e.erreur} (${e.detail})`);
}
