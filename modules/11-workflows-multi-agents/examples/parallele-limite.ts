/**
 * Exemple 11 — parallélisation bornée : résumer huit avis clients, trois à la fois au plus.
 * Un petit sémaphore (limiteur) borne le nombre d'appels en cours ; Promise.allSettled isole les échecs :
 * un avis qui échoue n'empêche pas les autres d'aboutir. Le programme affiche la concurrence observée,
 * la durée totale et le coût, pour comparer avec un traitement séquentiel (LIMITE = 1).
 * Lancer : pnpm example 11 parallele-limite
 */
import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic(); // le SDK rejoue déjà les 429 et 5xx (2 fois, avec attente)
const LIMITE = 3;

const AVIS = [
  "Corde 9,8 mm achetée pour la falaise : souple, se love bien, gaine encore nickel après 20 sorties. Un peu lourde.",
  "Chaussons trop petits, j'ai dû les renvoyer. Échange rapide, rien à redire au service.",
  "Tente Refuge 3 places : montée en dix minutes, mais la condensation est terrible au petit matin.",
  "Frontale très puissante, l'autonomie annoncée est largement surestimée par temps froid.",
  "Baudrier confortable même pendant les longues séances de travail en moulinette. Je recommande.",
  "Livraison en 48 h, colis bien protégé. La doudoune taille grand, prenez une taille en dessous.",
  "Bâtons télescopiques : le système de serrage a lâché à la deuxième rando. Décevant pour le prix.",
  "Sac 40 L parfait pour le GR, dos ventilé appréciable en été. Les poches latérales sont trop petites.",
];

/** Sémaphore minimal : au plus `max` tâches en cours ; les autres attendent leur tour dans l'ordre d'arrivée. */
function limiteur(max: number) {
  let actifs = 0;
  const enAttente: Array<() => void> = [];
  return async function limiter<T>(tache: () => Promise<T>): Promise<T> {
    if (actifs < max) actifs++;
    else await new Promise<void>((reveil) => enAttente.push(reveil)); // la place nous sera transmise
    try {
      return await tache();
    } finally {
      const suivant = enAttente.shift();
      if (suivant) suivant(); // on transmet notre place : actifs ne bouge pas
      else actifs--;
    }
  };
}

const limiter = limiteur(LIMITE);
let enCours = 0;
let maxObserve = 0;
let tokensEntree = 0;
let tokensSortie = 0;

async function resumer(avis: string): Promise<string> {
  enCours++;
  maxObserve = Math.max(maxObserve, enCours);
  try {
    const response = await client.messages.create({
      model: "claude-haiku-5-5",
      max_tokens: 2000,
      output_config: { effort: "low" },
      system: "Résume l'avis client fourni entre balises <avis> en une phrase de moins de 15 mots, en français.",
      messages: [{ role: "user", content: `<avis>\n${avis}\n</avis>` }],
    });
    tokensEntree += response.usage.input_tokens;
    tokensSortie += response.usage.output_tokens;
    if (response.stop_reason !== "end_turn") throw new Error(`stop_reason ${response.stop_reason}`);
    return response.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join(" ");
  } finally {
    enCours--;
  }
}

const debut = Date.now();
// Toutes les tâches sont lancées d'un coup, mais le limiteur n'en laisse passer que LIMITE à la fois.
const resultats = await Promise.allSettled(AVIS.map((avis) => limiter(() => resumer(avis))));

resultats.forEach((r, i) => {
  console.log(r.status === "fulfilled" ? `✔ avis ${i + 1} : ${r.value}` : `✘ avis ${i + 1} : ${String(r.reason)}`);
});
const cout = (tokensEntree * 0.1 + tokensSortie * 0.5) / 1_000_000;
console.log(`\nConcurrence maximale observée : ${maxObserve} (limite ${LIMITE})`);
console.log(`Durée : ${((Date.now() - debut) / 1000).toFixed(1)} s, coût : ${cout.toFixed(6)} $ (Haiku)`);
