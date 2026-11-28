/**
 * Exemple 13 — le connecteur MCP de l'API (bêta) : c'est l'API Claude qui se connecte au serveur MCP.
 * Pas de client MCP dans ton programme, pas de boucle d'outils : la réponse contient déjà les blocs
 * mcp_tool_use / mcp_tool_result et la réponse finale.
 *
 * Seuls les serveurs DISTANTS, joignables par URL depuis Internet, sont possibles : l'URL par défaut
 * ci-dessous est fictive. Pour un vrai essai, expose un serveur MCP en HTTPS et définis CORDEE_MCP_URL
 * (et CORDEE_MCP_JETON s'il exige un jeton). Sans cela, l'API renverra une erreur de connexion au serveur.
 *
 * Lancer : pnpm example 13 connecteur-api --mock   (faux serveur : réponse texte générique)
 */
import Anthropic from "@anthropic-ai/sdk";
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5"; // --modele opus|haiku pour changer

const URL_MCP = process.env.CORDEE_MCP_URL ?? "https://mcp.cordee.example/mcp";
const JETON = process.env.CORDEE_MCP_JETON;

const client = new Anthropic();

const response = await client.beta.messages.create({
  model: MODEL,
  max_tokens: 16000,
  betas: ["mcp-client-2025-11-20"],
  // 1. Le serveur : une URL, un nom, et le jeton que l'API présentera au serveur.
  mcp_servers: [{ type: "url", url: URL_MCP, name: "catalogue-cordee", ...(JETON ? { authorization_token: JETON } : {}) }],
  // 2. Le toolset qui référence ce serveur. Liste blanche : tout désactivé par défaut, sauf deux outils.
  tools: [
    {
      type: "mcp_toolset",
      mcp_server_name: "catalogue-cordee",
      default_config: { enabled: false },
      configs: { rechercher_produits: { enabled: true }, verifier_stock: { enabled: true } },
    },
  ],
  messages: [{ role: "user", content: "Avez-vous des cordes de 70 m en stock à Chamonix ?" }],
});

for (const block of response.content) {
  if (block.type === "mcp_tool_use") {
    console.log(`[mcp_tool_use] ${block.server_name}.${block.name} ${JSON.stringify(block.input)}`);
  } else if (block.type === "mcp_tool_result") {
    const texte = typeof block.content === "string" ? block.content : block.content.map((b) => b.text).join("");
    console.log(`[mcp_tool_result] is_error=${block.is_error} ${texte.slice(0, 120)}`);
  } else if (block.type === "text") {
    console.log(block.text);
  }
}
console.log(`\nstop_reason : ${response.stop_reason}`);
