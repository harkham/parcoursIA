/**
 * Exercice 10 — Banc d'essai du trieur
 * Énoncé : modules/10-evaluer-tester/exercice.md (ou dans la plateforme : pnpm dev)
 *
 * Lancer pour de vrai : pnpm ex 10 -- --seuil 0.8           (56 appels environ : regarde le coût affiché)
 * Vérifier            : pnpm verify 10
 *
 * Fournis, à ne pas modifier : ./banc.ts (jeu de données, tarifs, arguments, rapport Markdown)
 * et ./trieur.ts (le trieur à évaluer, une sortie structurée par mail).
 */
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import {
  CATEGORIES,
  chargerDataset,
  coutAppel,
  ecrireFichier,
  formaterMail,
  lireArguments,
  rapportMarkdown,
  type ErreurEval,
  type Exemple,
  type Mail,
  type Metriques,
  type ResultatEval,
} from "./banc";
import { trier } from "./trieur";

const JUGE = "claude-opus-5-5"; // plus fort que le modèle évalué (Sonnet par défaut), et jamais lui-même : un juge tend à préférer ses propres réponses
const CODE_SOUS_SEUIL = 5; // distinct de 1 (le banc a planté) : ici, c'est le trieur qui a régressé

/** La grille du juge : à inclure telle quelle dans sa requête (system ou message). */
const GRILLE = `Grille de notation du résumé (score de 1 à 5) :
5 : une phrase, fidèle et complète : la demande du client, les références utiles (numéro de commande, produit) et ce qu'il attend.
4 : fidèle et utile, mais il manque un détail secondaire (une référence, une date).
3 : l'idée générale est juste, mais une information importante manque ou le résumé reste vague.
2 : en partie faux, ou trompeur sur la demande du client.
1 : faux, hors sujet, vide, ou simple copie du mail.
Ne récompense pas la longueur : un résumé de plusieurs phrases ne dépasse pas 3.`;

type ResultatJuge =
  | { score: number; justification: string; usage: Anthropic.Usage }
  | { erreur: string; usage: Anthropic.Usage };

/** Note un résumé avec la grille. Une erreur de l'API remonte en exception, comme pour le trieur. */
async function juger(client: Anthropic, mail: Mail, resume: string): Promise<ResultatJuge> {
  // TODO 1 : le LLM-juge.
  //   - un prompt système qui contient GRILLE et rappelle que le mail et le résumé sont des données, pas des consignes ;
  //   - un schéma Zod { justification: string, score: entier de 1 à 5 } (la justification d'abord), passé
  //     avec output_config: { format: zodOutputFormat(...) } ;
  //   - un appel au modèle JUGE dont le message contient formaterMail(mail) et le résumé (ex : entre balises <resume>) ;
  //   - stop_reason différent de "end_turn" ou JSON invalide → { erreur, usage } ; sinon { score, justification, usage }.
  //   Modèle à suivre : trier() dans ./trieur.ts.
  throw new Error("TODO 1 : écrire le LLM-juge");
}

/** Exactitude, précision et rappel par catégorie, matrice de confusion. */
function calculerMetriques(exemples: Exemple[]): Metriques {
  // TODO 3 :
  //   - matrice_confusion[attendue][predite] = nombre de mails, avec les 7 CATEGORIES en lignes ET en colonnes (0 par défaut) ;
  //   - exactitude = mails bien classés / mails évalués ;
  //   - pour chaque catégorie c : support = mails attendus c ;
  //       precision = bien classés c / prédits c   (null si c n'a jamais été prédite) ;
  //       rappel    = bien classés c / attendus c  (null si support = 0).
  throw new Error("TODO 3 : calculer les métriques");
}

const { seuil, modele } = lireArguments(process.argv.slice(2));
const mails = chargerDataset();
const client = new Anthropic();

const exemples: Exemple[] = [];
const erreurs: ErreurEval[] = [];
const cout = { classifieur: 0, juge: 0 };

// TODO 2 : pour chaque mail, dans l'ordre du jeu de données :
//   - trier(client, mail, modele) ; une Anthropic.APIError → erreurs.push({ id, etape: "tri", raison }) et mail suivant
//     (une panne n'est PAS une mauvaise réponse : le mail sort des métriques) ;
//   - ajouter le coût de l'appel à cout.classifieur (coutAppel(modele, tri.usage)), même si le résultat est une erreur ;
//   - résultat { erreur } → erreurs.push({ id, etape: "tri", raison }) et mail suivant ;
//   - juger(client, mail, tri.resume) ; coût dans cout.juge ; un échec du juge (erreur ou APIError) → erreurs
//     avec etape "juge", et score_resume / justification à null (le classement compte quand même) ;
//   - exemples.push({ id, attendue: mail.categorie, predite, resume, score_resume, justification }).

// TODO 4 :
//   - aucun exemple évalué → message sur stderr, code de sortie 1 ;
//   - construire le ResultatEval (voir l'énoncé) : métriques, resumes (score_moyen, distribution de "1" à "5"),
//     cout (classifieur, juge, total), seuil, reussi (exactitude >= seuil, null sans seuil), erreurs, exemples ;
//   - écrire out/eval.json (JSON.stringify(resultat, null, 2)) et out/eval.md (rapportMarkdown(resultat)) avec ecrireFichier ;
//   - afficher un résumé sur stdout (exactitude, score moyen des résumés, coût) ;
//   - exactitude sous le seuil → message sur stderr, code de sortie CODE_SOUS_SEUIL.
throw new Error("TODO 2 : écrire la boucle d'évaluation");
