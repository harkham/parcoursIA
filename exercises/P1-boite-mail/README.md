# Boîte mail autonome — Cordée

> Projet final P1. Complète chaque section : le correcteur (`pnpm review P1`) lit ce fichier avec ton code, `eval/` et `exemples/`. Ce qui n'est écrit nulle part n'existe pas pour lui. Supprime les consignes en italique au fur et à mesure.

## En une phrase

_Ce que fait le service, pour qui._

## Lancer

```bash
pnpm ex P1 -- traiter          # options : …
pnpm ex P1 -- valider
pnpm ex P1 -- eval
# tests sans API :
…
```

_Langage choisi, prérequis, options utiles (`--budget`, `--limite`, `--date`…)._

## Architecture

_Un schéma (Mermaid ou texte) des étapes, puis une ligne par étape : rôle, modèle, entrée, sortie, fichier(s) de code._

```mermaid
flowchart LR
    A[À compléter] --> B[…]
```

## Décisions et compromis

_Pour chaque décision du guide (workflow ou agent, modèles, catégories, place de la charte, outils, relecture, fils, validation, budget) : ton choix, les options écartées, pourquoi._

| Décision | Choix | Options écartées et raison |
|---|---|---|
| | | |

## Sécurité

_Comment le service résiste à l'injection (`mail-024`), comment les outils sont limités à l'expéditeur, ce qui ne part jamais sans humain._

## Évaluation

_Composition de `eval/` (nombre de cas, cas limites), métriques obtenues (tableau), matrice de confusion, erreurs restantes et leur explication._

## Coût mesuré

_Exécution réelle sur la boîte complète : coût total, coût moyen par mail, part du cache, modèle(s) utilisé(s). Comparaisons éventuelles._

| Mesure | Valeur |
|---|---|
| Coût total (30 mails) | |
| Coût moyen par mail traité | |
| Tokens lus depuis le cache | |

## Tests

_Ce que vérifie chaque test, comment le faux serveur est construit, commande pour les lancer._

## Limites et suite

_Ce qui ne marche pas encore, ce que tu ferais avec deux jours de plus._
