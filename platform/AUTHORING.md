# Guide de rédaction des modules

Ce document décrit **comment un module est construit** et **ce que contient le parcours**. Le module `00-demarrage` est la référence : lis-le en entier (cours, exercice, spec, starter, solution) avant d'écrire quoi que ce soit. Le module `05-tool-use` est la référence pour un exercice à outils (spec avec helpers, starter avec échafaudage) : lis-le aussi. Attention : `exercises/00-hello-claude/ts/main.ts` a déjà été complété par l'apprenant ; le modèle de starter TS est `exercises/05-suivi-commande/ts/`, et le starter Python du 00 reste un bon exemple. Ne modifie jamais un fichier de `exercises/` qui ne t'appartient pas.

## 1. Public, ton, langue

- Public : un développeur à l'aise avec le code, débutant sur les API de LLM, qui veut devenir **autonome** pour construire n'importe quel service IA.
- Tout le texte destiné à l'apprenant est en **français correct avec tous les accents**, au **tutoiement**, direct, concret, sans remplissage.
- Code : commentaires en français. Identifiants : anglais pour le technique (`client`, `response`, `messages`, `tools`), français accepté pour le métier (`commande`, `prixEntree`), comme dans le module 00. Reste cohérent dans un module.
- Le fil rouge est **Cordée**, boutique en ligne fictive de matériel d'escalade et de randonnée à Annecy, 40 salariés. Toutes les données d'exercice (mails, logs, commandes, docs internes, avis…) sont réalistes, en français, cohérentes avec cette entreprise. N'utilise aucune marque ou personne réelle.

## 2. Structure d'un module

```
modules/NN-slug/
  module.json        métadonnées (voir ci-dessous)
  cours.md           le cours
  qcm.json           le QCM de fin de cours (absent pour les projets, voir §3)
  exercice.md        l'énoncé de l'exercice
  spec.ts            les tests automatiques (absent pour les projets)
  examples/          2 à 4 programmes complets : nom.ts ET nom.py (même nom, tirets autorisés)
exercises/<dir>/     ESPACE DE L'APPRENANT
  ts/main.ts         point de départ TypeScript (+ fichiers d'aide éventuels dans ts/)
  py/main.py         point de départ Python (+ fichiers d'aide éventuels dans py/)
  data/              données lues par le programme (copiées dans le dossier courant des tests)
solutions/<dir>/
  ts/main.ts         solution de référence TypeScript (+ fichiers d'aide)
  py/main.py         solution de référence Python (+ fichiers d'aide)
```

`module.json` :

```json
{
  "id": "05",
  "kind": "module",
  "title": "Titre court : sous-titre",
  "summary": "Une à deux phrases.",
  "duration": "2 h",
  "objectives": ["4 à 6 objectifs mesurables, verbes d'action"],
  "exercise": { "dir": "05-suivi-commande", "title": "Nom du service", "pitch": "Une phrase." }
}
```

Le titre est de la forme `Court : long` : la partie avant ` : ` s'affiche dans la barre latérale. Pour les projets finaux : `"kind": "projet"`, `"id": "P1"`.

### Exécution

- `data/` n'existe que dans `exercises/<dir>/` (les tests le copient depuis là, y compris pour la solution) ; les fichiers d'aide (`ts/commandes.ts`, `py/catalogue.py`…) doivent en revanche être **dupliqués** dans `solutions/<dir>/`.
- `pnpm ex NN [--py]` lance `exercises/<dir>/{ts/main.ts | py/main.py}` avec **le dossier `exercises/<dir>/` comme dossier courant** : le programme lit donc `data/...` en chemin relatif et écrit ses sorties dans `out/...`.
- Les tests copient `data/` dans un dossier temporaire qui devient le dossier courant : mêmes chemins relatifs.
- `pnpm example NN nom [--py]` lance `modules/NN-slug/examples/nom.{ts,py}` avec `examples/` comme dossier courant (place-y les petites données d'exemple si besoin).
- TypeScript est exécuté par `tsx` (ESM, `await` au niveau racine autorisé, imports relatifs sans extension). Python par `.venv/bin/python` (Python 3.12, SDK `anthropic` 2.14, `mcp` 2.3, `pydantic` 2).
- Dépendances disponibles et **figées** (ne pas en ajouter) : `@anthropic-ai/sdk` 1.14, `zod` 4, `@modelcontextprotocol/sdk` 1.32, bibliothèques standard Node 24 et Python 3.12, `anthropic`, `mcp`, `pydantic`. Pas de serveur HTTP tiers : `node:http` et `http.server`.

## 3. Le cours (`cours.md`)

- Un `# Titre` (masqué dans l'interface, repris de module.json), puis des `##` sections.
- Progression : le problème concret chez Cordée → le concept → un schéma → le code (TS + Python) → les pièges → « À retenir ».
- **Au moins deux schémas Mermaid** (` ```mermaid `) qui montrent le vrai mécanisme (séquence de requêtes, boucle, flux de données), pas de la décoration. Un schéma invalide s'affiche en texte brut : mets entre guillemets tout libellé qui contient des caractères spéciaux (`A["get_order(id) : JSON"]`, `B{"tool_use ?"}`), évite les `;` et les accolades dans les libellés de séquence. Les schémas seront contrôlés dans le navigateur à la fin.
- **Tout extrait de code applicatif existe dans les deux langages**, dans un bloc d'onglets, TypeScript d'abord :

````markdown
:::tabs
```ts
// TypeScript
```
```python
# Python
```
:::
````

- Encadrés : `:::info`, `:::tip`, `:::warning` (titre optionnel : `:::warning[Mon titre]`). Avec parcimonie.
- Tableaux pour comparer (paramètres, options, coûts).
- Montrer le JSON réellement échangé quand ça éclaire (requête et réponse).
- Longueur indicative : 350 à 700 lignes. Dense mais lisible ; pas de paragraphe creux.
- Termine par « À retenir » (5 à 8 puces) et une phrase qui amène l'exercice.
- Référence les autres modules par leur numéro (voir le plan §7).

### Le QCM de fin de cours (`qcm.json`)

Affiché sous le cours, il dit à l'apprenant s'il a compris les points importants (seuil : 75 % de bonnes réponses) et quelles sections relire. Format documenté en tête de `platform/cli/check-qcm.ts` ; modèle : `modules/00-demarrage/qcm.json`.

- 6 à 10 questions (8 conseillées) sur les **objectifs et les pièges** du module, pas sur des détails anecdotiques. Préfère les mises en situation (« ton programme fait X, il se passe Y : pourquoi ? ») à la récitation.
- 4 choix, une seule bonne réponse incontestable d'après le cours ; les leurres sont des idées fausses plausibles (recettes périmées, confusions courantes).
- Une explication qui justifie la bonne réponse et démonte le piège principal, et le titre exact de la section `##` à relire.
- `pnpm check:qcm NN` contrôle le format, les sections, et l'absence de biais (bonne réponse toujours au même rang ou presque toujours la plus longue). Si tu renommes une section du cours, relance-le.

## 4. Les exemples (`examples/`)

2 à 4 programmes **complets et lançables**, chacun montrant une idée du cours (pas l'exercice résolu). Un module sans appel à l'API (serveur MCP…) a des exemples qui n'appellent pas l'API ; ils doivent alors **se terminer seuls** (ex : un client qui lance le serveur, échange, puis s'arrête). Même nom de base en `.ts` et `.py`. En-tête : ce que montre l'exemple + la commande pour le lancer. Ils appellent la vraie API : ils ne sont pas exécutés par les tests, mais doivent passer le typecheck (TS) et `python -m py_compile` (Python).

## 5. L'exercice

### L'énoncé (`exercice.md`)

Sections : **Contexte** (le besoin chez Cordée), **Objectif** (avec un exemple d'exécution et de sortie), **Cahier des charges** (contrat précis et numéroté : arguments, stdin, fichiers lus dans `data/`, sorties sur stdout et/ou dans `out/`, codes de sortie, contraintes sur les appels API), **Vérifier** (`pnpm verify NN`, ce que vérifient les tests), **Indices**, **Pour aller plus loin**.

**Codes de sortie communs à tous les CLI du parcours** (à reprendre tels quels quand ils s'appliquent) : `0` succès ; `1` usage incorrect ou erreur API ; `2` réponse tronquée (`max_tokens`) ; `3` refus (`refusal`) ; `4` plafond d'itérations atteint ; `5` seuil de qualité non atteint (banc d'évaluation, module 10).

Données : les valeurs sont en français ; les clés JSON peuvent être en anglais quand elles doivent coller aux arguments des outils (`order_id`, `tracking_number`), pour que le modèle enchaîne les appels sans ambiguïté.

Le contrat doit être assez précis pour être testé automatiquement, sans imposer l'implémentation interne. Un exercice = un **vrai service** utile pour Cordée.

### Le point de départ (`exercises/<dir>/`)

- Fournis l'échafaudage non-IA (lecture des fichiers, parsing des données, affichage) pour que l'apprenant se concentre sur le sujet du module. Les parties à écrire sont marquées `// TODO n : …` / `# TODO n : …`.
- Le programme doit s'arrêter sur une erreur qui commence par `TODO` tant qu'il n'est pas complété : `throw new Error("TODO : …")` en TS, `raise NotImplementedError("TODO : …")` en Python. La plateforme la détecte et affiche un message propre.
- Les données de `data/` sont réalistes et en quantité suffisante pour que le service ait du sens (ex : 10 à 20 mails, des logs sur une soirée d'incident, 8 à 15 documents internes).
- Le starter TS doit passer le typecheck.

### La solution de référence (`solutions/<dir>/`)

Code propre, idiomatique, commenté là où c'est pédagogique : c'est un modèle. Elle doit passer **tous** les tests dans les deux langages.

### Les tests (`spec.ts`)

Le programme de l'apprenant tourne avec `ANTHROPIC_BASE_URL` pointé vers un faux serveur. On vérifie **ce qu'il envoie à l'API** et **ce qu'il produit**. Lis `platform/cli/kit.ts` (API complète, commentée) et `modules/00-demarrage/spec.ts`.

```ts
import { api, block, defineSpec, mockAssert, readJson, reply, t } from "../../platform/cli/kit.ts";

export default defineSpec({
  tests: [
    {
      name: "phrase qui décrit le comportement attendu",
      args: ["arg1"],            // ou stdin: "...", env: {...}, files: { "data/x.txt": "..." }
      mock: [                    // une réponse par requête, dans l'ordre (ou une fonction (req, ctx) => réponse)
        (req) => {
          mockAssert(cond, "message en français", "indice");   // échec remonté au test, requête renvoyée en 400
          return reply.toolUse([{ name: "get_order", input: { order_id: "CMD-1042" } }]);
        },
        (req) => reply.text("Réponse finale"),
      ],
      check: ({ stdout, stderr, exitCode, requests, readFile, fileExists }) => {
        t.includes(stdout, "…", "message", "indice");
      },
    },
    {
      name: "mode piloté : serveur HTTP, chat interactif, serveur MCP…",
      mock: (req, ctx) => reply.text("…"),
      drive: async ({ start, freePort, requests, setMock, inFlightMax }) => {
        const port = await freePort();
        const app = start({ env: { PORT: String(port) } });
        await app.waitForOutput(/écoute/i);
        const res = await fetch(`http://127.0.0.1:${port}/health`);
        t.equal(res.status, 200, "…");
      },
    },
  ],
});
```

Réponses du faux serveur : `reply.text`, `reply.toolUse`, `reply.structured` (sortie JSON), `reply.maxTokens`, `reply.refusal`, `reply.error(status, type, msg, { retry: false })`, `reply.json`, `reply.raw`, `reply.message({ content: [block.text(…), block.toolUse(…), block.thinking()] , stop_reason })`. Par défaut chaque réponse commence par un bloc `thinking` vide (comportement réaliste d'Opus 5.5) : c'est voulu, ça force à filtrer les blocs et à renvoyer `response.content` complet. Option `{ thinking: false }` pour s'en passer, `{ usage: {...} }` pour fixer les tokens, `{ delayMs }` pour simuler la latence.

Lecture des requêtes : `api.messageCalls`, `api.system`, `api.messages`, `api.lastMessage`, `api.allUserText`, `api.toolResults`, `api.toolResultText`, `api.toolResultJson`, `api.tools`, `api.tool`, `api.text`, `api.blocks`. Pour vérifier qu'un programme renvoie l'assistant complet : `assertEchoedAssistant(message, blocsAttendus, "2e appel")`.

Les compteurs d'id de `block.toolUse` / `block.thinking` sont globaux au processus de test : dès que tu compares des ids ou des signatures, **crée les blocs une fois avec des ids explicites** (`block.toolUse("get_order", {...}, "toolu_A")`) et réutilise-les dans la réponse simulée et dans la vérification (voir `modules/05-tool-use/spec.ts`). Pour vérifier qu'un historique ne fait que s'allonger (requête N = préfixe de la requête N+1), compare `JSON.stringify(api.messages(reqN))` au début des messages de la requête suivante.

Règles :

- En mode `drive`, si tu écris ta propre boucle d'attente (lecture ligne à ligne, client JSON-RPC…), fais-la aussi échouer dès que le programme s'arrête (`app.exited`), sinon un programme qui plante coûte 20 s par test (voir le client de `modules/12-mcp-serveur/spec.ts`). `waitForOutput` le fait déjà.
- Le spec est chargé **une seule fois** pour les exécutions TS et Python : un état partagé entre handlers (compteur, cache) doit être réinitialisé dans le premier handler de chaque test.
- Un module sans appel à l'API a un spec sans `mock` : toute requête vers le faux serveur fera échouer le test.
- 4 à 8 tests par exercice, chacun indépendant, nommé par le comportement attendu.
- Teste le **contrat** et les **invariants de l'API** (voir §6), jamais des détails d'implémentation (noms de variables, structure du code) ni la formulation exacte d'un prompt. La qualité du prompt relève du correcteur IA.
- Messages d'échec en français, qui disent **quoi** est faux et **où regarder** (indice).
- Les SDK rejouent automatiquement les erreurs 408/409/429/5xx (2 fois, avec attente). Pour un test d'erreur sans rejeu, utilise `reply.error(..., { retry: false })` ou une 400. Pour tester un rejeu, compte les requêtes.
- Python : `json.dumps` échappe les caractères non ASCII par défaut (`é` → `\u00e9`). Pour vérifier le contenu d'un `tool_result`, décode-le avec `api.toolResultJson` plutôt que de chercher une sous-chaîne accentuée dans `api.toolResultText` (et montre `ensure_ascii=False` dans le cours quand c'est pertinent).
- Pas de dépendance au temps réel ni à l'ordre de lecture des fichiers non trié (trie les noms de fichiers dans l'énoncé si l'ordre compte).
- Timeout par défaut : 20 s par test (`timeoutMs` pour ajuster). Python démarre en ~1 s.

### Le portail qualité (obligatoire avant de rendre)

```bash
pnpm check:all NN                    # ✔ NN [ts] et ✔ NN [py] : solution 100 %, starter en échec
npx tsc --noEmit -p . 2>&1 | grep -E "modules/NN|exercises/NN|solutions/NN"   # aucune erreur dans tes fichiers
.venv/bin/python -c "import ast,sys; [ast.parse(open(f).read(), f) for f in sys.argv[1:]]" <tes fichiers .py>   # syntaxe, sans créer de __pycache__
pnpm check:mermaid NN                # tous les schémas Mermaid du cours et de l'énoncé sont valides
pnpm check:qcm NN                    # le QCM de fin de cours est valide et sans biais
pnpm verify NN --solution -v         # relis les requêtes : sont-elles celles qu'un expert enverrait ?
```

Le starter qui lève `TODO` échoue à n'importe quel test : ça ne prouve pas que les tests discriminent. **Sabote la solution de 2 ou 3 façons** liées aux notions du module (ex : `tool_result` éclatés sur plusieurs messages, message assistant réduit au texte, boucle sans limite, `stop_reason` ignoré) : copie la solution à côté de l'original (`solutions/<dir>/ts/main.sabotage1.ts`, `solutions/<dir>/py/main_sabotage1.py` pour garder les imports relatifs), modifie-la, lance `pnpm verify NN --file <chemin>` (n'enregistre pas de progression), vérifie qu'un test **nommé** détecte chaque sabotage, puis **supprime** les copies. Liste les sabotages et les tests qui les attrapent dans ton rapport.

Lance aussi chaque exemple contre le faux serveur, pour attraper les erreurs d'exécution que le typecheck et `py_compile` ne voient pas (mauvais argument nommé, import manquant) : `pnpm example NN <nom> --mock` et `pnpm example NN <nom> --py --mock`. Le faux serveur répond un texte générique : un exemple à outils s'arrête donc au premier tour, c'est normal.

Ne lance pas `pnpm dev` (l'apprenant a peut-être déjà son serveur ouvert) et n'utilise pas `pnpm verify` sans `--solution` / `--file` (ça écrirait dans sa progression `.progress/`).

Ne modifie **rien** en dehors de tes dossiers (`modules/NN-*`, `exercises/<dir>`, `solutions/<dir>`). `platform/`, `package.json`, `requirements.txt` sont partagés : si le kit te manque quelque chose, contourne-le dans ton spec ou signale-le dans ton rapport.

## 6. L'API Claude d'aujourd'hui : faits à respecter

Sources de vérité : la skill `claude-api` (dossier `/tmp/claude-1000/bundled-skills/2.1.332/0e2bdeed03e8feaf9d622f3d1746e97c/claude-api/` : lis les `README.md` et les fichiers de ton sujet dans `typescript/claude-api/`, `python/claude-api/`, `shared/` ; il n'y a pas de SKILL.md dans ce dossier, les faits essentiels sont résumés ci-dessous) et le code installé (`node_modules/@anthropic-ai/sdk`, `.venv/lib/python3.12/site-packages/anthropic`). N'invente aucune signature : vérifie-la.

- **Modèle des exercices et des exemples : `claude-sonnet-5-5` par défaut** (2 $ / 10 $ par million de tokens, cache lu à 0,10 $), choisi pour le coût des essais de l'apprenant. Le programme lit la variable d'environnement `CLAUDE_MODEL`, que `pnpm ex` / `pnpm example` posent avec `--modele opus|sonnet|haiku` :
  - TS : `const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5";`
  - Python : `MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")`
  Cette ligne fait partie de l'échafaudage fourni. Tout calcul de coût utilise les tarifs **du modèle réellement utilisé** (table fournie dans l'échafaudage). Les tests ne voient jamais `CLAUDE_MODEL` (retirée de leur environnement) : ils attendent `DEFAULT_MODEL` et calculent les coûts avec `MODEL_PRICES`, tous deux exportés par `platform/cli/kit.ts`.
- Autres modèles : `claude-opus-5-5` (4 $ / 20 $, cache lu à 0,20 $), `claude-haiku-5-5` (0,10 $ / 0,50 $), `claude-fable-5-2` (8 $ / 40 $). Jamais de suffixe de date. Spécificités de Sonnet 5.5 (`shared/model-migration.md` → Migrating to Claude Sonnet 5.5) : effort par défaut `high` (niveaux recalibrés), `thinking: {type: "disabled"}` refusé (400), `tool_choice` forcé refusé (400), minimum cacheable de 512 tokens comme Opus 5.5.
- Opus 5.5 et Sonnet 5.5 : réflexion adaptative. Ne pas envoyer `thinking: {type: "disabled"}` ni `budget_tokens` (erreur 400). La profondeur se règle avec `output_config: { effort: "low" | "medium" | "high" | "xhigh" | "max" }` (défaut `medium` sur Opus 5.5, `high` sur Sonnet 5.5).
- Refusés (400), sur Opus 5.5 comme sur Sonnet 5.5 : `temperature`, `top_p`, `top_k` (déjà absents des SDK installés : erreur de type en TS, `TypeError` en Python ; la 400 ne s'obtient qu'en les forçant), le prefill (dernier message `assistant` pré-rempli), `tool_choice` forcé (`any` / `tool`) sur Opus 5.5 et Sonnet 5.5. Pour obtenir du JSON : sorties structurées `output_config.format` (`client.messages.parse` + `zodOutputFormat` en TS, `output_format=ModelePydantic` en Python), ou `strict: true` sur un outil.
- `messages.parse` **lève une exception** si le JSON est tronqué ou non conforme (`AnthropicError` en TS, `pydantic.ValidationError` en Python) : on perd alors `stop_reason`. `parsed_output` ne vaut `null` que s'il n'y a aucun bloc texte (refus typique). Quand le service doit distinguer troncature, refus et JSON invalide, utilise `messages.create` + `output_config.format` (`zodOutputFormat(Schema)` en TS, `anthropic.transform_schema(Modele)` en Python), lis `stop_reason`, puis valide avec le même schéma (voir `solutions/03-trieur-inbox/`). En Pydantic, la docstring de la classe part dans le schéma (Claude la lit).
- Fenêtre glissante sur un historique Opus 5.5 : retirer des messages anciens invalide les blocs thinking conservés après eux (thinking préservé, `shared/model-migration.md`) ; voir `modules/04-conversations-streaming/cours.md`.
- `response.content` est une liste de blocs (`thinking`, `text`, `tool_use`…) : filtrer par `type`. Dans une boucle d'outils, renvoyer **tout** `response.content` comme message assistant (les blocs thinking compris), puis **tous** les `tool_result` dans **un seul** message user, avec `tool_use_id` correspondant et `is_error: true` en cas d'échec.
- Toujours examiner `stop_reason` : `end_turn`, `max_tokens`, `tool_use`, `pause_turn`, `refusal` (avec `stop_details`), `stop_sequence`.
- Erreurs typées : `Anthropic.BadRequestError`, `RateLimitError`, `APIError`… (TS) ; `anthropic.BadRequestError`, `RateLimitError`, `APIStatusError`, `APIConnectionError` (Python). Pas de comparaison de chaînes.
- `max_tokens` : ~16 000 sans streaming, ~64 000 en streaming ; plus petit seulement avec une raison (classification).
- Agents « maison » : boucle manuelle sur l'API Messages, ou le Tool Runner du SDK (`client.beta.messages.toolRunner` + `betaZodTool` en TS, `@beta_tool` + `client.beta.messages.tool_runner` en Python). Managed Agents (agents hébergés par Anthropic, bêta) est présenté au module 14.
- Mid-conversation : un message `{ role: "system" }` peut être ajouté dans `messages` (après un message user) sur Opus 5.5.

### SDK MCP installés (modules 12, 13, P3)

Détails et pièges vérifiés dans `modules/12-mcp-serveur/` (cours et solution) : TS `@modelcontextprotocol/sdk` 1.32 (`McpServer` depuis `…/server/mcp.js`, `registerTool`, imports avec suffixe `.js`, zod 4 natif) ; Python `mcp` 2.3 (**FastMCP n'existe plus** : `from mcp.server.mcpserver import MCPServer`, `@mcp.tool(...)`, `ToolError` dans `mcp.server.mcpserver.exceptions`). Version de protocole commune aux deux SDK : `2025-11-25` (le SDK Python connaît aussi `2026-07-28`, pas le SDK TS).

Côté **client** (détails dans `modules/13-mcp-client-integration/`) : TS `Client` + `StdioClientTransport` (`close()` indispensable, sinon le programme ne se termine pas ; `process.exit` saute les `finally`) ; lancer un serveur TS depuis un autre dossier exige `import.meta.resolve("tsx")` (le `--import tsx` se résout depuis le cwd). Python `mcp.Client(...)` en `async with` : mode `"auto"` par défaut (sonde `server/discover`, parle `2026-07-28` à un serveur Python, `mode="legacy"` force la poignée de main) ; une exception ou un `sys.exit()` qui sort du bloc arrive enveloppé dans un `ExceptionGroup` (attrape dans le bloc, sors par `return code`). Client de test JSON-RPC réutilisable : `modules/12-mcp-serveur/mcp-test-client.ts`.

### Positions du cours face aux recommandations par défaut de la skill

La skill `claude-api` a des réglages par défaut pensés pour du code de production. Le cours les introduit progressivement :

- **Repli en cas de refus** (`fallbacks`, bêta `server-side-fallback-2026-07-01`) : enseigné au **module 14**. Avant, les exemples et solutions utilisent `client.messages.create` simple et **traitent** `stop_reason: "refusal"` (dès le module 01). Seul le correcteur de la plateforme (`platform/cli/review.ts`) l'active déjà.
- **Agents** : la skill recommande Managed Agents par défaut. Ici, l'apprenant veut maîtriser le **harness** : les modules 05 à 13 construisent la boucle soi-même sur l'API Messages (le Tool Runner du SDK est montré au module 07 comme alternative). Managed Agents est présenté au **module 14** (quand le préférer, compromis : bêta, hébergé, facturation à la session).
- **Streaming avec des outils** : si une requête streamée déclare des outils client, mets `eager_input_streaming: true` sur chaque outil et valide l'entrée reçue avant d'exécuter l'outil (voir `shared/tool-use-concepts.md` → Eager input streaming). Sans streaming, ne le mets pas.
- **Sous-agents moins chers** (Haiku 5.5, Sonnet 5.5) : seulement là où le module l'enseigne (08 coûts, 11 workflows), en expliquant que la qualité doit être mesurée.

## 7. Le plan du parcours

| ID | Titre (court : long) | Notions | Exercice (dossier) : le service |
|---|---|---|---|
| 00 | Démarrage : ton premier appel à Claude | clé, SDK TS/Py, anatomie requête/réponse, tokens, coût, plateforme | `00-hello-claude` : CLI question → réponse + coût |
| 01 | L'API Messages : maîtriser chaque paramètre | system prompt, contenu multi-blocs, `stop_reason` (end_turn, max_tokens, refusal), effort, choix du modèle, erreurs typées et rejeux, paramètres retirés | `01-resumeur-tickets` : résume un ticket SAV (`data/tickets/*.txt`), gère troncature (code 2), refus (code 3), erreur API (code 1, message propre) |
| 02 | Prompt engineering : écrire des prompts qui marchent | clarté, contexte, rôle, exemples (few-shot), balises XML pour séparer instructions et données, format de sortie, gabarits, itération, injection de prompt (première approche) | `02-redacteur-reponses` : brouillon de réponse à un mail client selon la charte éditoriale (`data/charte.md`) et la fiche client ; charte dans le system, données dans des balises, exemples few-shot |
| 03 | Sorties structurées : obtenir du JSON fiable | JSON Schema, `messages.parse` + Zod / Pydantic, enums, champs requis, `additionalProperties: false`, validation, extraction vs classification, `strict` sur les outils | `03-trieur-inbox` : trie `data/inbox/*.eml` (ordre alphabétique) → `out/triage.json` (catégorie enum, urgence, langue, résumé, actions) |
| 04 | Conversations et streaming : des échanges en temps réel | historique, API sans état, rôles, streaming SSE et événements, `finalMessage`, coût croissant de l'historique, fenêtre glissante / résumé | `04-conseiller-chat` : chat CLI interactif (stdin) avec le catalogue en system, réponses streamées, `/reset`, `/quit` |
| 05 | Tool use : donner des mains à Claude | définir un outil (nom, description, `input_schema`), cycle `tool_use` → `tool_result`, appels parallèles, `is_error`, `strict`, boucle simple | `05-suivi-commande` : répond aux questions sur une commande avec `get_order` / `get_shipment` (`data/orders.json`, `data/shipments.json`) |
| 06 | Concevoir des outils : des outils que Claude utilise bien | nommage, descriptions qui guident, schémas précis (enums, formats, exemples), granularité (un outil = une intention), erreurs exploitables par le modèle, pagination et troncature des résultats, sorties économes en tokens, idempotence, outils dangereux et confirmation, tool search pour beaucoup d'outils | `06-outils-crm` : implémenter une boîte à outils CRM (recherche client paginée, historique d'achats, création de geste commercial avec plafond) avec définitions de qualité ; tests sur les définitions, la pagination, les erreurs actionnables, la troncature |
| 07 | L'agent loop : construire son harness | la boucle agentique, conditions d'arrêt, limite d'itérations, budget de tokens, trace (JSONL), garde-fous (bac à sable de chemins), approbation humaine, `pause_turn`, Tool Runner du SDK vs boucle maison | `07-analyste-logs` : agent qui enquête dans `data/logs/` sur l'incident du checkout ; outils list/read/search/write_report ; `MAX_STEPS`, trace, refus des chemins hors du dossier, rapport `out/rapport.md` |
| 08 | Contexte, cache et coûts : passer à l'échelle sans se ruiner | fenêtre de contexte, `count_tokens`, prompt caching (préfixe, breakpoints, invalidateurs silencieux, `cache_read_input_tokens`), context editing, compaction, effort et choix du modèle, Batch API (-50 %) | `08-faq-economique` : FAQ sur un gros manuel interne, cache sur le manuel, préfixe stable, `count_tokens` en amont, rapport de coût avec économies du cache |
| 09 | RAG et documents : répondre à partir de tes données | quand le contexte ne suffit pas, découpage, recherche lexicale (BM25), embeddings (fournisseur tiers), blocs `document`, citations, PDF, Files API, contextual retrieval | `09-assistant-rh` : assistant RH sur `data/docs/*.md` ; BM25 maison top-3, blocs document avec citations, sources affichées |
| 10 | Évaluer et tester : savoir si ton service marche | tester sans LLM (faux serveur, comme cette plateforme), jeux d'évaluation, correcteurs (exact, code, LLM-juge), métriques (précision, rappel, matrice de confusion), régressions, comparer prompts et modèles | `10-banc-d-essai` : banc d'évaluation du trieur de mails sur `data/dataset.jsonl` ; métriques exactes + LLM-juge en sortie structurée ; `out/eval.json` et `out/eval.md` |
| 11 | Workflows et multi-agents : orchestrer plusieurs appels | chaînage, routage, parallélisation, orchestrateur-travailleurs, évaluateur-optimiseur ; workflow vs agent ; sous-tâches sur un modèle moins cher | `11-pipeline-mails` : routeur → rédacteur spécialisé → relecteur (2 tours max) ; traitement parallèle (concurrence 3) ; `out/brouillons/` |
| 12 | MCP, partie 1 : construire un serveur MCP | le protocole (client/serveur, JSON-RPC, stdio), outils, schémas, résultats, erreurs, SDK officiels TS/Py, tester avec l'inspecteur, brancher à Claude Code | `12-serveur-mcp-catalogue` : serveur MCP stdio du catalogue Cordée (`rechercher_produits`, `fiche_produit`, `verifier_stock`) |
| 13 | MCP, partie 2 : clients, ressources et intégration | client MCP dans son propre agent (outils MCP → outils Claude), ressources, prompts, transport HTTP streamable, authentification, connecteur MCP de l'API, sécurité (serveurs non fiables) | `13-agent-mcp` : agent qui se connecte à un serveur MCP fourni, convertit ses outils et les utilise dans sa boucle ; + ressource et prompt |
| 14 | Mise en production : un service fiable et sûr | service HTTP, erreurs et rejeux, délais, limites de débit, refus et fallbacks serveur, sécurité (injection de prompt, données non fiables, moindre privilège, secrets), observabilité (logs structurés, `request-id`, coût), Batch API, déploiement (cron, webhooks, files), Managed Agents | `14-moderation-avis` : serveur HTTP `POST /avis` → décision structurée ; erreurs API → 503 propre ; refus → revue humaine ; logs JSONL ; `GET /health` |
| P1 | Boîte mail autonome : projet final | tri + rédaction + validation humaine + eval | `P1-boite-mail` |
| P2 | Vigie : projet final | surveillance de logs en continu, détection, enquête d'agent, alerte | `P2-vigie` |
| P3 | Hub MCP d'entreprise : projet final | serveur MCP complet (outils, ressources, prompts) + agent client + intégration Claude Code | `P3-hub-mcp` |
| P4 | Veille concurrentielle : projet final | agent avec recherche web (outil serveur), rapport sourcé hebdomadaire | `P4-veille` |

## 8. Les projets finaux (P1 à P4)

Un projet final n'a **pas** de tests automatiques : c'est l'apprenant qui conçoit. Il est évalué par le correcteur IA (`pnpm review P1`), qui relit tout le dossier du projet avec la grille de l'énoncé.

- `module.json` : `"kind": "projet"`, `"id": "P1"`… `duration` réaliste (1 à 3 jours).
- `cours.md` : le guide du projet. Le besoin chez Cordée, une architecture proposée (schéma Mermaid), les décisions à prendre (avec les options et leurs compromis), un découpage en jalons, les pièges, les modules à relire. Peu de code : des signatures, des contrats, pas la solution.
- `exercice.md` : le cahier des charges (fonctionnalités obligatoires, bonus), les contraintes (coût max, sécurité, tests), les livrables (code, `README.md` du projet, un jeu d'évaluation, un exemple de sortie) et la **grille d'évaluation** sur 20 que le correcteur appliquera.
- `exercises/<dir>/` : un squelette minimal (`ts/main.ts`, `py/main.py` qui lèvent `TODO`, un `README.md` à compléter) et des `data/` riches et réalistes.
- Pas de `solutions/` ni de `spec.ts`.
