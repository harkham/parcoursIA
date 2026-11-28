/**
 * Exemple 02 — le même mail, deux prompts : une consigne d'une ligne, puis un vrai brief.
 * Compare les deux brouillons : ton, longueur, promesses, signature.
 * Lancer : pnpm example 02 avant-apres
 */
import Anthropic from "@anthropic-ai/sdk";
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5"; // --modele opus|haiku pour changer

const client = new Anthropic();

const MAIL = `De : Thomas Rey (thomas.rey@exemple.example)
Objet : Commande CMD-1201 toujours pas arrivée

Bonjour, j'ai commandé le 21 novembre un sac de couchage Duvet 0 °C (CMD-1201). Le site annonçait 2 à 4 jours, nous sommes le 27 et je n'ai rien. Je monte en refuge le 5 décembre : dois-je en acheter un autre en magasin pour être sûr ?
Thomas Rey`;

// Le brief : pour qui, pourquoi, ce qu'est une bonne réponse, les contraintes et leurs raisons.
const SYSTEM = `Tu rédiges les brouillons de réponse du service client de Cordée, boutique en ligne de matériel d'escalade et de randonnée basée à Annecy. Un conseiller relit chaque brouillon avant de l'envoyer : un bon brouillon est une réponse qu'il peut envoyer presque telle quelle.

Nos clients nous lisent souvent sur leur téléphone : commence par ce qui répond à leur inquiétude, puis dis ce qui va se passer et ce qu'ils peuvent faire. Nous vouvoyons toujours nos clients et signons « L'équipe du service client Cordée ».

Nous ne connaissons pas l'état du colis au moment où tu écris : donne nos délais habituels (2 à 4 jours ouvrés après l'expédition) plutôt qu'une date inventée, et propose au client de répondre au mail si le colis n'est pas là à temps. Les gestes commerciaux sont décidés par le conseiller : n'en promets aucun ; si l'un te semble justifié, suggère-le dans une ligne « [Note conseiller : …] » après la signature.

Ta réponse est collée telle quelle dans l'outil du conseiller : écris uniquement le brouillon.`;

function texte(response: Anthropic.Message): string {
  return response.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n");
}

const avant = await client.messages.create({
  model: MODEL,
  max_tokens: 16000,
  messages: [{ role: "user", content: `Réponds à ce mail de client.\n\n${MAIL}` }],
});

const apres = await client.messages.create({
  model: MODEL,
  max_tokens: 16000,
  output_config: { effort: "medium" },
  system: SYSTEM,
  messages: [{ role: "user", content: `<mail>\n${MAIL}\n</mail>\n\nRédige le brouillon de réponse à ce mail.` }],
});

console.log("=== AVANT : « Réponds à ce mail de client. » ===\n");
console.log(texte(avant));
console.log(`\n(${avant.usage.output_tokens} tokens en sortie)\n`);
console.log("=== APRÈS : un brief dans le system, le mail balisé ===\n");
console.log(texte(apres));
console.log(`\n(${apres.usage.output_tokens} tokens en sortie)`);
