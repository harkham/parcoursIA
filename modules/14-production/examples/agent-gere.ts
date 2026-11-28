/**
 * Exemple 14 — Managed Agents (bêta) : un agent hébergé par Anthropic, avec son propre bac à sable.
 * Pas de boucle d'outils à écrire : on décrit l'agent une fois (modèle, consignes, outils), puis chaque
 * exécution ouvre une session, envoie un message et lit le flux d'événements.
 * L'agent et l'environnement sont créés une seule fois : relance avec les variables affichées
 * (CORDEE_AGENT_ID, CORDEE_ENVIRONMENT_ID) pour les réutiliser. Chaque session a un budget plafonné.
 * Lancer : pnpm example 14 agent-gere
 */
import Anthropic from "@anthropic-ai/sdk";
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5"; // --modele opus|haiku pour changer

const client = new Anthropic(); // le SDK ajoute l'en-tête bêta managed-agents-2026-04-01

const VENTES_CSV = `commande,jours_livraison
CMD-2201,2
CMD-2202,3
CMD-2203,6
CMD-2204,2
CMD-2205,4
CMD-2206,9
CMD-2207,3
CMD-2208,2`;

// 1. Mise en place, une seule fois : un environnement (le conteneur) et un agent (versionné).
let environmentId = process.env.CORDEE_ENVIRONMENT_ID;
if (!environmentId) {
  const environment = await client.beta.environments.create({
    name: "cordee-analyses",
    config: { type: "cloud", networking: { type: "limited", allow_package_managers: true, allow_mcp_servers: false } },
  });
  environmentId = environment.id;
  console.log(`Environnement créé. Pour le réutiliser : export CORDEE_ENVIRONMENT_ID=${environmentId}`);
}
let agentId = process.env.CORDEE_AGENT_ID;
if (!agentId) {
  const agent = await client.beta.agents.create({
    name: "Analyste logistique Cordée",
    model: MODEL,
    system: "Tu analyses des données logistiques de Cordée avec des scripts Python dans ton environnement. Réponds en français, en trois phrases au plus.",
    tools: [
      {
        type: "agent_toolset_20260401",
        default_config: { enabled: true, permission_policy: { type: "auto" } },
        configs: [
          { name: "web_fetch", enabled: false }, // moindre privilège : pas d'accès au web
          { name: "web_search", enabled: false },
        ],
      },
    ],
  });
  agentId = agent.id;
  console.log(`Agent créé. Pour le réutiliser : export CORDEE_AGENT_ID=${agentId}`);
}

// 2. À chaque exécution : une session, avec un plafond de dépense (en cents, au tarif public).
const session = await client.beta.sessions.create({
  agent: agentId,
  environment_id: environmentId,
  title: "Délais de livraison de novembre",
  budget: { type: "limit", max_list_cost: { amount: "50", currency: "USD" } }, // 0,50 $ au plus
});

// 3. Ouvrir le flux AVANT d'envoyer le message, puis lire les événements jusqu'à ce que l'agent s'arrête.
const flux = await client.beta.sessions.events.stream(session.id);
await client.beta.sessions.events.send(session.id, {
  events: [
    {
      type: "user.message",
      content: [{ type: "text", text: `Calcule le délai moyen et médian de livraison, et repère les anomalies :\n${VENTES_CSV}` }],
    },
  ],
});

boucle: for await (const event of flux) {
  switch (event.type) {
    case "agent.message":
      for (const block of event.content) if (block.type === "text") process.stdout.write(block.text);
      break;
    case "agent.tool_use":
    case "agent.mcp_tool_use":
      if (event.evaluated_permission === "ask") {
        // Personne ne surveille cette exécution : on refuse ce qui demande une approbation.
        await client.beta.sessions.events.send(session.id, {
          events: [{ type: "user.tool_confirmation", tool_use_id: event.id, result: "deny" }],
        });
      }
      break;
    case "session.status_idle":
      if (event.stop_reason.type !== "requires_action") break boucle;
      break;
    case "session.status_terminated":
      break boucle;
  }
}
console.log(`\n\nTrace de la session : https://platform.claude.com/workspaces/default/sessions/${session.id}`);
