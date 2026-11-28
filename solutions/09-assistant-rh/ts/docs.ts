/**
 * Base documentaire RH de Cordée : chargement, découpage et tokenisation (fourni, rien à modifier).
 *
 * Les fichiers sont lus dans le dossier courant (data/docs/*.md, par ordre alphabétique) :
 * `pnpm ex 09` et les tests lancent le programme depuis le dossier de l'exercice.
 *
 * Format d'un document : une ligne « # Titre », puis des sections « ## Titre de section ».
 * Chaque section devient un morceau (chunk) : c'est l'unité que l'on indexe, que l'on retrouve
 * et que l'on envoie à Claude.
 */
import fs from "node:fs";
import path from "node:path";

export interface Morceau {
  /** Identifiant unique, ex : "notes-de-frais.md#2" (2e section du fichier). */
  id: string;
  fichier: string;
  /** Titre du document, ex : "Notes de frais et frais kilométriques". */
  document: string;
  /** Titre de la section, ex : "Frais kilométriques". */
  section: string;
  /** Titre à afficher et à envoyer à Claude : "Document › Section". */
  titre: string;
  /** Texte de la section, sans son titre. C'est lui qui part dans le bloc document. */
  texte: string;
  /** Termes indexés : titre du document + titre de section + texte, passés par tokeniser(). */
  tokens: string[];
}

export interface Resultat {
  morceau: Morceau;
  score: number;
}

/** Mots trop fréquents pour aider à la recherche (sans accents, comme après tokenisation). */
const MOTS_VIDES = new Set(
  (
    "a ai au aux avec ce ces cet cette comme dans de des du elle elles en est et etre il ils je la le les leur leurs " +
    "lui ma mais me mes moi mon ne nos notre nous on ou par pas plus pour qu que qui sa se ses si son sont sur ta te " +
    "tes toi ton tu un une vos votre vous combien comment quel quelle quels quelles quand quoi dois doit peut peux " +
    "puis faut ont as suis fait faire"
  ).split(" "),
);

/**
 * Découpe un texte en termes comparables :
 * minuscules, accents retirés, mots vides et lettres isolées écartés,
 * puis une racinisation grossière : on retire le pluriel (s, x final) et on garde les 6 premières lettres.
 * « kilomètres » et « kilométriques » deviennent tous les deux « kilome ».
 */
export function tokeniser(texte: string): string[] {
  const normalise = texte
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
  const termes: string[] = [];
  for (const mot of normalise.split(/[^a-z0-9]+/)) {
    if (mot.length < 2 || MOTS_VIDES.has(mot)) continue;
    const singulier = mot.length > 3 && /[sx]$/.test(mot) ? mot.slice(0, -1) : mot;
    termes.push(singulier.slice(0, 6));
  }
  return termes;
}

/** Lit tous les documents de data/docs (ordre alphabétique des fichiers) et les découpe par section. */
export function chargerMorceaux(dossier = "data/docs"): Morceau[] {
  const fichiers = fs
    .readdirSync(dossier)
    .filter((f) => f.endsWith(".md"))
    .sort();
  const morceaux: Morceau[] = [];
  for (const fichier of fichiers) {
    const contenu = fs.readFileSync(path.join(dossier, fichier), "utf8");
    const document = contenu.match(/^# (.+)$/m)?.[1].trim() ?? fichier;
    // Tout ce qui précède la première section (titre, ligne de version) n'est pas indexé.
    const sections = contenu.split(/^## /m).slice(1);
    sections.forEach((bloc, i) => {
      const [premiereLigne, ...reste] = bloc.split("\n");
      const section = premiereLigne.trim();
      const texte = reste.join("\n").trim();
      morceaux.push({
        id: `${fichier}#${i + 1}`,
        fichier,
        document,
        section,
        titre: `${document} › ${section}`,
        texte,
        tokens: tokeniser(`${document} ${section} ${texte}`),
      });
    });
  }
  return morceaux;
}

/** Affiche les 5 meilleurs résultats de la recherche sur la sortie d'erreur (stdout reste réservé à la réponse). */
export function afficherResultats(resultats: Resultat[]) {
  if (resultats.length === 0) {
    console.error("[recherche] aucun morceau ne contient les mots de la question");
    return;
  }
  for (const { morceau, score } of resultats.slice(0, 5)) {
    console.error(`[recherche] ${score.toFixed(2)}  ${morceau.titre}`);
  }
}
