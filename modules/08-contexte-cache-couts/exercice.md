# Exercice 08 — FAQ économique

## Contexte

Au service client de Cordée, les nouveaux conseillers passent leurs premières semaines le nez dans le **manuel interne** : douze chapitres sur les retours, la livraison, les garanties, les équipements de protection individuelle, la fidélité, la location… L'équipe veut un assistant qui réponde à leurs questions à partir de ce manuel, en citant la section concernée.

Le manuel tient sans peine dans le contexte de Claude, inutile de monter un RAG (module 09). Mais il pèse environ 5 000 tokens, et un conseiller pose des dizaines de questions par jour : renvoyer le manuel à plein tarif à chaque question, c'est payer dix fois la même lecture. Ta mission : la même FAQ, en payant le manuel **une fois** grâce au cache de prompt, en **estimant** le coût avant de lancer, et en **prouvant** l'économie avec un rapport chiffré. Puis, pour les lots de questions qui peuvent attendre, la Batch API à moitié prix.

Tu disposes de `data/manuel.md` (le manuel, version 4.2) et de `data/questions.txt` (10 questions réelles de conseillers, une par ligne).

## Objectif

Compléter `exercises/08-faq-economique/ts/main.ts` (ou `py/main.py`) pour que :

```bash
pnpm ex 08
```

affiche quelque chose comme :

```
[estimation] 5400 tokens d'entrée par question, 10 questions : entrée ≈ 0.2160$ sans cache, ≈ 0.0367$ avec cache

## Une cliente veut retourner une corde à simple achetée il y a 20 jours, utilisée une seule fois en salle. Peut-on la reprendre ?
Non : une corde est un EPI, et un EPI utilisé, même une seule fois en salle, est exclu du retour (§ 4.2).
Seul un défaut constaté ouvrirait droit à un retour, selon la procédure du § 5.2.

## Combien coûte la livraison d'un colis de 12 kg en Belgique, et sous quel délai arrive-t-il ?
…

[tokens] entrée=312 écrits_cache=5372 lus_cache=48348 sortie=2140
[coût] réel=0.080578$ sans_cache=0.258928$ économie=68.9%
```

Sur la sortie d'erreur, une ligne par question détaille son `usage` : c'est là que tu vois le cache s'écrire à la première question (`écrits_cache=5372`), puis se lire aux suivantes (`lus_cache=5372`).

Et avec la Batch API :

```bash
pnpm ex 08 -- --batch
```

envoie les dix questions dans un lot, attend qu'il soit traité, puis affiche les réponses et le rapport, coûts divisés par deux.

Le point de départ fournit la lecture des fichiers, les instructions du system, les tarifs et l'affichage. À toi d'écrire **le préfixe mis en cache, le comptage préalable, les appels, le mode `--batch` et le rapport de coût**.

## Cahier des charges

1. **Les données** : `data/manuel.md` (lu en entier) et `data/questions.txt` (une question par ligne non vide, dans l'ordre du fichier). Lecture fournie.
2. **Le system** est une **liste de blocs texte**, construite **une seule fois** :
   - les instructions fournies (`INSTRUCTIONS`), puis le manuel complet, dans un seul bloc ;
   - le bloc du manuel est le **dernier** du system et porte `cache_control: { type: "ephemeral" }` (cache de 5 minutes) ;
   - pas de `cache_control` à la racine de la requête ;
   - le system est **identique octet pour octet** d'une requête à l'autre : ni date, ni identifiant, ni numéro de question, ni question.
3. **Chaque question** donne un appel `client.messages.create` avec le modèle `MODEL` (`claude-sonnet-5-5` par défaut), `max_tokens` à 16 000, ce system, et **un seul message user : la question**, telle quelle. Pas d'historique : les questions sont indépendantes.
4. **Les appels sont séquentiels** : une question part quand la réponse à la précédente est arrivée. Une entrée de cache n'est lisible qu'une fois commencée la réponse qui l'écrit : des appels simultanés paieraient tous l'écriture et n'en liraient aucune.
5. **L'estimation** : avant le premier appel, **un seul** appel à `count_tokens` (`client.messages.countTokens` / `client.messages.count_tokens`), avec le même modèle, le même system et la première question. Affiche sur stdout une ligne qui commence par `[estimation]` et contient le nombre `input_tokens` renvoyé ; la suite de la ligne est libre (le point de départ suggère le coût d'entrée estimé avec et sans cache).
6. **L'affichage** : pour chaque question, dans l'ordre, une ligne `## <question>` puis les blocs `text` de la réponse. Une réponse arrêtée sur `refusal` ou `max_tokens` affiche `(pas de réponse : <stop_reason>)` et la FAQ continue (fonction `afficher` fournie).
7. **Le rapport** : les **deux dernières lignes** de stdout, exactement à ce format :

   ```
   [tokens] entrée=<Σ input_tokens> écrits_cache=<Σ cache_creation_input_tokens> lus_cache=<Σ cache_read_input_tokens> sortie=<Σ output_tokens>
   [coût] réel=<coût réel>$ sans_cache=<coût sans cache>$ économie=<économie>%
   ```

   sommes faites sur **toutes** les réponses, avec les tarifs du modèle utilisé (table fournie ; ci-dessous ceux de Sonnet 5.5, le modèle par défaut) :

   | Compteur de `usage` | Tarif par million de tokens |
   |---|---|
   | `input_tokens` (entrée non mise en cache) | 2 $ |
   | `cache_creation_input_tokens` (écriture dans le cache, 5 minutes) | 2,50 $ (1,25 × l'entrée) |
   | `cache_read_input_tokens` (lecture du cache) | 0,10 $ (0,05 × l'entrée) |
   | `output_tokens` | 10 $ |

   - coût réel = somme de chaque compteur × son tarif ;
   - coût sans cache = (`entrée` + `écrits_cache` + `lus_cache`) × 2 $ + `sortie` × 10 $ (tarifs de Sonnet 5.5) : sans cache, **tous** les tokens d'entrée auraient été facturés plein tarif ;
   - économie = (1 − réel / sans cache) × 100 ;
   - coûts avec 6 décimales, économie avec 1 décimale.
8. **Le mode `--batch`** (argument `--batch`) :
   - même `count_tokens` et même ligne `[estimation]` ;
   - **un lot** (`client.messages.batches.create`) avec une requête par question : un `custom_id` unique (par exemple `q01`, `q02`…) et les **mêmes paramètres** qu'en mode normal ;
   - aucun appel à `POST /v1/messages` ;
   - sonde l'état du lot (`client.messages.batches.retrieve`) toutes les `POLL_INTERVAL_MS` millisecondes (variable d'environnement, 10 000 par défaut, fournie) jusqu'à `processing_status` égal à `"ended"` ;
   - lis les résultats (`client.messages.batches.results`) : ils arrivent **dans n'importe quel ordre**, range-les par `custom_id` et affiche les réponses **dans l'ordre des questions** ; un résultat autre que `succeeded` affiche `(pas de réponse : <type>)` ;
   - le rapport garde le même format, avec les deux coûts multipliés par 0,5 (`REMISE_BATCH`) : la remise de la Batch API s'applique à tous les tokens, cache compris.
9. **Codes de sortie** : 0 si tout s'est déroulé (même avec des réponses refusées) ; 1 en cas d'erreur de l'API ou de fichier manquant.

## Vérifier

```bash
pnpm verify 08          # ou : pnpm verify 08 --py
pnpm verify 08 -v       # pour voir chaque requête : le system doit être le même à chaque appel
```

Les tests vérifient :

- un seul `count_tokens`, avant la première question, avec le même modèle et le même system, et la ligne `[estimation]` ;
- `cache_control` sur le bloc qui contient le manuel, dernier bloc du system, et pas de `cache_control` à la racine ;
- un system identique octet pour octet à chaque appel, chaque question seule dans son message user, aucune dans le system, les réponses dans l'ordre ;
- les calculs exacts du rapport, avec des `usage` simulés : cache écrit au premier appel, lu ensuite ;
- des appels séquentiels (le faux serveur met 250 ms à répondre : la question suivante doit attendre) ;
- le mode `--batch` : un `custom_id` unique par question, des paramètres identiques, le sondage, des résultats rendus dans le désordre mais affichés dans l'ordre, un résultat en échec signalé (et non compté), des coûts à 50 %.

Puis lance-le pour de vrai (`pnpm ex 08`, environ 0,10 $) et regarde les lignes `[Q…]` sur stderr : la deuxième question doit lire le cache. Lance-le une seconde fois dans les 5 minutes : même la première question lit le cache. Enfin : `pnpm review 08`.

## Indices

- Le system en TypeScript : `const SYSTEM: Anthropic.TextBlockParam[] = [{ type: "text", text: INSTRUCTIONS }, { type: "text", text: manuel, cache_control: { type: "ephemeral" } }]`.
- `cache_creation_input_tokens` et `cache_read_input_tokens` peuvent valoir `null` : `?? 0` en TS, `or 0` en Python.
- `input_tokens` ne compte **que** les tokens non mis en cache. La taille réelle du prompt est `input_tokens + cache_creation_input_tokens + cache_read_input_tokens`.
- Une seule fonction `parametres(question)` sert aux deux modes : en Python, `client.messages.create(**parametres(question))` et, dans le lot, `{"custom_id": "q01", "params": parametres(question)}`.
- Les résultats d'un lot : `for await (const ligne of await client.messages.batches.results(id))` en TS, `for ligne in client.messages.batches.results(id)` en Python ; `ligne.custom_id`, puis `ligne.result.type` et `ligne.result.message`.
- Si tu ne vois jamais `cache_read_input_tokens` en vrai : compare deux requêtes avec `pnpm verify 08 -v`, un octet diffère quelque part dans le system.

## Pour aller plus loin

- **Le seuil de rentabilité** : avec un cache de 5 minutes, à partir de combien de questions le cache est-il rentable ? Et avec `ttl: "1h"` (écriture à 2 × l'entrée) ? Vérifie avec ton rapport.
- **Pré-chauffer le cache** : au démarrage, envoie une requête avec `max_tokens: 0` et le même system ; la première vraie question lit alors le cache. Quand est-ce utile, quand est-ce un surcoût ?
- **Choisir le modèle** : relance avec `claude-sonnet-5-5` puis `claude-haiku-5-5` (adapte les tarifs). Les réponses citent-elles toujours la bonne section ? Le module 10 montre comment le mesurer au lieu de le juger à l'œil.
- **L'effort** : compare `output_config: { effort: "low" }` et `"medium"` sur les dix questions : tokens de sortie, coût, qualité des réponses.
- **Un invalidateur volontaire** : ajoute la date du jour au début du system, relance deux fois, et observe `lus_cache` tomber à zéro.
