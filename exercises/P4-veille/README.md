# Veille concurrentielle — Cordée

> Projet final P4. Complète chaque section : le correcteur (`pnpm review P4`) lit ce fichier avec ton code, `eval/` et `exemples/`. Ce qui n'est écrit nulle part n'existe pas pour lui. Supprime les consignes en italique au fur et à mesure.

## En une phrase

_Ce que produit l'agent, pour qui, à quel rythme._

## Lancer

```bash
pnpm ex P4 -- veille --date 2026-11-30
pnpm ex P4 -- eval
# rejouer la semaine 48 sans API (faux serveur + data/reponses-api/) :
…
# tests sans API :
…
```

_Options, variables d'environnement._

## Architecture

_Schéma (Mermaid ou texte) : orchestrateur, recherche, notes, structuration, vérification, déduplication, rapport. Une ligne par étape : rôle, modèle, fichier(s) de code._

## Décisions et compromis

| Décision | Choix | Options écartées et raison |
|---|---|---|
| Un appel par sujet ou un agent unique | | |
| Filtre de domaines | | |
| `web_fetch` | | |
| Vérification des sources | | |
| Déduplication | | |
| Relance d'une semaine déjà produite | | |

## Coût

_Tarif par recherche utilisé (et sa source), calcul du coût, résultats._

| Mesure | Valeur |
|---|---|
| Coût de la semaine S48 rejouée (faux serveur, usage des réponses enregistrées) | |
| Coût d'une exécution réelle | |
| Recherches effectuées | |

## Planification

```bash
# crontab -e
```

_Comment la clé API arrive jusqu'à la tâche._

## Sécurité et honnêteté

_Contenus web non fiables, vérification des sources, que se passe-t-il pour un concurrent fictif._

## Évaluation

_Composition de `eval/` (extraction, structuration, déduplication, honnêteté), résultats, erreurs restantes._

## Tests

_Ce que vérifie chaque test, comment le faux serveur rejoue `data/reponses-api/`, commande._

## Limites et suite

_Ce qui ne marche pas encore, ce que tu ferais ensuite._
