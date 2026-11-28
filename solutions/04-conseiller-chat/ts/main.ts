/**
 * Solution de référence — Exercice 04 (Conseiller vendeur en chat).
 * Essaie vraiment avant de lire ! pnpm verify 04 --solution pour la tester.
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

// Construit UNE fois au démarrage, puis envoyé tel quel à chaque tour : aucune date, aucun compteur,
// aucun morceau d'historique dedans. Un system identique d'un tour à l'autre, c'est aussi un préfixe
// que le cache de prompt pourra réutiliser (module 08).
const SYSTEM = `${CONSIGNES}\n\n<catalogue>\n${catalogueEnTexte(chargerCatalogue("data/catalogue.json"))}\n</catalogue>`;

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
  historique.push({ role: "user", content: question });
  try {
    const stream = client.messages.stream({ model: MODEL, max_tokens: 64000, system: SYSTEM, messages: historique });
    // Chaque morceau de texte est affiché dès qu'il arrive : le client lit pendant que Claude écrit.
    stream.on("text", (morceau) => process.stdout.write(morceau));
    // finalMessage() attend la fin du flux et rend le message complet, comme messages.create l'aurait fait.
    const message = await stream.finalMessage();
    process.stdout.write("\n");

    if (message.stop_reason === "refusal") {
      // Rien d'exploitable à garder : on retire la question pour que la conversation reste valide.
      historique.pop();
      console.error(`[refus] ${message.stop_details?.explanation ?? "Claude ne peut pas répondre à cette demande."}`);
      return;
    }
    // TOUT le contenu, blocs thinking compris (avec leur signature) : c'est la suite exacte de la conversation.
    historique.push({ role: "assistant", content: message.content });
    if (message.stop_reason === "max_tokens") console.error("[tronqué] la réponse a atteint max_tokens.");
    afficherConsommation(message.usage);
  } catch (err) {
    // Erreur avant le flux, ou en plein flux (événement « error ») : la réponse est incomplète, on ne la garde pas.
    historique.pop();
    process.stdout.write("\n");
    if (err instanceof Anthropic.APIError) {
      console.error(`[erreur] ${err.message} (la question n'a pas été gardée : vous pouvez la reposer)`);
      return;
    }
    throw err;
  }
}

/** Traite une ligne saisie. Renvoie false pour quitter. */
async function traiterLigne(texte: string): Promise<boolean> {
  if (texte === "/quit") return false;
  if (texte === "/reset") {
    historique = []; // une nouvelle conversation, c'est simplement un historique vide
    console.log("(nouvelle conversation)");
  } else if (texte) {
    await repondre(texte);
  }
  return true;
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
