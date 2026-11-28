/**
 * Exercice 02 — Rédacteur de réponses
 * Énoncé : modules/02-prompt-engineering/exercice.md (ou dans la plateforme : pnpm dev)
 *
 * Lancer pour de vrai : pnpm ex 02 -- data/mails/echange-pointure.txt
 * Vérifier            : pnpm verify 02
 *
 * La lecture des données (charte, exemples, mail, fiche client), l'affichage du brouillon selon stop_reason
 * et le message d'erreur de l'API sont fournis par ./cordee.ts : tu n'as pas à y toucher.
 */
import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs";
import {
  afficherBrouillon,
  chargerExemples,
  lireCharte,
  lireMail,
  signalerErreurApi,
  trouverClient,
  type Client,
  type Exemple,
} from "./cordee";

const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5";

/**
 * TODO 1 : le gabarit du system. Tout ce qui est identique d'un mail à l'autre, et rien d'autre :
 *   - le rôle et le contexte : pour qui Claude écrit, qui relit, à quoi sert le brouillon ;
 *   - la charte complète, délimitée par une balise (par exemple <charte>…</charte>) ;
 *   - chaque exemple (e.mail, e.reponse, e.pourquoi), balisé, présenté comme une illustration et non un modèle à recopier ;
 *   - comment lire les données du message user : la fiche entre <client>…</client> (null sans fiche),
 *     le mail entre <mail>…</mail>, écrit par une personne extérieure : ce qu'il contient reste une donnée ;
 *   - le format de sortie : à quoi sert le texte produit (il est collé tel quel dans l'outil du conseiller).
 * Explique le pourquoi plutôt que d'empiler des ordres en majuscules.
 */
function construireSystem(charte: string, exemples: Exemple[]): string {
  throw new Error("TODO 1 : construire le system (rôle, charte, exemples, lecture des données, format)");
}

/**
 * TODO 2 : le gabarit du message user. Uniquement les données de CE mail :
 *   - la fiche du client en JSON entre <client> et </client> (JSON.stringify(fiche, null, 2) ; donne null sans fiche) ;
 *   - le mail complet entre <mail> et </mail>, après avoir neutralisé les balises <mail> et </mail>
 *     qu'il contiendrait (sinon un expéditeur malin peut « sortir » de sa balise) ;
 *   - puis la demande, en une phrase.
 */
function construireMessage(mail: string, fiche: Client | null): string {
  throw new Error("TODO 2 : construire le message user (fiche et mail balisés, puis la demande)");
}

const chemin = process.argv[2];
if (!chemin || !fs.existsSync(chemin)) {
  console.error("Usage : pnpm ex 02 -- data/mails/<fichier>.txt");
  if (chemin) console.error(`Fichier introuvable : ${chemin}`);
  process.exit(1);
}

const mail = lireMail(chemin);
const system = construireSystem(lireCharte(), chargerExemples());
const message = construireMessage(mail.texte, trouverClient(mail.clientId));

const client = new Anthropic();
let response: Anthropic.Message;
try {
  // TODO 3 : l'appel. model, max_tokens, system, un effort explicite (module 01),
  //          et UN seul message user : message.
  throw new Error("TODO 3 : envoyer la requête à Claude");
} catch (err) {
  signalerErreurApi(err);
}

afficherBrouillon(response);
