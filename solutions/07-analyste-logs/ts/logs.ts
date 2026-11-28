/**
 * Accès aux journaux de data/logs (fourni, rien à modifier).
 *
 * Ces fonctions lisent les fichiers qu'on leur donne, SANS contrôle : elles attendent des chemins
 * absolus déjà validés. C'est à ton harness de vérifier qu'un chemin demandé par le modèle reste
 * dans RACINE (le bac à sable) AVANT de les appeler.
 *
 * Elles lèvent une erreur au message exploitable par le modèle (fichier introuvable, motif vide…).
 */
import fs from "node:fs";
import path from "node:path";

/** Dossier des journaux, en chemin absolu (liens symboliques résolus). */
export const RACINE = fs.existsSync("data/logs") ? fs.realpathSync("data/logs") : path.resolve("data/logs");
export const LIMITE_PAR_DEFAUT = 100; // lignes renvoyées par read_file sans `limit`
export const LIMITE_MAX = 200; // plafond de `limit`
export const MAX_CORRESPONDANCES = 50; // lignes renvoyées par search au maximum

/** Lignes d'un fichier (sans la ligne vide qui suit le dernier saut de ligne). */
function lignesDe(chemin: string): string[] {
  if (!fs.existsSync(chemin) || !fs.statSync(chemin).isFile()) {
    throw new Error(`Fichier introuvable : ${path.basename(chemin)}. Appelle list_files pour voir les journaux disponibles.`);
  }
  const lignes = fs.readFileSync(chemin, "utf8").split("\n");
  if (lignes.at(-1) === "") lignes.pop();
  return lignes;
}

/** Chemins absolus des fichiers de RACINE, triés par nom. */
export function fichiersLogs(): string[] {
  return fs
    .readdirSync(RACINE, { withFileTypes: true })
    .filter((entree) => entree.isFile())
    .map((entree) => path.join(RACINE, entree.name))
    .sort();
}

/** Liste des journaux : nom, nombre de lignes, taille. */
export function listerLogs(): string {
  const lignes = fichiersLogs().map((chemin) => {
    const ko = (fs.statSync(chemin).size / 1024).toFixed(1).replace(".", ",");
    return `${path.basename(chemin)} : ${lignesDe(chemin).length} lignes, ${ko} Ko`;
  });
  return lignes.length ? lignes.join("\n") : "Aucun journal dans data/logs.";
}

/** Lignes `offset` à `offset + limit - 1` d'un journal, numérotées (la première ligne porte le numéro 1). */
export function lireExtrait(chemin: string, offset = 1, limit = LIMITE_PAR_DEFAUT): string {
  const lignes = lignesDe(chemin);
  const nom = path.basename(chemin);
  const debut = Math.max(1, Math.floor(offset));
  const nombre = Math.min(Math.max(1, Math.floor(limit)), LIMITE_MAX);
  if (debut > lignes.length) return `${nom} ne compte que ${lignes.length} lignes : rien à partir de la ligne ${debut}.`;
  const fin = Math.min(lignes.length, debut + nombre - 1);
  const corps = lignes.slice(debut - 1, fin).map((ligne, i) => `${debut + i}: ${ligne}`);
  const suite = fin < lignes.length ? [`[… ${lignes.length - fin} lignes après celle-ci : rappelle read_file avec offset=${fin + 1}]`] : [];
  return [`${nom}, lignes ${debut} à ${fin} sur ${lignes.length}`, ...corps, ...suite].join("\n");
}

/** Lignes qui contiennent `motif` (texte littéral, insensible à la casse), au format fichier:ligne: texte. */
export function chercher(motif: string, chemins: string[]): string {
  const aiguille = motif.toLowerCase();
  if (!aiguille.trim()) throw new Error("Le motif de recherche est vide : donne un mot ou une expression à chercher.");
  const trouvees: string[] = [];
  for (const chemin of chemins) {
    lignesDe(chemin).forEach((ligne, i) => {
      if (ligne.toLowerCase().includes(aiguille)) trouvees.push(`${path.basename(chemin)}:${i + 1}: ${ligne}`);
    });
  }
  const noms = chemins.map((chemin) => path.basename(chemin)).join(", ");
  if (trouvees.length === 0) return `Aucune correspondance pour « ${motif} » dans ${noms}.`;
  const affichees = trouvees.slice(0, MAX_CORRESPONDANCES);
  const reste = trouvees.length - affichees.length;
  const suite = reste > 0 ? [`[… ${reste} autres correspondances non affichées : précise le motif ou cherche dans un seul fichier]`] : [];
  return [`${trouvees.length} correspondance(s) pour « ${motif} » :`, ...affichees, ...suite].join("\n");
}
