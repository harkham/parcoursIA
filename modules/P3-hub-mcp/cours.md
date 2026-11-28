# Hub MCP d'entreprise : projet final

Au module 12, tu as écrit un serveur MCP pour le catalogue. Au module 13, un agent qui s'y connecte, avec des ressources, des prompts et le transport HTTP. Depuis, chez Cordée, la demande a explosé : l'agent du service client veut les commandes et les clients, les développeurs veulent la documentation interne dans Claude Code, l'équipe achats veut les stocks, et Claire Montet voudrait que les agents puissent **ouvrir des tickets**. Chacun a commencé à brancher « son » accès aux données, avec ses propres règles.

Samir Aït, responsable informatique, tranche : « Un seul point d'entrée. Un hub MCP, avec des droits par application, un journal de tout ce qui passe, et aucune écriture sans garde-fou. » C'est ton projet.

Ce guide te donne le besoin, une architecture, les décisions à prendre, les jalons et les pièges. Pas la solution : c'est toi qui conçois.

## Le besoin

| Client du hub | Ce qu'il doit pouvoir faire | Ce qu'il ne doit jamais voir |
|---|---|---|
| **Agent SAV** (ton agent, celui du projet P1) | Catalogue, stocks, clients, commandes, colis, tickets, documentation ; créer un ticket | — |
| **Claude Code des développeurs** | Catalogue, stocks, documentation | Toute donnée client |
| **Application achats** | Catalogue et stocks | Clients, commandes, documentation |
| **Conseiller humain** (Claude Code ou Claude Desktop) | Comme l'agent SAV | — |

Les rôles sont décrits dans `data/acces.json`. Les données :

| Fichier | Contenu |
|---|---|
| `catalogue.json`, `stocks.json` | 41 produits, stocks des boutiques d'Annecy, de Chamonix et de l'entrepôt |
| `clients.json`, `orders.json`, `shipments.json` | 20 clients, 21 commandes, 15 expéditions (les mêmes que dans le projet P1) |
| `tickets.json` | 8 tickets existants, dont certains ouverts sur des commandes en cours |
| `docs/*.md` | 12 documents internes : charte, livraison, retours, garanties, sécurité des produits, procédure des tickets, guide des tailles… |
| `acces.json` | les rôles et ce que chacun peut utiliser (sans aucun jeton) |

## Une architecture proposée

Un seul serveur, deux transports, et des couches qui s'empilent toujours dans le même ordre : **qui es-tu** (authentification), **as-tu le droit** (rôle), **ta demande est-elle valide** (schéma puis règles métier), **exécution**, **trace**.

```mermaid
flowchart LR
    subgraph clients["Clients"]
      AG["Agent SAV<br/>ton agent client"]
      CC[Claude Code<br/>développeurs]
      ACH[App achats]
    end
    AG -- "HTTP + Bearer" --> AUTH
    ACH -- "HTTP + Bearer" --> AUTH
    CC -- "stdio, rôle local" --> ROLE
    subgraph hub["Hub MCP Cordée"]
      AUTH[Authentification<br/>jeton → rôle] --> ROLE[Rôle<br/>outils visibles]
      ROLE --> VAL[Validation<br/>schéma + métier]
      VAL --> LEC[Outils lecture<br/>ressources, prompts]
      VAL --> ECR[creer_ticket<br/>deux temps]
      LEC --> AUD[(Journal d'audit)]
      ECR --> AUD
    end
    LEC --> DATA[("data/ en lecture seule")]
    ECR --> OUT[("out/tickets.json")]
```

### Les capacités du hub

Une base cohérente avec `acces.json` (adapte les noms si tu veux, et le fichier avec) :

| Primitive | Nom | Rôle |
|---|---|---|
| Outil | `rechercher_produits`, `fiche_produit`, `verifier_stock` | Le catalogue, comme au module 12 |
| Outil | `trouver_client` | Un client par e-mail ou identifiant ; jamais de recherche floue par nom |
| Outil | `commandes_client`, `trouver_commande`, `suivi_colis` | Les commandes et colis, avec contrôle de cohérence (la commande appartient-elle au client indiqué ?) |
| Outil | `lister_tickets` | Les tickets d'un client ou d'une commande, filtrables par statut |
| Outil | `rechercher_docs` | Recherche par mots-clés dans `docs/`, renvoie des extraits et l'URI de la ressource |
| Outil | `creer_ticket` | **La seule écriture**, encadrée (voir plus bas) |
| Ressource | `cordee://docs/{slug}` | Chaque document interne, lisible par l'hôte (liste + lecture) |
| Prompt | `reponse_client`, `fiche_incident`, `brief_produit`… | Gabarits métier choisis par l'utilisateur (au moins trois) |

Rappel du module 12 : un **outil** est choisi par le modèle, une **ressource** par l'application (elle décide quoi mettre en contexte), un **prompt** par l'utilisateur (souvent une commande `/` dans Claude Code). `rechercher_docs` et la ressource `cordee://docs/{slug}` se complètent : le modèle cherche, l'hôte lit.

### L'écriture encadrée

Créer un ticket a des conséquences : quelqu'un va le traiter, un ticket `securite` déclenche le service qualité. Le modèle ne doit pas pouvoir en créer « en passant », ni en double. La proposition : une écriture **en deux temps**, imposée par le serveur.

```mermaid
sequenceDiagram
    participant U as Conseiller
    participant AG as Agent client
    participant A as API Claude
    participant H as Hub MCP
    AG->>A: question + outils du hub
    A-->>AG: tool_use creer_ticket (sans confirmation)
    AG->>H: tools/call creer_ticket
    H->>H: validation métier, doublon ?
    H-->>AG: aperçu + jeton de confirmation (5 min)
    AG->>A: tool_result (aperçu)
    A-->>AG: texte « je propose ce ticket, confirmez-vous ? »
    AG->>U: affiche l'aperçu, demande oui ou non
    U-->>AG: oui
    AG->>A: « confirmé »
    A-->>AG: tool_use creer_ticket (avec le jeton)
    AG->>H: tools/call creer_ticket + jeton
    H->>H: jeton valide et lié au même contenu ?
    H-->>AG: TCK-0424 créé
    H->>H: journal d'audit
```

Le jeton de confirmation est lié au **contenu exact** du ticket (une empreinte du sujet, de la catégorie, de la commande…) et expire vite : impossible de faire valider un ticket puis d'en créer un autre avec le même jeton. Le serveur refuse aussi un doublon (même commande, même catégorie, ticket encore ouvert : règle de `docs/procedure-tickets.md`) et renvoie le ticket existant.

## Les contrats

### Le transport HTTP avec jeton

Le module 13 a tout montré : sessions, jeton, client (exemples `serveur-boutiques` et `client-http`). Voici seulement ce qui change pour le hub, vérifié avec les SDK installés (`@modelcontextprotocol/sdk` 1.32, `mcp` 2.3) : le mode **sans état** et le **rôle** tiré du jeton. Le reste (outils, rôles, audit) est ton travail.

:::tabs
```ts
import http from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

// Ta fabrique : un serveur dont les outils dépendent du rôle (moindre privilège).
declare function creerServeur(role: string): McpServer;
// Ta table jeton → rôle, construite depuis l'environnement (jamais en dur).
declare function roleDuJeton(jeton: string): string | undefined;

const httpServer = http.createServer(async (req, res) => {
  const entete = req.headers.authorization ?? "";
  const role = entete.startsWith("Bearer ") ? roleDuJeton(entete.slice(7)) : undefined;
  if (!role) {
    res.writeHead(401, { "content-type": "application/json", "www-authenticate": "Bearer" });
    res.end(JSON.stringify({ error: "jeton manquant ou invalide" }));
    return;
  }
  // + contrôle de l'en-tête Host (DNS rebinding), comme dans serveur-boutiques (module 13).
  // Mode sans état : un serveur et un transport par requête HTTP.
  const server = creerServeur(role);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on("close", () => { transport.close(); server.close(); });
  await server.connect(transport);
  await transport.handleRequest(req, res);
});
httpServer.listen(8765, "127.0.0.1"); // pas 0.0.0.0 : le hub n'est pas exposé au réseau
```
```python
import uvicorn
from starlette.responses import JSONResponse

from mcp.server.mcpserver import Context, MCPServer

mcp = MCPServer("hub-cordee", version="1.0.0")


def role_du_jeton(jeton: str) -> str | None:
    """Ta table jeton → rôle, construite depuis l'environnement (jamais en dur)."""
    ...


class AuthJeton:
    """Middleware ASGI : aucune requête HTTP n'atteint le serveur MCP sans jeton valide."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            entete = dict(scope["headers"]).get(b"authorization", b"").decode()
            if not entete.startswith("Bearer ") or role_du_jeton(entete[7:]) is None:
                reponse = JSONResponse({"error": "jeton manquant ou invalide"}, status_code=401,
                                       headers={"WWW-Authenticate": "Bearer"})
                await reponse(scope, receive, send)
                return
        await self.app(scope, receive, send)  # « lifespan » passe aussi : le SDK en a besoin


# Dans un outil, ctx.headers donne les en-têtes HTTP (None en stdio) : retrouve le rôle.
@mcp.tool(description="…")
def creer_ticket(sujet: str, ctx: Context) -> dict: ...  # ctx n'apparaît pas dans le schéma


app = AuthJeton(mcp.streamable_http_app(stateless_http=True, json_response=True))
uvicorn.run(app, host="127.0.0.1", port=8765)  # uvicorn est déjà installé avec le SDK mcp
```
:::

Deux différences à connaître :

- En **TypeScript**, le mode sans état crée un `McpServer` par requête : c'est le bon endroit pour n'enregistrer que les outils du rôle. En **Python**, un seul `MCPServer` sert toutes les requêtes : le contrôle se fait dans chaque outil (via `ctx.headers`), ou dans un middleware du SDK qui filtre `tools/list` (`MCPServer(..., middleware=[...])`, plus avancé).
- Le SDK Python propose aussi une authentification intégrée (`token_verifier` et `AuthSettings`), pensée pour OAuth : elle exige l'URL d'un serveur d'autorisation. Pour des jetons statiques, le middleware ci-dessus est plus simple. Choisis et justifie.

Côté client, rien de neuf par rapport au module 13 (exemple `client-http`) : le jeton part dans un en-tête (`requestInit` en TypeScript, `httpx2.AsyncClient` en Python). Un 401 lève une `StreamableHTTPError` en TypeScript ; en Python, il ressort du bloc `async with` enveloppé dans une `ExceptionGroup` : attrape l'erreur dans le bloc et sors par un code de retour, comme le montre le module 13. Ton agent affiche un message clair, pas une pile d'appels.

### Le journal d'audit

Une ligne JSON par appel, dans `out/audit.jsonl`. Ce qui compte : **qui**, **quoi**, **résultat**, **durée**, et rien de secret.

```json
{"at":"2026-11-28T10:42:07.512+01:00","role":"agent-sav","transport":"http","methode":"tools/call","outil":"creer_ticket","arguments":{"categorie":"securite","order_id":"CMD-2112","sujet":"(62 caractères)"},"resultat":"aperçu","duree_ms":4}
```

Pas de jeton, pas d'e-mail ni d'adresse en clair (`docs/donnees-personnelles.md`), pas de texte libre complet : la longueur suffit souvent à l'enquête, et le texte peut contenir des données personnelles.

### Les prompts métier

Un prompt MCP est un **gabarit paramétré** qui produit des messages prêts à envoyer. Il vaut par sa précision : quels outils consulter, dans quel ordre, quelles règles appliquer, quel format rendre.

| Prompt | Arguments | Ce qu'il demande au modèle |
|---|---|---|
| `reponse_client` | `order_id`, `ton` (enum) | Consulter commande et colis, appliquer la charte, rédiger une réponse |
| `fiche_incident` | `order_id`, `description` | Vérifier la commande, chercher les tickets existants, proposer un ticket complet |
| `brief_produit` | `sku` | Résumer fiche, stock et conseils d'entretien pour un vendeur |

## Les décisions à prendre

Note chaque choix et sa raison dans le `README.md`.

### 1. HTTP avec ou sans état ?

| Option | Pour | Contre |
|---|---|---|
| **Sans état** (`sessionIdGenerator: undefined`, `stateless_http=True`) | Simple, chaque requête est indépendante, redémarrage sans perte, plusieurs instances possibles | Pas de notifications serveur → client, pas de flux SSE long |
| **Avec état** (sessions, `Mcp-Session-Id`) | Notifications (`listChanged`), élicitation, progression | Sessions à stocker, nettoyer, expirer ; le jeton doit être revérifié à chaque requête quand même |

Pour un hub de lecture avec une écriture en deux temps, le sans-état suffit.

### 2. Les jetons

Un jeton **par application** (pas un jeton partagé), fourni par l'environnement (par exemple une variable `HUB_JETONS` au format JSON `{"<empreinte sha256>": "agent-sav"}`), comparé en temps constant, jamais écrit dans un journal. Stocker l'empreinte plutôt que le jeton protège le fichier de configuration. Et en stdio ? Le processus tourne avec les droits de l'utilisateur qui l'a lancé : pas de jeton, mais un rôle explicite (variable `HUB_ROLE`, `claude-code-dev` par défaut, jamais `conseiller-sav` sans le demander).

### 3. Filtrer la liste ou refuser l'appel ?

| Option | Pour | Contre |
|---|---|---|
| Ne publier dans `tools/list` que les outils du rôle | Le modèle ne voit même pas ce qu'il ne peut pas faire ; contexte plus court | Ne protège pas contre un client qui appelle quand même un outil par son nom |
| Refuser à l'appel (`isError: true`, message clair) | Défense réelle | Le modèle peut essayer en vain |

Fais les deux : filtrer pour le confort, refuser pour la sécurité.

### 4. La confirmation de l'écriture

| Option | Pour | Contre |
|---|---|---|
| **Deux temps avec jeton de confirmation** (proposé ci-dessus) | Imposé par le serveur, marche avec tous les clients | Deux appels ; l'agent doit gérer l'aller-retour humain |
| Paramètre `confirmer: false` par défaut | Très simple | Rien n'empêche le modèle d'envoyer `true` du premier coup |
| **Élicitation** MCP (le serveur demande à l'utilisateur via le client) | Élégant, standard | Nécessite une session avec état et un client qui la gère : tous ne le font pas |
| S'en remettre à l'hôte (Claude Code demande l'autorisation de chaque outil) | Gratuit | L'agent client, lui, n'a pas cette protection ; un humain qui clique « toujours autoriser »… |

### 5. Où écrire les tickets ?

`data/` reste en lecture seule : c'est la « base de production » de l'exercice. Les tickets créés vont dans `out/tickets.json` (ou un fichier par ticket), lus en plus de `data/tickets.json` par `lister_tickets`. Pense à l'écriture concurrente : deux requêtes HTTP simultanées ne doivent pas attribuer le même numéro ni corrompre le fichier (écriture atomique, verrou, ou file).

### 6. Ce que renvoient les outils

Bornés et économes (module 06) : `rechercher_docs` renvoie 5 extraits de 300 caractères avec l'URI, pas des documents entiers ; `trouver_client` renvoie ce que le tableau de `docs/donnees-personnelles.md` autorise pour le rôle ; les listes sont paginées.

### 7. Le transport de l'agent client

Ton agent peut lancer le hub en stdio (simple, local) ou s'y connecter en HTTP (le cas réel : le hub tourne déjà, l'agent n'est qu'un client parmi d'autres). Le projet demande HTTP avec jeton ; garde stdio pour Claude Code.

## Le découpage en jalons

| Jalon | Livrable | Vérification |
|---|---|---|
| 1. Lecture en stdio | Les outils de lecture, en stdio, schémas et erreurs soignés | Client brut (module 12) : `tools/list`, appels, erreurs, stdout propre |
| 2. Ressources et prompts | `cordee://docs/{slug}`, `rechercher_docs`, 3 prompts | `resources/list`, `resources/read` (un slug inconnu, un `../`), `prompts/get` |
| 3. HTTP et jetons | Même serveur en HTTP, rôles depuis `acces.json` | Sans jeton : 401 ; `app-achats` ne voit ni n'appelle `trouver_client` |
| 4. Écriture encadrée | `creer_ticket` en deux temps, doublons, persistance | Jeton expiré, jeton réutilisé, contenu modifié, doublon : tous refusés |
| 5. Audit | `out/audit.jsonl` | Aucune ligne ne contient de jeton ni d'e-mail (vérifie-le par un test) |
| 6. Agent client | Connexion HTTP, conversion des outils, boucle, confirmation humaine, ressource et prompt | Faux serveur API + hub réel en local |
| 7. Claude Code | `claude mcp add` en stdio et en HTTP | Une session réelle copiée dans `exemples/` |
| 8. Livraison | `README.md`, `eval/`, `exemples/` | Jeu d'évaluation de l'agent rejoué |

## L'agent client

C'est le module 13 appliqué à ton propre hub. Les étapes :

1. Se connecter en HTTP avec le jeton du rôle `agent-sav`, `listTools` / `list_tools`. En Python, `mcp.Client` est en mode `"auto"` : face à un hub Python, il parle la révision 2026-07-28, sans session ; `mode="legacy"` force la poignée de main (module 13). En TypeScript, `close()` en fin de programme, toujours.
2. Convertir chaque outil MCP en outil Claude comme au module 13 : un objet neuf avec `name`, `description` et `input_schema` (l'`inputSchema` du serveur, tel quel) ; l'API refuse les champs qu'elle ne connaît pas (`title`, `annotations`…). La liste blanche du module 13 vaut aussi pour ton propre hub : défense en profondeur.
3. La boucle du module 07 : chaque `tool_use` devient un `tools/call` ; le résultat MCP (`content`, `isError`) devient un `tool_result` (`content`, `is_error`).
4. La confirmation : quand le hub renvoie un aperçu de ticket, ton agent le montre à l'humain et attend son « oui » avant de laisser le modèle confirmer.
5. Les ressources et prompts : une option `--doc <slug>` lit une ressource et l'ajoute au contexte (un bloc `document` ou un texte balisé), une option `--prompt <nom>` récupère le gabarit et l'utilise comme premier message.

Le contenu renvoyé par le hub (descriptions de tickets écrites par des clients, documents) est une **donnée** pour le modèle : traite-le comme au module 14.

## Brancher le hub à Claude Code

En stdio, comme au module 12, avec un rôle explicite et une commande directe (pas `pnpm`, qui écrit sur stdout) :

```bash
claude mcp add hub-cordee -e HUB_ROLE=claude-code-dev -- sh -c 'cd /chemin/vers/training_ia/exercises/P3-hub-mcp && exec ../../node_modules/.bin/tsx ts/main.ts serveur'
```

En HTTP, le hub tournant déjà (`pnpm ex P3 -- serveur --http`), avec un en-tête :

```bash
claude mcp add --transport http hub-cordee-http http://127.0.0.1:8765/mcp --header "Authorization: Bearer $JETON_CONSEILLER"
```

Dans une session : `/mcp` pour voir les serveurs connectés et leurs capacités ; Claude Code demande ton autorisation avant chaque appel d'outil. Regarde comment ta version de Claude Code présente les prompts et les ressources du hub (commandes `/`, mentions `@`) et note-le dans ton `README.md`.

## Tester

Le serveur se teste **par le protocole**, sans API (module 12) : un client (brut ou SDK) qui lance le hub en stdio ou l'interroge en HTTP, et des assertions sur les réponses. Le client de test JSON-RPC du module 12 (`modules/12-mcp-serveur/mcp-test-client.ts`) se réutilise tel quel ; si tes tests lancent le hub TypeScript depuis un autre dossier, résous `tsx` avec `import.meta.resolve("tsx")` (module 13). L'agent se teste avec le **faux serveur** de l'API que tu écris toi-même (module 10 : un scénario de réponses, `ANTHROPIC_BASE_URL`), le hub réel tournant en local. Le module 10 n'impose pas de lanceur ; ce projet demande `node:test` (`tsx --test`) ou `unittest`. Les tests les plus utiles :

- stdout ne contient que du JSON-RPC en stdio ;
- chaque rôle voit exactement ses outils, et un appel interdit est refusé ;
- sans jeton ou avec un mauvais jeton : 401 ;
- `creer_ticket` : aperçu, confirmation, jeton expiré, réutilisé, contenu modifié, doublon ;
- `cordee://docs/..%2Facces.json` (et ses variantes) est refusé ;
- le journal d'audit ne contient ni jeton ni e-mail ;
- l'agent : la confirmation humaine « non » n'aboutit à aucune création.

## Les pièges

- **stdout pollué** en stdio : logs sur stderr, lanceur direct (module 12).
- **Le jeton dans les logs**, dans un message d'erreur ou dans le journal d'audit. Ni en clair, ni « masqué à moitié ».
- **Le serveur qui écoute sur `0.0.0.0`** : il est alors joignable par tout le réseau. `127.0.0.1` par défaut, et en TypeScript, vérifie l'en-tête `Host` contre le DNS rebinding (le SDK Python le fait d'office sur `127.0.0.1`) : voir l'encadré du module 13.
- **Un client qui ne se ferme pas** : sans `close()`, le programme TypeScript ne se termine pas, et `process.exit()` saute les `finally` ; en Python, un `sys.exit()` dans le bloc `async with` ressort en `ExceptionGroup` (module 13).
- **Lancer le hub TypeScript depuis un autre dossier** (tests, agent en stdio) : `--import tsx` se résout depuis le dossier courant ; utilise `import.meta.resolve("tsx")` (module 13).
- **Un prompt MCP qui finit par un message `assistant`** : c'est un pré-remplissage, refusé sur Opus 5.5 (module 13). Tes gabarits finissent par un message `user`.
- **La traversée de chemin** dans `cordee://docs/{slug}` : avec les SDK installés, le Python refuse `cordee://docs/..%2Facces.json` (sa protection `ResourceSecurity` est active par défaut), alors que le TypeScript transmet à ta fonction le slug `..%2Facces.json` tel quel, encodé. Il suffit alors d'un `decodeURIComponent` suivi d'un `path.join` pour servir `data/acces.json`. Dans les deux cas, ne construis jamais un chemin à partir du slug : cherche le slug dans la liste des documents connus.
- **`ToolError` en Python** pour tout échec prévu, sinon le modèle ne reçoit que « Error executing tool … » (module 12). Le message est préfixé par le SDK : garde-le court et utile.
- **Faire confiance au rôle déclaré par le client** (un en-tête `X-Role`) : le rôle se déduit du jeton, côté serveur.
- **Faire confiance aux annotations** : `readOnlyHint: true` est une information pour l'hôte, pas une protection. Ton code de `creer_ticket` se protège lui-même.
- **La course au numéro de ticket** en HTTP : deux créations simultanées.
- **Un hub qui renvoie trop** : des documents entiers, toutes les commandes d'un client depuis 2020. Borne et pagine.
- **Des noms d'outils trop longs** : Claude Code les préfixe par `mcp__hub-cordee__` ; l'API Claude limite les noms à 64 caractères.

## Les modules à relire

| Module | Pour |
|---|---|
| 05 Tool use et 06 Concevoir des outils | Descriptions, schémas, erreurs exploitables, sorties bornées, outils dangereux et confirmation |
| 07 L'agent loop | La boucle de l'agent client, l'approbation humaine |
| 10 Évaluer et tester | Le faux serveur et ses scénarios pour l'agent, le jeu d'évaluation, le seuil bloquant (code 5) |
| 12 MCP, partie 1 | Serveur, stdio, erreurs d'outil, tests par le protocole (`mcp-test-client.ts`), `claude mcp add` |
| 13 MCP, partie 2 | Client MCP (`close()`, mode `"auto"`, `ExceptionGroup`), conversion des outils, ressources, prompts, HTTP streamable et jeton (exemples `serveur-boutiques`, `client-http`), connecteur MCP de l'API (`connecteur-api`), serveurs non fiables |
| 14 Mise en production | Moindre privilège, secrets, journaux structurés, données non fiables |

## À retenir

- Un hub MCP, c'est un empilement fixe : authentification, rôle, validation, exécution, trace.
- Le même code métier sert stdio (outils locaux, Claude Code) et HTTP (service partagé) ; seul le transport change.
- Le rôle vient du jeton, le jeton vient de l'environnement, et ni l'un ni l'autre n'apparaît dans un journal.
- On filtre la liste des outils pour le confort et on refuse l'appel pour la sécurité.
- Une écriture se confirme en deux temps, liée au contenu exact, et refuse les doublons.
- Un serveur MCP se teste par le protocole ; l'agent, avec un faux serveur d'API.

Le cahier des charges précise les livrables et la grille d'évaluation.
