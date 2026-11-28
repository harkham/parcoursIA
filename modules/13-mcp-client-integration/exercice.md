# Exercice 13 — Agent MCP

## Contexte

Cordée ouvre un conseiller en ligne sur son site. Les clients posent leurs questions (« Je débute en salle, quel baudrier me conseillez-vous ? ») et l'agent doit répondre à partir du **vrai** catalogue : produits, prix, stocks des boutiques, conditions de vente.

Tout cela est déjà publié par le serveur MCP du catalogue, que l'équipe catalogue maintient (c'est ton serveur du module 12, enrichi d'une ressource et d'un prompt). Ton agent ne recopie rien : il se branche au serveur, découvre ce qu'il expose et route vers lui les appels d'outils de Claude.

## Objectif

Compléter `exercises/13-agent-mcp/ts/main.ts` (ou `py/main.py`). Le serveur est fourni à côté : `ts/serveur.ts` (ou `py/serveur.py`), avec `catalogue.ts` / `catalogue.py`. **N'y touche pas.** Il expose :

| Primitive | Nom | Rôle |
|---|---|---|
| Outils | `rechercher_produits`, `fiche_produit`, `verifier_stock` | ceux du module 12 |
| Ressource | `cordee://conditions-vente` | livraison, retours, garantie, règles de sécurité (texte Markdown) |
| Prompt | `conseil_client` (argument `question`) | la demande du client, mise entre balises, avec les consignes du conseiller |

```bash
pnpm ex 13 -- "Je débute en salle, quel baudrier me conseillez-vous ?"
```

affiche les logs sur **stderr** (ceux du serveur, qui hérite du stderr de l'agent, et les appels d'outils) puis la réponse sur **stdout** :

```
[catalogue-cordee] 41 produits chargés
[outil] rechercher_produits {"requete":"baudrier","categorie":"baudriers"}
[outil] verifier_stock {"sku":"BAU-101"}
Pour débuter en salle, je vous conseille le baudrier Salève (BAU-101, 59,90 €) : confortable et simple à régler…
[catalogue-cordee] arrêt propre : le client a fermé la connexion
```

La dernière ligne compte : le serveur signale à l'arrêt s'il a été **fermé proprement** ou **abandonné** par l'agent (« processus orphelin »).

## Cahier des charges

1. **La question** est formée de tous les arguments, joints par des espaces. Sans question : message d'usage sur stderr, code de sortie **1**, aucun appel à l'API.
2. **Le serveur** est lancé par l'agent comme processus enfant, en stdio :
   - son chemin est calculé à partir du fichier de l'agent (`import.meta.url`, `__file__`), jamais du dossier courant : les tests tournent dans un dossier temporaire qui ne contient que `data/` ;
   - avec le même interpréteur que l'agent : `process.execPath` et `--import <tsx résolu par import.meta.resolve("tsx")>` en TS, `sys.executable` en Python ;
   - sans transmettre ton environnement : l'environnement minimal du SDK suffit, et ta clé API ne doit pas partir chez le serveur. Le dossier courant est hérité : le serveur y lit `data/`.
3. **Les outils** envoyés à Claude sont ceux de `tools/list`, convertis au format de l'API : `name`, `description` et `input_schema` (le `inputSchema` du serveur, **sans modification**), et aucun autre champ. Ils sont renvoyés à chaque appel.
4. **La ressource** `cordee://conditions-vente` est lue (`resources/read`) et son texte **complet** figure dans le prompt système, en plus de tes consignes.
5. **Le prompt** `conseil_client`, obtenu avec `{ question }` (`prompts/get`), fournit les premiers messages : le premier appel à l'API contient **un seul** message, de rôle `user`, dont le texte est **exactement** celui produit par le serveur.
6. **La boucle** (modèle `MODEL` (`claude-sonnet-5-5` par défaut), pas de `tool_choice` forcé) : tant que `stop_reason` vaut `"tool_use"`, l'agent :
   - ajoute **tout** `response.content` comme message assistant ;
   - appelle `tools/call` pour chaque bloc `tool_use`, et signale chaque appel sur stderr : `[outil] <nom> <entrée JSON>` ;
   - renvoie un `tool_result` par appel, tous dans **un seul** message user, avec le bon `tool_use_id`. Son contenu reprend les blocs `text` du résultat MCP, **même texte**, et `is_error` reprend `isError`. Si le client MCP lève une exception (erreur de protocole, arguments refusés, connexion perdue), l'agent ne s'arrête pas : il renvoie un `tool_result` avec `is_error: true` et le message.
7. **Le plafond** est de 6 appels à l'API. Si la 6ᵉ réponse demande encore des outils : message contenant « plafond » sur stderr, code **4**.
8. **La fin** : `max_tokens` → message sur stderr, code **2** ; `refusal` → message sur stderr, code **3** ; erreur de l'API (`APIError`) → message sur stderr, code **1** ; sinon, les blocs `text` de la dernière réponse sur stdout, code **0**.
9. **La fermeture** : dans tous les cas (codes 0 à 4), l'agent ferme la connexion MCP **avant** de quitter. Le serveur doit écrire « arrêt propre », jamais « orphelin ».

## Vérifier

```bash
pnpm verify 13          # ou : pnpm verify 13 --py
pnpm verify 13 -v       # pour voir les requêtes envoyées à l'API
```

Les tests utilisent le faux serveur API **et** le vrai serveur MCP fourni, lancé par ton agent. Pour vérifier que tu transmets ce que dit le serveur sans le recoder, ils interrogent eux-mêmes le serveur et comparent. Ils vérifient :

- les outils envoyés à Claude (noms, descriptions, schémas identiques à ceux du serveur, format de l'API) ;
- la ressource dans le prompt système et le message produit par le prompt `conseil_client` ;
- l'aller-retour : assistant renvoyé à l'identique, `tool_result` lié par `tool_use_id`, contenu identique à celui du serveur ;
- deux `tool_use` dans une même réponse : deux `tool_result` dans un seul message ;
- une erreur côté serveur (SKU inconnu) : `is_error: true` et le message du serveur ;
- le plafond (code 4) et le refus (code 3), avec, dans chaque cas, un serveur arrêté proprement ;
- le cas sans question (code 1).

Puis fais relire ton code : `pnpm review 13`.

## Indices

- **TypeScript** : `new StdioClientTransport({ command, args })`, `new Client({ name, version })`, `await client.connect(transport)`. Ensuite `client.listTools()`, `client.readResource({ uri })`, `client.getPrompt({ name, arguments })`, `client.callTool({ name, arguments })`, et `await client.close()`.
- **TypeScript** : `process.exit()` ne passe pas par les `finally`. Fais renvoyer un code à ta fonction principale, ferme le client dans le `finally`, puis appelle `process.exit(code)`.
- **Python** : `async with Client(StdioServerParameters(command=..., args=[...])) as mcp:`, puis `await mcp.list_tools()`, `await mcp.read_resource(uri)`, `await mcp.get_prompt(nom, {...})`, `await mcp.call_tool(nom, arguments)`. Utilise `anthropic.AsyncAnthropic()` : le SDK MCP est asynchrone.
- **Python** : dans le bloc `async with`, sors par `return code`, jamais par `sys.exit()`, et attrape `anthropic.APIError` **dans** le bloc. Sinon, l'exception ressort enveloppée dans un `ExceptionGroup` et le code de sortie est perdu.
- Le contenu d'une ressource est dans `contents[i].text` ; celui d'un message de prompt dans `messages[i].content.text`.
- Les deux SDK Anthropic ont des convertisseurs MCP prêts à l'emploi (voir le cours). Écris d'abord la conversion toi-même : c'est le cœur de l'exercice.
- Pour voir ce que le serveur expose, lance `pnpm example 13 client-sdk` : l'exemple montre la même démarche sur un autre serveur.

## Pour aller plus loin

- Ajoute une **liste blanche** d'outils et une **confirmation** sur stdin pour les outils marqués à confirmer (voir la section sécurité du cours). Que se passe-t-il si Claude demande un outil absent de la liste ?
- Branche ton agent à **deux serveurs** (le catalogue et `serveur-boutiques` des exemples) : préfixe les noms d'outils par le serveur et route chaque appel vers le bon client.
- Remplace ta boucle par les helpers MCP du SDK et le Tool Runner. Compare la longueur du code et ce que tu as perdu (trace, plafond, contrôle des erreurs).
- Expose le serveur du catalogue en **HTTP** avec un jeton (inspire-toi de `serveur-boutiques`) et connecte ton agent par `StreamableHTTPClientTransport` / `streamable_http_client`.
