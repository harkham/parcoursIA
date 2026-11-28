/**
 * Exercice 09 — Assistant RH
 * Énoncé : modules/09-rag-documents/exercice.md (ou dans la plateforme : pnpm dev)
 *
 * Lancer pour de vrai : pnpm ex 09 -- "Combien est remboursé un trajet en voiture personnelle ?"
 * Vérifier            : pnpm verify 09
 *
 * Le chargement et le découpage des documents (data/docs/*.md), la tokenisation et l'affichage
 * de la recherche sont fournis par ./docs.ts : tu n'as pas à y toucher.
 */
import Anthropic from "@anthropic-ai/sdk";
import { afficherResultats, chargerMorceaux, tokeniser, type Morceau, type Resultat } from "./docs";

const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5";
const K1 = 1.2; // saturation : au-delà de quelques occurrences, un terme de plus n'ajoute presque rien
const B = 0.75; // normalisation par la longueur : un morceau long est pénalisé
const TOP_K = 3; // nombre maximal de morceaux envoyés à Claude
const SCORE_MIN = 4.0; // en dessous de ce score BM25, un morceau n'est pas jugé pertinent

const SYSTEM = `Tu es l'assistant RH de Cordée, boutique en ligne de matériel d'escalade et de randonnée basée à Annecy (40 salariés). Tu réponds aux questions des salariés sur les règles internes de l'entreprise.
- Réponds uniquement à partir des documents fournis dans le message, jamais à partir de tes connaissances générales sur le droit du travail.
- Certains documents peuvent être hors sujet : ignore-les.
- Si les documents ne permettent pas de répondre, dis-le clairement (« Je ne trouve pas la réponse dans la documentation RH. ») et propose de contacter le service RH. N'invente jamais un montant, un délai ou une règle.
- Tutoie la personne, comme c'est l'usage chez Cordée. Réponds en quelques phrases, sans titre.`;

/** Index BM25 : construit une fois (indexation), interrogé à chaque question (recherche). */
class IndexBM25 {
  constructor(private readonly morceaux: Morceau[]) {
    // TODO 1a : indexer les morceaux (les termes d'un morceau sont dans morceau.tokens) :
    //   - pour chaque morceau, le nombre d'occurrences de chaque terme (tf) : une Map<string, number> par morceau ;
    //   - pour chaque terme, le nombre de morceaux qui le contiennent (df) ;
    //   - la longueur moyenne d'un morceau, en nombre de termes (avgdl).
  }

  /** Les morceaux de score > 0, du plus pertinent au moins pertinent (à score égal : ordre des morceaux). */
  rechercher(question: string): Resultat[] {
    // TODO 1b : le score BM25 de chaque morceau, avec les termes DISTINCTS de tokeniser(question) :
    //   idf(t)   = ln(1 + (N - df(t) + 0.5) / (df(t) + 0.5))                 N = nombre de morceaux
    //   score(d) = Σ idf(t) × tf × (K1 + 1) / (tf + K1 × (1 - B + B × |d| / avgdl))   |d| = nombre de termes de d
    //   Garde les morceaux de score > 0 ({ morceau, score }) et trie-les par score décroissant.
    throw new Error("TODO 1 : écrire l'index BM25 (constructeur et rechercher)");
  }
}

/** Les morceaux à envoyer à Claude. */
function selectionner(resultats: Resultat[]): Morceau[] {
  // TODO 2 : garder les résultats dont le score est >= SCORE_MIN, au plus TOP_K, et renvoyer leurs morceaux.
  //          S'il n'en reste que 1 ou 2, on n'en ajoute pas d'autres pour arriver à 3.
  throw new Error("TODO 2 : appliquer le seuil et garder les TOP_K meilleurs morceaux");
}

/** Le contenu du message user : un bloc document par morceau, puis la question. */
function construireContenu(morceaux: Morceau[], question: string): Anthropic.ContentBlockParam[] {
  // TODO 3a : pour chaque morceau, un bloc document :
  //   { type: "document", source: { type: "text", media_type: "text/plain", data: morceau.texte },
  //     title: morceau.titre, citations: { enabled: true } }
  //   puis, en dernier, un bloc { type: "text", text: question }.
  throw new Error("TODO 3 : construire les blocs document et la question");
}

/** Affiche la réponse, puis la section Sources construite à partir des citations. */
function afficherReponse(response: Anthropic.Message, envoyes: Morceau[]) {
  // TODO 4 :
  //   - la réponse : le texte de TOUS les blocs text, recollés sans séparateur (avec les citations,
  //     une même phrase peut être coupée en plusieurs blocs) ;
  //   - une ligne vide, puis « Sources : » et une ligne par citation distincte (même document_index, même extrait),
  //     dans l'ordre d'apparition :  - <document_title> : « <cited_text> »
  //     (document_title absent → envoyes[document_index].titre ; espaces multiples et sauts de ligne de l'extrait → un espace)
  //   - aucune citation → la ligne « Sources : aucune citation ».
  throw new Error("TODO 4 : afficher la réponse et ses sources");
}

const question = process.argv.slice(2).join(" ").trim();
if (!question) {
  console.error('Usage : pnpm ex 09 -- "Combien est remboursé un trajet en voiture personnelle ?"');
  process.exit(1);
}

// 1. Recherche : BM25 sur les sections des documents RH.
const index = new IndexBM25(chargerMorceaux());
const resultats = index.rechercher(question);
afficherResultats(resultats);

// 2. Sélection : rien de pertinent → on ne dérange pas Claude, il risquerait d'inventer.
const selection = selectionner(resultats);
if (selection.length === 0) {
  console.log(
    "Je ne trouve aucun document sur ce sujet dans la documentation RH. Pose ta question au service RH (rh@cordee.example).",
  );
  process.exit(0);
}

// 3. Génération.
const client = new Anthropic();
// TODO 3b : appeler Claude (model, max_tokens, system, un seul message user dont le contenu est
//           construireContenu(selection, question)). Pas de output_config.format : incompatible avec les citations.
//   - stop_reason "max_tokens" → message sur stderr, code de sortie 2 ;
//   - stop_reason "refusal"    → message sur stderr (response.stop_details?.explanation), code de sortie 3 ;
//   - sinon                    → afficherReponse(response, selection).
throw new Error("TODO 3 : appeler Claude avec les documents");
