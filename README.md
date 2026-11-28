# Parcours IA : construire des services avec l'API Claude

Une plateforme locale pour apprendre à concevoir, coder, tester et mettre en production des services IA avec l'API Claude, en **TypeScript** ou en **Python**.

Chaque module = un **cours** (schémas, code commenté dans les deux langages), des **exemples** à lancer, et un **exercice** : un vrai petit service à construire pour Cordée, une boutique d'escalade fictive. Tes exercices sont vérifiés par des **tests automatiques gratuits** (contre un faux serveur API), puis relus par un **correcteur IA**.

## Démarrage

```bash
pnpm install          # dépendances TypeScript
pnpm py:setup         # environnement Python (.venv) — seulement si tu fais les exercices en Python
cp .env.example .env  # puis colle ta clé API dans .env
pnpm dev              # ouvre la plateforme dans le navigateur
```

Commence par le module 00.

## Les commandes

| Commande | Rôle | Coût |
|---|---|---|
| `pnpm dev` | La plateforme : cours, énoncés, progression | — |
| `pnpm verify 00` | Tests de ton exercice contre un faux serveur API (`-v` pour voir les requêtes envoyées) | gratuit |
| `pnpm ex 00 -- "arguments"` | Lance ton exercice contre la vraie API | crédits |
| `pnpm review 00` | Relecture de ton code par le correcteur IA | ~0,03 $ |
| `pnpm example 00 premier-appel` | Lance un exemple du cours | crédits |

Ajoute `--py` pour la version Python. `--solution` (sur `verify` et `ex`) utilise la solution de référence : à ne regarder qu'après avoir vraiment essayé.

## Organisation

```
modules/      les cours, énoncés, exemples et tests de chaque module
exercises/    TON espace de travail (ts/ et py/ pour chaque exercice)
solutions/    les solutions de référence
platform/     la plateforme : interface web (web/), outils en ligne de commande (cli/)
.progress/    ta progression (créé automatiquement, ignoré par git)
```

`platform/AUTHORING.md` décrit comment un module est construit et le plan complet du parcours.
