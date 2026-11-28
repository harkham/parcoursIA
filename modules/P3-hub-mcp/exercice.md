# Projet P3 — Hub MCP d'entreprise

## Contexte

Chez Cordée, chaque application commence à brancher son propre accès aux données : l'agent du service client, Claude Code chez les développeurs, l'application des achats. Samir Aït, responsable informatique, veut **un seul point d'entrée** : un hub MCP avec des droits par application, un journal d'audit et une seule écriture autorisée, la création de tickets, sous contrôle.

Ton point de départ : `exercises/P3-hub-mcp/`, avec un squelette (`ts/main.ts`, `py/main.py`) qui lève une erreur `TODO`, un `README.md` à compléter et les données dans `data/` (catalogue, stocks, clients, commandes, expéditions, tickets, 12 documents internes, rôles dans `acces.json`).

Il n'y a **pas de tests automatiques** : le correcteur IA (`pnpm review P3`) relit tout le dossier `exercises/P3-hub-mcp/` (sauf `data/` et `out/`) avec la grille ci-dessous.

## Objectif

Un programme, en TypeScript ou en Python, avec ces sous-commandes (noms imposés, options libres) :

```bash
pnpm ex P3 -- serveur                      # le hub en stdio (rôle : variable HUB_ROLE)
pnpm ex P3 -- serveur --http --port 8765   # le hub en HTTP streamable, jetons obligatoires
pnpm ex P3 -- agent "La tente de Nicolas Perrin est-elle partie ?"   # l'agent client (HTTP + jeton)
pnpm ex P3 -- eval                         # rejoue le jeu d'évaluation de l'agent
```

Exemple de session de l'agent (la forme est libre) :

```
$ pnpm ex P3 -- agent "Antoine Masson signale un mousqueton CMD-2112 qui se verrouille mal : ouvre un ticket"
[hub] connecté en HTTP · rôle agent-sav · 10 outils, 12 ressources, 3 prompts
[outil] trouver_commande {"order_id":"CMD-2112"}
[outil] lister_tickets {"order_id":"CMD-2112"}
[outil] creer_ticket {"categorie":"securite","priorite":"critique","order_id":"CMD-2112",…}
─── Ticket proposé ─────────────────────────────────────────
Sujet      : Mousqueton MOU-104 dont le verrouillage reste à mi-course (CMD-2112)
Catégorie  : securite · priorité critique · client CLI-012
Confirmer la création ? [o/N] o
[outil] creer_ticket {… "confirmation":"cf_9d1e…"}
Ticket TCK-0424 créé (critique, signalé au service qualité). J'ai demandé au client…
[coût] 3 appels · 0,062 $
```

## Cahier des charges

### Fonctionnalités obligatoires

1. **Outils en lecture** (au moins 6) couvrant catalogue, stocks, clients, commandes, expéditions, tickets et recherche dans la documentation. Descriptions qui disent quand utiliser l'outil, schémas précis (enums, formats d'identifiants, bornes), résultats JSON bornés (pagination ou limite), erreurs d'outil exploitables (`isError: true`, message qui cite la valeur fautive et dit quoi faire). Lecture seule de `data/`.
2. **Écriture encadrée** : `creer_ticket` respecte `data/docs/procedure-tickets.md` (champs, catégories, priorités, cohérence client/commande, `securite` ⇒ `critique`) et fonctionne **en deux temps** : un premier appel renvoie un aperçu et un jeton de confirmation, lié au contenu exact et à durée de vie courte ; seul un second appel avec ce jeton crée le ticket. Doublon (même commande, même catégorie, ticket ouvert ou en cours) refusé avec la référence du ticket existant. Tickets persistés dans `out/` avec un numéro unique (à partir de `TCK-0424`), y compris sous requêtes concurrentes.
3. **Ressources** : chaque document de `data/docs/` exposé sous `cordee://docs/{slug}` (liste et lecture, type MIME). Un slug inconnu ou une tentative de traversée (`..`) est refusé.
4. **Prompts** : au moins 3 gabarits métier paramétrés (arguments décrits, valeurs fermées en enum quand c'est possible), qui disent au modèle quels outils utiliser et quelles règles appliquer.
5. **Deux transports, un seul code métier** : stdio (stdout réservé au protocole, logs sur stderr) et HTTP streamable sur `127.0.0.1`.
6. **Authentification et moindre privilège** : en HTTP, jeton `Bearer` obligatoire (401 sinon) ; jetons fournis par l'environnement, jamais dans le code ni dans `data/` ; rôle déduit du jeton côté serveur ; outils, ressources et prompts limités au rôle selon `data/acces.json`, à la fois dans les listes et à l'appel. En stdio, rôle explicite (`HUB_ROLE`), `claude-code-dev` par défaut.
7. **Journal d'audit** : une ligne JSON par requête dans `out/audit.jsonl` (horodatage, rôle, transport, méthode, outil ou ressource, arguments réduits, résultat, durée). Jamais de jeton, d'e-mail ni d'adresse en clair.
8. **Agent client** : se connecte au hub en HTTP avec le jeton du rôle `agent-sav`, convertit les outils MCP en outils Claude, boucle correctement (contenu complet renvoyé, `tool_result` groupés, `is_error`, plafond de tours, `stop_reason`), **demande une confirmation humaine** avant de laisser confirmer un ticket, et sait utiliser une ressource (`--doc`) et un prompt (`--prompt`). Coût affiché par question.
9. **Intégration Claude Code** : commandes `claude mcp add` documentées et essayées, en stdio et en HTTP.

### Bonus

- **Limitation de débit** par jeton (par exemple 60 appels par minute), avec un message d'erreur clair.
- **Élicitation** : en mode avec état, la confirmation du ticket demandée directement à l'utilisateur par le serveur, avec repli sur le mode en deux temps pour les clients qui ne la gèrent pas.
- **Sortie structurée** (`outputSchema` et `structuredContent`) pour les outils les plus utilisés par des applications.
- **Le connecteur MCP de l'API** (module 13, exemple `connecteur-api`) : exposer le hub derrière un tunnel de développement et le faire appeler directement par l'API, avec un jeton dédié en lecture seule. Explique les risques dans le `README.md`.
- **L'agent du projet P1** branché sur le hub au lieu de ses propres outils.

### Contraintes

- **API** (agent client) : `claude-sonnet-5-5` par défaut ; pas de `temperature`, `top_p`, `top_k`, de prefill ni de `tool_choice` forcé ; `stop_reason` examiné ; plafond de tours.
- **Coût** : l'agent affiche le coût de chaque question ; plafond de 0,50 $ par question et de 3 $ pour une exécution complète de `eval`. Le coût réel de l'évaluation est reporté dans le `README.md`. Le hub lui-même n'appelle jamais l'API.
- **Sécurité** : moindre privilège, validation stricte (schéma puis métier) de chaque argument, sorties bornées, aucun chemin de fichier construit à partir d'un argument, contenu renvoyé par le hub traité comme une donnée par l'agent.
- **Tests** : au moins 5 tests automatiques écrits par toi, sans appel réel : des tests **par le protocole** sur le hub (stdio ou HTTP ; le client de test `modules/12-mcp-serveur/mcp-test-client.ts` peut servir) et au moins un test de l'agent avec la technique du **faux serveur** (module 10). Lanceur : `node:test` (`tsx --test`) ou `unittest`, des modules standard ; une commande documentée dans le `README.md` les lance.
- **Dépendances** : aucune nouvelle (SDK MCP et Claude installés, `zod`, `pydantic`, bibliothèques standard ; `uvicorn` et `httpx2` sont déjà là avec le SDK `mcp`).

### Livrables

Tout dans `exercises/P3-hub-mcp/`, **hors de `data/` et `out/`** :

| Livrable | Emplacement | Contenu |
|---|---|---|
| Le code | `ts/` ou `py/` | Hub, agent client, tests dans `ts/tests/` ou `py/tests/` |
| Le `README.md` | `README.md` | Le modèle fourni, complété : capacités du hub, rôles, lancement, intégration Claude Code, décisions, sécurité, évaluation, coût |
| Le jeu d'évaluation | `eval/*.json` | Au moins 12 questions pour l'agent avec, pour chacune, les outils attendus et des critères de réponse ; dont des refus attendus (données d'un autre rôle, ticket en double, confirmation refusée). Rejoué par `eval` ; avec `--seuil`, code de sortie 5 sous le seuil (module 10) |
| Un exemple de sortie | `exemples/*.md` | Une session de l'agent avec création de ticket confirmée, un extrait de `out/audit.jsonl`, une session Claude Code réelle (stdio ou HTTP), le rapport d'évaluation |

## Grille d'évaluation (sur 20)

Le correcteur applique cette grille à la lecture du code, du `README.md`, de `eval/` et de `exemples/`. Recopie tes mesures dans le `README.md`.

| # | Critère | Points | Ce qui est attendu pour la note maximale |
|---|---|---|---|
| 1 | Outils en lecture | 2 | Au moins 6 outils bien nommés et décrits, schémas précis, résultats bornés, erreurs exploitables ; `ToolError` en Python, `isError` en TypeScript |
| 2 | Écriture encadrée | 3 | Validation métier complète, confirmation en deux temps liée au contenu et expirante, doublons refusés, numérotation sûre en concurrence, persistance hors de `data/` |
| 3 | Ressources et prompts | 2 | Documents exposés et lisibles, slug validé contre la liste connue, au moins 3 prompts métier utiles et paramétrés |
| 4 | Transports | 2 | stdio propre (rien d'autre que du JSON-RPC sur stdout) et HTTP streamable sur `127.0.0.1`, même code métier |
| 5 | Authentification et moindre privilège | 3 | Jetons hors du code, rôle déduit côté serveur, 401 propre, filtrage des listes et refus à l'appel selon `acces.json`, rôle explicite en stdio |
| 6 | Journal d'audit | 1 | Une ligne par requête, champs utiles, aucun secret ni donnée personnelle en clair |
| 7 | Agent client | 3 | Connexion HTTP avec jeton, conversion correcte des outils, boucle conforme, confirmation humaine avant écriture, ressource et prompt utilisés, coût affiché, erreurs de connexion propres |
| 8 | Intégration Claude Code | 1 | Commandes stdio et HTTP correctes et documentées, session réelle dans `exemples/` |
| 9 | Tests et évaluation | 2 | Au moins 5 tests sans appel réel (protocole + faux serveur), jeu d'évaluation d'au moins 12 questions avec refus attendus, résultats dans le `README.md` |
| 10 | `README.md` et décisions | 1 | Capacités, rôles, décisions argumentées (options écartées comprises), limites connues |
|   | **Total** | **20** | |

Les bonus réalisés et documentés peuvent compenser une faiblesse mineure dans les critères 1 à 7, sans dépasser 20.

## Pour aller plus loin

- **Des données vivantes** : remplace les fichiers JSON par une base SQLite (module `sqlite3` en Python, `node:sqlite` en Node 24) ; les outils ne changent pas, c'est le bénéfice du hub.
- **Un deuxième hub** : un serveur MCP « logistique » séparé, et ton agent qui se connecte aux deux. Comment gérer deux outils de même nom ?
- **Révocation** : un jeton compromis doit pouvoir être désactivé sans redémarrer le hub. Comment ?
