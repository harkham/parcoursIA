/**
 * Exemple 03 — Extraction avec messages.parse et Zod
 *
 * Montre : un schéma Zod comme source unique (schéma envoyé + type + validation), des champs
 * nullables pour ce qui peut manquer, response.parsed_output typé, et l'échec d'analyse rattrapé.
 *
 * Lancer : pnpm example 03 extraction
 */
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";

// Sonnet 5.5 par défaut ; --modele opus|haiku change de modèle via CLAUDE_MODEL.
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5";

const DemandeRetour = z.object({
  numero_commande: z.string().nullable().describe("Numéro de commande au format CMD-1234, ou null s'il n'est pas cité."),
  articles: z
    .array(
      z.object({
        produit: z.string().describe("Nom du produit tel que le client l'écrit."),
        quantite: z.number().int().describe("Quantité à retourner (1 si le client ne précise pas)."),
      }),
    )
    .describe("Uniquement les articles que le client veut retourner."),
  motif: z.enum(["taille", "defaut", "ne_convient_pas", "erreur_livraison", "autre"]).describe("Raison du retour."),
  souhait: z.enum(["remboursement", "echange", "avoir", "non_precise"]).describe("Ce que le client demande en retour."),
  precision_echange: z.string().nullable().describe("Taille, pointure ou coloris souhaité pour un échange, sinon null."),
});

const MESSAGE = `Bonjour,
je voudrais renvoyer les chaussures d'approche Crête de ma commande CMD-1068 : elles taillent petit.
Si possible, je préfère un échange en 42. Les deux paires de chaussettes, je les garde !
Merci, Julie`;

const client = new Anthropic();

try {
  const response = await client.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    system:
      "Tu extrais les informations d'une demande de retour adressée au service client de Cordée. " +
      "Recopie les faits du message, n'invente rien : une information absente vaut null.",
    messages: [{ role: "user", content: `<message>\n${MESSAGE}\n</message>` }],
    output_config: { format: zodOutputFormat(DemandeRetour) },
  });

  // parsed_output vaut null quand la réponse ne contient aucun bloc text (un refus, par exemple).
  const demande = response.parsed_output;
  if (!demande) {
    console.error(`Aucune fiche extraite (stop_reason : ${response.stop_reason}) : à traiter par un humain.`);
  } else {
    console.log(JSON.stringify(demande, null, 2));
    // demande est typé : l'éditeur connaît demande.articles, demande.souhait…
    console.log(`\n→ ${demande.articles.length} article(s) à retourner, souhait : ${demande.souhait}`);
  }
} catch (err) {
  // APIError d'abord : c'est une sous-classe d'AnthropicError.
  if (err instanceof Anthropic.APIError) {
    console.error(`Erreur de l'API (${err.status ?? "réseau"}) : ${err.message}`);
    process.exit(1);
  }
  if (!(err instanceof Anthropic.AnthropicError)) throw err;
  // parse() lève cette erreur si le texte n'est pas du JSON (réponse tronquée) ou ne respecte pas le schéma Zod.
  console.error(`La réponse n'a pas pu être analysée : à traiter par un humain.\n   ${err.message.split("\n")[0]}`);
}
