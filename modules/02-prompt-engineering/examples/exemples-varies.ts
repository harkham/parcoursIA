/**
 * Exemple 02 — few-shot : un exemple unique face à trois exemples variés.
 * Deux nouveaux avis (un très court, un détaillé) reçoivent une réponse avec chaque version du prompt.
 * Avec un seul exemple, les réponses ont tendance à le copier (longueur, tournures) ; avec trois, elles s'adaptent.
 * Lancer : pnpm example 02 exemples-varies
 */
import Anthropic from "@anthropic-ai/sdk";
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5"; // --modele opus|haiku pour changer

const client = new Anthropic();

interface Exemple {
  avis: string;
  reponse: string;
  pourquoi: string;
}

const EXEMPLES: Exemple[] = [
  {
    avis: "★★☆☆☆ Sac à dos Crête 35 L. Bretelles qui glissent dès qu'on charge plus de 8 kg, dommage pour un sac de ce prix.",
    reponse:
      "Merci pour votre retour. Les bretelles du Crête se règlent aussi par le haut, grâce aux rappels de charge au-dessus des épaules : bien serrés, ils empêchent le glissement dès 6 ou 7 kg. Si le problème persiste, notre service client examinera votre sac sous garantie.",
    pourquoi: "Répond au problème précis avec une solution concrète, sans se justifier ni minimiser, et ouvre une porte.",
  },
  {
    avis: "★★★★★ Top.",
    reponse: "Merci beaucoup, et belles sorties avec votre frontale !",
    pourquoi: "Un avis d'un mot appelle une réponse d'une ligne : pas de paragraphe de remerciements.",
  },
  {
    avis: "★★★☆☆ Tente Refuge spacieuse et facile à monter seul, mais l'arceau central a pris du jeu après une nuit de vent fort. Je la garde quand même pour l'été.",
    reponse:
      "Merci pour cet avis détaillé, ravis que la Refuge vous plaise pour sa place et son montage. Un arceau qui prend du jeu n'est pas normal après une seule nuit : il est couvert par notre garantie de deux ans, et notre service client peut vous envoyer un arceau de remplacement. Pensez aussi à tendre les haubans côté vent, ils soulagent beaucoup l'arceau central.",
    pourquoi: "Reprend le positif et le négatif, propose la garantie sans attendre une réclamation, ajoute un conseil d'usage.",
  },
];

const NOUVEAUX_AVIS = [
  "★★★★★ Parfait.",
  "★★☆☆☆ Chaussons Grip achetés en 39 comme d'habitude, mais impossible de les enfiler. Il faut vraiment prendre une pointure au-dessus, c'est indiqué nulle part ! Je les ai renvoyés, retour gratuit au moins.",
];

function system(exemples: Exemple[]): string {
  const items = exemples
    .map((e) => `<exemple>\n<avis>\n${e.avis}\n</avis>\n<reponse>\n${e.reponse}\n</reponse>\n<pourquoi>\n${e.pourquoi}\n</pourquoi>\n</exemple>`)
    .join("\n");
  return `Tu rédiges les réponses publiques de Cordée, boutique de matériel d'escalade et de randonnée, aux avis laissés sur ses fiches produits. Elles sont lues par l'auteur de l'avis et par les futurs acheteurs. Nous vouvoyons toujours nos clients.

Voici des réponses que l'équipe juge réussies, chacune suivie d'une note qui explique pourquoi. Elles illustrent le ton attendu ; ce ne sont pas des modèles à recopier.

<exemples>
${items}
</exemples>

L'avis à traiter est entre <avis> et </avis>. Ta réponse est publiée telle quelle sous l'avis.`;
}

async function repondre(exemples: Exemple[], avis: string): Promise<string> {
  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 16000,
    output_config: { effort: "low" },
    system: system(exemples),
    messages: [{ role: "user", content: `<avis>\n${avis}\n</avis>\n\nRédige la réponse publique à cet avis.` }],
  });
  return response.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n");
}

for (const [titre, exemples] of [
  ["UN SEUL EXEMPLE (le long)", [EXEMPLES[2]]],
  ["TROIS EXEMPLES VARIÉS", EXEMPLES],
] as const) {
  console.log(`\n========== ${titre} ==========`);
  for (const avis of NOUVEAUX_AVIS) {
    const reponse = await repondre([...exemples], avis);
    console.log(`\nAvis    : ${avis}\nRéponse : ${reponse}\n(${reponse.split(/\s+/).length} mots)`);
  }
}
