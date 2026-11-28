"""
Exemple 14 — Managed Agents (bêta) : un agent hébergé par Anthropic, avec son propre bac à sable.
Pas de boucle d'outils à écrire : on décrit l'agent une fois (modèle, consignes, outils), puis chaque
exécution ouvre une session, envoie un message et lit le flux d'événements.
L'agent et l'environnement sont créés une seule fois : relance avec les variables affichées
(CORDEE_AGENT_ID, CORDEE_ENVIRONMENT_ID) pour les réutiliser. Chaque session a un budget plafonné.
Lancer : pnpm example 14 agent-gere --py
"""
import os

import anthropic
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")  # --modele opus|haiku pour changer

client = anthropic.Anthropic()  # le SDK ajoute l'en-tête bêta managed-agents-2026-04-01

VENTES_CSV = """commande,jours_livraison
CMD-2201,2
CMD-2202,3
CMD-2203,6
CMD-2204,2
CMD-2205,4
CMD-2206,9
CMD-2207,3
CMD-2208,2"""

# 1. Mise en place, une seule fois : un environnement (le conteneur) et un agent (versionné).
environment_id = os.environ.get("CORDEE_ENVIRONMENT_ID")
if not environment_id:
    environment = client.beta.environments.create(
        name="cordee-analyses",
        config={"type": "cloud", "networking": {"type": "limited", "allow_package_managers": True, "allow_mcp_servers": False}},
    )
    environment_id = environment.id
    print(f"Environnement créé. Pour le réutiliser : export CORDEE_ENVIRONMENT_ID={environment_id}")

agent_id = os.environ.get("CORDEE_AGENT_ID")
if not agent_id:
    agent = client.beta.agents.create(
        name="Analyste logistique Cordée",
        model=MODEL,
        system="Tu analyses des données logistiques de Cordée avec des scripts Python dans ton environnement. Réponds en français, en trois phrases au plus.",
        tools=[
            {
                "type": "agent_toolset_20260401",
                "default_config": {"enabled": True, "permission_policy": {"type": "auto"}},
                "configs": [
                    {"name": "web_fetch", "enabled": False},  # moindre privilège : pas d'accès au web
                    {"name": "web_search", "enabled": False},
                ],
            }
        ],
    )
    agent_id = agent.id
    print(f"Agent créé. Pour le réutiliser : export CORDEE_AGENT_ID={agent_id}")

# 2. À chaque exécution : une session, avec un plafond de dépense (en cents, au tarif public).
session = client.beta.sessions.create(
    agent=agent_id,
    environment_id=environment_id,
    title="Délais de livraison de novembre",
    budget={"type": "limit", "max_list_cost": {"amount": "50", "currency": "USD"}},  # 0,50 $ au plus
)

# 3. Ouvrir le flux AVANT d'envoyer le message, puis lire les événements jusqu'à ce que l'agent s'arrête.
with client.beta.sessions.events.stream(session_id=session.id) as flux:
    client.beta.sessions.events.send(
        session_id=session.id,
        events=[
            {
                "type": "user.message",
                "content": [{"type": "text", "text": f"Calcule le délai moyen et médian de livraison, et repère les anomalies :\n{VENTES_CSV}"}],
            }
        ],
    )
    for event in flux:
        if event.type == "agent.message":
            for block in event.content:
                if block.type == "text":
                    print(block.text, end="", flush=True)
        elif event.type in ("agent.tool_use", "agent.mcp_tool_use") and event.evaluated_permission == "ask":
            # Personne ne surveille cette exécution : on refuse ce qui demande une approbation.
            client.beta.sessions.events.send(
                session_id=session.id,
                events=[{"type": "user.tool_confirmation", "tool_use_id": event.id, "result": "deny"}],
            )
        elif event.type == "session.status_idle" and event.stop_reason.type != "requires_action":
            break
        elif event.type == "session.status_terminated":
            break

print(f"\n\nTrace de la session : https://platform.claude.com/workspaces/default/sessions/{session.id}")
