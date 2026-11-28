# Vigie — surveillance des logs de Cordée

> Projet final P2. Complète chaque section : le correcteur (`pnpm review P2`) lit ce fichier avec ton code, `eval/` et `exemples/`. Ce qui n'est écrit nulle part n'existe pas pour lui. Supprime les consignes en italique au fur et à mesure.

## En une phrase

_Ce que fait la vigie, pour qui._

## Lancer

```bash
# terminal 1 : la messagerie d'astreinte simulée
../../node_modules/.bin/tsx data/webhook.ts --duree 900
# terminal 2 : la vigie
pnpm ex P2 -- surveiller
# terminal 3 : la production simulée
../../node_modules/.bin/tsx data/simulateur.ts --vitesse 120
# tests sans API :
…
```

_Options utiles, variables d'environnement (clé API, secret du webhook, budget)._

## Architecture

_Schéma (Mermaid ou texte) : suiveur, règles, qualification, enquête, alertes, budget. Une ligne par composant : rôle, modèle, fichier(s) de code._

## Règles et seuils

| Règle | Source | Fenêtre | Seuil | Justification (runbook) |
|---|---|---|---|---|
| | | | | |

## Décisions et compromis

| Décision | Choix | Options écartées et raison |
|---|---|---|
| Scrutation ou notifications | | |
| Temps des logs ou horloge | | |
| Modèle de la qualification | | |
| Empreinte d'un incident | | |
| Fenêtre du budget | | |
| Démon ou passes | | |

## Planification

_La `crontab` complète, et comment la clé API et le secret arrivent jusqu'à la tâche sans être écrits dans le code._

```bash
# crontab -e
```

## Sécurité

_Logs non fiables (injection), confinement de l'agent, secrets, écoute locale._

## Évaluation

_Composition de `eval/`, précision et rappel de la qualification, matrice des sévérités, critères d'enquête, erreurs restantes._

## Résultats sur la nuit complète

| Mesure | Valeur |
|---|---|
| Alertes reçues par l'astreinte (par sévérité) | |
| Doublons signalés par le récepteur | |
| Incidents détectés / enquêtes lancées | |
| Coût total de la nuit | |
| Tokens consommés (dont cache) | |

## Tests

_Ce que vérifie chaque test, commande pour les lancer._

## Limites et suite

_Ce qui ne marche pas encore, ce que tu ferais ensuite._
