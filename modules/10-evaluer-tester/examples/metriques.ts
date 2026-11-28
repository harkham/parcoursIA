/**
 * Exemple 10 — les métriques d'un classifieur, et la comparaison de deux modèles.
 * À partir des prédictions de deux modèles sur les mêmes 16 mails : exactitude, base « classe majoritaire »,
 * précision / rappel / F1 par catégorie, matrice de confusion, puis comparaison appariée et ordre de grandeur du bruit.
 * Aucun appel à l'API.
 * Lancer : pnpm example 10 metriques
 */

const CATEGORIES = ["commande", "retour", "reclamation", "spam"];

// Étiquettes attendues (vérité terrain) et prédictions de deux modèles, mail par mail.
const ATTENDUES = ["commande", "commande", "commande", "commande", "commande", "commande", "retour", "retour", "retour", "retour", "reclamation", "reclamation", "reclamation", "spam", "spam", "spam"];
const MODELE_A = ["commande", "commande", "commande", "commande", "commande", "retour", "retour", "retour", "commande", "retour", "reclamation", "retour", "reclamation", "spam", "spam", "commande"];
const MODELE_B = ["commande", "commande", "commande", "commande", "commande", "commande", "retour", "retour", "retour", "retour", "reclamation", "commande", "reclamation", "spam", "spam", "spam"];

const pct = (x: number | null) => (x === null ? "  –  " : `${(x * 100).toFixed(0).padStart(3)} %`);

function rapport(nom: string, predites: string[]) {
  const n = ATTENDUES.length;
  const matrice = Object.fromEntries(CATEGORIES.map((a) => [a, Object.fromEntries(CATEGORIES.map((p) => [p, 0]))]));
  ATTENDUES.forEach((a, i) => matrice[a][predites[i]]++);
  const exactitude = ATTENDUES.filter((a, i) => a === predites[i]).length / n;

  console.log(`\n=== ${nom} : exactitude ${pct(exactitude)}`);
  console.log("catégorie      précision  rappel     F1   support");
  for (const c of CATEGORIES) {
    const vp = matrice[c][c];
    const predits = CATEGORIES.reduce((s, a) => s + matrice[a][c], 0);
    const support = CATEGORIES.reduce((s, p) => s + matrice[c][p], 0);
    const precision = predits ? vp / predits : null;
    const rappel = support ? vp / support : null;
    const f1 = precision && rappel ? (2 * precision * rappel) / (precision + rappel) : null;
    console.log(`${c.padEnd(14)} ${pct(precision)}    ${pct(rappel)}  ${pct(f1)}  ${String(support).padStart(4)}`);
  }
  console.log(`matrice (lignes : attendue, colonnes : prédite) : ${CATEGORIES.join(" | ")}`);
  for (const a of CATEGORIES) console.log(`  ${a.padEnd(12)} ${CATEGORIES.map((p) => String(matrice[a][p]).padStart(3)).join(" ")}`);
  return exactitude;
}

// Un classifieur qui répond toujours la catégorie la plus fréquente : le score à battre.
const majoritaire = CATEGORIES.reduce((m, c) => (ATTENDUES.filter((a) => a === c).length > ATTENDUES.filter((a) => a === m).length ? c : m));
console.log(`Base « toujours ${majoritaire} » : exactitude ${pct(ATTENDUES.filter((a) => a === majoritaire).length / ATTENDUES.length)}`);

const exactitudeA = rapport("Modèle A", MODELE_A);
const exactitudeB = rapport("Modèle B", MODELE_B);

// Comparaison appariée : sur les MÊMES mails, qui a raison quand l'autre se trompe ?
let seulA = 0;
let seulB = 0;
ATTENDUES.forEach((a, i) => {
  if (MODELE_A[i] === a && MODELE_B[i] !== a) seulA++;
  if (MODELE_B[i] === a && MODELE_A[i] !== a) seulB++;
});
const bruit = 1 / Math.sqrt(ATTENDUES.length); // ordre de grandeur de l'incertitude sur une proportion
console.log(`\nComparaison appariée : B corrige ${seulB} erreur(s) de A, A corrige ${seulA} erreur(s) de B.`);
console.log(`Écart d'exactitude : ${((exactitudeB - exactitudeA) * 100).toFixed(1)} points ; bruit de l'ordre de ±${(bruit * 100).toFixed(0)} points avec ${ATTENDUES.length} mails.`);
console.log(Math.abs(exactitudeB - exactitudeA) < bruit ? "→ Écart sous le bruit : agrandis le jeu ou répète les passes avant de conclure." : "→ Écart au-dessus du bruit.");
