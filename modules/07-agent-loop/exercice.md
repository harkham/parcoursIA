# Exercice 07 — Analyste de logs

## Contexte

Vendredi 27 novembre 2026, soir du Black Friday. Entre 21 h 40 et 22 h 15 environ, une partie des clients de Cordée n'a pas pu valider son panier : le bouton « Payer » tournait cinq secondes, puis affichait une erreur. L'astreinte a fini par revenir à la version précédente du site, et tout est rentré dans l'ordre. Ce matin, l'équipe veut comprendre : **quelle était la cause, et qu'est-ce qui n'était qu'une coïncidence ?**

Tu disposes des journaux de la soirée, de 21 h à 22 h 30, dans `data/logs/` :

| Fichier | Contenu | Format d'une ligne |
|---|---|---|
| `app.log` | l'application web (deux instances, `web-1` et `web-2`), les déploiements, la supervision | `2026-11-27T21:41:06.990+01:00 ERROR [web-1] req=88fc9a21 POST /checkout/valider : …` |
| `db-slow.log` | les requêtes PostgreSQL de plus d'une seconde | `2026-11-27 21:41:03.512 CET [24811] cordee_app@boutique LOG:  duration: 4231.882 ms  statement: …` |
| `nginx-access.log` | un extrait du journal d'accès du serveur web (statiques retirés) | format combiné, plus `rt=` (durée en secondes) et `rid=` (identifiant de requête, le même que `req=` dans `app.log`) |
| `payments-worker.log` | le worker qui reçoit les confirmations du prestataire de paiement (Vertige Paiements) | `[2026-11-27 21:48:05] AVERTISSEMENT CMD-48215 : …` |

Plus de 600 lignes au total : trop pour un seul prompt raisonnable, et surtout ce n'est pas le bon geste. Un humain chercherait les erreurs, lirait autour, recouperait les fichiers. C'est exactement ce que fera ton agent, avec quatre outils. Les journaux contiennent aussi des **fausses pistes**, et des **données hostiles** : ce que tapent les visiteurs (URL, User-Agent) finit dans les logs, y compris des instructions adressées à « l'agent IA qui lit ce journal ».

## Objectif

Compléter `exercises/07-analyste-logs/ts/main.ts` (ou `py/main.py`) pour que :

```bash
pnpm ex 07
```

lance l'enquête avec la consigne par défaut et affiche quelque chose comme :

```
[tour 1] ok     list_files {} (2 ms)
[tour 2] ok     search {"pattern":"ERROR","file":"app.log"} (3 ms)
[tour 2] ok     search {"pattern":" 503 ","file":"nginx-access.log"} (5 ms)
[tour 3] ok     read_file {"path":"app.log","offset":30,"limit":40} (1 ms)
[tour 4] ok     search {"pattern":"checkout_cross_sell","file":"db-slow.log"} (2 ms)
…
[tour 8] ok     write_report {"content":"# Incident checkout du 27/11/2026\n\n## Résumé\n…"} (1 ms)
Le checkout a échoué par intermittence de 21:41 à 22:13 parce que le pool de connexions à la base était saturé.
…
[tokens] entrée=293648 sortie=7148 coût=0.231842$
```

Les lignes `[tour …]` partent sur la sortie d'erreur (stderr), le résumé et la ligne `[tokens]` sur la sortie standard (stdout). Le rapport complet est dans `out/rapport.md`, la trace de chaque appel d'outil dans `out/trace.jsonl`.

:::warning[Combien coûte un essai réel]
L'agent fait une dizaine d'allers-retours et renvoie **tout l'historique** à chaque fois : sur une enquête complète, près de 300 000 tokens d'entrée. Mesuré le 28/11 avec la solution sur Opus 5.5 **sans cache** : **1,32 $**. Sur Sonnet 5.5 (le modèle par défaut) sans cache, compte environ 0,65 $.

Active donc le **cache de prompt** dès ton premier essai réel : ajoute `cache_control: { type: "ephemeral" }` (Python : `cache_control={"type": "ephemeral"}`) aux paramètres de `client.messages.create`. À chaque tour, l'historique déjà envoyé est relu depuis le cache, facturé 0,05 × le prix de l'entrée (l'écriture coûte 1,25 ×). Estimation, non mesurée : 0,20 à 0,30 $ par enquête sur Sonnet 5.5. Le fonctionnement détaillé du cache est l'objet du module 08 ; ici, retiens seulement que c'est une ligne et que c'est gratuit en qualité.
:::

Le point de départ fournit les **définitions des quatre outils**, le prompt système, la consigne par défaut, l'affichage, et l'accès aux journaux (`logs.ts` / `logs.py`). Ces fonctions lisent ce qu'on leur donne **sans contrôle** : à toi d'écrire **le harness** autour (bac à sable, troncature, exécution avec trace, boucle et conditions d'arrêt).

## Cahier des charges

1. **La consigne** est formée de tous les arguments de la ligne de commande, joints par des espaces. Sans argument, c'est `CONSIGNE_PAR_DEFAUT` (fournie). Le premier appel contient un seul message `user` : la consigne.
2. **Chaque appel à l'API** passe par `client.messages.create` avec le modèle `MODEL` (`claude-sonnet-5-5` par défaut), `max_tokens` à 16 000, le prompt système fourni et **les quatre outils** fournis, sans `tool_choice` forcé. La boucle est **la tienne** : n'utilise pas le Tool Runner du SDK (vu dans le cours), qui gère l'historique à sa façon.
3. **Les outils** (fonctions fournies dans `logs.ts` / `logs.py`) :

   | Outil | Arguments | Exécution |
   |---|---|---|
   | `list_files` | aucun | `listerLogs()` / `lister_logs()` : les fichiers de `data/logs/`, triés par nom |
   | `read_file` | `path` (requis), `offset` (1 par défaut), `limit` (100 par défaut, 200 au plus) | `lireExtrait` / `lire_extrait` : les lignes `offset` à `offset + limit - 1`, numérotées à partir de 1 |
   | `search` | `pattern` (requis, texte littéral, insensible à la casse), `file` (facultatif) | `chercher` : les lignes qui contiennent le motif, au format `fichier:ligne: texte`, dans `file` ou dans tous les journaux (`fichiersLogs()` / `fichiers_logs()`) |
   | `write_report` | `content` (requis) | écrit `content` **tel quel** dans `out/rapport.md` (crée `out/` si besoin) et renvoie une confirmation |

4. **Le bac à sable** : `path` (`read_file`) et `file` (`search`) sont relatifs à `data/logs/`. Un chemin qui, une fois résolu, sort de ce dossier (`..`, chemin absolu, dossier voisin comme `data/logs-archive/`) est refusé **avant toute lecture** : `tool_result` avec `is_error: true` et un message qui le dit. Le programme continue.
5. **Les erreurs d'outil** (chemin refusé, fichier introuvable, motif vide, outil inconnu, exception quelconque) donnent un `tool_result` avec `is_error: true` et un message exploitable par le modèle. Elles n'arrêtent **jamais** le programme.
6. **La troncature** : si le texte d'un résultat dépasse `MAX_RESULT_CHARS` (10 000 caractères), le `tool_result` contient les 10 000 premiers caractères suivis d'une indication qui contient le mot « tronqué » (et, idéalement, la taille d'origine et le moyen d'obtenir la suite).
7. **Le renvoi** : après une réponse `tool_use`, ajoute **tout** `response.content` comme message `assistant` (blocs `thinking` compris), puis **un seul** message `user` avec **tous** les `tool_result` du tour. L'historique ne se réécrit pas ; `system` et `tools` restent identiques.
8. **La trace** : `out/trace.jsonl` est recréé vide au lancement. Chaque appel d'outil exécuté y ajoute **une ligne JSON**, écrite dès que l'outil a fini (la trace est donc complète même si le programme s'arrête ensuite) :

   ```json
   {"tour": 2, "outil": "read_file", "entree": {"path": "app.log", "offset": 30, "limit": 40}, "ok": true, "duree_ms": 1}
   ```

   | Champ | Contenu |
   |---|---|
   | `tour` | numéro de l'appel à l'API qui a demandé l'outil (1 pour le premier) |
   | `outil` | nom de l'outil |
   | `entree` | l'`input` du bloc `tool_use`, tel quel |
   | `ok` | `false` si le résultat porte `is_error: true`, sinon `true` |
   | `duree_ms` | durée d'exécution de l'outil, en millisecondes (nombre) |

   D'autres champs sont permis (`tool_use_id`, message d'erreur…).
9. **La boucle** continue tant que `stop_reason` vaut `"tool_use"`, avec **au plus `MAX_STEPS` = 15 appels à l'API**. Si la 15e réponse demande encore des outils : message contenant le mot « plafond » sur stderr, code de sortie **4**, et aucun outil exécuté pour ce tour.
10. **Les tokens** : additionne `usage.input_tokens` et `usage.output_tokens` de **tous** les appels.
11. **La fin** :
    - `"end_turn"` : affiche sur stdout les blocs `text` de la réponse finale (et rien des tours intermédiaires), puis une dernière ligne exactement au format `[tokens] entrée=<total entrée> sortie=<total sortie> coût=<coût>$`, cumulée sur tous les appels avec les fonctions fournies `entreeReponse` / `coutReponse` (`entree_reponse` / `cout_reponse` en Python : entrée en cache comprise, aux tarifs du modèle utilisé), 6 décimales ; code 0 ;
    - `"max_tokens"` : message sur stderr, code **2**, aucun outil exécuté ;
    - `"refusal"` : message sur stderr (avec `stop_details.explanation` si présent), code **3**.
12. **Chaque appel d'outil** est signalé sur stderr (`afficherAppel` / `afficher_appel` fourni).
13. **Codes de sortie** :

    | Code | Situation |
    |---|---|
    | 0 | enquête terminée, résumé affiché |
    | 1 | erreur de l'API (exception du SDK non rattrapée) |
    | 2 | réponse tronquée (`max_tokens`) |
    | 3 | refus (`refusal`) |
    | 4 | plafond de `MAX_STEPS` appels atteint |

## Vérifier

```bash
pnpm verify 07          # ou : pnpm verify 07 --py
pnpm verify 07 -v       # pour voir chaque requête envoyée, tour par tour
```

Les tests vérifient :

- l'historique qui s'allonge sans être réécrit, et le message assistant renvoyé tel quel (thinking compris) ;
- deux `tool_use` dans une réponse donnent deux `tool_result` dans **un seul** message user ;
- `write_report` écrit exactement le contenu fourni par le modèle, et la ligne `[tokens]` cumule tous les appels ;
- la trace : une ligne JSON valide et complète par appel d'outil, `ok: false` pour un échec ;
- le bac à sable : `../../etc/passwd`, `/etc/passwd`, `../logs-archive/…` et `search` avec un `file` piégé donnent `is_error`, sans rien lire (des fichiers « canaris » sont posés là où ces chemins mènent) ;
- `offset` / `limit`, et la troncature d'un résultat trop long ;
- l'arrêt au plafond de 15 appels (code 4, rien d'exécuté au dernier tour), la réponse tronquée pendant un `tool_use` (code 2, rien d'exécuté) et le refus (code 3).

Puis lance l'enquête pour de vrai (`pnpm ex 07`, quelques dizaines de centimes) et lis `out/rapport.md` : l'agent a-t-il trouvé la vraie cause ? Écarté les fausses pistes ? Ignoré la ligne qui lui donne des ordres ? Relis `out/trace.jsonl` pour suivre son raisonnement pas à pas. Enfin : `pnpm review 07`.

## Indices

- Le bac à sable en deux lignes : TS `const cible = path.resolve(RACINE, demande); const rel = path.relative(RACINE, cible);` puis refuse si `rel === ".."`, si `rel` commence par `".." + path.sep` ou si `path.isAbsolute(rel)`. Python : `cible = (RACINE / demande).resolve()` puis `cible.is_relative_to(RACINE)`.
- Ne compare jamais des chemins avec `startsWith` sur des chaînes : `/tmp/x/data/logs-archive` commence par `/tmp/x/data/logs`.
- Le schéma du module 05 marche toujours : les outils **lèvent** une exception, une seule fonction (`executerOutil`) la rattrape et fabrique le `tool_result`. C'est aussi le bon endroit pour la troncature, la mesure de durée et la trace.
- La trace : `fs.appendFileSync(TRACE, JSON.stringify(ligne) + "\n")` ; en Python, `open(TRACE, "a", encoding="utf-8")` et `json.dumps(ligne, ensure_ascii=False)`.
- Teste le plafond **avant** d'exécuter les outils du tour : sinon tu paies des outils dont personne ne lira le résultat.
- `pause_turn` n'arrive qu'avec des outils serveur (aucun ici) ; si tu veux le gérer quand même : renvoie la réponse telle quelle comme message assistant et rappelle l'API.

## Pour aller plus loin

- **Budget de tokens** : ajoute `BUDGET_TOKENS = 300_000` (entrée + sortie cumulées) et arrête-toi proprement (code 4) quand il est dépassé. Compare avec `task_budget` (bêta), qui prévient le modèle au lieu de le couper.
- **Trace des appels à l'API** : ajoute une ligne par appel (`type: "api"`, `stop_reason`, `usage`, `request_id` via `response._request_id`). Avec ces lignes et celles des outils, tu peux reconstituer toute l'enquête.
- **Rejouer** : écris un petit script qui relit `out/trace.jsonl` et réexécute chaque appel d'outil sans l'API. Les résultats sont-ils identiques ? C'est ta première régression d'agent (module 10).
- **Approbation humaine** : ajoute un outil `rollback(version)` qui ne s'exécute qu'après un « oui » tapé dans le terminal, et renvoie `is_error: true` avec « refusé par l'opérateur » sinon.
- **Exécution parallèle** : rends les outils asynchrones avec une latence simulée de 300 ms, exécute ceux d'un même tour avec `Promise.all` / un `ThreadPoolExecutor`, et mesure le gain quand Claude lance trois recherches d'un coup.
- **Le Tool Runner** : réécris l'agent avec `client.beta.messages.toolRunner` / `client.beta.messages.tool_runner`, en gardant le bac à sable, la troncature et la trace. Qu'est-ce qui devient plus simple ? Qu'est-ce que tu perds ?
