"""
Exemple 13 — un petit serveur MCP avec les trois primitives : un outil, une ressource, un prompt.
Il sert aux deux clients d'exemple ; lancé seul, il attend des messages (Ctrl+D pour quitter).

  - par défaut : transport stdio (lancé par client-sdk) ;
  - si MCP_HTTP_PORT est défini : transport HTTP streamable sur http://127.0.0.1:<port>/mcp,
    protégé par un jeton (en-tête Authorization: Bearer <MCP_JETON>) ; lancé par client-http.

Voir : pnpm example 13 client-sdk --py   et   pnpm example 13 client-http --py
"""
import hmac
import os
import sys
from typing import Annotated, Literal

from mcp.server.mcpserver import MCPServer
from mcp.types import ToolAnnotations
from pydantic import Field

BOUTIQUES = {
    "annecy": {"nom": "Boutique d'Annecy", "horaires": "du mardi au samedi, 10 h – 19 h (samedi dès 9 h 30)"},
    "chamonix": {"nom": "Boutique de Chamonix", "horaires": "tous les jours, 9 h – 19 h 30 (dimanche 9 h – 18 h)"},
}

FICHE_BOUTIQUES = """# Les boutiques Cordée

- Annecy : atelier de ressemelage, essai des chaussons sur un pan d'escalade, retrait des commandes web.
- Chamonix : location de matériel d'alpinisme, conseils sur les conditions en montagne.
- Les deux boutiques reprennent les retours sous 30 jours (sauf équipements de protection utilisés)."""

mcp = MCPServer("boutiques-cordee", version="1.0.0")


@mcp.tool(
    description="Horaires d'ouverture d'une boutique Cordée (Annecy ou Chamonix).",
    annotations=ToolAnnotations(read_only_hint=True),
    structured_output=False,
)
def horaires_magasin(magasin: Annotated[Literal["annecy", "chamonix"], Field(description="Boutique concernée.")]) -> str:
    return f"{BOUTIQUES[magasin]['nom']} : {BOUTIQUES[magasin]['horaires']}"


@mcp.resource(
    "cordee://boutiques",
    name="boutiques",
    title="Les boutiques Cordée",
    description="Services proposés dans chaque boutique.",
    mime_type="text/markdown",
)
def boutiques() -> str:
    return FICHE_BOUTIQUES


@mcp.prompt(name="preparer_visite", description="Aide un client à préparer sa visite dans une boutique.")
def preparer_visite(magasin: Annotated[str, Field(description="annecy ou chamonix")]) -> str:
    return f"Je compte passer à la boutique de {magasin}. Quand est-elle ouverte, et que puis-je y faire ?"


def exiger_jeton(app, jeton: str):
    """Enveloppe l'application ASGI : toute requête HTTP sans le bon jeton reçoit un 401, avant tout traitement MCP."""
    attendu = f"Bearer {jeton}".encode()

    async def application(scope, receive, send):
        if scope["type"] == "http":
            recu = dict(scope["headers"]).get(b"authorization", b"")
            if not hmac.compare_digest(recu, attendu):  # comparaison en temps constant
                await send({"type": "http.response.start", "status": 401,
                            "headers": [(b"content-type", b"application/json"), (b"www-authenticate", b"Bearer")]})
                await send({"type": "http.response.body", "body": b'{"error": "jeton manquant ou invalide"}'})
                return
        await app(scope, receive, send)  # le cycle de vie (lifespan) passe aussi par ici

    return application


if __name__ == "__main__":
    port = os.environ.get("MCP_HTTP_PORT")
    if not port:
        print("[boutiques] serveur MCP prêt (stdio)", file=sys.stderr)
        mcp.run()
    else:
        jeton = os.environ.get("MCP_JETON")
        if not jeton:
            print("[boutiques] MCP_JETON manquant : un serveur HTTP ne démarre pas sans authentification.", file=sys.stderr)
            sys.exit(1)
        import uvicorn  # serveur ASGI déjà installé avec le SDK mcp (c'est lui qu'utilise mcp.run("streamable-http"))

        # streamable_http_app() renvoie l'application ASGI du SDK : sessions (Mcp-Session-Id), POST, GET (SSE), DELETE.
        app = exiger_jeton(mcp.streamable_http_app(), jeton)
        print(f"[boutiques] écoute sur http://127.0.0.1:{port}/mcp", file=sys.stderr)
        uvicorn.run(app, host="127.0.0.1", port=int(port), log_level="warning")
