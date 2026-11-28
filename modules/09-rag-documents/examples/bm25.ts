/**
 * Exemple 09 — BM25 à la main, sur quatre petits morceaux.
 * Affiche la rareté (idf) de chaque terme de la question, puis le score de chaque morceau :
 * on voit l'effet de la rareté, de la saturation et de la longueur. Aucun appel à l'API.
 * Lancer : pnpm example 09 bm25 [-- "ta question"]
 */

const K1 = 1.2; // saturation de la fréquence d'un terme
const B = 0.75; // poids de la normalisation par la longueur

const MORCEAUX = [
  "Frais kilométriques : la voiture personnelle est remboursée 0,42 € par kilomètre.",
  "Repas : un repas en déplacement est remboursé jusqu'à 20 €, sur justificatif.",
  "Télétravail : deux jours par semaine au maximum, indemnité de 2,50 € par jour.",
  "Véhicules de service : réserve la voiture partagée ou le fourgon dans l'agenda. " +
    "La voiture personnelle reste le dernier recours, la voiture partagée est prioritaire.",
];

const MOTS_VIDES = new Set("la le les de des du un une est par en au ou dans sur reste ma mon".split(" "));

/** Minuscules, sans accents, sans mots vides ; pluriel retiré et 6 premières lettres gardées. */
function tokeniser(texte: string): string[] {
  return texte
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((mot) => mot.length > 1 && !MOTS_VIDES.has(mot))
    .map((mot) => (mot.length > 3 && /[sx]$/.test(mot) ? mot.slice(0, -1) : mot).slice(0, 6));
}

// Indexation : on tokenise chaque morceau une fois, on compte les documents qui contiennent chaque terme.
const docs = MORCEAUX.map(tokeniser);
const N = docs.length;
const longueurMoyenne = docs.reduce((total, d) => total + d.length, 0) / N;
const df = new Map<string, number>();
for (const d of docs) for (const terme of new Set(d)) df.set(terme, (df.get(terme) ?? 0) + 1);

const idf = (terme: string) => Math.log(1 + (N - (df.get(terme) ?? 0) + 0.5) / ((df.get(terme) ?? 0) + 0.5));

// Recherche.
const question = process.argv.slice(2).join(" ").trim() || "Combien est remboursée la voiture personnelle ?";
const termes = [...new Set(tokeniser(question))];
console.log(`Question : ${question}`);
console.log(`Termes   : ${termes.join(", ")}   (N = ${N} morceaux, longueur moyenne = ${longueurMoyenne.toFixed(2)} termes)\n`);

for (const terme of termes) {
  console.log(`  idf(${terme}) = ${idf(terme).toFixed(3)}   (présent dans ${df.get(terme) ?? 0} morceau(x))`);
}
console.log();

docs.forEach((d, i) => {
  const normalisation = 1 - B + (B * d.length) / longueurMoyenne;
  let score = 0;
  const details: string[] = [];
  for (const terme of termes) {
    const tf = d.filter((t) => t === terme).length;
    if (tf === 0) continue;
    const contribution = (idf(terme) * tf * (K1 + 1)) / (tf + K1 * normalisation);
    details.push(`${terme} : tf=${tf} → ${contribution.toFixed(3)}`);
    score += contribution;
  }
  console.log(`D${i + 1}  score = ${score.toFixed(3)}   (${d.length} termes)   ${details.join(" ; ") || "aucun terme commun"}`);
  console.log(`    « ${MORCEAUX[i]} »`);
});
