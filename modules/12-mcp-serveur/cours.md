# MCP, partie 1 : construire un serveur MCP

Aux modules 05 et 06, tu as donné des outils à Claude : une définition (`name`, `description`, `input_schema`), du code qui l'exécute, et une boucle qui fait l'aller-retour `tool_use` → `tool_result`. Tout cela vivait **dans ton programme**. Ce module sort les outils de ton programme : tu vas les exposer une fois pour toutes derrière un protocole standard, le **Model Context Protocol** (MCP), pour que n'importe quel client IA puisse s'en servir.

## Le problème : les mêmes outils, partout

Chez Cordée, le catalogue intéresse tout le monde :

- l'**agent du service client** doit vérifier un prix ou un stock avant de répondre à un mail ;
- les **développeurs** veulent que Claude Code retrouve un SKU ou une fiche produit pendant qu'ils codent le site ;
- l'équipe **achats** voudrait interroger les stocks depuis une application de bureau ;
- et demain, d'autres agents que tu n'as pas encore écrits.

Sans standard, chaque application réécrit sa propre intégration : définitions d'outils, code d'accès aux données, gestion des erreurs. Trois applications et trois sources de données, c'est neuf intégrations à maintenir, qui divergent dès qu'on change un champ.

```mermaid
flowchart LR
    subgraph sans["Sans MCP : N × M intégrations"]
      A1[Agent SAV] --> D1[(Catalogue)]
      A1 --> D2[(Commandes)]
      A2[Claude Code] --> D1
      A2 --> D2
      A3[App achats] --> D1
      A3 --> D2
    end
    subgraph avec["Avec MCP : N + M"]
      B1[Agent SAV] --> P{{MCP}}
      B2[Claude Code] --> P
      B3[App achats] --> P
      P --> S1[Serveur MCP catalogue]
      P --> S2[Serveur MCP commandes]
    end
```

Avec MCP, l'équipe catalogue écrit **un serveur** qui expose ses outils ; chaque application parle MCP **une fois** et peut alors utiliser tous les serveurs. C'est le même découplage qu'un pilote d'imprimante ou qu'une API REST, appliqué aux outils des modèles de langage.

:::info
MCP est un protocole **ouvert**, lancé par Anthropic et aujourd'hui pris en charge par de nombreux clients (Claude Code, Claude Desktop, des IDE, des frameworks d'agents) et par des milliers de serveurs. Un serveur que tu écris pour Claude fonctionne aussi avec ces autres clients.
:::

## Hôte, client, serveur : qui parle à qui

Trois rôles, à ne pas confondre :

| Rôle | Ce que c'est | Chez Cordée |
|---|---|---|
| **Hôte** | L'application que l'utilisateur utilise. Elle contient la boucle agentique et parle à l'API Claude. | Claude Code, ou l'agent SAV que tu écriras au module 13 |
| **Client MCP** | Le composant de l'hôte qui gère **une** connexion à **un** serveur (un client par serveur). | Créé par Claude Code pour chaque serveur configuré |
| **Serveur MCP** | Un programme qui expose des capacités (outils, ressources, prompts) via le protocole. | `catalogue-cordee`, le serveur de l'exercice |

```mermaid
flowchart LR
    U[Utilisateur] --> H
    subgraph H["Hôte : Claude Code, ton agent…"]
      L[Boucle agentique]
      C1[Client MCP 1]
      C2[Client MCP 2]
      L --- C1
      L --- C2
    end
    L <-->|API Messages<br/>tools, tool_use, tool_result| A[API Claude]
    C1 <-->|stdio : JSON-RPC sur stdin/stdout| S1[Serveur catalogue-cordee<br/>processus local]
    C2 <-->|HTTP streamable| S2[Serveur distant<br/>module 13]
```

Point essentiel : **Claude ne parle jamais au serveur MCP**. Le modèle ne voit que des outils, exactement comme au module 05. C'est l'hôte qui traduit dans les deux sens :

| Côté MCP (serveur) | Côté API Claude (modèle) |
|---|---|
| `tools/list` → `{ name, description, inputSchema }` | paramètre `tools` : `{ name, description, input_schema }` |
| — | Claude répond un bloc `tool_use` `{ id, name, input }` |
| l'hôte envoie `tools/call` `{ name, arguments }` | — |
| résultat `{ content: [...], isError }` | bloc `tool_result` `{ tool_use_id, content, is_error }` |

Conséquence directe : **un bon outil MCP, c'est un bon outil tout court**. Tout ce que tu as appris au module 06 (noms clairs, descriptions qui guident, enums, erreurs exploitables, sorties économes) s'applique tel quel. MCP ne change que la façon de **livrer** l'outil.

### Les primitives

Un serveur peut exposer trois types de capacités. Ce module se concentre sur les outils ; ressources et prompts sont au module 13.

| Primitive | Qui décide de l'utiliser | Exemple Cordée |
|---|---|---|
| **Outils** (*tools*) | Le **modèle**, pendant la conversation | `rechercher_produits`, `verifier_stock` |
| **Ressources** (*resources*) | L'**application** (l'hôte choisit quoi mettre en contexte) | la fiche d'un produit lue comme un document |
| **Prompts** | L'**utilisateur** (un modèle de demande qu'il choisit, souvent une commande `/`) | « Rédige la fiche produit de {sku} » |

Le protocole prévoit aussi des capacités **côté client** que le serveur peut solliciter (demander une génération au modèle de l'hôte, poser une question à l'utilisateur, connaître les dossiers ouverts). On ne s'en sert pas ici.

## JSON-RPC 2.0 en cinq minutes

MCP transporte ses messages en **JSON-RPC 2.0**, un format minimal. Il n'y a que trois sortes de messages.

Une **requête** porte un `id` et attend une réponse :

```json
{ "jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": { "name": "fiche_produit", "arguments": { "sku": "COR-103" } } }
```

Une **réponse** reprend le même `id`, avec **soit** `result` (succès)…

```json
{ "jsonrpc": "2.0", "id": 3, "result": { "content": [{ "type": "text", "text": "{\"sku\":\"COR-103\", …}" }] } }
```

… **soit** `error` (échec de la requête elle-même) :

```json
{ "jsonrpc": "2.0", "id": 5, "error": { "code": -32601, "message": "Method not found" } }
```

Une **notification** n'a pas d'`id` et n'attend aucune réponse :

```json
{ "jsonrpc": "2.0", "method": "notifications/initialized" }
```

Les réponses peuvent arriver **dans le désordre** (le SDK TypeScript traite les requêtes en parallèle) : un client associe toujours une réponse à sa requête par l'`id`, jamais par l'ordre d'arrivée.

Les erreurs JSON-RPC ont des codes standard :

| Code | Nom | Quand |
|---|---|---|
| `-32700` | Parse error | Le message n'est pas du JSON valide |
| `-32600` | Invalid Request | Le JSON n'est pas une requête JSON-RPC valide |
| `-32601` | Method not found | Méthode inconnue (`outils/lister` au lieu de `tools/list`) |
| `-32602` | Invalid params | Paramètres invalides pour la méthode |
| `-32603` | Internal error | Erreur interne du serveur |

En pratique, les deux SDK installés ne répondent **rien** à une ligne qui n'est pas du JSON, ni à un message qui n'a pas la forme d'une requête JSON-RPC : ils l'ignorent et passent à la suivante. Un client qui envoie un message cassé attend donc une réponse qui ne viendra jamais.

## Le cycle de vie d'une session

Une session MCP suit toujours le même scénario : poignée de main, découverte, utilisation, fermeture.

```mermaid
sequenceDiagram
    participant H as Hôte (client MCP)
    participant S as Serveur (processus enfant)
    H->>S: lance le processus (commande + arguments)
    H->>S: initialize {protocolVersion, capabilities, clientInfo}
    S-->>H: {protocolVersion, capabilities: {tools}, serverInfo}
    H-)S: notifications/initialized
    H->>S: tools/list
    S-->>H: {tools: [{name, description, inputSchema}, …]}
    Note over H: l'hôte passe ces outils à Claude (paramètre tools)
    loop à chaque tool_use de Claude
        H->>S: tools/call {name, arguments}
        S-->>H: {content: […], isError?}
    end
    H->>S: ferme stdin
    S-->>H: le processus se termine
```

Voici les vrais messages, capturés avec le serveur de l'exercice (en stdio, chaque message tient sur **une seule ligne** ; ils sont indentés ici pour la lecture).

**1. `initialize`** : le client annonce la version du protocole qu'il parle, ses capacités et son identité.

```json
{
  "jsonrpc": "2.0", "id": 1, "method": "initialize",
  "params": {
    "protocolVersion": "2025-11-25",
    "capabilities": {},
    "clientInfo": { "name": "client-brut", "version": "1.0.0" }
  }
}
```

Le serveur répond avec la version retenue, **ses** capacités et son identité. La présence de `tools` dans `capabilities` dit au client : « j'ai des outils, demande-moi la liste ».

```json
{
  "jsonrpc": "2.0", "id": 1,
  "result": {
    "protocolVersion": "2025-11-25",
    "capabilities": { "tools": { "listChanged": true } },
    "serverInfo": { "name": "catalogue-cordee", "version": "1.0.0" }
  }
}
```

**Négociation de version** : si le serveur connaît la version demandée, il la renvoie ; sinon il répond avec la plus récente qu'il connaît, et le client décide s'il peut continuer.

**2. `notifications/initialized`** : le client confirme que la session est ouverte. C'est une notification, donc pas de réponse.

**3. `tools/list`** : la découverte. Extrait de la réponse, pour un des trois outils :

```json
{
  "name": "fiche_produit",
  "title": "Fiche produit",
  "description": "Renvoie la fiche complète d'un produit à partir de son SKU : nom, catégorie, prix TTC, description et caractéristiques techniques. Ne donne pas le stock (voir verifier_stock).",
  "inputSchema": {
    "type": "object",
    "properties": {
      "sku": { "type": "string", "maxLength": 20, "description": "Référence du produit, ex : COR-101 (obtenue avec rechercher_produits)." }
    },
    "required": ["sku"]
  },
  "annotations": { "readOnlyHint": true, "openWorldHint": false }
}
```

**4. `tools/call`** : l'exécution, déclenchée quand Claude produit un `tool_use`.

```json
{ "jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": { "name": "verifier_stock", "arguments": { "sku": "COR-103", "magasin": "chamonix" } } }
```

```json
{
  "jsonrpc": "2.0", "id": 4,
  "result": {
    "content": [{ "type": "text", "text": "{\"sku\":\"COR-103\",\"nom\":\"Corde à simple Fil d'Ariane 9,2 mm – 70 m\",\"stocks\":{\"chamonix\":3},\"total\":3,\"mis_a_jour\":\"2026-11-28T07:00:00+01:00\"}" }]
  }
}
```

**5. Fermeture** : en stdio, il n'y a pas de message de fin. Le client ferme l'entrée standard du serveur, puis attend que le processus se termine (et le tue s'il traîne).

:::info[La révision 2026-07-28 du protocole]
MCP évolue par révisions datées. La révision **2026-07-28** introduit un mode **sans poignée de main** : plus d'`initialize`, chaque requête porte dans son `_meta` la version du protocole et les capacités du client (`io.modelcontextprotocol/protocolVersion`, `io.modelcontextprotocol/clientCapabilities`), et une méthode `server/discover` permet de découvrir le serveur. Le SDK Python 2.3 installé la connaît déjà ; le SDK TypeScript 1.32 s'arrête à `2025-11-25`. Les deux continuent de parler la poignée de main décrite ici, que les clients actuels comprennent, et `tools/list` / `tools/call` existent dans les deux modes. On travaille donc avec `2025-11-25`.
:::

## Les transports : stdio et HTTP streamable

Les messages JSON-RPC peuvent voyager de deux façons standard.

| | **stdio** | **HTTP streamable** |
|---|---|---|
| Principe | L'hôte **lance** le serveur comme processus enfant ; messages sur stdin / stdout | Le serveur est un **service web** ; le client envoie des `POST` sur un point d'accès (ex : `/mcp`), réponses en JSON ou en flux SSE |
| Clients | Un seul : celui qui l'a lancé | Plusieurs, éventuellement distants |
| Où | Sur la machine de l'utilisateur | N'importe où (serveur interne, SaaS) |
| Sécurité | Le processus a les droits de l'utilisateur | Authentification à prévoir (OAuth, jetons) |
| Cas typique | Outils locaux, développement, Claude Code | Service partagé par toute l'entreprise |
| Dans ce parcours | **ce module** | module 13 |

En stdio, le format est volontairement bête : **un message JSON par ligne**, en UTF-8, sans retour à la ligne à l'intérieur d'un message. Et stderr reste libre.

:::warning[stdout appartient au protocole]
En stdio, **chaque ligne** que ton serveur écrit sur stdout est lue par le client comme un message JSON-RPC. Un seul `console.log("Serveur démarré")` ou `print("debug")` au mauvais endroit, et le client reçoit une ligne illisible : selon le client, l'erreur est ignorée, la session plante ou la réponse attendue n'arrive jamais. **Tous les logs vont sur stderr** : `console.error(...)` en TypeScript, `print(..., file=sys.stderr)` ou le module `logging` (qui écrit sur stderr par défaut) en Python.
:::

Le SDK Python 2.3 a un filet de sécurité : pendant que le serveur tourne, il détourne le descripteur de stdout vers stderr, si bien qu'un `print()` égaré **dans un outil** atterrit sur stderr. Mais tout ce qui est écrit **avant** `mcp.run()` part bien sur le vrai stdout. Le SDK TypeScript, lui, ne protège rien. Ne compte pas sur le filet : la règle reste « logs sur stderr », partout.

## Écrire un serveur avec le SDK officiel

Les deux SDK officiels sont installés dans le projet : `@modelcontextprotocol/sdk` 1.32 (TypeScript) et `mcp` 2.3 (Python). Voici un serveur complet, réduit au minimum : un outil qui donne les horaires des boutiques (c'est l'exemple `serveur-horaires`).

:::tabs
```ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const JOURS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"] as const;
const HORAIRES = {
  annecy: { nom: "Boutique d'Annecy", semaine: { lundi: "fermé", samedi: "9 h 30 – 19 h" /* … */ } },
  chamonix: { nom: "Boutique de Chamonix", semaine: { lundi: "9 h – 19 h 30" /* … */ } },
} as Record<string, { nom: string; semaine: Record<string, string> }>;

// 1. Le serveur : un nom et une version, renvoyés au client dans initialize.
const server = new McpServer({ name: "horaires-cordee", version: "1.0.0" });

// 2. Un outil : nom, configuration (description + schéma d'entrée en zod), fonction.
server.registerTool(
  "horaires_magasin",
  {
    description: "Horaires d'ouverture d'une boutique Cordée (Annecy ou Chamonix), pour un jour précis ou pour toute la semaine.",
    inputSchema: {
      magasin: z.enum(["annecy", "chamonix"]).describe("Boutique concernée."),
      jour: z.enum(JOURS).optional().describe("Jour de la semaine. Absent : toute la semaine."),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ magasin, jour }) => {
    // Les arguments sont déjà validés et typés par le SDK.
    const { nom, semaine } = HORAIRES[magasin];
    const lignes = jour ? [`${jour} : ${semaine[jour]}`] : JOURS.map((j) => `${j} : ${semaine[j]}`);
    return { content: [{ type: "text", text: `${nom}\n${lignes.join("\n")}` }] };
  },
);

// 3. Le transport stdio : à partir d'ici, le serveur lit stdin et répond sur stdout.
console.error("[horaires-cordee] démarrage"); // stderr !
await server.connect(new StdioServerTransport());
```
```python
import sys
from typing import Annotated, Literal

from mcp.server.mcpserver import MCPServer
from mcp.types import ToolAnnotations
from pydantic import Field

Jour = Literal["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]
HORAIRES = {
    "annecy": {"nom": "Boutique d'Annecy", "semaine": {"lundi": "fermé", "samedi": "9 h 30 – 19 h"}},  # …
    "chamonix": {"nom": "Boutique de Chamonix", "semaine": {"lundi": "9 h – 19 h 30"}},  # …
}

# 1. Le serveur : un nom et une version, renvoyés au client dans initialize.
mcp = MCPServer("horaires-cordee", version="1.0.0")


# 2. Un outil : le nom de la fonction devient le nom de l'outil,
#    les annotations de type deviennent le schéma d'entrée.
@mcp.tool(
    description="Horaires d'ouverture d'une boutique Cordée (Annecy ou Chamonix), pour un jour précis ou pour toute la semaine.",
    annotations=ToolAnnotations(read_only_hint=True),
    structured_output=False,  # texte libre (voir « Sortie structurée » plus bas)
)
def horaires_magasin(
    magasin: Annotated[Literal["annecy", "chamonix"], Field(description="Boutique concernée.")],
    jour: Annotated[Jour | None, Field(description="Jour de la semaine. Absent : toute la semaine.")] = None,
) -> str:
    # Les arguments sont déjà validés par le SDK (pydantic).
    boutique = HORAIRES[magasin]
    jours = [jour] if jour else list(boutique["semaine"])
    return boutique["nom"] + "\n" + "\n".join(f"{j} : {boutique['semaine'][j]}" for j in jours)


if __name__ == "__main__":
    print("[horaires-cordee] démarrage", file=sys.stderr)  # stderr !
    mcp.run()  # 3. transport stdio par défaut ; rend la main quand stdin se ferme
```
:::

Ce que fait le SDK pour toi : répondre à `initialize` (version, capacités `tools`), répondre à `tools/list` en convertissant ton schéma en JSON Schema, **valider les arguments** de chaque `tools/call` avant d'appeler ta fonction, emballer le résultat dans une réponse JSON-RPC, et répondre `-32601` aux méthodes inconnues. Ce qui reste à ta charge : de bons outils.

:::warning[Tutoriels périmés]
- **Python** : dans le SDK `mcp` 2.x, `FastMCP` s'appelle désormais **`MCPServer`** (`from mcp.server.mcpserver import MCPServer`). L'ancien `from mcp.server.fastmcp import FastMCP` lève `ModuleNotFoundError`.
- **TypeScript** : `server.tool(...)` est déprécié au profit de **`server.registerTool(nom, config, fonction)`**. Les imports se terminent par `.js` (`@modelcontextprotocol/sdk/server/mcp.js`), même depuis du TypeScript.
:::

Lance l'exemple : `pnpm example 12 client-brut` (ou `--py`). Ce petit client sans SDK lance `serveur-horaires`, lui envoie chaque message et affiche tout ce qui passe sur le fil. Lis sa sortie en entier une fois : c'est le protocole, sans aucune magie.

## Schémas d'entrée : ce que Claude lira

Le schéma que tu déclares devient l'`inputSchema` envoyé dans `tools/list`, puis l'`input_schema` que Claude lit. Chaque SDK part de l'outil idiomatique de son langage : **zod** en TypeScript, les **annotations de type + pydantic** en Python.

| Intention | TypeScript (zod 4) | Python (pydantic) | JSON Schema obtenu |
|---|---|---|---|
| Texte requis | `z.string()` | `sku: str` | `"type": "string"` + dans `required` |
| Description | `.describe("…")` | `Annotated[str, Field(description="…")]` | `"description": "…"` |
| Valeurs fermées | `z.enum(["annecy", "chamonix"])` | `Literal["annecy", "chamonix"]` | `"enum": ["annecy", "chamonix"]` |
| Optionnel | `.optional()` | `X \| None = None` | absent de `required` |
| Valeur par défaut | `.default(5)` | `= 5` | `"default": 5`, absent de `required` |
| Entier borné | `z.number().int().min(1).max(20)` | `Annotated[int, Field(ge=1, le=20)]` | `"type": "integer", "minimum": 1, "maximum": 20` |
| Longueur max | `z.string().max(200)` | `Field(max_length=200)` | `"maxLength": 200` |

Les deux SDK n'écrivent pas exactement le même JSON, et c'est sans importance : les deux sont du JSON Schema valide. Pour un paramètre optionnel à valeurs fermées :

:::tabs
```ts
// magasin: z.enum(MAGASINS).optional().describe("…") produit :
// { "type": "string", "enum": ["annecy", "chamonix", "entrepot"], "description": "…" }
```
```python
# magasin: Annotated[Magasin | None, Field(description="…")] = None produit :
# { "anyOf": [{ "type": "string", "enum": ["annecy", "chamonix", "entrepot"] }, { "type": "null" }],
#   "default": None, "description": "…", "title": "Magasin" }
```
:::

Les règles du module 06 s'appliquent sans changement :

- **La description est le mode d'emploi** : quand utiliser l'outil, ce qu'il renvoie, vers quel autre outil enchaîner (« Utilise ensuite `fiche_produit` pour le détail »).
- **Une enum dès que les valeurs sont fermées** : Claude ne peut plus inventer « Annecy centre » ou « Lyon ».
- **Requis = indispensable**. Tout le reste est optionnel avec un défaut raisonnable : sinon Claude doit inventer une valeur à chaque appel.
- **Borne tout ce qui coûte** : `limite` ≤ 20, longueur des chaînes. Un résultat de 500 produits noie le contexte.

Bonus : comme le SDK **valide les arguments avant d'appeler ta fonction**, un appel hors schéma (`magasin: "lyon"`, `limite: 500`) ne touche jamais ton code. Les deux SDK installés le renvoient comme une **erreur d'outil** (`isError: true`) avec le message de validation, ce qui permet au modèle de corriger son appel.

## Résultats et erreurs

Un résultat d'outil MCP a cette forme :

```json
{
  "content": [{ "type": "text", "text": "…" }],
  "isError": false,
  "structuredContent": { "…": "…" }
}
```

- `content` est une **liste de blocs**, comme dans l'API Claude : `text`, `image` et `audio` (en base64), `resource_link` (un lien vers une ressource), `resource` (une ressource embarquée). Pour des données, l'usage est **un bloc `text` contenant du JSON**.
- `isError` signale que l'appel a échoué (absent = `false`).
- `structuredContent` (optionnel) : les mêmes données en objet JSON, conformes à un `outputSchema` déclaré. Utile aux clients programmatiques ; le modèle, lui, lit `content`.

### Erreur d'outil ou erreur de protocole

C'est **la** distinction à maîtriser, et c'est la même qu'entre `is_error: true` et une erreur HTTP au module 05.

| | **Erreur d'outil** | **Erreur de protocole** |
|---|---|---|
| Forme | Réponse **normale** : `result` avec `isError: true` | Réponse JSON-RPC avec `error: { code, message }` |
| Sens | L'appel a bien eu lieu, mais a échoué : SKU inconnu, service tiers indisponible, argument hors schéma | La requête elle-même est invalide : méthode inconnue, `tools/call` sans nom d'outil |
| Qui la lit | **Le modèle**, via le `tool_result` : il peut se corriger | Le client / l'hôte, qui la journalise ; le modèle ne la voit pas forcément |
| Exemple | « Aucun produit avec le SKU « XYZ-999 ». Utilise rechercher_produits… » | `-32601 Method not found` |

Un produit introuvable est donc une **erreur d'outil**, avec un message qui aide le modèle à repartir : cite ce qui a été demandé, dis quoi faire. En pratique :

:::tabs
```ts
function erreurOutil(message: string): CallToolResult {
  return { content: [{ type: "text", text: message }], isError: true };
}

server.registerTool("fiche_produit", { description: "…", inputSchema: { sku: z.string().describe("…") } }, async ({ sku }) => {
  const produit = trouverProduit(catalogue, sku);
  if (!produit) {
    return erreurOutil(`Aucun produit avec le SKU « ${sku} ». Utilise rechercher_produits pour retrouver la référence.`);
  }
  return { content: [{ type: "text", text: JSON.stringify(produit) }] };
});
```
```python
from mcp.server.mcpserver.exceptions import ToolError


@mcp.tool(description="…")
def fiche_produit(sku: Annotated[str, Field(description="…")]) -> dict[str, Any]:
    produit = trouver_produit(catalogue, sku)
    if produit is None:
        # ToolError = échec prévu : le SDK renvoie isError: true avec ce message.
        raise ToolError(f"Aucun produit avec le SKU « {sku} ». Utilise rechercher_produits pour retrouver la référence.")
    return produit  # le SDK le sérialise en JSON dans un bloc text
```
:::

Ce que font réellement les deux SDK installés (vérifié sur le fil) :

| Situation | SDK TypeScript 1.32 | SDK Python 2.3 |
|---|---|---|
| Ton code signale l'échec | `return { content, isError: true }` | `raise ToolError("…")` → `isError: true`, message préfixé par `Error executing tool fiche_produit: ` |
| Exception imprévue dans ton code | `isError: true`, **message de l'exception transmis tel quel** | `isError: true`, seulement `Error executing tool fiche_produit` ; le détail part dans les logs (stderr) |
| Arguments hors schéma | `isError: true` (`Input validation error: …`) | `isError: true` (`validation error for …`) |
| Outil inconnu | `isError: true` | `isError: true` |
| Méthode inconnue | erreur JSON-RPC `-32601` | erreur JSON-RPC `-32601` |
| `tools/call` sans `name` | erreur JSON-RPC `-32603` | erreur JSON-RPC `-32602` |

Deux conséquences. En **Python**, une exception ordinaire (`ValueError`, `KeyError`) donne au modèle un message vide de sens : utilise `ToolError` pour tout échec prévu. En **TypeScript**, le message d'une exception imprévue part chez le client : un chemin de fichier ou une requête SQL dans une erreur fuit vers le modèle. Traite tes cas d'erreur explicitement.

### Sortie structurée (optionnelle)

Si un client programmatique doit exploiter tes résultats, déclare un `outputSchema` : le serveur renvoie alors aussi `structuredContent`, validé contre ce schéma. Garde le bloc `text` : c'est lui que lisent les modèles et les anciens clients.

:::tabs
```ts
server.registerTool(
  "verifier_stock",
  {
    description: "…",
    inputSchema: { sku: z.string() },
    outputSchema: { sku: z.string(), total: z.number().int(), stocks: z.record(z.string(), z.number().int()) },
  },
  async ({ sku }) => {
    const stock = stockDuProduit(catalogue, sku);
    if (!stock) return erreurOutil(`Aucun produit avec le SKU « ${sku} ».`);
    // structuredContent attend un objet littéral : { ...stock } plutôt que l'interface StockProduit.
    return { content: [{ type: "text", text: JSON.stringify(stock) }], structuredContent: { ...stock } };
  },
);
```
```python
# Automatique : le type de retour annoncé devient l'outputSchema, et le SDK remplit
# à la fois content (JSON indenté) et structuredContent.
@mcp.tool(description="…")
def verifier_stock(sku: str) -> dict[str, Any]:  # ou un modèle pydantic, pour un schéma précis
    stock = stock_du_produit(catalogue, sku)
    if stock is None:
        raise ToolError(f"Aucun produit avec le SKU « {sku} ».")
    return stock
```
:::

:::warning[Piège Python : ne renvoie pas une liste]
Si ta fonction renvoie une **liste**, le SDK Python produit **un bloc `text` par élément** : le client reçoit dix blocs au lieu d'un objet JSON. Enveloppe toujours : `{"total": 12, "produits": [...]}`. C'est aussi meilleur pour le modèle (il sait qu'il manque des résultats). À l'inverse, `-> str` sans `structured_output=False` publie un `outputSchema` de la forme `{"result": "…"}` qui n'apporte rien.
:::

## Tester son serveur

Un serveur MCP se teste sans Claude et sans dépenser un centime : c'est un programme qui lit des lignes et en écrit d'autres.

**1. Le client brut.** L'exemple `client-brut` montre le principe en quelques dizaines de lignes : lancer le serveur, écrire une requête par ligne, lire les lignes de stdout, associer chaque réponse à sa requête par l'`id`.

:::tabs
```ts
const serveur = spawn(process.execPath, ["--import", "tsx", "serveur-horaires.ts"], {
  stdio: ["pipe", "pipe", "inherit"], // stderr du serveur → notre terminal
});
const enAttente = new Map<number, (message: any) => void>();
readline.createInterface({ input: serveur.stdout }).on("line", (ligne) => {
  const message = JSON.parse(ligne);
  enAttente.get(message.id)?.(message); // association par id, pas par ordre
});

let prochainId = 1;
function requete(method: string, params?: object): Promise<any> {
  const id = prochainId++;
  const reponse = new Promise((resolve) => enAttente.set(id, resolve));
  serveur.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  return reponse;
}

await requete("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" } });
serveur.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
console.log(await requete("tools/list"));
serveur.stdin.end(); // fin de session
```
```python
serveur = subprocess.Popen(
    [sys.executable, "serveur-horaires.py"],
    stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8",
)  # stderr hérité : les logs du serveur s'affichent dans notre terminal
recus: queue.Queue[dict] = queue.Queue()

def lire_stdout() -> None:
    for ligne in serveur.stdout:  # une ligne = un message
        recus.put(json.loads(ligne))

threading.Thread(target=lire_stdout, daemon=True).start()

prochain_id = 1
def requete(method: str, params: dict | None = None) -> dict:
    global prochain_id
    id_, prochain_id = prochain_id, prochain_id + 1
    serveur.stdin.write(json.dumps({"jsonrpc": "2.0", "id": id_, "method": method, "params": params or {}}) + "\n")
    serveur.stdin.flush()
    while True:
        message = recus.get(timeout=10)
        if message.get("id") == id_ and "method" not in message:  # association par id
            return message

requete("initialize", {"protocolVersion": "2025-11-25", "capabilities": {}, "clientInfo": {"name": "test", "version": "1"}})
serveur.stdin.write(json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized"}) + "\n")
serveur.stdin.flush()
print(requete("tools/list"))
serveur.stdin.close()  # fin de session
```
:::

**2. À la main, dans le terminal.** Pour un essai rapide, envoie quelques lignes avec un `printf`, et **garde stdin ouvert** le temps des réponses (le `sleep`) : le SDK Python s'arrête dès la fin de stdin et abandonne les requêtes encore en cours.

```bash
cd exercises/12-serveur-mcp-catalogue
{ printf '%s\n' \
    '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"terminal","version":"1"}}}' \
    '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
    '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'
  sleep 2; } | ../../node_modules/.bin/tsx ts/main.ts
```

**3. L'inspecteur MCP** (optionnel). Le projet MCP publie un outil graphique, l'inspecteur, qui lance ton serveur et te laisse lister et appeler ses outils dans le navigateur : `npx @modelcontextprotocol/inspector <commande qui lance ton serveur>`. Il n'est pas installé dans ce projet (`npx` le télécharge) : c'est un confort, pas une nécessité.

**4. Des tests automatiques.** Les tests de l'exercice font exactement ce que fait le client brut, avec des assertions : poignée de main, schémas de `tools/list`, résultats tirés des données, `isError` sur un SKU inconnu, et **chaque ligne de stdout est un message JSON-RPC**. C'est la bonne façon de tester un serveur MCP : par le protocole, comme le verra un vrai client.

## Brancher le serveur à Claude Code

Claude Code est un hôte MCP. Pour lui ajouter un serveur stdio, tu lui donnes la **commande** qui lance le serveur :

```bash
claude mcp add catalogue-cordee -- sh -c 'cd /chemin/vers/training_ia/exercises/12-serveur-mcp-catalogue && exec ../../node_modules/.bin/tsx ts/main.ts'

# version Python
claude mcp add catalogue-cordee -- sh -c 'cd /chemin/vers/training_ia/exercises/12-serveur-mcp-catalogue && exec ../../.venv/bin/python py/main.py'
```

- `catalogue-cordee` est le nom du serveur dans Claude Code ; tout ce qui suit `--` est la commande à lancer.
- Le `cd` n'est pas décoratif : Claude Code lance le serveur depuis **son** dossier courant, pas depuis celui du serveur, et ton serveur lit `data/` en chemin relatif. Sois toujours explicite sur le dossier et les chemins.
- Pourquoi pas `pnpm ex 12` ? Parce que pnpm affiche un en-tête (`> training-ia@ ex …`) **sur stdout** avant de lancer ton programme : la première ligne reçue par Claude Code n'est pas du JSON-RPC. Les lanceurs (`npm`, `pnpm`, scripts shell bavards) sont un grand classique de stdout pollué.
- Variables d'environnement : `-e CLE=valeur`. Portée : `-s local` (défaut : toi, dans ce projet), `-s project` (fichier `.mcp.json` versionné, partagé avec l'équipe), `-s user` (tous tes projets).

En portée `project`, la configuration est un simple fichier JSON à la racine du dépôt (ici, le chemin du `cd` est relatif au dossier d'où tu lances Claude Code, la racine du projet) :

```json
{
  "mcpServers": {
    "catalogue-cordee": {
      "command": "sh",
      "args": ["-c", "cd exercises/12-serveur-mcp-catalogue && exec ../../node_modules/.bin/tsx ts/main.ts"]
    }
  }
}
```

Ensuite : `claude mcp list` (état de chaque serveur), `claude mcp get catalogue-cordee`, `claude mcp remove catalogue-cordee`, et `/mcp` dans une session pour voir les serveurs connectés et leurs outils. Dans Claude Code, tes outils s'appellent `mcp__catalogue-cordee__rechercher_produits`, etc., et Claude Code te demande l'autorisation avant de les utiliser. Essaie : « Quelles cordes à moins de 180 € sont disponibles à Chamonix ? » et regarde Claude enchaîner `rechercher_produits` puis `verifier_stock`.

:::info[Les autres façons de brancher Claude à un serveur MCP]
- **Ton propre agent** (module 13) : tu écris le client MCP, tu convertis les outils MCP en outils Claude et tu les exécutes dans ta boucle.
- **Le connecteur MCP de l'API** (bêta `mcp-client-2025-11-20`) : tu passes `mcp_servers: [{ "type": "url", "url": "https://…", "name": "catalogue" }]` et un outil `{ "type": "mcp_toolset", "mcp_server_name": "catalogue" }` dans `tools`, et c'est l'API qui se connecte au serveur. Uniquement des serveurs **distants** joignables par URL : ton serveur stdio local n'est pas concerné. On y revient au module 13, avec le transport HTTP.
:::

## Sécurité : un serveur MCP est une porte d'entrée

Ton serveur exécute des actions à la demande d'un modèle, qui agit lui-même à partir de textes qu'il a lus (mails, pages web, avis clients) et qui peuvent contenir une injection de prompt (module 02). Traite chaque `tools/call` comme une requête venue d'Internet.

- **Moindre privilège.** N'expose que ce qui est nécessaire. Les trois outils de l'exercice ne font que **lire** deux fichiers ; pas d'outil `executer_sql` ou `lire_fichier(chemin)` « pour être souple ». Une écriture (créer une commande, modifier un prix) mérite un outil dédié, étroit, avec confirmation (module 06).
- **Ne fais jamais confiance au client.** Le schéma est validé par le SDK, mais tu valides aussi le métier : format de SKU, bornes, existence. Ne construis jamais un chemin, une requête SQL ou une commande shell à partir d'un argument.
- **Borne les sorties.** `limite` ≤ 20, longueurs maximales : un appel ne doit pas pouvoir vider ta base dans le contexte du modèle.
- **Messages d'erreur utiles, pas bavards.** Le modèle doit savoir quoi corriger, pas voir ta pile d'appels ou tes chemins internes.
- **Les annotations sont des indices.** `readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint` aident l'hôte à décider quoi demander à l'utilisateur ; un client ne doit pas les croire sur parole venant d'un serveur qu'il ne connaît pas.
- **Côté utilisateur** : un serveur stdio est un programme qui tourne **avec tes droits**. N'ajoute que des serveurs dont tu connais le code ou l'éditeur, et relis le `.mcp.json` d'un dépôt cloné avant d'approuver ses serveurs (Claude Code les laisse en attente d'approbation). Le module 13 traite les serveurs non fiables côté client.

## Pièges

- **Un `console.log` / `print` sur stdout** : la cause numéro un des serveurs « qui ne marchent pas ». Logs sur stderr, et méfie-toi des lanceurs qui écrivent sur stdout.
- **Un succès qui contient un message d'erreur** : `{ content: [{ text: "Produit introuvable" }] }` sans `isError` dit au client et au modèle que tout va bien.
- **Python : une exception ordinaire au lieu de `ToolError`** : le modèle ne reçoit que « Error executing tool … ».
- **Python : renvoyer une liste** : un bloc de contenu par élément. Renvoie un objet.
- **Des chemins relatifs au mauvais dossier** : l'hôte choisit le dossier courant. Sois explicite.
- **Des noms d'outils exotiques** : MCP tolère les points et les noms jusqu'à 128 caractères, mais l'API Claude n'accepte que lettres, chiffres, `_` et `-` (64 caractères au plus), et Claude Code préfixe par `mcp__serveur__`. Reste sur du `snake_case` court.
- **Fermer stdin trop tôt pendant un test manuel** : les réponses en cours sont perdues. Attends les réponses avant de fermer.
- **Des tutoriels pour FastMCP ou `server.tool()`** : vérifie toujours les signatures dans le SDK installé.

## À retenir

- MCP sépare les **outils** des **applications** : un serveur, tous les clients. Claude ne voit que des outils ; l'hôte traduit `tools/list` / `tools/call` en `tools` / `tool_use` / `tool_result`.
- Le protocole, c'est du **JSON-RPC 2.0** : requêtes avec `id`, réponses `result` ou `error` associées par `id`, notifications sans `id`.
- Une session : `initialize` → `notifications/initialized` → `tools/list` → `tools/call`… → fermeture de stdin.
- En **stdio**, un message par ligne, et **stdout n'appartient qu'au protocole** : les logs vont sur stderr.
- Le SDK génère le schéma, valide les arguments et emballe les réponses ; la qualité des descriptions, des enums et des bornes reste ton travail (module 06).
- Un échec d'outil est un **résultat** avec `isError: true` et un message exploitable ; les erreurs JSON-RPC sont réservées aux requêtes invalides.
- Un serveur MCP se teste par le protocole, sans LLM ; il se branche à Claude Code avec `claude mcp add nom -- commande`.
- Moindre privilège, validation de tout argument, sorties bornées : le client n'est jamais digne de confiance.

Place à l'exercice : tu vas écrire le serveur MCP du catalogue Cordée, que Claude Code (et ton agent du module 13) pourra interroger.
