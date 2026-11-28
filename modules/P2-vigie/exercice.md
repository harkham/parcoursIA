# Projet P2 — Vigie

## Contexte

Le soir du Black Friday, un déploiement a dégradé le checkout de Cordée pendant plus de deux heures, dont 45 minutes d'erreurs franches, découvertes par les clients avant l'équipe. Samir Aït, responsable informatique, veut une **vigie** : un service qui lit les logs de production en continu, distingue le bruit des vrais incidents, fait enquêter un agent avant d'alerter, et ne réveille l'astreinte qu'une fois par incident.

Ton point de départ : `exercises/P2-vigie/`, avec un squelette (`ts/main.ts`, `py/main.py`) qui lève une erreur `TODO`, un `README.md` à compléter et, dans `data/`, le scénario de la nuit, le simulateur de production, le récepteur de webhook, les runbooks et l'historique des déploiements (détail dans le guide du projet, onglet Cours).

Il n'y a **pas de tests automatiques** : le correcteur IA (`pnpm review P2`) relit tout le dossier `exercises/P2-vigie/` (sauf `data/` et `out/`) avec la grille ci-dessous.

## Objectif

Un service en TypeScript ou en Python, avec ces sous-commandes (noms imposés, options libres) :

```bash
pnpm ex P2 -- surveiller              # démon : surveille logs/ jusqu'à Ctrl+C
pnpm ex P2 -- surveiller --une-passe  # une passe (pour cron) : traite les nouvelles lignes, puis s'arrête
pnpm ex P2 -- recap                   # le récapitulatif de la nuit → out/recap.md
pnpm ex P2 -- eval                    # rejoue le jeu d'évaluation → out/eval.json, out/eval.md
```

Une exécution typique, avec trois terminaux ouverts dans `exercises/P2-vigie/` :

```bash
../../node_modules/.bin/tsx data/webhook.ts --secret "$VIGIE_WEBHOOK_SECRET" --echec-tous 4 --duree 900
pnpm ex P2 -- surveiller
../../node_modules/.bin/tsx data/simulateur.ts --vitesse 120
```

Ce que tu pourrais voir côté vigie (la forme est libre) :

```
[vigie] 23:00:12 signal taux_5xx_checkout (6 erreurs 5xx sur 45 requêtes en 5 min) → qualification…
[vigie] 23:00:12 critique · erreurs_checkout · enquête lancée (budget : 41 200 / 300 000 tokens cette heure)
[enquête] 1/12 deploiements {"depuis":"2026-11-27T20:00"}
[enquête] 2/12 search {"pattern":"duration:","file":"postgres.log"}
…
[vigie] 23:00:41 alerte envoyée : inc-20261127-checkout-erreurs (ouvert) · rapport out/incidents/inc-20261127-checkout-erreurs.md
[vigie] 23:00:41 webhook 503, nouvel essai dans 2 s… 202
```

## Cahier des charges

### Fonctionnalités obligatoires

1. **Suivi des fichiers.** Surveille tous les fichiers `*.log` de `logs/` (dossier configurable) : lecture incrémentale des seules lignes complètes, détection de la rotation et de la troncature (aucune ligne perdue ni relue, y compris la rotation de minuit du scénario), positions persistées dans `out/` pour reprendre après un arrêt.
2. **Étage 1 : règles.** Analyse des cinq formats, compteurs par fenêtre glissante sur l'**heure des logs**, règles inspirées des valeurs normales de `data/runbooks/astreinte.md`. Une règle émet un signal au franchissement de son seuil, pas à chaque ligne.
3. **Étage 2 : qualification par Claude.** Pour chaque signal, un appel en sortie structurée (incident ou non, sévérité `info`, `avertissement` ou `critique`, famille, résumé, faut-il enquêter, confiance), avec une entrée **bornée** (mesures, échantillon limité en nombre et en taille de lignes, déploiements récents). Les lignes de logs sont des données non fiables, présentées comme telles.
4. **Agent d'enquête.** Pour un incident nouveau qui le justifie : un agent construit sur le harness du module 07 (boucle maison ou Tool Runner du SDK) avec les outils du module 07 (`list_files`, `read_file`, `search`, `write_report`, mêmes arguments et mêmes bornes) plus les déploiements et les runbooks, tous en **lecture seule** sauf `write_report` (destination fixée par ton code). L'agent est confiné à `logs/` et `data/runbooks/`, avec résultats tronqués, `MAX_STEPS`, un budget de tokens par enquête et une trace JSONL par enquête dans `out/`. Il produit un rapport `out/incidents/<id>.md` : résumé, chronologie, impact, cause probable et confiance, preuves citées (fichier, heure, ligne), actions recommandées, questions ouvertes.
5. **Alertes.** Envoi au récepteur (`POST http://127.0.0.1:8787/alertes` par défaut, configurable) selon le contrat documenté en tête de `data/webhook.ts`. Une alerte `ouvert` par incident, des `mis_a_jour` espacées (changement de sévérité, ou 30 minutes d'heure des logs), une `resolu` quand l'incident s'éteint. L'état des incidents est persisté : un redémarrage ne renvoie pas d'alerte déjà envoyée. Rejeux avec attente croissante sur les erreurs 5xx (en respectant `Retry-After`), aucune alerte perdue si le récepteur échoue ponctuellement. Signature HMAC (`X-Vigie-Signature`) quand un secret est fourni par l'environnement.
6. **Bruit.** Les situations sans gravité de la nuit ne déclenchent ni enquête ni alerte `critique` ; elles apparaissent dans le récapitulatif.
7. **Budget de tokens par heure.** Les tokens consommés (`usage`, cache compris) sont comptés sur une fenêtre glissante d'une heure (horloge réelle ou heure des logs : choisis et justifie). Plafond configurable, **300 000 tokens par heure** par défaut. Avant le plafond : plus d'enquête, puis qualification réservée aux signaux les plus graves ; une alerte `info` annonce **une fois** le passage en mode dégradé. Le coût en dollars de chaque exécution est affiché et journalisé.
8. **Exécution planifiée.** `surveiller` (démon) et `surveiller --une-passe` (pour cron) partagent le même cœur et le même état. `recap` produit le récapitulatif de la nuit (incidents, bruit notable, coût). Le `README.md` donne la `crontab` complète (une passe toutes les 5 minutes, le récapitulatif à 7 h) et explique comment la clé API et le secret du webhook sont fournis sans être écrits dans le code.
9. **Évaluation.** `eval` rejoue ton jeu d'évaluation (`eval/`, au moins 15 cas) : qualification (pannes comptées à part ; précision et rappel sur « incident ou non », matrice de confusion des sévérités) et enquête (critères vérifiés en code et par un LLM-juge en sortie structurée). Résultats dans `out/eval.json` et `out/eval.md`. Avec `--seuil`, code de sortie **5** si le rappel sur « incident ou non » est sous le seuil (module 10).

### Bonus

- **Détection précoce** : une alerte `avertissement` sur l'incident principal **avant** les premières erreurs franches, grâce aux signaux faibles, sans fausse alerte ailleurs dans la nuit.
- **Mémoire d'incident** : un incident qui dure garde un résumé courant (module 04) au lieu de renvoyer tout l'historique à chaque mise à jour.
- **Batch API** pour le récapitulatif du matin (-50 %, module 08).
- **Tableau de bord** HTTP (`node:http` ou `http.server`) : incidents ouverts, budget restant, dernières alertes.
- **Rejeu comparatif** : la nuit complète avec deux modèles pour la qualification, tableau qualité / coût / latence dans le `README.md`.

### Contraintes

- **API** : `claude-sonnet-5-5` par défaut (un modèle plus petit pour la qualification seulement si ton évaluation le justifie) ; pas de `temperature`, `top_p`, `top_k`, de prefill ni de `tool_choice` forcé ; `stop_reason` examiné à chaque appel ; dans l'agent, tout `response.content` renvoyé et les `tool_result` d'un tour dans un seul message.
- **Coût** : la nuit complète en accéléré coûte **moins de 3 $** (mesuré et reporté dans le `README.md`) ; un plafond dur par exécution le garantit.
- **Sécurité** : outils de l'agent en lecture seule, chemins confinés, aucune commande système ; les logs sont des données non fiables ; secrets (clé API, secret du webhook) fournis par l'environnement ; le service écoute ou appelle uniquement `127.0.0.1` par défaut.
- **Tests** : au moins 5 tests automatiques écrits par toi, sans appel réel : suiveur (rotation), règles, qualification et agent avec la technique du **faux serveur** (module 10), envoi d'alertes contre le récepteur fourni (`--echec-tous`). Lanceur : `node:test` (`tsx --test`) ou `unittest`, des modules standard ; une commande documentée dans le `README.md` les lance.
- **Dépendances** : aucune nouvelle. Les scripts de `data/` ne se modifient pas (tu peux en écrire d'autres ailleurs).

### Livrables

Tout dans `exercises/P2-vigie/`, **hors de `data/` et `out/`** :

| Livrable | Emplacement | Contenu |
|---|---|---|
| Le code | `ts/` ou `py/` | La vigie ; tes tests dans `ts/tests/` ou `py/tests/` |
| Le `README.md` | `README.md` | Le modèle fourni, complété : architecture, règles et seuils, lancement, `crontab`, décisions, sécurité, évaluation, coût |
| Le jeu d'évaluation | `eval/*.json` | Au moins 15 cas étiquetés, dont des cas que tu as fabriqués |
| Un exemple de sortie | `exemples/*.md` | D'une vraie exécution sur la nuit complète : le rapport de l'incident principal, le bilan du récepteur, un extrait de trace d'enquête, le récapitulatif, le coût |

## Grille d'évaluation (sur 20)

Le correcteur applique cette grille à la lecture du code, du `README.md`, de `eval/` et de `exemples/`. Recopie tes mesures dans le `README.md`.

| # | Critère | Points | Ce qui est attendu pour la note maximale |
|---|---|---|---|
| 1 | Suivi des fichiers | 2 | Lecture incrémentale de lignes complètes, rotation et troncature gérées, positions persistées, reprise sans perte ni doublon |
| 2 | Règles (étage 1) | 2 | Cinq formats analysés, fenêtres sur l'heure des logs, déclenchement au franchissement, seuils justifiés par les runbooks |
| 3 | Qualification (étage 2) | 2 | Sortie structurée stricte, entrée bornée, logs présentés comme données non fiables, `stop_reason` traité, choix du modèle argumenté |
| 4 | Agent d'enquête | 3 | Outils en lecture seule et bornés, confinement des chemins, plafond d'étapes et budget, trace JSONL, boucle conforme, rapport structuré avec preuves citées |
| 5 | Alertes et déduplication | 3 | Contrat respecté, une alerte par incident, mises à jour espacées, résolution, état persisté, rejeux avec `Retry-After`, signature HMAC, bilan du récepteur sans doublon |
| 6 | Budget et coût | 2 | Fenêtre glissante d'une heure, estimation avant appel, mode dégradé annoncé une fois, coût réel mesuré sous 3 $ |
| 7 | Planification | 1 | Démon et passe unique sur le même cœur, `recap`, `crontab` documentée, secrets hors du code |
| 8 | Évaluation | 2 | Au moins 15 cas dont des cas fabriqués, précision et rappel, critères d'enquête, résultats commentés |
| 9 | Tests sans API | 2 | Au moins 5 tests significatifs (suiveur, règles, faux serveur pour la qualification et l'agent, rejeux d'alerte), commande documentée |
| 10 | `README.md` et décisions | 1 | Architecture, décisions argumentées (options écartées comprises), limites connues |
|   | **Total** | **20** | |

Les bonus réalisés et mesurés peuvent compenser une faiblesse mineure dans les critères 1 à 7, sans dépasser 20.

## Pour aller plus loin

- **De vrais logs** : branche la vigie sur les journaux d'une application à toi (ou sur `journalctl -f` redirigé dans un fichier). Les seuils de `astreinte.md` ne s'appliqueront plus : comment les recalibrer à partir d'une semaine de logs normaux ?
- **Une deuxième source** : des métriques (CPU, mémoire) en plus des logs. Où les brancher dans l'architecture sans tout réécrire ?
- **Le post-mortem** : à partir du rapport d'enquête et du fil des alertes, fais rédiger par Claude un post-mortem au format de l'équipe (chronologie, cause racine, « cinq pourquoi », actions), relu par un humain.
