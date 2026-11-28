# Hub MCP d'entreprise — Cordée

> Projet final P3. Complète chaque section : le correcteur (`pnpm review P3`) lit ce fichier avec ton code, `eval/` et `exemples/`. Ce qui n'est écrit nulle part n'existe pas pour lui. Supprime les consignes en italique au fur et à mesure.

## En une phrase

_Ce que fait le hub, pour qui._

## Capacités

_Tableau des outils, ressources et prompts : nom, rôle, arguments principaux, rôles autorisés._

| Primitive | Nom | Rôle | Rôles autorisés |
|---|---|---|---|
| | | | |

## Lancer

```bash
pnpm ex P3 -- serveur
pnpm ex P3 -- serveur --http --port 8765
pnpm ex P3 -- agent "…"
pnpm ex P3 -- eval
# tests sans API :
…
```

_Variables d'environnement attendues (jetons, rôle stdio) et comment les définir sans les écrire dans le code._

## Intégration Claude Code

_Les commandes `claude mcp add` (stdio et HTTP) que tu as réellement utilisées, et ce que tu as observé._

## Architecture

_Schéma des couches (authentification, rôle, validation, exécution, audit) et des fichiers de code._

## Décisions et compromis

| Décision | Choix | Options écartées et raison |
|---|---|---|
| HTTP avec ou sans état | | |
| Jetons et rôles | | |
| Confirmation de `creer_ticket` | | |
| Stockage des tickets | | |
| | | |

## Sécurité

_Moindre privilège, validation, traversée de chemin, secrets, audit : ce que tu as fait et comment tu l'as vérifié._

## Évaluation

_Composition de `eval/`, résultats (outils appelés comme attendu, réponses correctes, refus corrects), erreurs restantes._

## Coût mesuré

| Mesure | Valeur |
|---|---|
| Coût de l'évaluation complète | |
| Coût moyen par question | |

## Tests

_Ce que vérifie chaque test (protocole, faux serveur), commande pour les lancer._

## Limites et suite

_Ce qui ne marche pas encore, ce que tu ferais ensuite._
