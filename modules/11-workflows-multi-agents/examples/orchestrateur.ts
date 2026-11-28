/**
 * Exemple 11 — orchestrateur-travailleurs : un modèle découpe le travail, d'autres l'exécutent, un dernier assemble.
 * Opus 5.5 planifie un guide d'achat (sortie structurée : les sections et leur consigne). Chaque section est
 * confiée à un travailleur Sonnet 5.5, en parallèle (trois à la fois au plus), puis Opus assemble le guide.
 * Contrairement à un workflow figé, c'est le modèle qui décide du découpage. Si le plan est inexploitable,
 * on se rabat sur un plan par défaut. Le coût est affiché par rôle.
 * Lancer : pnpm example 11 orchestrateur
 */
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5"; // --modele opus|haiku pour changer

const client = new Anthropic();
const SUJET = "S'équiper pour sa première via ferrata dans les Alpes";
const MAX_SECTIONS = 5;
const TARIFS: Record<string, [number, number]> = { "claude-opus-5-5": [4, 20], "claude-sonnet-5-5": [2, 10], "claude-haiku-5-5": [0.1, 0.5] };
const coutParRole: Record<string, number> = {};

function compter(role: string, modele: string, u: Anthropic.Usage) {
  coutParRole[role] = (coutParRole[role] ?? 0) + (u.input_tokens * TARIFS[modele][0] + u.output_tokens * TARIFS[modele][1]) / 1_000_000;
}

const texteDe = (r: Anthropic.Message) =>
  r.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n");

const Plan = z.object({ sections: z.array(z.object({ titre: z.string(), consigne: z.string() })) });
type Section = z.infer<typeof Plan>["sections"][number];

const PLAN_PAR_DEFAUT: Section[] = [
  { titre: "Le matériel indispensable", consigne: "Baudrier, longe spécifique via ferrata avec absorbeur, casque : à quoi sert chaque pièce." },
  { titre: "Bien choisir sa longe", consigne: "Pourquoi une longe via ferrata normée et pas deux sangles : le rôle de l'absorbeur d'énergie." },
  { titre: "Avant de partir", consigne: "Vérifications du matériel, conditions, accompagnement par un guide pour une première fois." },
];

/** 1. L'orchestrateur planifie. */
async function planifier(): Promise<Section[]> {
  try {
    const response = await client.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      system:
        "Tu es rédacteur en chef du blog de Cordée (matériel d'escalade et de randonnée). Découpe le guide demandé " +
        `en 3 à ${MAX_SECTIONS} sections indépendantes : un titre et une consigne précise pour le rédacteur de chaque section.`,
      output_config: { format: zodOutputFormat(Plan) },
      messages: [{ role: "user", content: `Guide d'achat : ${SUJET}` }],
    });
    compter("orchestrateur", MODEL, response.usage);
    const sections = response.parsed_output?.sections ?? [];
    // Le schéma ne borne pas la taille d'une liste : on la vérifie dans le code.
    if (sections.length >= 2) return sections.slice(0, MAX_SECTIONS);
  } catch (err) {
    if (err instanceof Anthropic.APIError) throw err;
  }
  console.log("(plan inexploitable : plan par défaut)");
  return PLAN_PAR_DEFAUT;
}

/** 2. Un travailleur rédige UNE section, sans voir les autres : c'est ce qui permet le parallélisme. */
async function rediger(section: Section): Promise<string> {
  const response = await client.messages.create({
    model: "claude-haiku-5-5", // travailleurs : le petit modèle suffit pour une sous-tâche ciblée
    max_tokens: 16000,
    system: "Tu rédiges une section d'un guide d'achat de Cordée : 80 à 120 mots, concret, tutoiement, sans marque ni prix.",
    messages: [{ role: "user", content: `Guide : ${SUJET}\nSection : ${section.titre}\nConsigne : ${section.consigne}` }],
  });
  compter("travailleurs", "claude-haiku-5-5", response.usage);
  return `## ${section.titre}\n\n${texteDe(response)}`;
}

/** Exécute les tâches, `limite` à la fois au plus, en gardant l'ordre. */
async function avecLimite<T, R>(elements: T[], limite: number, tache: (e: T) => Promise<R>): Promise<R[]> {
  const resultats: R[] = new Array(elements.length);
  let suivant = 0;
  const ouvrier = async () => {
    while (suivant < elements.length) {
      const i = suivant++;
      resultats[i] = await tache(elements[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limite, elements.length) }, ouvrier));
  return resultats;
}

const sections = await planifier();
console.log(`Plan : ${sections.map((s) => s.titre).join(" | ")}\n`);
const morceaux = await avecLimite(sections, 3, rediger);

/** 3. L'orchestrateur assemble : introduction, transitions, cohérence d'ensemble. */
const synthese = await client.messages.create({
  model: MODEL,
  max_tokens: 16000,
  system: "Tu assembles un guide d'achat du blog de Cordée : ajoute une courte introduction, harmonise le ton, supprime les redites. Garde les titres de section.",
  messages: [{ role: "user", content: `<sections>\n${morceaux.join("\n\n")}\n</sections>` }],
});
compter("orchestrateur", MODEL, synthese.usage);

console.log(texteDe(synthese));
console.log("\nCoût par rôle :");
for (const [role, cout] of Object.entries(coutParRole)) console.log(`  ${role.padEnd(14)} ${cout.toFixed(6)} $`);
