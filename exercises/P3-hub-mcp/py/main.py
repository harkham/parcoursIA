"""
Projet P3 — Hub MCP d'entreprise
Guide du projet    : modules/P3-hub-mcp/cours.md
Cahier des charges : modules/P3-hub-mcp/exercice.md (grille d'évaluation incluse)

Sous-commandes imposées (options libres) :
  serveur                     le hub en stdio (rôle : variable HUB_ROLE, claude-code-dev par défaut)
  serveur --http [--port N]   le hub en HTTP streamable sur 127.0.0.1, jeton Bearer obligatoire
  agent "question"            l'agent client (HTTP + jeton du rôle agent-sav)
  eval                        le jeu d'évaluation de l'agent (eval/*.json)

Le dossier courant est exercises/P3-hub-mcp/ : lis data/… (lecture seule), écris dans out/….
En stdio, stdout appartient au protocole : logs sur stderr. Pour Claude Code, lance ce fichier
directement avec ../../.venv/bin/python (pnpm écrit un en-tête sur stdout).
Rappel : dans le SDK mcp 2.x, FastMCP s'appelle MCPServer (from mcp.server.mcpserver import MCPServer).
"""
import os
from mcp.server.mcpserver import MCPServer

MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")
NOM_SERVEUR = "hub-cordee"
Hub = MCPServer

raise NotImplementedError("TODO : concevoir et écrire le hub MCP et son agent client (voir le guide et le cahier des charges du projet P3)")
