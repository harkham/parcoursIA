"""
Exemple 05 — un outil serveur : la recherche web.
Aucun code d'exécution de ton côté : Anthropic lance les recherches pendant la génération.
Le programme affiche les recherches faites, la réponse et ses sources, et gère pause_turn.
Coût : tokens + facturation par recherche (max_uses la plafonne).
Lancer : pnpm example 05 recherche-web --py
"""
import os
import anthropic
from anthropic.types import MessageParam
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")  # --modele opus|haiku pour changer

client = anthropic.Anthropic()
MAX_REPRISES = 3  # reprises après pause_turn

messages: list[MessageParam] = [
    {
        "role": "user",
        "content": "Quelles normes encadrent les cordes d'escalade dynamiques vendues en Europe, et que doit vérifier un magasin avant de les mettre en vente ? Réponds en 5 lignes.",
    },
]


def demander():
    return client.messages.create(
        model=MODEL,
        max_tokens=16000,
        # Un outil serveur se déclare par son type versionné : pas de description ni de schéma.
        tools=[{"type": "web_search_20260209", "name": "web_search", "max_uses": 3}],
        messages=messages,
    )


response = demander()
blocs = list(response.content)

# pause_turn : la boucle côté serveur a besoin de plus de temps. On renvoie la réponse telle quelle,
# sans message « continue », et le serveur reprend là où il en était.
reprise = 0
while response.stop_reason == "pause_turn" and reprise < MAX_REPRISES:
    reprise += 1
    messages.append({"role": "assistant", "content": response.content})
    response = demander()
    blocs.extend(response.content)

sources: dict[str, str] = {}
for block in blocs:
    if block.type == "server_tool_use":
        print(f"(recherche : {block.input})")
    if block.type == "text":
        print(block.text, end="")
        for citation in block.citations or []:
            if citation.type == "web_search_result_location":
                sources[citation.url] = citation.title or citation.url

print(f"\n\nstop_reason : {response.stop_reason}")
if sources:
    print("Sources :")
    for url, titre in sources.items():
        print(f"  - {titre} : {url}")
