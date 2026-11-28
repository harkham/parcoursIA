"""
Exemple 13 — le connecteur MCP de l'API (bêta) : c'est l'API Claude qui se connecte au serveur MCP.
Pas de client MCP dans ton programme, pas de boucle d'outils : la réponse contient déjà les blocs
mcp_tool_use / mcp_tool_result et la réponse finale.

Seuls les serveurs DISTANTS, joignables par URL depuis Internet, sont possibles : l'URL par défaut
ci-dessous est fictive. Pour un vrai essai, expose un serveur MCP en HTTPS et définis CORDEE_MCP_URL
(et CORDEE_MCP_JETON s'il exige un jeton). Sans cela, l'API renverra une erreur de connexion au serveur.

Lancer : pnpm example 13 connecteur-api --py --mock   (faux serveur : réponse texte générique)
"""
import json
import os

import anthropic
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")  # --modele opus|haiku pour changer

URL_MCP = os.environ.get("CORDEE_MCP_URL", "https://mcp.cordee.example/mcp")
JETON = os.environ.get("CORDEE_MCP_JETON")

client = anthropic.Anthropic()

serveur = {"type": "url", "url": URL_MCP, "name": "catalogue-cordee"}
if JETON:
    serveur["authorization_token"] = JETON  # le jeton que l'API présentera au serveur

response = client.beta.messages.create(
    model=MODEL,
    max_tokens=16000,
    betas=["mcp-client-2025-11-20"],
    # 1. Le serveur : une URL, un nom, et éventuellement un jeton.
    mcp_servers=[serveur],
    # 2. Le toolset qui référence ce serveur. Liste blanche : tout désactivé par défaut, sauf deux outils.
    tools=[
        {
            "type": "mcp_toolset",
            "mcp_server_name": "catalogue-cordee",
            "default_config": {"enabled": False},
            "configs": {"rechercher_produits": {"enabled": True}, "verifier_stock": {"enabled": True}},
        }
    ],
    messages=[{"role": "user", "content": "Avez-vous des cordes de 70 m en stock à Chamonix ?"}],
)

for block in response.content:
    if block.type == "mcp_tool_use":
        print(f"[mcp_tool_use] {block.server_name}.{block.name} {json.dumps(block.input, ensure_ascii=False)}")
    elif block.type == "mcp_tool_result":
        texte = block.content if isinstance(block.content, str) else "".join(b.text for b in block.content)
        print(f"[mcp_tool_result] is_error={block.is_error} {texte[:120]}")
    elif block.type == "text":
        print(block.text)
print(f"\nstop_reason : {response.stop_reason}")
