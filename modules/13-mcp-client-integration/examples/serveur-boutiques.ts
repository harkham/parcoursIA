/**
 * Exemple 13 — un petit serveur MCP avec les trois primitives : un outil, une ressource, un prompt.
 * Il sert aux deux clients d'exemple ; lancé seul, il attend des messages (Ctrl+D pour quitter).
 *
 *   - par défaut : transport stdio (lancé par client-sdk) ;
 *   - si MCP_HTTP_PORT est défini : transport HTTP streamable sur http://127.0.0.1:<port>/mcp,
 *     protégé par un jeton (en-tête Authorization: Bearer <MCP_JETON>) ; lancé par client-http.
 *
 * Voir : pnpm example 13 client-sdk   et   pnpm example 13 client-http
 */
import { randomUUID, timingSafeEqual } from "node:crypto";
import http from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";

const BOUTIQUES = {
  annecy: { nom: "Boutique d'Annecy", horaires: "du mardi au samedi, 10 h – 19 h (samedi dès 9 h 30)" },
  chamonix: { nom: "Boutique de Chamonix", horaires: "tous les jours, 9 h – 19 h 30 (dimanche 9 h – 18 h)" },
};

const FICHE_BOUTIQUES = `# Les boutiques Cordée

- Annecy : atelier de ressemelage, essai des chaussons sur un pan d'escalade, retrait des commandes web.
- Chamonix : location de matériel d'alpinisme, conseils sur les conditions en montagne.
- Les deux boutiques reprennent les retours sous 30 jours (sauf équipements de protection utilisés).`;

/** Un McpServer ne se connecte qu'à un transport : en HTTP, on en crée un par session. */
function creerServeur(): McpServer {
  const server = new McpServer({ name: "boutiques-cordee", version: "1.0.0" });

  server.registerTool(
    "horaires_magasin",
    {
      description: "Horaires d'ouverture d'une boutique Cordée (Annecy ou Chamonix).",
      inputSchema: { magasin: z.enum(["annecy", "chamonix"]).describe("Boutique concernée.") },
      annotations: { readOnlyHint: true },
    },
    async ({ magasin }) => ({
      content: [{ type: "text", text: `${BOUTIQUES[magasin].nom} : ${BOUTIQUES[magasin].horaires}` }],
    }),
  );

  server.registerResource(
    "boutiques",
    "cordee://boutiques",
    { title: "Les boutiques Cordée", description: "Services proposés dans chaque boutique.", mimeType: "text/markdown" },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: FICHE_BOUTIQUES }] }),
  );

  server.registerPrompt(
    "preparer_visite",
    {
      description: "Aide un client à préparer sa visite dans une boutique.",
      argsSchema: { magasin: z.string().describe("annecy ou chamonix") },
    },
    ({ magasin }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Je compte passer à la boutique de ${magasin}. Quand est-elle ouverte, et que puis-je y faire ?`,
          },
        },
      ],
    }),
  );
  return server;
}

/** Compare le jeton en temps constant (une comparaison de chaînes classique laisse fuiter des indices de temps). */
function jetonValide(entete: string | undefined, jeton: string): boolean {
  const attendu = Buffer.from(`Bearer ${jeton}`);
  const recu = Buffer.from(entete ?? "");
  return recu.length === attendu.length && timingSafeEqual(recu, attendu);
}

const port = process.env.MCP_HTTP_PORT;
if (!port) {
  console.error("[boutiques] serveur MCP prêt (stdio)");
  await creerServeur().connect(new StdioServerTransport());
} else {
  const jeton = process.env.MCP_JETON;
  if (!jeton) {
    console.error("[boutiques] MCP_JETON manquant : un serveur HTTP ne démarre pas sans authentification.");
    process.exit(1);
  }
  const sessions = new Map<string, StreamableHTTPServerTransport>();

  http
    .createServer(async (req, res) => {
      if (req.url !== "/mcp") return void res.writeHead(404).end();
      // 0. Anti « DNS rebinding » : un serveur local n'accepte que les requêtes adressées à 127.0.0.1 / localhost.
      if (req.headers.host !== `127.0.0.1:${port}` && req.headers.host !== `localhost:${port}`) {
        return void res.writeHead(403).end();
      }
      // 1. Authentification AVANT tout traitement MCP.
      if (!jetonValide(req.headers.authorization, jeton)) {
        res.writeHead(401, { "Content-Type": "application/json", "WWW-Authenticate": "Bearer" });
        return void res.end(JSON.stringify({ error: "jeton manquant ou invalide" }));
      }
      // 2. Session : l'en-tête Mcp-Session-Id désigne le transport ouvert lors de l'initialize.
      const id = req.headers["mcp-session-id"];
      let transport = typeof id === "string" ? sessions.get(id) : undefined;
      if (!transport) {
        if (id) return void res.writeHead(404).end(); // session inconnue ou expirée : le client doit recommencer
        const nouveau = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: (sid) => void sessions.set(sid, nouveau),
        });
        nouveau.onclose = () => void (nouveau.sessionId && sessions.delete(nouveau.sessionId));
        await creerServeur().connect(nouveau);
        transport = nouveau;
      }
      // 3. Le transport traite la requête : POST (messages), GET (flux SSE), DELETE (fin de session).
      await transport.handleRequest(req, res);
    })
    .listen(Number(port), "127.0.0.1", () => console.error(`[boutiques] écoute sur http://127.0.0.1:${port}/mcp`));
}
