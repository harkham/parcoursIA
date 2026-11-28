/**
 * Exercice 04 — Conseiller vendeur en chat
 * Énoncé : modules/04-conversations-streaming/exercice.md (ou dans la plateforme : pnpm dev)
 *
 * Lancer pour de vrai : pnpm ex 04          (puis tape tes questions ; /reset, /quit)
 * Vérifier            : pnpm verify 04
 *
 * Le catalogue (data/catalogue.json) est chargé et mis en texte par ./catalogue.ts : tu n'as pas à y toucher.
 */
import Anthropic from "@anthropic-ai/sdk";
import readline from "node:readline";
import { catalogueEnTexte, chargerCatalogue } from "./catalogue";

// Sonnet 5.5 par défaut ; `pnpm ex 04 --modele opus|haiku` change de modèle via CLAUDE_MODEL.
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5";
// Tarifs en $ par million de tokens (entrée, sortie) : le coût affiché suit le modèle utilisé.
const TARIFS: Record<string, { entree: number; sortie: number }> = {
  "claude-opus-5-5": { entree: 4, sortie: 20 },
  "claude-sonnet-5-5": { entree: 2, sortie: 10 },
  "claude-haiku-5-5": { entree: 0.1, sortie: 0.5 },
};
const TARIF = TARIFS[MODEL] ?? TARIFS["claude-sonnet-5-5"];

const CONSIGNES = `Tu es le conseiller vendeur de Cordée, boutique en ligne de matériel d'escalade et de randonnée basée à Annecy. Tu discutes avec un client dans la fenêtre de chat du site.
- Recommande uniquement des produits du catalogue ci-dessous, avec leur nom, leur référence (SKU) et leur prix. Si rien ne convient, dis-le franchement.
- Si le besoin n'est pas clair (niveau, usage, budget, taille), pose une question avant de recommander.
- Un produit en rupture de stock peut être proposé avec sa date de retour, jamais présenté comme disponible.
- Pour un débutant, rappelle qu'on apprend l'assurage et les manœuvres avec un encadrant, en salle ou en club.
- Vouvoie le client et réponds en quelques phrases : c'est un chat, pas une fiche produit.`;

/** Le system prompt, construit UNE fois au démarrage. */
function construireSystem(): string {
  // TODO 1 : CONSIGNES, puis le catalogue (catalogueEnTexte(chargerCatalogue("data/catalogue.json")))
  //          entre balises <catalogue> et </catalogue>.
  //          Rien de variable dedans (ni date, ni compteur, ni historique) : il doit être identique à chaque tour.
  throw new Error("TODO 1 : construire le system prompt avec le catalogue");
}
const SYSTEM = construireSystem();

const client = new Anthropic();
// L'API est sans état : c'est ce tableau, renvoyé en entier à chaque tour, qui fait la « mémoire » du chat.
let historique: Anthropic.MessageParam[] = [];
let coutCumule = 0;

/** Affiche la ligne de consommation d'un tour (format fixé par l'énoncé). */
function afficherConsommation(usage: Anthropic.Usage) {
  const cout = (usage.input_tokens * TARIF.entree + usage.output_tokens * TARIF.sortie) / 1_000_000;
  coutCumule += cout;
  console.log(
    `[tokens] entrée=${usage.input_tokens} sortie=${usage.output_tokens} coût=${cout.toFixed(6)}$ cumul=${coutCumule.toFixed(6)}$`,
  );
}

/** Envoie la question, affiche la réponse au fil de l'eau, met à jour l'historique. */
async function repondre(question: string) {
  // TODO 2 :
  //   - ajoute la question à l'historique (message user) ;
  //   - client.messages.stream({ model, max_tokens: 64000, system: SYSTEM, messages: historique }) ;
  //   - écris chaque morceau de texte sur stdout dès qu'il arrive : stream.on("text", (morceau) => process.stdout.write(morceau)) ;
  //   - const message = await stream.finalMessage(), puis un retour à la ligne ;
  //   - stop_reason "refusal" → retire la question de l'historique, et écris sur stderr une ligne qui commence par [refus] ;
  //   - sinon → ajoute TOUT message.content à l'historique (message assistant, blocs thinking compris),
  //     puis afficherConsommation(message.usage) ;
  //   - Anthropic.APIError (avant ou PENDANT le flux) → retour à la ligne, retire la question de l'historique,
  //     et écris sur stderr une ligne qui commence par [erreur]. Dans tous les cas, le chat continue.
  throw new Error("TODO 2 : streamer la réponse et mettre à jour l'historique");
}

/** Traite une ligne saisie. Renvoie false pour quitter. */
async function traiterLigne(texte: string): Promise<boolean> {
  // TODO 3 : les commandes.
  //   - "/quit"    → renvoie false ;
  //   - "/reset"   → vide l'historique et affiche « (nouvelle conversation) », sans appeler l'API ;
  //   - ligne vide → rien ;
  //   - sinon      → await repondre(texte).
  throw new Error("TODO 3 : gérer les commandes et les questions");
}

console.log("Conseiller Cordée : posez votre question. /reset pour recommencer, /quit pour quitter.");
const rl = readline.createInterface({ input: process.stdin });
process.stdout.write("> ");
for await (const ligne of rl) {
  if (!(await traiterLigne(ligne.trim()))) break;
  process.stdout.write("> ");
}
rl.close();
console.log("\nÀ bientôt sur les sentiers !");
