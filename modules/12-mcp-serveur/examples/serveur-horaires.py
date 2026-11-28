"""
Exemple 12 — le plus petit serveur MCP utile : les horaires des boutiques Cordée.

C'est un serveur stdio : lancé seul, il attend des messages JSON-RPC sur stdin (Ctrl+D pour quitter).
Pour le voir travailler, lance le client qui l'interroge et affiche chaque message :
  pnpm example 12 client-brut --py
Pour le brancher à Claude Code : voir la section « Brancher le serveur à Claude Code » du cours.
"""
import sys
from typing import Annotated, Literal

from mcp.server.mcpserver import MCPServer
from mcp.types import ToolAnnotations
from pydantic import Field

Jour = Literal["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]

HORAIRES: dict[str, dict] = {
    "annecy": {
        "nom": "Boutique d'Annecy",
        "semaine": {
            "lundi": "fermé",
            "mardi": "10 h – 19 h",
            "mercredi": "10 h – 19 h",
            "jeudi": "10 h – 19 h",
            "vendredi": "10 h – 19 h",
            "samedi": "9 h 30 – 19 h",
            "dimanche": "fermé",
        },
    },
    "chamonix": {
        "nom": "Boutique de Chamonix",
        "semaine": {
            "lundi": "9 h – 19 h 30",
            "mardi": "9 h – 19 h 30",
            "mercredi": "9 h – 19 h 30",
            "jeudi": "9 h – 19 h 30",
            "vendredi": "9 h – 19 h 30",
            "samedi": "8 h 30 – 19 h 30",
            "dimanche": "9 h – 18 h",
        },
    },
}

mcp = MCPServer("horaires-cordee", version="1.0.0")


@mcp.tool(
    description="Horaires d'ouverture d'une boutique Cordée (Annecy ou Chamonix), pour un jour précis ou pour toute la semaine.",
    annotations=ToolAnnotations(read_only_hint=True),
    # Texte libre : pas de sortie structurée. Sans cette option, l'annotation `-> str` ferait
    # publier au SDK un outputSchema et un structuredContent de la forme {"result": "..."}.
    structured_output=False,
)
def horaires_magasin(
    magasin: Annotated[Literal["annecy", "chamonix"], Field(description="Boutique concernée.")],
    jour: Annotated[Jour | None, Field(description="Jour de la semaine. Absent : toute la semaine.")] = None,
) -> str:
    # Pas besoin de vérifier magasin et jour : le SDK a déjà validé les arguments avec le schéma.
    boutique = HORAIRES[magasin]
    jours = [jour] if jour else list(boutique["semaine"])
    lignes = [f"{j} : {boutique['semaine'][j]}" for j in jours]
    return boutique["nom"] + "\n" + "\n".join(lignes)


if __name__ == "__main__":
    print("[horaires-cordee] démarrage", file=sys.stderr)  # stderr : stdout appartient au protocole
    mcp.run()
