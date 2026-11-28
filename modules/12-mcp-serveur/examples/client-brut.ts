/**
 * Exemple 12 — un client MCP « à la main », sans SDK : pour voir le protocole tel qu'il passe sur le fil.
 *
 * Il lance le serveur serveur-horaires.ts comme le ferait Claude Code (un processus enfant),
 * puis lui envoie des messages JSON-RPC sur stdin, une ligne par message, et affiche tout :
 * poignée de main, liste des outils, appels réussis, erreur d'outil, erreur de protocole, fermeture.
 *
 * Lancer : pnpm example 12 client-brut
 */
import { spawn } from "node:child_process";
import readline from "node:readline";

// Le serveur est un programme comme un autre : ici, node + tsx sur le fichier voisin.
// Son stderr est hérité : ses logs s'affichent dans le terminal sans gêner le protocole.
const serveur = spawn(process.execPath, ["--import", "tsx", "serveur-horaires.ts"], {
  stdio: ["pipe", "pipe", "inherit"],
});

// Chaque ligne de stdout est un message JSON-RPC. On associe les réponses aux requêtes par leur id.
const enAttente = new Map<number, (message: any) => void>();
readline.createInterface({ input: serveur.stdout }).on("line", (ligne) => {
  const message = JSON.parse(ligne);
  console.log(`← ${JSON.stringify(message, null, 2)}\n`);
  enAttente.get(message.id)?.(message);
  enAttente.delete(message.id);
});

let prochainId = 1;

function envoyer(message: object) {
  console.log(`→ ${JSON.stringify(message)}\n`);
  serveur.stdin.write(JSON.stringify(message) + "\n"); // une ligne = un message
}

/** Requête : porte un id, attend une réponse. */
function requete(method: string, params?: object): Promise<any> {
  const id = prochainId++;
  const reponse = new Promise((resolve, reject) => {
    enAttente.set(id, resolve);
    setTimeout(() => reject(new Error(`pas de réponse à ${method}`)), 10_000).unref();
  });
  envoyer({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) });
  return reponse;
}

/** Notification : pas d'id, pas de réponse. */
function notifier(method: string) {
  envoyer({ jsonrpc: "2.0", method });
}

console.log("=== 1. Poignée de main ===\n");
await requete("initialize", {
  protocolVersion: "2025-11-25",
  capabilities: {},
  clientInfo: { name: "client-brut", version: "1.0.0" },
});
notifier("notifications/initialized");

console.log("=== 2. Découverte des outils ===\n");
await requete("tools/list");

console.log("=== 3. Appel réussi ===\n");
await requete("tools/call", { name: "horaires_magasin", arguments: { magasin: "annecy", jour: "samedi" } });

console.log("=== 4. Erreur d'OUTIL : argument hors schéma (réponse normale, isError: true) ===\n");
await requete("tools/call", { name: "horaires_magasin", arguments: { magasin: "lyon" } });

console.log("=== 5. Erreur de PROTOCOLE : méthode inconnue (champ error, code -32601) ===\n");
await requete("outils/lister");

console.log("=== 6. Fin de session : on ferme stdin, le serveur s'arrête ===\n");
serveur.stdin.end();
serveur.on("close", (code) => console.log(`serveur terminé (code ${code})`));
