# Exercice 00 — Hello Claude

## Contexte

L'équipe de Cordée veut tester Claude avant de se lancer. Ta mission : un petit outil en ligne de commande qui pose une question à Claude, affiche la réponse **et** ce qu'elle a coûté. Les collègues pourront comparer le prix de leurs questions.

## Objectif

Compléter `exercises/00-hello-claude/ts/main.ts` (ou `py/main.py`) pour que :

```bash
pnpm ex 00 -- "Quelle corde choisir pour débuter en salle ?"
```

affiche quelque chose comme :

```
Pour débuter en salle, une corde à simple de 9,5 à 10 mm …

[tokens] entrée=18 sortie=240 coût=0.002436$
```

## Cahier des charges

1. **La question** est formée de tous les arguments de la ligne de commande, joints par des espaces (`Bonjour Claude` → `"Bonjour Claude"`).
2. **Sans question** (aucun argument) : affiche un message d'usage sur la sortie d'erreur et quitte avec un code **différent de 0**, **sans appeler l'API**.
3. **L'appel** utilise le modèle de la constante `MODEL` (fournie : `claude-sonnet-5-5` par défaut, ou celui choisi avec `--modele`), un `max_tokens` raisonnable, et envoie la question comme unique message `user`.
4. **L'affichage** montre **tout** le texte de la réponse (tous les blocs `text`, dans l'ordre) et **rien d'autre** du contenu (pas de blocs `thinking`).
5. **La dernière ligne** a exactement ce format :
   ```
   [tokens] entrée=<input_tokens> sortie=<output_tokens> coût=<coût>$
   ```
   avec le coût en dollars, calculé aux tarifs du modèle utilisé (table `TARIFS` fournie ; Sonnet 5.5 : 2 $ / million de tokens en entrée, 10 $ / million en sortie), au moins 6 décimales.

## Vérifier

```bash
pnpm verify 00          # ou : pnpm verify 00 --py
pnpm verify 00 -v       # pour voir la requête exacte que ton programme envoie
```

Les tests vérifient : la requête envoyée (modèle, message), l'affichage du texte, le filtrage des blocs, le calcul du coût, le cas « sans question ».

Puis fais relire ton code : `pnpm review 00`.

## Indices

- TypeScript : `process.argv.slice(2)` contient les arguments. Python : `sys.argv[1:]`.
- Le texte se trouve dans les blocs où `block.type === "text"`.
- Les tokens sont dans `response.usage.input_tokens` et `response.usage.output_tokens`.
- `toFixed(6)` (TS) ou `f"{cout:.6f}"` (Python) pour formater.

## Pour aller plus loin

- Lance la même question avec `pnpm ex 00 --modele haiku -- "…"` puis `--modele opus` : compare la qualité et le prix des trois modèles.
- Mesure le temps de réponse et affiche-le à côté du coût.
