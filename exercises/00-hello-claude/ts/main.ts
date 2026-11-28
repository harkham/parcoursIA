/**
 * Exercice 00 — Hello Claude
 * Énoncé : modules/00-demarrage/exercice.md (ou dans la plateforme : pnpm dev)
 *
 * Lancer pour de vrai : pnpm ex 00 -- "Ta question"
 * Vérifier            : pnpm verify 00
 */
import Anthropic from "@anthropic-ai/sdk";

// Sonnet 5.5 par défaut ; `pnpm ex 00 --modele opus|haiku -- "…"` change de modèle via CLAUDE_MODEL.
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5";
// Tarifs en $ par million de tokens (entrée, sortie), selon le modèle utilisé.
const TARIFS: Record<string, [number, number]> = {
    "claude-opus-5-5": [4, 20],
    "claude-sonnet-5-5": [2, 10],
    "claude-haiku-5-5": [0.1, 0.5],
};
const [PRIX_ENTREE_PAR_MTOK, PRIX_SORTIE_PAR_MTOK] = TARIFS[MODEL] ?? TARIFS["claude-sonnet-5-5"];

const question = process.argv.slice(2).join(" ").trim();
if (!question) {
    console.error('Usage : pnpm ex 00 -- "Ta question"');
    process.exit(1);
}
const client = new Anthropic(); // lit ANTHROPIC_API_KEY dans l'environnement

const response = await client.messages.create({
    model: MODEL,
    max_tokens: 16000,
    messages: [{ role: "user", content: question }],
});

for (const block of response.content) {
    if (block.type === "text") console.log(block.text);
}

const cout = (response.usage.input_tokens * PRIX_ENTREE_PAR_MTOK + response.usage.output_tokens * PRIX_SORTIE_PAR_MTOK) / 1_000_000;
console.log(`[tokens] entrée=${response.usage.input_tokens} sortie=${response.usage.output_tokens} coût=${cout.toFixed(6)}$`);

