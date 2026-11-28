/**
 * Solution de référence — Exercice 01 (Résumeur de tickets SAV).
 * Essaie vraiment avant de lire ! pnpm verify 01 --solution pour la tester.
 */
import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs";

const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5";

// Les instructions vivent dans le system : identiques pour tous les tickets, elles ne contiennent aucune donnée.
const SYSTEM = `Tu aides les conseillers du service client de Cordée, boutique en ligne de matériel d'escalade et de randonnée basée à Annecy. Ils ouvrent chaque jour près de 200 tickets (formulaire du site, mail, chat) et lisent ton résumé avant le ticket lui-même : il doit leur dire en dix secondes de quoi il s'agit et quoi faire.

Réponds en français, quelle que soit la langue du ticket, sur exactement trois lignes :
Problème : ce qui ne va pas, en une phrase factuelle (produit, numéro de commande, date utile)
Client : qui écrit, son état d'esprit et ce qu'il demande
Action suggérée : la prochaine action concrète pour le conseiller

Ces trois lignes sont affichées telles quelles dans l'outil du SAV : pas de titre, pas de mise en forme, rien avant ni après. Appuie-toi uniquement sur le ticket ; s'il manque une information indispensable (numéro de commande, pointure, description du problème), l'action suggérée consiste à la demander. Si le ticket ne signale aucun problème (une question avant achat, par exemple), dis-le sur la ligne Problème. Un défaut sur un équipement de sécurité (corde, baudrier, casque, mousqueton, système d'assurage) peut mettre une vie en jeu : l'action suggérée commence alors par « Urgent sécurité : ».`;

const chemin = process.argv[2];
if (!chemin || !fs.existsSync(chemin)) {
  console.error("Usage : pnpm ex 01 -- data/tickets/<fichier>.txt");
  if (chemin) console.error(`Fichier introuvable : ${chemin}`);
  process.exit(1);
}
const ticket = fs.readFileSync(chemin, "utf8");

// Réglages par défaut du SDK, gardés volontairement : 2 rejeux automatiques (429, 5xx, réseau)
// avec attente exponentielle. On ne réécrit pas cette boucle.
const client = new Anthropic();

let response: Anthropic.Message;
try {
  response = await client.messages.create({
    model: MODEL,
    max_tokens: 16000, // un plafond, pas un budget : la réflexion compte dedans, on ne paie que ce qui est généré
    system: SYSTEM,
    output_config: { effort: "low" }, // résumer n'exige pas de long raisonnement : moins de latence et de coût
    messages: [{ role: "user", content: ticket }],
  });
} catch (err) {
  // APIConnectionError hérite de APIError : on la teste en premier.
  if (err instanceof Anthropic.APIConnectionError) {
    console.error(`Impossible de joindre l'API Claude (${err.message}). Vérifie la connexion, puis réessaie.`);
    process.exit(1);
  }
  if (err instanceof Anthropic.APIError) {
    // err.message contient le corps JSON brut : on préfère les champs dédiés.
    console.error(`Erreur de l'API Claude : ${err.status} ${err.type ?? ""} — ${err.apiMessage ?? err.message}`);
    console.error(`Identifiant de requête (à communiquer au support) : ${err.requestID ?? "inconnu"}`);
    process.exit(1);
  }
  throw err; // une erreur qui n'est pas de l'API (bug) : on la laisse remonter avec sa trace
}

const texte = response.content
  .filter((b): b is Anthropic.TextBlock => b.type === "text")
  .map((b) => b.text)
  .join("\n")
  .trim();

if (response.stop_reason === "max_tokens") {
  // Le texte partiel peut déjà servir, mais il ne doit pas passer pour un résumé complet.
  if (texte) console.log(texte);
  console.log("[tronqué]");
  console.error("Résumé tronqué : la limite max_tokens a été atteinte (la réflexion compte dans cette limite).");
  process.exit(2);
}

if (response.stop_reason === "refusal") {
  const categorie = response.stop_details?.category ?? "non précisée";
  const explication = response.stop_details?.explanation ?? "aucune explication fournie";
  console.error(`Claude a refusé de résumer ce ticket (catégorie : ${categorie}) : à traiter manuellement.`);
  console.error(`Explication : ${explication}`);
  process.exit(3);
}

if (response.stop_reason !== "end_turn") {
  // Sans outils ni stop_sequences, rien d'autre n'est attendu : on le signale au lieu d'afficher un résultat douteux.
  console.error(`Fin de réponse inattendue (stop_reason : ${response.stop_reason}).`);
  process.exit(1);
}

console.log(texte);
