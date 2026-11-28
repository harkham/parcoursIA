# Exercice 01 — Résumeur de tickets SAV

## Contexte

Le service client de Cordée reçoit chaque jour près de 200 tickets : formulaires du site, mails, conversations du chat. Certains font trois lignes, d'autres trois écrans. Avant de répondre, un conseiller doit tout lire pour comprendre le problème, l'humeur du client et ce qu'il faut faire. L'équipe veut un **résumé en trois lignes** affiché à l'ouverture de chaque ticket.

Le résumé lui-même, Claude le fait très bien. Le vrai travail est ailleurs : un outil branché sur le flux du SAV doit **se comporter correctement quand ça se passe mal**. Une réponse coupée ne doit pas passer pour un résumé complet, un refus doit être signalé, une API surchargée ne doit pas faire planter l'outil, et une vraie erreur doit laisser un message exploitable plutôt qu'une trace de pile.

Tu disposes de 11 tickets réels (anonymisés) dans `data/tickets/` : colis abîmé, pointure trop petite, client furieux à sa troisième relance, ticket en anglais, très long récit de randonnée avec un arceau cassé, remboursement en attente, corde défectueuse, question avant achat, facture pour un club, code promo refusé, message incompréhensible…

## Objectif

Compléter `exercises/01-resumeur-tickets/ts/main.ts` (ou `py/main.py`) pour que :

```bash
pnpm ex 01 -- data/tickets/colis-abime.txt
```

affiche quelque chose comme :

```
Problème : réchaud à gaz compact (CMD-1187) livré cabossé dans un carton éventré par le transporteur, brûleur de travers, inutilisable.
Client : Julien Morel, calme et précis, a pris des photos ; souhaite un échange avant son bivouac du 5 décembre.
Action suggérée : demander les photos, ouvrir un litige auprès de Colis Alpins et expédier un réchaud de remplacement en envoi rapide.
```

Le point de départ fournit la lecture du fichier et le contrôle de l'argument. À toi d'écrire **le prompt système, l'appel, le traitement de `stop_reason` et celui des erreurs**.

## Cahier des charges

1. **L'argument** est le chemin d'un fichier ticket, relatif au dossier de l'exercice (`data/tickets/colis-abime.txt`). Sans argument, ou si le fichier n'existe pas : message d'usage sur stderr, code de sortie 1, aucun appel à l'API (déjà fourni).
2. **Un seul appel** à `client.messages.create`, avec :
   - `model` : la constante `MODEL` (`claude-sonnet-5-5` par défaut) ;
   - `max_tokens` : **au moins 1 024** (16 000 conseillé), car la réflexion du modèle compte dans cette limite ;
   - `system` : ton prompt système, qui donne le rôle et le format du résumé. Il est le même pour tous les tickets et **ne contient pas** le ticket ;
   - `messages` : **un seul** message `user`, qui contient le texte **complet** du ticket ;
   - `output_config: { effort: "low" }` (le cours explique pourquoi `low` suffit ici) ;
   - **aucun paramètre retiré** : ni `temperature`, ni `top_p`, ni `top_k`, ni `thinking` avec `budget_tokens` ou `disabled`, ni message `assistant` en dernière position (prefill).
3. **Le résumé** tient sur trois lignes, en français quelle que soit la langue du ticket :
   ```
   Problème : <ce qui ne va pas, en une phrase factuelle>
   Client : <qui écrit, son état d'esprit, ce qu'il demande>
   Action suggérée : <la prochaine action concrète pour le conseiller>
   ```
   C'est ton prompt système qui obtient ce format. Les tests ne vérifient pas sa formulation, le correcteur IA (`pnpm review 01`) si.
4. **La fin dépend de `stop_reason`** :
   - `"end_turn"` : affiche sur stdout **tous les blocs `text`** de la réponse, et rien d'autre (pas de bloc `thinking`) ; code 0 ;
   - `"max_tokens"` : affiche sur stdout le texte partiel (s'il y en a), **puis une ligne `[tronqué]`** ; un message d'explication sur stderr ; code **2** ;
   - `"refusal"` : **rien sur stdout** ; sur stderr, un message qui contient la catégorie du refus (`stop_details.category`, ou « non précisée » si elle vaut `null`) ; code **3** ;
   - toute autre valeur : message sur stderr, code 1.
5. **Les erreurs de l'API** :
   - les erreurs passagères (429, 5xx dont 529 `overloaded_error`, coupure réseau) sont **rejouées par le SDK** : garde son réglage par défaut (2 rejeux) et n'écris pas ta propre boucle de rejeu ;
   - si l'appel échoue malgré tout (400, 401, 404, ou 529 après les rejeux) : affiche sur stderr un message lisible qui contient **le statut HTTP, le message de l'API et l'identifiant de requête** (`request-id`), **sans trace de pile** ; code 1 ;
   - si l'API est injoignable (erreur de connexion ou délai dépassé) : message lisible sur stderr, code 1.
6. **Codes de sortie** :

   | Code | Situation |
   |---|---|
   | 0 | résumé affiché |
   | 1 | argument manquant ou fichier introuvable, erreur de l'API, `stop_reason` inattendu |
   | 2 | résumé tronqué (`max_tokens`) |
   | 3 | refus (`refusal`) |

## Vérifier

```bash
pnpm verify 01          # ou : pnpm verify 01 --py
pnpm verify 01 -v       # pour voir la requête exacte que ton programme envoie
```

Les tests vérifient :

- la requête : le ticket complet dans un unique message `user`, un prompt système séparé qui ne le contient pas ;
- les réglages : `effort` à `low`, un `max_tokens` d'au moins 1 024, aucun paramètre retiré ;
- l'affichage du résumé, sans les blocs `thinking` ;
- la troncature (code 2), y compris quand la réflexion a consommé toute la limite sans produire de texte ;
- le refus avec sa catégorie (code 3) ;
- une erreur 400 : un seul essai, un message propre avec le statut, le message de l'API et le `request-id`, sans trace de pile (code 1) ;
- une surcharge passagère (deux 529 puis un succès) : le programme réussit grâce aux rejeux du SDK, en 3 requêtes ;
- une surcharge persistante : abandon propre après les 3 essais du SDK (code 1).

Puis essaie-le pour de vrai sur plusieurs tickets (`pnpm ex 01 -- data/tickets/ticket-long.txt`, `ticket-anglais.txt`, `message-confus.txt`, `defaut-corde.txt`…) et juge les résumés : sont-ils utiles à un conseiller pressé ? Enfin, fais relire ton code : `pnpm review 01`.

## Indices

- L'effort : `output_config: { effort: "low" }` en TS, `output_config={"effort": "low"}` en Python.
- Le texte de la réponse : filtre les blocs par `type === "text"` (module 00). Une réponse coupée pendant la réflexion peut ne contenir **aucun** bloc `text` : ton code ne doit pas supposer qu'il y en a un.
- La catégorie d'un refus : `response.stop_details?.category` en TS, `response.stop_details.category` en Python (vérifie d'abord que `stop_details` n'est pas `None`).
- Les erreurs, en TS : entoure l'appel d'un `try/catch`, puis `err instanceof Anthropic.APIConnectionError` **avant** `err instanceof Anthropic.APIError` (la première hérite de la seconde). Champs utiles : `err.status`, `err.type`, `err.apiMessage`, `err.requestID`.
- Les erreurs, en Python : `except anthropic.APIStatusError as err` (champs `err.status_code`, `err.type`, `err.api_message`, `err.request_id`), puis `except anthropic.APIConnectionError`.
- `err.message` contient tout le corps JSON de l'erreur : lisible pour un développeur, pas pour un conseiller. Préfère les champs dédiés.

## Pour aller plus loin

- **Mesurer l'effort** : résume les 11 tickets avec `effort: "low"`, puis `"medium"`. Note pour chacun la durée, `usage.output_tokens` et ton avis sur le résumé. La différence de qualité justifie-t-elle la différence de coût ? (Le module 10 automatise ce genre de comparaison.)
- **Comparer les modèles** : même exercice avec `claude-haiku-5-5`. Sur quels tickets la qualité baisse-t-elle ?
- **Joindre une photo** : ajoute une option `--photo chemin.jpg` qui envoie l'image dans un bloc `image`, avant le texte du ticket, dans le même message `user`.
- **Traçabilité** : affiche sur stderr, pour chaque résumé réussi, `response._request_id` et la consommation de tokens. C'est ce que tu chercheras le jour où un résumé paraîtra bizarre.
- **Tout le dossier** : un mode `--tous` qui résume tous les tickets de `data/tickets/` (ordre alphabétique) et continue après un refus ou une troncature, avec un bilan à la fin.
