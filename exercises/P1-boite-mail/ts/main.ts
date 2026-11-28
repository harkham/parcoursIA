/**
 * Projet P1 — Boîte mail autonome
 * Guide du projet   : modules/P1-boite-mail/cours.md
 * Cahier des charges : modules/P1-boite-mail/exercice.md (grille d'évaluation incluse)
 *
 * Sous-commandes imposées (options libres) :
 *   pnpm ex P1 -- traiter    ingestion, tri, rédaction, relecture → out/a-valider/
 *   pnpm ex P1 -- valider    validation humaine interactive       → out/envoyes/
 *   pnpm ex P1 -- eval       jeu d'évaluation (eval/*.json)       → out/eval.json, out/eval.md
 *
 * Le dossier courant est exercises/P1-boite-mail/ : lis data/…, écris dans out/….
 * Organise ton code comme tu l'entends (plusieurs fichiers dans ts/, tests dans ts/tests/).
 * Tests sans API : ../../node_modules/.bin/tsx --test ts/tests/*.test.ts (faux serveur, module 10).
 */
import Anthropic from "@anthropic-ai/sdk";

export const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5";
export const DATE_REFERENCE = "2026-11-28"; // date de la boîte : un paramètre, jamais l'horloge système
export const BUDGET_USD_DEFAUT = 3; // plafond dur par exécution de « traiter »

// new Anthropic() lit ANTHROPIC_API_KEY, et ANTHROPIC_BASE_URL quand tes tests pointent vers un faux serveur.
export type Client = Anthropic;

throw new Error("TODO : concevoir et écrire le service (voir le guide et le cahier des charges du projet P1)");
