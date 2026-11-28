"""
Exemple 13 — un client MCP avec le SDK officiel : connexion stdio, découverte des trois primitives,
lecture d'une ressource, prompt, appel d'outil (réussi puis refusé), conversion au format Claude, fermeture.
Aucun appel à l'API Claude : on regarde ce que l'agent recevrait du serveur.

Lancer : pnpm example 13 client-sdk --py
"""
import asyncio
import json
import sys
from pathlib import Path

from anthropic.types import ToolParam
from mcp import Client, StdioServerParameters
from mcp.types import TextResourceContents

# Chemin résolu depuis CE fichier : ça marche quel que soit le dossier courant.
SERVEUR = Path(__file__).resolve().with_name("serveur-boutiques.py")


async def main() -> None:
    parametres = StdioServerParameters(command=sys.executable, args=[str(SERVEUR)])
    # La sortie du bloc ferme la connexion : fin de stdin pour le serveur, puis attente de sa fin.
    async with Client(parametres) as mcp:
        # Le client Python 2.x sonde d'abord server/discover : face à un serveur Python 2.x,
        # il parle la révision 2026-07-28 (sans initialize) ; sinon, il revient à la poignée de main.
        print("Serveur :", mcp.server_info, "| protocole :", mcp.protocol_version)

        # 1. Découverte : ce que le serveur expose.
        outils = (await mcp.list_tools()).tools
        ressources = (await mcp.list_resources()).resources
        prompts = (await mcp.list_prompts()).prompts
        print("\nOutils     :", ", ".join(o.name for o in outils))
        print("Ressources :", ", ".join(f"{r.uri} ({r.mime_type})" for r in ressources))
        print("Prompts    :", ", ".join(f"{p.name}({', '.join(a.name for a in p.arguments or [])})" for p in prompts))

        # 2. Les outils au format de l'API Claude : c'est ce que ton agent passera dans `tools`.
        outils_claude: list[ToolParam] = [
            {"name": o.name, "description": o.description or "", "input_schema": o.input_schema} for o in outils
        ]
        print("\nAu format Claude :", json.dumps(outils_claude, indent=2, ensure_ascii=False))

        # 3. Une ressource : du contenu que l'APPLICATION choisit de mettre en contexte.
        ressource = await mcp.read_resource("cordee://boutiques")
        print("\nRessource lue :\n" + "\n".join(c.text for c in ressource.contents if isinstance(c, TextResourceContents)))

        # 4. Un prompt : un gabarit rempli par le serveur, que l'UTILISATEUR choisit.
        prompt = await mcp.get_prompt("preparer_visite", {"magasin": "chamonix"})
        print("\nPrompt obtenu :", [(m.role, m.content.model_dump(exclude_none=True)) for m in prompt.messages])

        # 5. Des appels d'outils : un succès, puis un argument hors schéma (erreur d'outil, pas exception).
        ok = await mcp.call_tool("horaires_magasin", {"magasin": "annecy"})
        print("\nAppel réussi :", ok.model_dump(exclude_none=True, by_alias=True))
        refuse = await mcp.call_tool("horaires_magasin", {"magasin": "lyon"})
        print("Appel refusé :", refuse.model_dump(exclude_none=True, by_alias=True))
    print("\nConnexion fermée.")


asyncio.run(main())
