/**
 * Exercice 01 — Résumeur de tickets SAV
 * Énoncé : modules/01-api-messages/exercice.md (ou dans la plateforme : pnpm dev)
 *
 * Lancer pour de vrai : pnpm ex 01 -- data/tickets/colis-abime.txt
 * Vérifier            : pnpm verify 01
 */
import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs";

const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5";

// TODO 1 : écrire le prompt système. Il dit à Claude pour qui il travaille (les conseillers du SAV de Cordée),
//          pourquoi (comprendre un ticket en dix secondes) et le format exact du résumé : trois lignes
//          « Problème : … », « Client : … », « Action suggérée : … », en français. Aucune donnée de ticket ici.
const SYSTEM = "";

const chemin = process.argv[2];
if (!chemin || !fs.existsSync(chemin)) {
  console.error("Usage : pnpm ex 01 -- data/tickets/<fichier>.txt");
  if (chemin) console.error(`Fichier introuvable : ${chemin}`);
  process.exit(1);
}
const ticket = fs.readFileSync(chemin, "utf8");

const client = new Anthropic();

// TODO 2 : envoyer le ticket à Claude avec client.messages.create :
//   model, max_tokens (la réflexion compte dedans !), system, output_config: { effort: "low" },
//   et un seul message user qui contient tout le ticket.

// TODO 3 : rattraper les erreurs de l'API autour de cet appel (try/catch) :
//   - Anthropic.APIConnectionError (à tester en premier) → message lisible sur stderr, process.exit(1) ;
//   - Anthropic.APIError → statut (err.status), message de l'API (err.apiMessage) et identifiant de requête
//     (err.requestID) sur stderr, sans trace de pile, process.exit(1).
//   Les erreurs passagères (429, 529…) sont déjà rejouées par le SDK : n'écris pas ta propre boucle.

// TODO 4 : examiner response.stop_reason :
//   - "max_tokens" → texte partiel (s'il y en a) puis une ligne "[tronqué]" sur stdout, explication sur stderr, code 2 ;
//   - "refusal"    → rien sur stdout ; catégorie (response.stop_details?.category ?? "non précisée") sur stderr, code 3 ;
//   - "end_turn"   → afficher tous les blocs text sur stdout ;
//   - autre        → message sur stderr, code 1.

throw new Error("TODO 2 : envoyer le ticket à Claude et traiter la réponse");
