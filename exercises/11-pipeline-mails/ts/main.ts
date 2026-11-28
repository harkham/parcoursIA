/**
 * Exercice 11 — Pipeline de réponse aux mails
 * Énoncé : modules/11-workflows-multi-agents/exercice.md (ou dans la plateforme : pnpm dev)
 *
 * Lancer pour de vrai : pnpm ex 11 -- 03-chaussons-premiere-salle.txt   (un seul mail : ~0,05 $)
 *                       pnpm ex 11                                       (toute la boîte)
 * Vérifier            : pnpm verify 11
 *
 * Les mails, la charte, les prompts système, les tarifs et l'écriture des sorties sont dans ./courrier.ts :
 * tu n'as pas à y toucher.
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

const MODELE_ROUTEUR = "claude-haiku-5-5";
const MODELE_REDACTEUR = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5"; // modèle principal ; --modele opus pour comparer
const MODELE_RELECTEUR = MODELE_REDACTEUR; // le contrôle qualité garde le modèle principal
const MAX_RELECTURES = 2;
const CONCURRENCE = 3; // mails traités en même temps, au plus

// TODO 1 : les deux schémas Zod des sorties structurées.
//   Routage   → { categorie: une des CATEGORIES }        (indice : z.enum(CATEGORIES))
//   Relecture → { ok: booléen, problemes: liste de chaînes }

/** Un échec d'étape (refus, troncature, sortie vide) : il arrête le mail concerné, pas le pipeline. */
class EchecEtape extends Error {}

const client = new Anthropic();

// ───────────────────────────── Comptage des tokens par modèle ─────────────────────────────

const usageParModele: Record<string, Omit<UsageModele, "cout_usd">> = {};

/** À appeler après CHAQUE réponse de l'API, réussie ou non : tout ce qui est généré est facturé. */
function compter(modele: string, usage: Anthropic.Usage) {
  // TODO 2 : dans usageParModele[modele], ajoute 1 appel, usage.input_tokens et usage.output_tokens.
  throw new Error("TODO 2 : compter les appels et les tokens par modèle");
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

/** Étape 1 : le routeur. */
async function router(mail: Mail): Promise<Categorie> {
  // TODO 3 : client.messages.create avec MODELE_ROUTEUR, SYSTEM_ROUTEUR, un max_tokens modeste,
  //   output_config: { format: zodOutputFormat(Routage) }, et le mail complet entre balises <mail> dans le message user.
  //   Puis, dans cet ordre : compter(...), verifierFin(...), et renvoie lireJson(response, Routage, "routeur").categorie.
  throw new Error("TODO 3 : router le mail avec Haiku et une sortie structurée");
}

/** Étape 2 : le rédacteur spécialisé. `retour` est fourni pour une réécriture. */
async function rediger(mail: Mail, categorie: Categorie, retour?: { brouillon: string; problemes: string[] }): Promise<string> {
  // TODO 4 : client.messages.create avec MODELE_REDACTEUR, max_tokens 16000, system: SYSTEMS_REDACTEUR[categorie].
  //   Message user : le mail entre balises <mail> et la consigne de rédiger.
  //   Réécriture (retour fourni) : ajoute dans le message user le brouillon refusé ET la liste des problemes.
  //   Puis : compter(...), verifierFin(...), et renvoie le texte des blocs text (vide → EchecEtape).
  throw new Error("TODO 4 : rédiger le brouillon avec le system de la catégorie");
}

/** Étape 3 : le relecteur. */
async function relire(mail: Mail, brouillon: string): Promise<{ ok: boolean; problemes: string[] }> {
  // TODO 5 : client.messages.create avec MODELE_RELECTEUR, SYSTEM_RELECTEUR, output_config: { format: zodOutputFormat(Relecture) },
  //   et dans le message user : le mail entre balises <mail> PUIS le brouillon entre balises <brouillon>.
  //   Puis : compter(...), verifierFin(...), et renvoie lireJson(response, Relecture, "relecteur").
  throw new Error("TODO 5 : relire le brouillon et renvoyer le verdict");
}

// ───────────────────────────── Le workflow d'un mail ─────────────────────────────

async function traiterMail(mail: Mail): Promise<ResultatMail> {
  // TODO 6 : routeur → rédaction → relecture. Tant que le verdict refuse ET qu'on a fait moins de MAX_RELECTURES
  //   relectures : réécriture avec le retour du relecteur, puis nouvelle relecture.
  //   Écris le DERNIER brouillon (ecrireBrouillon), même refusé, et renvoie
  //   { fichier, statut: "ok", categorie, relectures, valide: verdict.ok }.
  throw new Error("TODO 6 : enchaîner les étapes avec au plus 2 relectures");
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

// TODO 7 : le lot.
//   a. Traite les mails en parallèle, CONCURRENCE au plus en même temps (pas un Promise.all sur tous les mails !).
//   b. Isole les échecs : une exception sur un mail donne { fichier, statut: "echec", erreur: message }
//      et n'arrête pas les autres. Appelle afficherResultat(resultat) pour chaque mail.
//   c. Garde les résultats dans l'ordre des fichiers.
//   d. Construis le rapport : pour chaque modèle de usageParModele, cout_usd aux TARIFS
//      (tokens × prix / 1 000 000), puis cout_total_usd ; écris-le avec ecrireRapport.
//   e. Code de sortie 1 si au moins un mail est en échec.
throw new Error("TODO 7 : traiter le lot en parallèle (3 au plus) et écrire le rapport");
