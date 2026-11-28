/**
 * Simulateur de production (fourni) : rejoue un scénario de logs dans logs/, en accéléré.
 *
 * Depuis exercises/P2-vigie/ :
 *   ../../node_modules/.bin/tsx data/simulateur.ts                       # nuit complète, ×120 (≈ 5 min)
 *   ../../node_modules/.bin/tsx data/simulateur.ts --debut 22:50 --fin 23:50 --vitesse 60
 *   ../../node_modules/.bin/tsx data/simulateur.ts --instantane          # tout d'un coup (tests, évaluation)
 *
 * Options :
 *   --scenario <fichier>  défaut data/scenario/nuit-black-friday.tsv
 *   --sortie <dossier>    défaut logs (vidé au démarrage, sauf avec --conserver)
 *   --vitesse <facteur>   défaut 120 : une heure de logs en 30 secondes
 *   --debut HH:MM         ignore ce qui précède (heure des logs)
 *   --fin HH:MM           s'arrête à cette heure (exclue)
 *   --instantane          écrit tout sans attendre
 *   --conserver           ne vide pas le dossier de sortie (pour enchaîner deux rejeux)
 *
 * Format du scénario : une ligne par événement, trois colonnes séparées par une tabulation :
 * horodatage ISO, fichier cible, ligne de log. « ROTATION » à la place du fichier signifie :
 * renommer le fichier (3e colonne) en <fichier>.1 et repartir d'un fichier vide, comme logrotate.
 *
 * Le simulateur se termine seul à la fin du scénario (code 0), ou sur Ctrl+C (code 130).
 * Même comportement et mêmes fichiers produits que data/simulateur.py.
 */
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

interface Evenement {
  t: number; // millisecondes depuis l'époque
  fichier: string;
  ligne: string | null; // null = rotation
}

const { values: opts } = parseArgs({
  options: {
    scenario: { type: "string", default: "data/scenario/nuit-black-friday.tsv" },
    sortie: { type: "string", default: "logs" },
    vitesse: { type: "string", default: "120" },
    debut: { type: "string" },
    fin: { type: "string" },
    instantane: { type: "boolean", default: false },
    conserver: { type: "boolean", default: false },
  },
});

function erreur(message: string): never {
  console.error(`[simulateur] ${message}`);
  process.exit(1);
}

const vitesse = Number(opts.vitesse);
if (!Number.isFinite(vitesse) || vitesse <= 0) erreur(`--vitesse invalide : « ${opts.vitesse} » (nombre > 0 attendu)`);
if (!fs.existsSync(opts.scenario)) erreur(`scénario introuvable : ${opts.scenario} (lance le simulateur depuis exercises/P2-vigie/)`);

// --- Lecture du scénario ---
const tous: Evenement[] = [];
let premierIso = "";
for (const brut of fs.readFileSync(opts.scenario, "utf8").split("\n")) {
  if (!brut) continue;
  const [iso, fichier, ...reste] = brut.split("\t");
  const contenu = reste.join("\t");
  if (!premierIso) premierIso = iso;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) erreur(`horodatage illisible : « ${iso} »`);
  tous.push(fichier === "ROTATION" ? { t, fichier: contenu, ligne: null } : { t, fichier, ligne: contenu });
}
if (tous.length === 0) erreur("scénario vide");

/** « 22:50 » → instant absolu : première occurrence de cette heure à partir du début du scénario. */
function heureVersInstant(hhmm: string): number {
  if (!/^\d{2}:\d{2}$/.test(hhmm)) erreur(`heure invalide : « ${hhmm} » (format HH:MM attendu)`);
  const date = premierIso.slice(0, 10);
  const decalage = premierIso.slice(-6); // ex : +01:00
  let t = Date.parse(`${date}T${hhmm}:00${decalage}`);
  if (t < tous[0].t) t += 24 * 3600 * 1000;
  return t;
}

const debut = opts.debut ? heureVersInstant(opts.debut) : -Infinity;
const fin = opts.fin ? heureVersInstant(opts.fin) : Infinity;
const evenements = tous.filter((e) => e.t >= debut && e.t < fin);
if (evenements.length === 0) erreur("aucun événement dans la fenêtre demandée");

/** Heure locale du scénario (HH:MM:SS), dans le décalage du scénario. */
function heureLog(t: number): string {
  const decalage = premierIso.slice(-6);
  const signe = decalage.startsWith("-") ? -1 : 1;
  const minutes = signe * (Number(decalage.slice(1, 3)) * 60 + Number(decalage.slice(4, 6)));
  return new Date(t + minutes * 60_000).toISOString().slice(11, 19);
}

function duree(secondes: number): string {
  const s = Math.round(secondes);
  return s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`;
}

// --- Préparation du dossier de sortie ---
fs.mkdirSync(opts.sortie, { recursive: true });
if (!opts.conserver) {
  const noms = new Set(tous.map((e) => e.fichier));
  for (const nom of noms) {
    for (const candidat of [nom, `${nom}.1`]) fs.rmSync(path.join(opts.sortie, candidat), { force: true });
  }
}

const t0 = evenements[0].t;
const tDernier = evenements[evenements.length - 1].t;
const nbLignes = evenements.filter((e) => e.ligne !== null).length;
console.error(
  `[simulateur] ${path.basename(opts.scenario)} : ${nbLignes} lignes de ${heureLog(t0)} à ${heureLog(tDernier)} (heure des logs)` +
    (opts.instantane ? ", mode instantané" : `, vitesse ×${vitesse} → durée réelle ≈ ${duree((tDernier - t0) / 1000 / vitesse)}`) +
    ` ; sortie : ${opts.sortie}/`,
);

// --- Rejeu ---
let index = 0;
let lignesEcrites = 0;
let rotations = 0;
const departReel = performance.now();

function ecrireJusqua(limite: number): void {
  const parFichier = new Map<string, string[]>();
  const vider = () => {
    for (const [nom, lignes] of parFichier) fs.appendFileSync(path.join(opts.sortie, nom), lignes.join(""));
    parFichier.clear();
  };
  while (index < evenements.length && evenements[index].t <= limite) {
    const e = evenements[index++];
    if (e.ligne === null) {
      vider(); // tout ce qui précède la rotation va dans l'ancien fichier
      const courant = path.join(opts.sortie, e.fichier);
      if (fs.existsSync(courant)) fs.renameSync(courant, `${courant}.1`);
      fs.writeFileSync(courant, "");
      rotations++;
      continue;
    }
    const lot = parFichier.get(e.fichier) ?? [];
    lot.push(`${e.ligne}\n`);
    parFichier.set(e.fichier, lot);
    lignesEcrites++;
  }
  vider();
}

function bilan(prefixe: string): string {
  return `[simulateur] ${prefixe} · ${lignesEcrites} lignes écrites · ${rotations} rotation(s)`;
}

process.on("SIGINT", () => {
  console.error(bilan("interrompu"));
  process.exit(130);
});

if (opts.instantane) {
  ecrireJusqua(Infinity);
  console.error(bilan("fin du scénario"));
} else {
  let dernierePosition = 0;
  await new Promise<void>((resolve) => {
    const minuterie = setInterval(() => {
      const ecoule = performance.now() - departReel;
      ecrireJusqua(t0 + ecoule * vitesse);
      if (ecoule - dernierePosition >= 5000) {
        dernierePosition = ecoule;
        console.error(bilan(`${heureLog(t0 + ecoule * vitesse)} (heure des logs)`));
      }
      if (index >= evenements.length) {
        clearInterval(minuterie);
        resolve();
      }
    }, 100);
  });
  console.error(bilan("fin du scénario"));
}
