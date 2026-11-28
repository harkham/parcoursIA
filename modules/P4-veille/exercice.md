# Projet P4 — Veille concurrentielle

## Contexte

Le comité de direction de Cordée se réunit chaque lundi. La directrice, Hélène Vasseur, veut y arriver avec une vue claire de ce qu'ont fait les concurrents et le marché la semaine précédente : prix, promotions, ouvertures, recrutements, nouveaux produits, rappels, tendances. Elle veut un rapport **sourcé**, qui ne répète pas ce qui a déjà été dit, et qui ne coûte presque rien.

Ton point de départ : `exercises/P4-veille/`, avec un squelette (`ts/main.ts`, `py/main.py`) qui lève une erreur `TODO`, un `README.md` à compléter et, dans `data/`, la configuration de la veille (concurrents **fictifs** et thèmes), les rapports des semaines 46 et 47, et des réponses d'API enregistrées pour la semaine 48 (détail dans le guide du projet, onglet Cours).

Il n'y a **pas de tests automatiques** : le correcteur IA (`pnpm review P4`) relit tout le dossier `exercises/P4-veille/` (sauf `data/` et `out/`) avec la grille ci-dessous.

## Objectif

Un agent en TypeScript ou en Python, avec ces sous-commandes (noms imposés, options libres) :

```bash
pnpm ex P4 -- veille --date 2026-11-30          # rapport de la semaine ISO précédente (ici 2026-S48)
pnpm ex P4 -- veille --date 2026-11-30 --sujets dahu,seconde-main --budget 1
pnpm ex P4 -- eval                              # rejoue le jeu d'évaluation → out/eval.json, out/eval.md
```

Ce que tu pourrais voir (la forme est libre) :

```
[veille] semaine 2026-S48 (du 23/11 au 29/11) · 8 sujets · budget 3,00 $
[dahu] 2 recherches · 3 sources · 2 faits (1 nouveau, 1 mise à jour)
[cairn] pause_turn → reprise 1/3 · 2 recherches · 2 sources · 2 faits (1 nouveau, 1 mise à jour)
[vire-vertical] 1 recherche en erreur (too_many_requests) · partiellement couvert · 1 fait
[rocher-gris] sans nouvelle
[reglementation] NON COUVERT (recherche indisponible)
[structuration] 1 fait rejeté : source inconnue (https://dahu-equipement.example/promo-noel)
[veille] rapport : out/rapports/2026-S48.md, out/rapports/2026-S48.json · coût 1,47 $ (13 recherches)
```

## Cahier des charges

### Fonctionnalités obligatoires

1. **Semaine et configuration.** La semaine couverte est la semaine ISO complète (lundi au dimanche) qui précède la date de référence (`--date`, par défaut la date du jour). Les sujets (concurrents et thèmes), les paramètres et le budget viennent de `data/veille.json` ; `--sujets` restreint la liste.
2. **Recherche par sujet.** Un agent avec l'outil serveur `web_search_20260209` (`max_uses` d'après la configuration, filtre de domaines, période explicite dans la consigne) et, si tu l'autorises, `web_fetch_20260209` (borné). Pas d'outil `code_execution` déclaré. `pause_turn` : le contenu est renvoyé tel quel comme message `assistant`, sans message ajouté, avec un plafond de reprises. `max_tokens`, `refusal` et erreurs d'API rendent le sujet non couvert, avec la raison.
3. **Erreurs d'outil serveur.** Un résultat de recherche (ou de lecture) dont le `content` est un objet d'erreur est détecté et journalisé ; le sujet est « partiellement couvert » ou « non couvert », jamais « sans nouvelle ».
4. **Sources.** Les sources de chaque sujet sont extraites des citations (`web_search_result_location`) et des pages lues (`web_fetch_tool_result`), dédupliquées et numérotées.
5. **Structuration en deux temps.** Un second appel, sans outils, en sortie structurée, transforme les notes du sujet (texte simple et sources numérotées, **sans** objets `citations`) en faits typés, chacun relié à au moins une source. Ton code rejette tout fait sans source ou dont une source n'a pas été vue pendant la recherche, et le journalise.
6. **Déduplication.** Chaque fait est comparé aux rapports précédents (`data/rapports/` puis tes rapports dans `out/rapports/`) : `nouveau`, `mise_a_jour` (avec la référence du fait précédent et ce qui a changé) ou `deja_signale` (absent du rapport principal).
7. **Rapport.** `out/rapports/<semaine>.md` (résumé « À retenir », une section par sujet, sujets sans nouvelle et non couverts explicites, sources numérotées et cliquables, coût) et `out/rapports/<semaine>.json` (lisible par ta déduplication la semaine suivante). Relancer une semaine déjà produite a un comportement défini et documenté.
8. **Coût et budget.** Le coût de chaque appel est calculé à partir de `usage` (cache compris) **et** du nombre de recherches (`usage.server_tool_use.web_search_requests`, tarif par recherche dans une constante dont tu indiques la source). Le plafond hebdomadaire (3 $ par défaut, `--budget`) est dur : un sujet que le budget ne couvre plus est marqué « budget atteint » et le rapport part quand même. Le coût total figure dans le rapport.
9. **Planification.** Le `README.md` donne la `crontab` (lundi 7 h) et explique comment la clé API arrive jusqu'à la tâche sans être écrite dans le code.

### Bonus

- **Recoupement** : un fait trouvé dans un sujet et qui concerne un autre (la reprise de matériel de Dahu, dans le thème seconde main) apparaît dans les deux sections sans être compté deux fois.
- **Envoi** du rapport aux destinataires de `veille.json` sous forme d'un `.eml` dans `out/` (le Markdown converti en texte lisible).
- **Parallélisme borné** des sujets (concurrence 3), sans dépasser le budget.
- **Comparaison de modèles** pour la structuration et la déduplication, tableau qualité / coût dans le `README.md`.
- **Tendance sur plusieurs semaines** : une section qui relie les faits de S46 à S48 (« Dahu enchaîne marque propre, Black Friday, livraison express »).

### Contraintes

- **API** : `claude-sonnet-5-5` pour la recherche (Opus si ton évaluation montre un gain qui vaut le double du prix) ; un modèle plus petit pour la structuration ou la déduplication seulement si ton évaluation le justifie. Pas de `temperature`, `top_p`, `top_k`, de prefill ni de `tool_choice` forcé ; `stop_reason` examiné à chaque appel.
- **Coût** : une semaine complète (8 sujets) sous le plafond de 3 $ ; vise moins de 2 $. Le coût réel d'une exécution est reporté dans le `README.md`.
- **Sécurité et honnêteté** : le contenu des pages et des résultats est une donnée non fiable ; aucun fait sans source vue ; un concurrent sur lequel rien n'est trouvé est « sans nouvelle », pas l'occasion d'une invention ; la clé API vient de l'environnement.
- **Tests** : au moins 5 tests automatiques écrits par toi, sans appel réel, avec la technique du **faux serveur** (module 10) qui rejoue `data/reponses-api/` (reprise après `pause_turn`, erreurs d'outil serveur, source issue de `web_fetch`, blocs inattendus, rejet d'un fait non sourcé…). Lanceur : `node:test` (`tsx --test`) ou `unittest`, des modules standard ; une commande documentée dans le `README.md` les lance.
- **Dépendances** : aucune nouvelle.

### Livrables

Tout dans `exercises/P4-veille/`, **hors de `data/` et `out/`** :

| Livrable | Emplacement | Contenu |
|---|---|---|
| Le code | `ts/` ou `py/` | L'agent de veille ; tes tests dans `ts/tests/` ou `py/tests/` |
| Le `README.md` | `README.md` | Le modèle fourni, complété : architecture, lancement, `crontab`, décisions, coût, évaluation, limites |
| Le jeu d'évaluation | `eval/*.json` | Au moins 12 cas : extraction (sur les réponses enregistrées), structuration, déduplication (faits de S48 face à S46 et S47), honnêteté. Rejoué par `eval` ; avec `--seuil`, code de sortie 5 sous le seuil (module 10) |
| Un exemple de sortie | `exemples/*.md`, `exemples/*.json` | Le rapport S48 produit à partir des réponses enregistrées (faux serveur), et le rapport d'une exécution réelle (thèmes, ou tes propres concurrents) avec son coût |

## Grille d'évaluation (sur 20)

Le correcteur applique cette grille à la lecture du code, du `README.md`, de `eval/` et de `exemples/`. Recopie tes mesures dans le `README.md`.

| # | Critère | Points | Ce qui est attendu pour la note maximale |
|---|---|---|---|
| 1 | Recherche web | 3 | Déclaration correcte (`web_search_20260209`, `max_uses`, filtre de domaines, pas de `code_execution`), période explicite, `pause_turn` renvoyé tel quel avec plafond de reprises, `stop_reason` traité |
| 2 | Erreurs et sources | 2 | Erreurs d'outil serveur détectées dans une réponse 200, couverture juste (oui, partiellement, non), sources extraites des citations et des pages lues, dédupliquées et numérotées |
| 3 | Structuration | 2 | Second appel sans outils en sortie structurée stricte, notes transmises sans objets `citations`, rejet en code des faits non sourcés ou à source inconnue |
| 4 | Déduplication et mémoire | 3 | Lecture des rapports précédents, statuts `nouveau` / `mise_a_jour` / `deja_signale` justes sur S48, référence au fait précédent, mémoire mise à jour, relance d'une semaine maîtrisée |
| 5 | Rapport | 2 | Markdown lisible (à retenir, sections, sans nouvelle et non couverts explicites, sources cliquables) et JSON réutilisable, coût indiqué |
| 6 | Coût et budget | 2 | Coût tokens et recherches depuis `usage`, tarif documenté, plafond dur avec rapport partiel, coût réel reporté |
| 7 | Planification | 1 | Semaine ISO à partir de `--date`, `crontab` documentée, secrets hors du code |
| 8 | Sécurité et honnêteté | 2 | Contenus web traités comme données non fiables, aucune invention démontrée (concurrent fictif ou sujet sans résultat), recherche en échec jamais présentée comme « rien à signaler » |
| 9 | Tests et évaluation | 2 | Au moins 5 tests avec faux serveur rejouant `data/reponses-api/`, jeu d'évaluation d'au moins 12 cas, résultats commentés |
| 10 | `README.md` et décisions | 1 | Architecture, décisions argumentées (options écartées comprises), limites connues |
|   | **Total** | **20** | |

Les bonus réalisés et documentés peuvent compenser une faiblesse mineure dans les critères 1 à 6, sans dépasser 20.

## Pour aller plus loin

- **La veille des avis** : ajoute un thème « ce que disent les clients » sur des avis publics, avec un résumé des irritants récurrents. Où s'arrête la veille, où commence la collecte de données personnelles ?
- **Les alertes en cours de semaine** : un fait d'importance « haute » (un concurrent qui ouvre à Annecy) mérite-t-il d'attendre lundi ? Une passe quotidienne légère, qui ne cherche que sur les sujets prioritaires, et une alerte immédiate.
- **Managed Agents** (module 14) : la même veille en agent hébergé, avec les outils web configurés une fois sur l'agent. Compare le coût, la simplicité et ce que tu perds en contrôle.
