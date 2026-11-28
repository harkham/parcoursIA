/**
 * Exemple 01 — une requête complète, et tout ce que la réponse raconte.
 * System séparé des données, effort explicite, puis lecture de stop_reason, des blocs, de usage et du request-id.
 * Lancer : pnpm example 01 requete-complete
 */
import Anthropic from "@anthropic-ai/sdk";
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5"; // --modele opus|haiku pour changer

const SYSTEM = `Tu aides les conseillers du service client de Cordée, boutique en ligne de matériel d'escalade et de randonnée basée à Annecy. Ils lisent ton résumé avant le ticket : il doit leur dire en dix secondes de quoi il s'agit et quoi faire.
Réponds en français, sur exactement trois lignes :
Problème : ce qui ne va pas, en une phrase factuelle
Client : qui écrit, son état d'esprit, ce qu'il demande
Action suggérée : la prochaine action concrète pour le conseiller`;

const TICKET = `Ticket : SAV-24121
Objet : Pointure trop petite

Bonjour, les chaussures de randonnée Sentier en 41 reçues samedi (commande CMD-1192) sont trop petites : mes orteils touchent l'avant en descente. Elles sont comme neuves, avec la boîte. Puis-je les échanger contre du 42 ? Le retour est-il à mes frais ?
Hélène Garnier`;

const client = new Anthropic({ timeout: 60_000 }); // 60 s par essai, 2 rejeux automatiques par défaut

const response = await client.messages.create({
  model: MODEL,
  max_tokens: 16000, // plafond, réflexion comprise
  system: SYSTEM, // les instructions : identiques pour tous les tickets
  output_config: { effort: "low" }, // un résumé n'a pas besoin d'une longue réflexion
  messages: [{ role: "user", content: TICKET }], // les données : changent à chaque appel
});

// 1. Pourquoi la génération s'est-elle arrêtée ? C'est la première chose à lire.
console.log("stop_reason   :", response.stop_reason);
if (response.stop_reason === "refusal") {
  console.log("catégorie     :", response.stop_details?.category ?? "non précisée");
}

// 2. Le contenu : une liste de blocs typés. On n'affiche que le texte.
console.log("blocs reçus   :", response.content.map((b) => b.type).join(", "));
const texte = response.content
  .filter((b): b is Anthropic.TextBlock => b.type === "text")
  .map((b) => b.text)
  .join("\n");
console.log(`\n${texte || "(aucun texte)"}\n`);

// 3. La consommation : la réflexion fait partie des tokens de sortie.
const { input_tokens, output_tokens, output_tokens_details } = response.usage;
console.log("tokens        :", input_tokens, "en entrée,", output_tokens, "en sortie");
console.log("dont réflexion:", output_tokens_details?.thinking_tokens ?? "non communiqué");
console.log("coût estimé   :", ((input_tokens * 4 + output_tokens * 20) / 1_000_000).toFixed(6), "$");

// 4. L'identifiant de requête : à journaliser, c'est ce que le support te demandera.
console.log("request-id    :", response._request_id);
