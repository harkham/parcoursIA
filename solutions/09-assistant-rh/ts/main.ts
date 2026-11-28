/**
 * Solution de référence — Exercice 09 (Assistant RH).
 * Essaie vraiment avant de lire ! pnpm verify 09 --solution pour la tester.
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
  /** Pour chaque morceau : terme → nombre d'occurrences (tf). */
  private readonly frequences: Map<string, number>[];
  /** Terme → nombre de morceaux qui le contiennent (df). */
  private readonly nbMorceauxAvec = new Map<string, number>();
  private readonly longueurMoyenne: number;

  constructor(private readonly morceaux: Morceau[]) {
    this.frequences = morceaux.map((morceau) => {
      const compte = new Map<string, number>();
      for (const terme of morceau.tokens) compte.set(terme, (compte.get(terme) ?? 0) + 1);
      return compte;
    });
    for (const compte of this.frequences) {
      for (const terme of compte.keys()) this.nbMorceauxAvec.set(terme, (this.nbMorceauxAvec.get(terme) ?? 0) + 1);
    }
    this.longueurMoyenne = morceaux.reduce((total, m) => total + m.tokens.length, 0) / morceaux.length;
  }

  /** Rareté d'un terme : élevée s'il n'apparaît que dans peu de morceaux. */
  private idf(terme: string): number {
    const N = this.morceaux.length;
    const df = this.nbMorceauxAvec.get(terme) ?? 0;
    return Math.log(1 + (N - df + 0.5) / (df + 0.5));
  }

  /** Les morceaux de score > 0, du plus pertinent au moins pertinent (à score égal : ordre des morceaux). */
  rechercher(question: string): Resultat[] {
    const termes = [...new Set(tokeniser(question))]; // chaque terme de la question compte une fois
    const resultats: Resultat[] = [];
    this.morceaux.forEach((morceau, i) => {
      const normalisation = 1 - B + (B * morceau.tokens.length) / this.longueurMoyenne;
      let score = 0;
      for (const terme of termes) {
        const tf = this.frequences[i].get(terme) ?? 0;
        if (tf > 0) score += (this.idf(terme) * tf * (K1 + 1)) / (tf + K1 * normalisation);
      }
      if (score > 0) resultats.push({ morceau, score });
    });
    return resultats.sort((a, b) => b.score - a.score); // tri stable : les ex æquo gardent leur ordre
  }
}

/** Les morceaux à envoyer : au-dessus du seuil, TOP_K au maximum. On ne complète jamais avec du hors sujet. */
function selectionner(resultats: Resultat[]): Morceau[] {
  return resultats
    .filter((r) => r.score >= SCORE_MIN)
    .slice(0, TOP_K)
    .map((r) => r.morceau);
}

/** Le contenu du message user : un bloc document par morceau, puis la question, en dernier. */
function construireContenu(morceaux: Morceau[], question: string): Anthropic.ContentBlockParam[] {
  const documents: Anthropic.DocumentBlockParam[] = morceaux.map((morceau) => ({
    type: "document",
    source: { type: "text", media_type: "text/plain", data: morceau.texte },
    title: morceau.titre, // repris dans chaque citation (document_title)
    citations: { enabled: true }, // sur tous les documents, ou sur aucun
  }));
  return [...documents, { type: "text", text: question }];
}

/** Affiche la réponse, puis une source par citation distincte, dans l'ordre d'apparition. */
function afficherReponse(response: Anthropic.Message, envoyes: Morceau[]) {
  // Avec les citations, la réponse arrive découpée en plusieurs blocs text : on les recolle tels quels.
  const blocs = response.content.filter((b): b is Anthropic.TextBlock => b.type === "text");
  console.log(blocs.map((b) => b.text).join("").trim());

  const sources = new Map<string, string>(); // clé : document + extrait, pour dédoublonner
  for (const bloc of blocs) {
    for (const citation of bloc.citations ?? []) {
      // Ces trois types de citations désignent un bloc document de la requête (document_index).
      if (
        citation.type !== "char_location" &&
        citation.type !== "page_location" &&
        citation.type !== "content_block_location"
      ) {
        continue;
      }
      const titre = citation.document_title ?? envoyes[citation.document_index]?.titre ?? "document sans titre";
      const extrait = citation.cited_text.replace(/\s+/g, " ").trim();
      const cle = `${citation.document_index}|${extrait}`;
      if (!sources.has(cle)) sources.set(cle, `- ${titre} : « ${extrait} »`);
    }
  }

  if (sources.size === 0) {
    console.log("\nSources : aucune citation");
    return;
  }
  console.log("\nSources :");
  for (const ligne of sources.values()) console.log(ligne);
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

// 3. Génération : les morceaux en blocs document avec citations, puis la question.
const client = new Anthropic();
const response = await client.messages.create({
  model: MODEL,
  max_tokens: 16000,
  system: SYSTEM,
  messages: [{ role: "user", content: construireContenu(selection, question) }],
});

if (response.stop_reason === "max_tokens") {
  console.error("Réponse tronquée (max_tokens atteint) : relance avec une question plus précise.");
  process.exit(2);
}
if (response.stop_reason === "refusal") {
  const raison = response.stop_details?.explanation ?? "aucune explication fournie";
  console.error(`Claude a refusé de répondre (${raison}). Pose ta question au service RH.`);
  process.exit(3);
}

// 4. Affichage : la réponse, puis les sources tirées des citations.
afficherReponse(response, selection);
