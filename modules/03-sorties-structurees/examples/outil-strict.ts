/**
 * Exemple 03 — Outil strict : quand Claude doit DÉCIDER d'agir
 *
 * Montre : un outil avec strict: true (arguments garantis conformes au schéma), tool_choice laissé
 * en auto (un choix forcé renvoie 400 sur Sonnet 5.5 et Opus 5.5), et les deux issues possibles : Claude appelle
 * l'outil, ou répond en texte parce qu'il lui manque une information.
 *
 * Lancer : pnpm example 03 outil-strict
 */
import Anthropic from "@anthropic-ai/sdk";

// Sonnet 5.5 par défaut ; --modele opus|haiku change de modèle via CLAUDE_MODEL.
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5";

const CREER_BON_DE_RETOUR: Anthropic.Tool = {
  name: "creer_bon_de_retour",
  description:
    "Crée un bon de retour pour une commande Cordée et renvoie le numéro du bon. " +
    "Utilise cet outil uniquement quand le client a donné son numéro de commande et le produit à retourner ; " +
    "sinon, demande-lui l'information manquante.",
  strict: true, // input sera TOUJOURS conforme au schéma (exige additionalProperties: false)
  input_schema: {
    type: "object",
    properties: {
      numero_commande: { type: "string", description: "Numéro de commande, par exemple CMD-1068." },
      produit: { type: "string", description: "Produit à retourner." },
      motif: { type: "string", enum: ["taille", "defaut", "ne_convient_pas", "erreur_livraison", "autre"] },
    },
    required: ["numero_commande", "produit", "motif"],
    additionalProperties: false,
  },
};

const DEMANDES = [
  "Bonjour, je veux renvoyer le casque Plume de la commande CMD-1072, il est trop grand.",
  "Bonjour, je voudrais retourner mon sac à dos, il ne me convient pas.", // numéro de commande manquant
];

const client = new Anthropic();

try {
  for (const demande of DEMANDES) {
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 16000,
      system: "Tu es l'assistant retours du service client de Cordée.",
      tools: [CREER_BON_DE_RETOUR], // tool_choice absent = auto : Claude décide
      messages: [{ role: "user", content: demande }],
    });

    console.log(`Client : ${demande}`);
    if (response.stop_reason === "tool_use") {
      for (const block of response.content) {
        // strict: true → pas besoin de vérifier la forme. Le SENS (la commande existe-t-elle ?) reste à vérifier.
        if (block.type === "tool_use") console.log(`  → appel de ${block.name} : ${JSON.stringify(block.input)}`);
      }
    } else if (response.stop_reason === "end_turn") {
      const texte = response.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join("\n");
      console.log(`  → pas d'appel d'outil, Claude répond : ${texte}`);
    } else {
      console.log(`  → arrêt inattendu : ${response.stop_reason}`);
    }
  }
} catch (err) {
  if (err instanceof Anthropic.APIError) {
    console.error(`Erreur de l'API (${err.status ?? "réseau"}) : ${err.message}`);
    process.exit(1);
  }
  throw err;
}
