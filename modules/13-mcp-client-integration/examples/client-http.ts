/**
 * Exemple 13 — un serveur MCP distant : transport HTTP streamable et authentification par jeton.
 *
 * Lance serveur-boutiques en mode HTTP (port libre, jeton aléatoire), puis :
 *   1. une requête sans jeton → 401 ;
 *   2. une session MCP avec le jeton (en-tête Authorization), outils listés et appelés ;
 *   3. la fin de session (DELETE), puis l'arrêt du serveur.
 *
 * Lancer : pnpm example 13 client-http
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import net from "node:net";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

function portLibre(): Promise<number> {
  return new Promise((resolve) => {
    const srv = net.createServer().listen(0, "127.0.0.1", () => {
      const { port } = srv.address() as net.AddressInfo;
      srv.close(() => resolve(port));
    });
  });
}

const JETON = randomBytes(24).toString("hex"); // en vrai : un secret stocké hors du code (variable d'environnement, coffre)
const port = await portLibre();
const url = new URL(`http://127.0.0.1:${port}/mcp`);

// Environnement minimal pour le serveur : ce dont il a besoin, rien de plus (pas notre clé API).
const serveur = spawn(
  process.execPath,
  ["--import", import.meta.resolve("tsx"), fileURLToPath(new URL("./serveur-boutiques.ts", import.meta.url))],
  { env: { PATH: process.env.PATH ?? "", MCP_HTTP_PORT: String(port), MCP_JETON: JETON }, stdio: ["ignore", "inherit", "pipe"] },
);
serveur.stderr.setEncoding("utf8");
await new Promise<void>((resolve, reject) => {
  serveur.stderr.on("data", (d: string) => {
    process.stderr.write(d);
    if (d.includes("écoute")) resolve();
  });
  serveur.on("exit", () => reject(new Error("le serveur s'est arrêté au démarrage")));
});

try {
  // 1. Sans jeton : le serveur refuse avant même de lire le message MCP.
  const sansJeton = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  console.log(`1. Sans jeton : HTTP ${sansJeton.status} ${await sansJeton.text()}`);

  // 2. Avec le jeton : le transport l'ajoute à CHAQUE requête HTTP de la session.
  const transport = new StreamableHTTPClientTransport(url, {
    requestInit: { headers: { Authorization: `Bearer ${JETON}` } },
  });
  const client = new Client({ name: "exemple-client-http", version: "1.0.0" });
  await client.connect(transport); // POST initialize → le serveur répond avec l'en-tête Mcp-Session-Id
  console.log(`2. Session ouverte : Mcp-Session-Id = ${transport.sessionId}`);
  const { tools } = await client.listTools();
  console.log("   Outils :", tools.map((t) => t.name).join(", "));
  const resultat = await client.callTool({ name: "horaires_magasin", arguments: { magasin: "chamonix" } });
  console.log("   Résultat :", JSON.stringify(resultat.content));

  // 3. Fin de session explicite (DELETE /mcp avec l'en-tête Mcp-Session-Id), puis fermeture du client.
  await transport.terminateSession();
  await client.close();
  console.log("3. Session terminée.");
} finally {
  serveur.kill(); // quoi qu'il arrive, on n'abandonne pas le serveur
}
