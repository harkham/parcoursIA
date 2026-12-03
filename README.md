# Parcours IA

**Apprends à construire de vrais services IA avec l'API Claude, du premier appel à la mise en production.**

Pas de vidéos à regarder : à chaque module, un QCM de fin de cours vérifie que tu as compris l'essentiel, puis tu codes un service qui fonctionne, des tests vérifient ton travail, et un correcteur IA relit ton code et te dit quoi améliorer. À la fin, tu sais concevoir seul un agent, un serveur MCP, un pipeline multi-agents ou un service de production, en **TypeScript** ou en **Python**.

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Python](https://img.shields.io/badge/Python-3776AB?logo=python&logoColor=white)
![API Claude](https://img.shields.io/badge/API-Claude-D4A27F)
![Modules](https://img.shields.io/badge/modules-15-2F5BEA)
![Projets](https://img.shields.io/badge/projets_finaux-4-2F7D4F)

![Un cours de la plateforme : le harness d'un agent](docs/apercu-cours.jpg)

## Ce que tu vas construire

Tout se passe chez **Cordée**, une boutique en ligne fictive de matériel d'escalade, avec ses vrais problèmes : un service client débordé, des serveurs qui plantent un vendredi soir, une documentation interne introuvable. Chaque module te fait construire un service pour elle :

- un **agent d'enquête** qui fouille les logs de production et rédige le rapport d'incident ;
- un **serveur MCP** qui branche le catalogue à Claude Code, puis un **agent client MCP** ;
- un **assistant RH** qui répond à partir de la documentation interne, sources citées ;
- un **pipeline multi-agents** qui trie, rédige et relit les réponses aux clients ;
- un **service HTTP de modération** prêt pour la production : erreurs, refus, journaux, injection de prompt ;
- un **banc d'évaluation** qui mesure si ton service marche vraiment ;
- et une dizaine d'autres : trieur de boîte mail, chat en streaming, outils CRM, FAQ qui divise sa facture grâce au cache…

## Comment ça marche

```mermaid
flowchart LR
    C[Cours<br/>schémas et code TS / Python] --> E[Exemples<br/>à lancer]
    E --> X[Exercice<br/>un service pour Cordée]
    X --> V["pnpm verify<br/>tests contre un faux serveur API<br/>gratuit"]
    V --> R["pnpm review<br/>le correcteur IA relit ton code"]
    R --> P[Progression<br/>dans la plateforme]
```

1. **Tu lis le cours** dans la plateforme web : schémas, extraits de code dans ton langage, pièges à éviter. Un **QCM** de fin de cours, corrigé et expliqué, te dit si tu as retenu les points importants et quelles sections relire.
2. **Tu codes l'exercice** dans `exercises/` : le point de départ fournit tout ce qui n'est pas de l'IA, tu te concentres sur l'essentiel.
3. **Tu lances les tests**, gratuitement : ton programme parle à un faux serveur qui imite l'API Claude. Les tests vérifient ce que ton code **envoie** (le bon modèle, l'historique complet, les résultats d'outils dans un seul message…) et ce qu'il **produit**.
4. **Le correcteur IA relit ton code** et te rend une note sur 20, tes points forts et ce qu'il faut retravailler, sans te donner la solution.

![Le retour du correcteur IA](docs/apercu-correcteur.jpg)

## Pourquoi ce parcours

- **Des tests gratuits.** Tu peux échouer cent fois sans dépenser un centime : les tests tournent contre un faux serveur API. C'est d'ailleurs la technique que tu apprendras pour tester tes propres services (module 10).
- **L'API d'aujourd'hui.** Le parcours suit les modèles Claude actuels (Sonnet 5.5 par défaut, Opus 5.5 et Haiku 5.5 au choix) et te met en garde contre les recettes périmées des vieux tutoriels : `temperature`, prefill, `tool_choice` forcé…
- **Le cœur du métier, pas des démos.** Boucle d'agent avec plafond, trace et bac à sable ; outils conçus pour le modèle ; cache de prompt ; RAG avec citations ; évaluations ; MCP ; production.
- **Deux langages.** Chaque cours, chaque exercice et chaque solution existent en TypeScript et en Python.
- **Des données réalistes.** Des mails clients avec leurs fautes et leurs pièges, une soirée de logs avec ses fausses pistes, une documentation RH, un catalogue d'une quarantaine de produits.

## Le parcours

| | Module | Ce que tu construis |
|---|---|---|
| 00 | Démarrage | Un CLI qui interroge Claude et affiche le coût de chaque question |
| 01 | L'API Messages | Un résumeur de tickets SAV qui gère troncatures, refus et erreurs |
| 02 | Prompt engineering | Un rédacteur de réponses fidèle à la charte, qui résiste à l'injection de prompt |
| 03 | Sorties structurées | Un trieur de boîte mail qui produit du JSON validé |
| 04 | Conversations et streaming | Un conseiller vendeur en chat, réponses en temps réel |
| 05 | Tool use | Un agent de suivi de commande qui consulte commandes et colis |
| 06 | Concevoir des outils | Une boîte à outils CRM : pagination, erreurs utiles, confirmation humaine |
| 07 | L'agent loop | Un analyste de logs autonome, avec son harness complet |
| 08 | Contexte, cache et coûts | Une FAQ sur un gros manuel, qui divise sa facture grâce au cache |
| 09 | RAG et documents | Un assistant RH qui cite ses sources |
| 10 | Évaluer et tester | Un banc d'essai avec métriques et LLM-juge |
| 11 | Workflows et multi-agents | Un pipeline routeur, rédacteur et relecteur en parallèle |
| 12 | MCP, partie 1 | Un serveur MCP du catalogue, branché à Claude Code |
| 13 | MCP, partie 2 | Un agent client MCP : outils, ressources, prompts, HTTP |
| 14 | Mise en production | Un service HTTP de modération d'avis fiable et sûr |

Environ **38 heures** de modules, puis quatre **projets finaux** sans filet, évalués par le correcteur sur une grille de 20 points :

| | Projet | En bref |
|---|---|---|
| P1 | Boîte mail autonome | Tri, rédaction outillée, relecture, validation humaine avant envoi |
| P2 | Vigie | Surveillance de logs en continu, agent d'enquête, alertes |
| P3 | Hub MCP d'entreprise | Serveur MCP complet avec authentification, et son agent client |
| P4 | Veille concurrentielle | Agent de recherche web qui rédige un rapport hebdomadaire sourcé |

## Démarrer

Il te faut Node.js 24 et pnpm ; Python 3.12 si tu fais les exercices en Python ; une clé API Claude (console Claude, rubrique API Keys).

```bash
pnpm install          # dépendances TypeScript
pnpm py:setup         # environnement Python (.venv), seulement pour les exercices en Python
cp .env.example .env  # puis colle ta clé API dans .env
pnpm dev              # ouvre la plateforme dans ton navigateur
```

Commence par le module 00.

## Les commandes

| Commande | Rôle | Coût |
|---|---|---|
| `pnpm dev` | La plateforme : cours, énoncés, progression | — |
| `pnpm verify 05` | Tests de ton exercice contre un faux serveur API (`-v` pour voir les requêtes envoyées) | gratuit |
| `pnpm ex 05 -- "arguments"` | Lance ton exercice contre la vraie API | quelques centimes |
| `pnpm review 05` | Relecture de ton code par le correcteur IA | ~0,03 $ (estimation) |
| `pnpm example 05 premier-outil` | Lance un exemple du cours | quelques centimes |

Ajoute `--py` pour la version Python, et `--modele opus|sonnet|haiku` à `pnpm ex` / `pnpm example` pour changer de modèle (Sonnet 5.5 par défaut). `--solution` (sur `verify` et `ex`) utilise la solution de référence : à ne regarder qu'après avoir vraiment essayé.

## Organisation

```
modules/      cours, énoncés, exemples et tests de chaque module
exercises/    TON espace de travail (ts/ et py/ pour chaque exercice)
solutions/    les solutions de référence
platform/     la plateforme : interface web (web/) et outils en ligne de commande (cli/)
docs/         images de ce README
```

Ta clé (`.env`) et ta progression (`.progress/`) restent sur ta machine : elles sont exclues du dépôt.

## Contribuer

`platform/AUTHORING.md` décrit comment un module est construit et le plan complet du parcours. Avant de proposer une modification : `pnpm check:all` (chaque solution passe tous ses tests, chaque point de départ échoue), `pnpm check:mermaid` et `pnpm typecheck`.
