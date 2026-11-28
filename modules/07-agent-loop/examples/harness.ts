/**
 * Exemple 07 — un harness complet autour de la boucle d'agent :
 * conditions d'arrêt, plafond d'appels, budget de tokens, trace JSONL (outils ET appels à l'API),
 * délai par outil, outils en lecture exécutés en parallèle, troncature.
 *
 * L'agent prépare le réassort du week-end : il croise stocks, ventes et météo en montagne.
 * L'outil météo est volontairement lent (2,5 s) : il dépasse le délai de 1,5 s et revient en is_error.
 * Lancer : pnpm example 07 harness
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5"; // --modele opus|haiku pour changer

const MAX_STEPS = 10; // appels à l'API au maximum
const BUDGET_TOKENS = 200_000; // entrée + sortie cumulées, tous appels confondus
const DELAI_OUTIL_MS = 1_500; // au-delà, l'outil est abandonné et le modèle en est informé
const MAX_RESULT_CHARS = 4_000;
const TRACE = path.join(os.tmpdir(), "cordee-harness-trace.jsonl");
const BROUILLON = path.join(os.tmpdir(), "cordee-reassort-brouillon.json");

const PRODUITS: Record<string, { nom: string; categorie: string; stock: number; ventes_7j: number }> = {
  "BAT-TRAIL-CARB": { nom: "Bâtons trail carbone", categorie: "randonnée", stock: 6, ventes_7j: 21 },
  "FRONT-400": { nom: "Frontale 400 lumens", categorie: "randonnée", stock: 42, ventes_7j: 18 },
  "VESTE-3C": { nom: "Veste imperméable 3 couches", categorie: "randonnée", stock: 4, ventes_7j: 9 },
  "SAC-38L": { nom: "Sac à dos randonnée 38 L", categorie: "randonnée", stock: 15, ventes_7j: 7 },
  "CRAMP-10P": { nom: "Crampons 10 pointes", categorie: "alpinisme", stock: 3, ventes_7j: 11 },
};

const attendre = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Un outil du harness : sa définition, s'il est sans effet de bord, et son exécution (asynchrone). */
interface Outil {
  definition: Anthropic.Tool;
  lectureSeule: boolean;
  executer: (input: any) => Promise<string>;
}

const OUTILS: Record<string, Outil> = {
  lister_produits: {
    lectureSeule: true,
    definition: {
      name: "lister_produits",
      description: "Liste les références d'une catégorie avec stock et ventes des 7 derniers jours. Appelle-le d'abord.",
      strict: true,
      input_schema: {
        type: "object",
        properties: { categorie: { type: "string", enum: ["randonnée", "alpinisme"] } },
        required: ["categorie"],
        additionalProperties: false,
      },
    },
    executer: async ({ categorie }) => {
      await attendre(200); // simule une base de données
      const lignes = Object.entries(PRODUITS).filter(([, p]) => p.categorie === categorie);
      return JSON.stringify(lignes.map(([sku, p]) => ({ sku, ...p })));
    },
  },
  meteo_weekend: {
    lectureSeule: true,
    definition: {
      name: "meteo_weekend",
      description: "Prévision du week-end pour un massif (pluie, neige, températures). Utile pour anticiper la demande.",
      strict: true,
      input_schema: {
        type: "object",
        properties: { massif: { type: "string", description: "Massif, par exemple Aravis ou Mont-Blanc." } },
        required: ["massif"],
        additionalProperties: false,
      },
    },
    executer: async ({ massif }) => {
      await attendre(2_500); // service externe lent : le délai du harness va l'interrompre
      return `${massif} : pluie samedi, neige au-dessus de 1 800 m dimanche.`;
    },
  },
  preparer_reassort: {
    lectureSeule: false, // écrit un fichier : exécuté seul, après les lectures
    definition: {
      name: "preparer_reassort",
      description: "Enregistre un brouillon de commande fournisseur (relu ensuite par un acheteur). Appelle-le une fois, à la fin.",
      strict: true,
      input_schema: {
        type: "object",
        properties: {
          lignes: {
            type: "array",
            items: {
              type: "object",
              properties: { sku: { type: "string" }, quantite: { type: "integer" } },
              required: ["sku", "quantite"],
              additionalProperties: false,
            },
          },
        },
        required: ["lignes"],
        additionalProperties: false,
      },
    },
    executer: async ({ lignes }) => {
      fs.writeFileSync(BROUILLON, JSON.stringify(lignes, null, 2));
      return `Brouillon enregistré (${lignes.length} lignes).`;
    },
  },
};
const TOOLS = Object.values(OUTILS).map((o) => o.definition); // ordre fixe : le préfixe de la requête ne bouge pas

/** Une ligne JSON par événement : on peut relire, filtrer (jq) et rejouer une exécution. */
function tracer(evenement: Record<string, unknown>) {
  fs.appendFileSync(TRACE, JSON.stringify({ horodatage: new Date().toISOString(), ...evenement }) + "\n");
}

/** Rejette si la promesse n'aboutit pas à temps. Le travail lancé n'est PAS interrompu : on cesse seulement de l'attendre. */
function avecDelai<T>(travail: Promise<T>, ms: number): Promise<T> {
  let minuteur: NodeJS.Timeout | undefined;
  const expiration = new Promise<never>((_, rejeter) => {
    minuteur = setTimeout(() => rejeter(new Error(`Délai dépassé (${ms} ms). Continue sans cette information ou réessaie plus tard.`)), ms);
  });
  return Promise.race([travail, expiration]).finally(() => clearTimeout(minuteur));
}

function tronquer(texte: string): string {
  if (texte.length <= MAX_RESULT_CHARS) return texte;
  return `${texte.slice(0, MAX_RESULT_CHARS)}\n[… tronqué : ${MAX_RESULT_CHARS} caractères sur ${texte.length}]`;
}

async function executer(appel: Anthropic.ToolUseBlock, tour: number): Promise<Anthropic.ToolResultBlockParam> {
  const debut = performance.now();
  let resultat: Anthropic.ToolResultBlockParam;
  try {
    const outil = OUTILS[appel.name];
    if (!outil) throw new Error(`Outil inconnu : ${appel.name}.`); // liste blanche
    const texte = await avecDelai(outil.executer(appel.input), DELAI_OUTIL_MS);
    resultat = { type: "tool_result", tool_use_id: appel.id, content: tronquer(texte) };
  } catch (err) {
    resultat = { type: "tool_result", tool_use_id: appel.id, content: err instanceof Error ? err.message : String(err), is_error: true };
  }
  const duree_ms = Math.round(performance.now() - debut);
  tracer({ type: "outil", tour, outil: appel.name, entree: appel.input, ok: !resultat.is_error, duree_ms });
  console.log(`    ${resultat.is_error ? "✗" : "✓"} ${appel.name} ${JSON.stringify(appel.input)} (${duree_ms} ms)`);
  return resultat;
}

/** Lectures en parallèle, écritures une par une ; tous les résultats dans l'ordre des tool_use. */
async function executerTour(appels: Anthropic.ToolUseBlock[], tour: number): Promise<Anthropic.ToolResultBlockParam[]> {
  const resultats = new Map<string, Anthropic.ToolResultBlockParam>();
  const lectures = appels.filter((a) => OUTILS[a.name]?.lectureSeule);
  await Promise.all(lectures.map(async (a) => resultats.set(a.id, await executer(a, tour))));
  for (const a of appels.filter((a) => !OUTILS[a.name]?.lectureSeule)) resultats.set(a.id, await executer(a, tour));
  return appels.map((a) => resultats.get(a.id)!);
}

/** Termine proprement : un code de sortie par cause, et la trace pour comprendre. */
function arreter(code: number, message: string): never {
  console.log(`\n${message}\nTrace : ${TRACE}`);
  process.exit(code);
}

const client = new Anthropic();
fs.writeFileSync(TRACE, "");
const messages: Anthropic.MessageParam[] = [
  {
    role: "user",
    content: "Prépare le réassort randonnée pour ce week-end (clients des Aravis). Vérifie la météo avant de décider.",
  },
];
let tokensCumules = 0;

for (let tour = 1; tour <= MAX_STEPS; tour++) {
  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 16000,
    system: "Tu es l'acheteur de Cordée. Propose un réassort chiffré et prudent, en t'appuyant uniquement sur les outils.",
    tools: TOOLS,
    messages,
  });
  tokensCumules += response.usage.input_tokens + response.usage.output_tokens;
  tracer({ type: "api", tour, stop_reason: response.stop_reason, usage: response.usage, request_id: response._request_id });
  console.log(`Tour ${tour} → ${response.stop_reason} (${tokensCumules} tokens cumulés)`);

  switch (response.stop_reason) {
    case "end_turn":
      for (const block of response.content) if (block.type === "text") console.log(`\n${block.text}`);
      arreter(0, `Terminé en ${tour} appel(s), ${tokensCumules} tokens.`);
    case "tool_use": {
      if (tour === MAX_STEPS) break;
      if (tokensCumules > BUDGET_TOKENS) arreter(4, `Budget de ${BUDGET_TOKENS} tokens dépassé : arrêt avant d'exécuter de nouveaux outils.`);
      messages.push({ role: "assistant", content: response.content });
      const appels = response.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
      messages.push({ role: "user", content: await executerTour(appels, tour) });
      continue;
    }
    case "pause_turn": // outils serveur seulement : on renvoie tel quel, le serveur reprend
      messages.push({ role: "assistant", content: response.content });
      continue;
    case "max_tokens":
    case "model_context_window_exceeded":
      arreter(2, "Réponse tronquée : aucun outil exécuté pour ce tour.");
    case "refusal":
      arreter(3, `Refus : ${response.stop_details?.explanation ?? "sans explication"}`);
    default:
      arreter(1, `stop_reason inattendu : ${response.stop_reason}`);
  }
}
arreter(4, `Plafond de ${MAX_STEPS} appels atteint sans conclusion.`);
