# Exercice 12 — Serveur MCP du catalogue

## Contexte

Le catalogue de Cordée (41 produits d'escalade, d'alpinisme et de randonnée, avec les stocks des boutiques d'Annecy et de Chamonix et de l'entrepôt) est demandé partout : l'agent du service client veut vérifier un prix avant de répondre, les développeurs veulent retrouver un SKU depuis Claude Code, et l'équipe achats veut suivre les ruptures.

Plutôt que de recoder l'accès au catalogue dans chaque application, l'équipe décide d'écrire **un serveur MCP** : n'importe quel client MCP pourra s'y brancher. Ton agent du module 13 sera l'un d'eux.

## Objectif

Compléter `exercises/12-serveur-mcp-catalogue/ts/main.ts` (ou `py/main.py`) pour en faire un serveur MCP **stdio** qui expose trois outils : `rechercher_produits`, `fiche_produit` et `verifier_stock`.

Le module `catalogue.ts` / `catalogue.py` est **fourni** : il charge les données et sait déjà chercher, trouver une fiche et calculer un stock. Ton travail est la couche MCP : la déclaration du serveur, des outils et de leurs schémas, le format des résultats, la gestion des erreurs et les logs.

Un serveur stdio ne s'utilise pas seul : c'est le client qui le lance et lui écrit sur stdin. Par exemple, depuis `exercises/12-serveur-mcp-catalogue/` :

```bash
{ printf '%s\n' \
    '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"terminal","version":"1"}}}' \
    '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
    '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"verifier_stock","arguments":{"sku":"COR-103","magasin":"chamonix"}}}'
  sleep 2; } | ../../node_modules/.bin/tsx ts/main.ts
```

affiche (avec la solution de référence) deux lignes de log sur **stderr**, puis deux réponses JSON-RPC sur **stdout**, une par requête (la notification n'a pas de réponse) :

```
[catalogue-cordee] 41 produits chargés
[catalogue-cordee] prêt, en attente de messages sur stdin
{"result":{"protocolVersion":"2025-11-25","capabilities":{"tools":{"listChanged":true}},"serverInfo":{"name":"catalogue-cordee","version":"1.0.0"}},"jsonrpc":"2.0","id":1}
{"result":{"content":[{"type":"text","text":"{\"sku\":\"COR-103\",\"nom\":\"Corde à simple Fil d'Ariane 9,2 mm – 70 m\",\"stocks\":{\"chamonix\":3},\"total\":3,\"mis_a_jour\":\"2026-11-28T07:00:00+01:00\"}"}]},"jsonrpc":"2.0","id":2}
```

(En Python : `../../.venv/bin/python py/main.py`. L'ordre des clés et l'indentation du JSON diffèrent, le SDK annonce aussi des capacités `prompts` et `resources` vides et ajoute un `structuredContent` : le contenu utile est le même.)

Une fois les tests au vert, branche-le à Claude Code et demande : « Quelles cordes à moins de 180 € sont disponibles à Chamonix ? »

## Cahier des charges

1. **Lancement.** Le programme se lance sans argument, avec le dossier `exercises/12-serveur-mcp-catalogue/` comme dossier courant. Il lit `data/catalogue.json` et `data/stocks.json` grâce au module fourni. **Aucun appel à l'API Claude.**
2. **Transport stdio.** Le serveur lit les messages JSON-RPC sur stdin et répond sur stdout, un message par ligne. **stdout ne contient que des messages JSON-RPC** (`"jsonrpc": "2.0"`), rien d'autre. Le serveur se termine quand stdin se ferme.
3. **Log de démarrage.** Au démarrage, le serveur écrit sur **stderr** une ligne qui contient le nombre de produits chargés et le mot « produits », par exemple `[catalogue-cordee] 41 produits chargés`. Tout autre log va aussi sur stderr.
4. **Poignée de main.** La réponse à `initialize` (version `2025-11-25`) annonce la capacité `tools` et un `serverInfo.name` (utilise `catalogue-cordee`).
5. **Outils.** `tools/list` contient les trois outils suivants, chacun avec une **description** d'au moins 20 caractères qui dit à quoi il sert et ce qu'il renvoie, et ces paramètres :

   | Outil | Paramètre | Type | Requis | Contraintes |
   |---|---|---|---|---|
   | `rechercher_produits` | `requete` | texte | **oui** | mots-clés ; chaîne vide = tout |
   | | `categorie` | texte | non | **enum** des 10 catégories (`CATEGORIES` / `Categorie`) |
   | | `prix_max` | nombre | non | prix TTC maximum, > 0 |
   | | `limite` | entier | non | **de 1 à 20**, 5 par défaut |
   | `fiche_produit` | `sku` | texte | **oui** | ex : `COR-101` |
   | `verifier_stock` | `sku` | texte | **oui** | ex : `COR-101` |
   | | `magasin` | texte | non | **enum** `annecy`, `chamonix`, `entrepot` (`MAGASINS` / `Magasin`) |

6. **Résultats.** Un appel réussi renvoie un résultat sans `isError` (ou `isError: false`) dont le `content` contient **un seul bloc `text`** : un **objet JSON**. Les fonctions fournies construisent déjà ces objets :
   - `rechercher_produits` → `{ "total": <nombre de correspondances, avant la limite>, "produits": [{ "sku", "nom", "categorie", "prix" }, …] }`. Aucun résultat → `{ "total": 0, "produits": [] }`, ce n'est **pas** une erreur.
   - `fiche_produit` → la fiche du catalogue : `{ "sku", "nom", "categorie", "prix", "description", "caracteristiques" }`.
   - `verifier_stock` → `{ "sku", "nom", "stocks": { "annecy": 0, "chamonix": 3, "entrepot": 12 }, "total": 15, "mis_a_jour": "…" }`. Avec `magasin`, `stocks` ne contient que ce lieu et `total` ne compte que lui. Un stock à 0 n'est pas une erreur.
7. **Erreurs.**
   - SKU inconnu (`fiche_produit` ou `verifier_stock`) → un **résultat** avec `isError: true`, dont le texte **cite le SKU demandé** et **suggère d'utiliser `rechercher_produits`**. Pas d'erreur JSON-RPC, pas de plantage : le serveur continue de répondre aux requêtes suivantes.
   - Arguments hors schéma (`magasin: "lyon"`, `limite: 500`) → un résultat avec `isError: true`. Si tes schémas sont justes, le SDK s'en charge pour toi.

## Vérifier

```bash
pnpm verify 12          # ou : pnpm verify 12 --py
```

Il n'y a pas de faux serveur API ici : chaque test lance ton serveur, lui parle en JSON-RPC sur stdin et lit stdout, comme le ferait Claude Code. Les tests vérifient :

- la poignée de main (capacité `tools`) et l'arrêt du serveur quand stdin se ferme ;
- `tools/list` : les trois outils, leurs descriptions, les paramètres requis et optionnels ;
- les schémas : enums pour `categorie` et `magasin`, `limite` entière et bornée, refus des valeurs hors schéma ;
- les résultats de chaque outil, comparés aux données de `data/` ;
- le traitement d'un SKU inconnu (`isError: true`, message utile, serveur toujours vivant) ;
- la propreté de stdout (uniquement du JSON-RPC) et le log de démarrage sur stderr.

Puis fais relire ton code : `pnpm review 12`.

Pour l'essayer dans Claude Code (facultatif, voir la fin du cours) :

```bash
claude mcp add catalogue-cordee -- sh -c 'cd /chemin/vers/training_ia/exercises/12-serveur-mcp-catalogue && exec ../../node_modules/.bin/tsx ts/main.ts'
```

## Indices

- **TypeScript** : `new McpServer({ name, version })`, puis `server.registerTool(nom, { title, description, inputSchema, annotations }, async (args) => résultat)`. `inputSchema` est un objet de schémas zod : `z.enum(CATEGORIES).optional()`, `z.number().int().min(1).max(20).default(5)`, `.describe("…")`. Termine par `await server.connect(new StdioServerTransport())`.
- **TypeScript** : un résultat, c'est `{ content: [{ type: "text", text: JSON.stringify(objet) }] }` ; une erreur d'outil, le même avec `isError: true`. Le type `CallToolResult` (déjà importé) t'aide à ne rien oublier.
- **Python** : `mcp = MCPServer("catalogue-cordee", version="1.0.0")`, puis une fonction par outil décorée par `@mcp.tool(description="…")`. Les paramètres s'écrivent `Annotated[Categorie | None, Field(description="…")] = None` ou `Annotated[int, Field(ge=1, le=20, description="…")] = 5`. Renvoie le **dict** produit par le module fourni ; termine par `mcp.run()`.
- **Python** : pour un SKU inconnu, `raise ToolError("…")`. Une autre exception ne transmettrait au client que « Error executing tool … ».
- Logs : `console.error(...)` ou `print(..., file=sys.stderr)`. Jamais `console.log` ni `print` sans `file=`.
- Les annotations `{ readOnlyHint: true }` / `ToolAnnotations(read_only_hint=True)` ne sont pas testées, mais elles disent honnêtement au client que tes outils ne modifient rien.
- Un test échoue sans explication claire ? Sous chaque test en échec, la plateforme affiche la fin de la sortie d'erreur (stderr) de ton serveur : exception au démarrage, traceback, tes propres logs. Pour voir ce qui passe sur stdout, rejoue la session à la main (commande de l'Objectif) ou inspire-toi de l'exemple `pnpm example 12 client-brut`, qui affiche chaque message.

## Pour aller plus loin

- Déclare un `outputSchema` pour `verifier_stock` et renvoie aussi `structuredContent` (voir « Sortie structurée » dans le cours). En Python, remplace `dict[str, Any]` par un modèle pydantic pour obtenir un schéma précis.
- Ajoute un outil `comparer_produits` qui prend de 2 à 4 SKU et renvoie leurs caractéristiques côte à côte. Pense au schéma (tableau borné) et au cas où un des SKU est inconnu.
- Branche le serveur à Claude Code, pose trois questions réelles (« un baudrier léger pour l'alpinisme ? », « qu'avez-vous en stock pour un enfant de 6 ans ? ») et note les outils appelés. Les descriptions guident-elles bien le modèle ? Améliore-les.
- Au module 13, ton agent se connectera à ce serveur ; tu y ajouteras une ressource (la fiche produit) et un prompt.
