/**
 * Solution de référence — Exercice 11 (Pipeline de réponse aux mails).
 * Essaie vraiment avant de lire ! pnpm verify 11 --solution pour la tester.
 */
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import {
  CATEGORIES,
  SYSTEMS_REDACTEUR,
  SYSTEM_RELECTEUR,
  SYSTEM_ROUTEUR,
  TARIFS,
  afficherResultat,
  ecrireBrouillon,
  ecrireRapport,
  listerMails,
  type Categorie,
  type Mail,
  type Rapport,
  type ResultatMail,
  type UsageModele,
} from "./courrier";

const MODELE_ROUTEUR = "claude-haiku-5-5"; // classer est une tâche simple : le petit modèle suffit (à mesurer, module 10)
const MODELE_REDACTEUR = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5"; // modèle principal ; --modele opus pour comparer
const MODELE_RELECTEUR = MODELE_REDACTEUR; // le contrôle qualité garde le modèle principal
const MAX_RELECTURES = 2;
const CONCURRENCE = 3; // mails traités en même temps, au plus

// Les deux sorties structurées du pipeline.
const Routage = z.object({ categorie: z.enum(CATEGORIES) });
const Relecture = z.object({ ok: z.boolean(), problemes: z.array(z.string()) });
type Verdict = z.infer<typeof Relecture>;

/** Un échec d'étape (refus, troncature, sortie vide) : il arrête le mail concerné, pas le pipeline. */
class EchecEtape extends Error {}

const client = new Anthropic();

// ───────────────────────────── Comptage des tokens par modèle ─────────────────────────────

const usageParModele: Record<string, Omit<UsageModele, "cout_usd">> = {};

/** À appeler après CHAQUE réponse de l'API, réussie ou non : tout ce qui est généré est facturé. */
function compter(modele: string, usage: Anthropic.Usage) {
  const u = (usageParModele[modele] ??= { appels: 0, input_tokens: 0, output_tokens: 0 });
  u.appels++;
  u.input_tokens += usage.input_tokens;
  u.output_tokens += usage.output_tokens;
}

/** Vérifie stop_reason avant de lire le contenu : un refus ou une troncature n'est pas une réponse. */
function verifierFin(response: Anthropic.Message, etape: string) {
  if (response.stop_reason === "refusal") {
    throw new EchecEtape(`refus du ${etape} (${response.stop_details?.explanation ?? "sans explication"})`);
  }
  if (response.stop_reason === "max_tokens") throw new EchecEtape(`réponse du ${etape} tronquée`);
}

/**
 * Lit une sortie structurée APRÈS verifierFin, et la valide avec le schéma.
 * On n'utilise pas messages.parse : il lève une exception sur un JSON tronqué avant qu'on ait lu stop_reason.
 */
function lireJson<T>(response: Anthropic.Message, schema: z.ZodType<T>, etape: string): T {
  const texte = response.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
  let brut: unknown;
  try {
    brut = JSON.parse(texte);
  } catch {
    brut = undefined;
  }
  const resultat = schema.safeParse(brut);
  if (!resultat.success) throw new EchecEtape(`sortie du ${etape} non conforme au schéma`);
  return resultat.data;
}

// ───────────────────────────── Les trois étapes ─────────────────────────────

/** Étape 1 : le routeur, sur Haiku, avec une sortie structurée. */
async function router(mail: Mail): Promise<Categorie> {
  const response = await client.messages.create({
    model: MODELE_ROUTEUR,
    max_tokens: 2000, // une classification : la réponse tient en quelques tokens
    system: SYSTEM_ROUTEUR,
    output_config: { effort: "low", format: zodOutputFormat(Routage) },
    messages: [{ role: "user", content: `<mail>\n${mail.texte}\n</mail>` }],
  });
  compter(MODELE_ROUTEUR, response.usage);
  verifierFin(response, "routeur");
  return lireJson(response, Routage, "routeur").categorie;
}

/** Étape 2 : le rédacteur spécialisé. Le system dépend de la catégorie ; les remarques éventuelles du relecteur vont dans le message user. */
async function rediger(mail: Mail, categorie: Categorie, retour?: { brouillon: string; problemes: string[] }): Promise<string> {
  let consigne = `<mail>\n${mail.texte}\n</mail>\n\nRédige le brouillon de réponse à ce mail.`;
  if (retour) {
    consigne +=
      `\n\nUne première version a été refusée par le relecteur.\n<brouillon_refuse>\n${retour.brouillon}\n</brouillon_refuse>\n` +
      `<remarques>\n${retour.problemes.map((p) => `- ${p}`).join("\n")}\n</remarques>\n\n` +
      "Réécris la réponse en corrigeant chacun de ces points, sans en introduire de nouveaux.";
  }
  const response = await client.messages.create({
    model: MODELE_REDACTEUR,
    max_tokens: 16000,
    system: SYSTEMS_REDACTEUR[categorie],
    messages: [{ role: "user", content: consigne }],
  });
  compter(MODELE_REDACTEUR, response.usage);
  verifierFin(response, "rédacteur");
  const texte = response.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
  if (!texte) throw new EchecEtape("le rédacteur n'a renvoyé aucun texte");
  return texte;
}

/** Étape 3 : le relecteur compare le brouillon à la charte et renvoie un verdict structuré. */
async function relire(mail: Mail, brouillon: string): Promise<Verdict> {
  const response = await client.messages.create({
    model: MODELE_RELECTEUR,
    max_tokens: 16000,
    system: SYSTEM_RELECTEUR,
    output_config: { format: zodOutputFormat(Relecture) },
    messages: [{ role: "user", content: `<mail>\n${mail.texte}\n</mail>\n\n<brouillon>\n${brouillon}\n</brouillon>` }],
  });
  compter(MODELE_RELECTEUR, response.usage);
  verifierFin(response, "relecteur");
  return lireJson(response, Relecture, "relecteur");
}

// ───────────────────────────── Le workflow d'un mail ─────────────────────────────

/** Chaînage : routeur → rédacteur → relecteur, avec au plus MAX_RELECTURES relectures (évaluateur-optimiseur). */
async function traiterMail(mail: Mail): Promise<ResultatMail> {
  const categorie = await router(mail);
  let brouillon = await rediger(mail, categorie);
  let verdict = await relire(mail, brouillon);
  let relectures = 1;

  while (!verdict.ok && relectures < MAX_RELECTURES) {
    brouillon = await rediger(mail, categorie, { brouillon, problemes: verdict.problemes });
    verdict = await relire(mail, brouillon);
    relectures++;
  }

  // Refusé au dernier tour : on garde le brouillon, mais il est signalé pour un conseiller.
  ecrireBrouillon(mail, brouillon);
  return { fichier: mail.fichier, statut: "ok", categorie, relectures, valide: verdict.ok };
}

/** Isole les échecs : une exception sur un mail devient une ligne « echec » du rapport. */
async function traiterSansPlanter(mail: Mail): Promise<ResultatMail> {
  try {
    const resultat = await traiterMail(mail);
    afficherResultat(resultat);
    return resultat;
  } catch (err) {
    const resultat: ResultatMail = {
      fichier: mail.fichier,
      statut: "echec",
      erreur: err instanceof Error ? err.message : String(err),
    };
    afficherResultat(resultat);
    return resultat;
  }
}

/** Parallélisation bornée : `limite` ouvriers se partagent la file ; les résultats gardent l'ordre d'entrée. */
async function avecLimite<T, R>(elements: T[], limite: number, tache: (e: T) => Promise<R>): Promise<R[]> {
  const resultats: R[] = new Array(elements.length);
  let suivant = 0;
  async function ouvrier() {
    while (suivant < elements.length) {
      const i = suivant++; // pas de course : JavaScript n'exécute qu'un ouvrier à la fois entre deux await
      resultats[i] = await tache(elements[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limite, elements.length) }, ouvrier));
  return resultats;
}

// ───────────────────────────── Programme principal ─────────────────────────────

let mails: Mail[];
try {
  mails = listerMails(process.argv.slice(2));
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  console.error("Usage : pnpm ex 11 [-- fichier.txt ...]");
  process.exit(1);
}

console.log(`${mails.length} mail(s) à traiter, ${CONCURRENCE} à la fois au plus.\n`);
const resultats = await avecLimite(mails, CONCURRENCE, traiterSansPlanter);

const modeles: Record<string, UsageModele> = {};
let coutTotal = 0;
for (const [modele, u] of Object.entries(usageParModele)) {
  const tarif = TARIFS[modele];
  const cout = (u.input_tokens * tarif.entree + u.output_tokens * tarif.sortie) / 1_000_000;
  modeles[modele] = { ...u, cout_usd: cout };
  coutTotal += cout;
}
const rapport: Rapport = { mails: resultats, modeles, cout_total_usd: coutTotal };
ecrireRapport(rapport);

const echecs = resultats.filter((r) => r.statut === "echec").length;
console.log(`\nCoût total : ${coutTotal.toFixed(4)} $ — rapport dans out/rapport.json, brouillons dans out/brouillons/`);
if (echecs > 0) {
  console.error(`${echecs} mail(s) en échec : voir out/rapport.json.`);
  process.exit(1);
}
