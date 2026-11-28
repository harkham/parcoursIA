/**
 * Exemple 03 — Classification robuste d'avis clients
 *
 * Montre le motif à utiliser pour un traitement par lot : messages.create + output_config.format,
 * stop_reason lu AVANT le JSON, validation par le même schéma Zod (contraintes que l'API ne garantit pas),
 * puis une règle métier. Un avis qui pose problème est signalé, le lot continue.
 *
 * Lancer : pnpm example 03 classification-robuste
 */
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";

// Sonnet 5.5 par défaut ; --modele opus|haiku change de modèle via CLAUDE_MODEL.
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5";

const Analyse = z.object({
  sentiment: z.enum(["positif", "neutre", "negatif"]).describe("Tonalité générale de l'avis."),
  note: z.number().int().min(1).max(5).describe("Note sur 5 que l'avis laisse deviner."),
  sujets: z
    .array(z.enum(["produit", "livraison", "prix", "service_client", "site"]))
    .describe("Les sujets abordés, sans doublon."),
  a_traiter: z.boolean().describe("true si un conseiller doit répondre ou agir."),
});
type Analyse = z.infer<typeof Analyse>;
const FORMAT = zodOutputFormat(Analyse); // calculé une fois, réutilisé pour chaque avis

const AVIS = [
  "Baudrier Grand Roc reçu en 48 h, très confortable en grande voie. Je recommande !",
  "Tente correcte mais un arceau est arrivé fendu, et personne ne répond à mes mails depuis une semaine.",
  "Prix dans la moyenne, rien à signaler.",
];

type Resultat = { ok: true; analyse: Analyse } | { ok: false; raison: string };

const client = new Anthropic();

async function analyser(avis: string): Promise<Resultat> {
  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 16000,
    system: "Tu analyses des avis clients laissés sur le site de Cordée, boutique de matériel d'escalade et de randonnée.",
    messages: [{ role: "user", content: `<avis>\n${avis}\n</avis>` }],
    output_config: { format: FORMAT },
  });

  // 1. stop_reason d'abord : seul end_turn garantit un JSON complet et conforme au schéma.
  if (response.stop_reason === "refusal") return { ok: false, raison: "refus" };
  if (response.stop_reason === "max_tokens") return { ok: false, raison: "tronqué (max_tokens)" };

  // 2. Le JSON est dans le bloc text, après le bloc thinking.
  const texte = response.content.find((b): b is Anthropic.TextBlock => b.type === "text")?.text ?? "";
  let brut: unknown;
  try {
    brut = JSON.parse(texte);
  } catch {
    return { ok: false, raison: "le texte reçu n'est pas du JSON" };
  }

  // 3. Le même schéma valide côté client : note entre 1 et 5, que l'API ne vérifie pas.
  const resultat = Analyse.safeParse(brut);
  if (!resultat.success) return { ok: false, raison: resultat.error.issues.map((i) => `${i.path.join(".")} : ${i.message}`).join(" ; ") };

  // 4. La règle métier : un avis positif noté 1 ou 2 est incohérent.
  if (resultat.data.sentiment === "positif" && resultat.data.note <= 2) {
    return { ok: false, raison: "incohérent : sentiment positif mais note ≤ 2" };
  }
  return { ok: true, analyse: resultat.data };
}

try {
  for (const avis of AVIS) {
    const r = await analyser(avis);
    console.log(`« ${avis.slice(0, 50)}… »`);
    console.log(r.ok ? `   ${JSON.stringify(r.analyse)}` : `   à revoir par un humain : ${r.raison}`);
  }
} catch (err) {
  if (err instanceof Anthropic.APIError) {
    console.error(`Erreur de l'API (${err.status ?? "réseau"}) : ${err.message}`);
    process.exit(1);
  }
  throw err;
}
