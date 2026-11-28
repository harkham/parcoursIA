/**
 * Exemple 11 — évaluateur-optimiseur : un rédacteur écrit, un évaluateur juge, le rédacteur corrige.
 * Le rédacteur écrit la description d'une corde pour le site ; l'évaluateur vérifie trois critères
 * (exactitude par rapport à la fiche technique, longueur, ton) en sortie structurée. Tant qu'un critère
 * échoue, ses corrections repartent au rédacteur, dans la même conversation. Trois tours au plus.
 * Lancer : pnpm example 11 evaluateur-optimiseur
 */
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";

const client = new Anthropic();
const MODELE = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5"; // --modele opus|haiku pour changer
const MAX_TOURS = 3;

const FICHE = `Corde dynamique Arête 9,5 mm × 70 m — simple, double et jumelée.
Poids : 58 g/m. Traitement déperlant gaine et âme (norme UIAA Water Repellent). Chutes UIAA : 7.
Marquage du milieu. Usages : grandes voies, terrain d'aventure, falaise. Prix : 229 €.`;

const CONSIGNES = `Tu rédiges les descriptions produits du site de Cordée (matériel d'escalade, Annecy).
Entre 60 et 90 mots, un seul paragraphe, ton chaleureux et concret, tutoiement. Uniquement des faits de la fiche fournie.`;

const Evaluation = z.object({
  criteres: z.object({ exactitude: z.boolean(), longueur: z.boolean(), ton: z.boolean() }),
  corrections: z.array(z.string()),
});

const texteDe = (r: Anthropic.Message) =>
  r.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n");

/** L'évaluateur : un appel séparé, avec SES consignes. Il ne voit ni la conversation du rédacteur ni son raisonnement. */
async function evaluer(description: string): Promise<z.infer<typeof Evaluation> | null> {
  try {
    const response = await client.messages.parse({
      model: MODELE,
      max_tokens: 16000,
      system:
        "Tu évalues une description produit par rapport à sa fiche technique et aux consignes de rédaction. " +
        "exactitude : chaque fait figure dans la fiche, rien n'est inventé. longueur : 60 à 90 mots. ton : chaleureux, tutoiement. " +
        "corrections : une consigne précise par critère non respecté, liste vide sinon.",
      output_config: { format: zodOutputFormat(Evaluation) },
      messages: [
        {
          role: "user",
          content: `<consignes>\n${CONSIGNES}\n</consignes>\n<fiche>\n${FICHE}\n</fiche>\n<description>\n${description}\n</description>`,
        },
      ],
    });
    return response.parsed_output; // null sur un refus
  } catch (err) {
    if (err instanceof Anthropic.APIError) throw err;
    return null; // sortie inexploitable
  }
}

// Le rédacteur garde sa conversation : les corrections arrivent comme un nouveau message user.
const messages: Anthropic.MessageParam[] = [
  { role: "user", content: `<fiche>\n${FICHE}\n</fiche>\n\nRédige la description de ce produit.` },
];
let description = "";

for (let tour = 1; tour <= MAX_TOURS; tour++) {
  const response = await client.messages.create({ model: MODELE, max_tokens: 16000, system: CONSIGNES, messages });
  if (response.stop_reason !== "end_turn") {
    console.log(`Arrêt : stop_reason ${response.stop_reason}`);
    break;
  }
  description = texteDe(response);
  console.log(`\n── Version ${tour} (${description.split(/\s+/).length} mots)\n${description}`);

  const evaluation = await evaluer(description);
  if (!evaluation) {
    console.log("\nÉvaluation inexploitable : on garde cette version, à relire par un humain.");
    break;
  }
  console.log(`Évaluation : ${JSON.stringify(evaluation.criteres)}`);
  if (Object.values(evaluation.criteres).every(Boolean)) {
    console.log("✔ Tous les critères sont respectés.");
    break;
  }
  if (tour === MAX_TOURS) {
    console.log(`Plafond de ${MAX_TOURS} tours atteint : la dernière version part en relecture humaine.`);
    break;
  }
  messages.push({ role: "assistant", content: response.content }); // la réponse complète, thinking compris
  messages.push({
    role: "user",
    content: `Corrige ta description selon ces remarques :\n${evaluation.corrections.map((c) => `- ${c}`).join("\n")}`,
  });
}
