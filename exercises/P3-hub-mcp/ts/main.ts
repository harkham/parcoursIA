/**
 * Projet P3 — Hub MCP d'entreprise
 * Guide du projet    : modules/P3-hub-mcp/cours.md
 * Cahier des charges : modules/P3-hub-mcp/exercice.md (grille d'évaluation incluse)
 *
 * Sous-commandes imposées (options libres) :
 *   serveur                     le hub en stdio (rôle : variable HUB_ROLE, claude-code-dev par défaut)
 *   serveur --http [--port N]   le hub en HTTP streamable sur 127.0.0.1, jeton Bearer obligatoire
 *   agent "question"            l'agent client (HTTP + jeton du rôle agent-sav)
 *   eval                        le jeu d'évaluation de l'agent (eval/*.json)
 *
 * Le dossier courant est exercises/P3-hub-mcp/ : lis data/… (lecture seule), écris dans out/….
 * En stdio, stdout appartient au protocole : logs sur stderr. Pour Claude Code, lance ce fichier
 * directement avec ../../node_modules/.bin/tsx (pnpm écrit un en-tête sur stdout).
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

export const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5";
export const SERVEUR = { name: "hub-cordee", version: "1.0.0" };
export type Hub = McpServer;

throw new Error("TODO : concevoir et écrire le hub MCP et son agent client (voir le guide et le cahier des charges du projet P3)");
