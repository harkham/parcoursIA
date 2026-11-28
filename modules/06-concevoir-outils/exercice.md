# Exercice 06 — Boîte à outils CRM

## Contexte

Le service client de Cordée veut que Claude travaille **dans le CRM** à côté des conseillers. Le conseiller écrit une demande (« Nicolas Perrin attend sa tente depuis une semaine, fais-lui un geste »). Claude retrouve le client, consulte son historique et, si c'est justifié, accorde un **bon d'achat**. Ces bons coûtent de l'argent : la direction impose des règles strictes, que le **code** doit faire respecter, quoi que dise le prompt.

Tu disposes d'un extrait du CRM dans `data/` : 36 clients (dont des homonymes), 61 commandes, 24 échanges avec le service client et 6 gestes déjà accordés.

## Objectif

Compléter `exercises/06-outils-crm/ts/main.ts` (ou `py/main.py`) : **les trois définitions d'outils** et **les trois fonctions d'outil**. L'accès aux données (`crm.ts` / `crm.py`), le prompt système, l'exécution des outils et la boucle (vue au module 05) sont fournis.

```bash
pnpm ex 06 -- "Bastien Roche, de Lyon, a reçu une corde à la gaine abîmée : propose-lui un geste de 30 €."
```

```
[outil] search_customers {"query":"Bastien Roche"}
[outil] get_purchase_history {"customer_id":"CLI-0016","format":"detailed"}
[outil] create_voucher {"customer_id":"CLI-0016","order_id":"CMD-1037","amount_eur":30,"reason":"produit_defectueux","comment":"Corde reçue avec la gaine abîmée."}
Confirmer le bon de 30 € pour Bastien Roche (CMD-1037, produit_defectueux) ? [o/N] o
J'ai retrouvé Bastien Roche (CLI-0016, Lyon). Sa commande CMD-1037 du 3 novembre (corde dynamique 9,8 mm)
fait déjà l'objet d'un échange ouvert le 12 novembre, sans geste accordé. J'ai créé le bon BON-1037-DEF
de 30 € après ta confirmation. Il reste à relancer le client pour la photo de la gaine.
```

Les lignes `[outil]` et la question de confirmation s'affichent sur la sortie d'erreur ; la réponse s'affiche sur la sortie standard. Le conseiller répond `o` (ou `oui`) au clavier ; toute autre réponse, ou aucune, est un refus.

## Cahier des charges

1. **La demande** est formée de tous les arguments de la ligne de commande. Sans demande : message d'usage, code de sortie 1 (fourni).
2. **La boucle** (fournie) appelle `MODEL` (`claude-sonnet-5-5` par défaut) avec le prompt système et les trois outils à chaque appel, sans `tool_choice`, et s'arrête au plus tard au 10e appel. Codes de sortie : 0 succès, 1 usage ou erreur API, 2 réponse tronquée, 3 refus, 4 plafond de tours.
3. **Les définitions** (TODO 1) : exactement trois outils, tous avec `strict: true` et `additionalProperties: false`.
   - Chaque `description` fait **au moins 150 caractères** et dit ce que l'outil renvoie, quand l'utiliser, quand ne pas l'utiliser et ses limites.
   - Chaque propriété a une `description` d'**au moins 20 caractères** (format, exemple, valeur par défaut).
   - Aucun mot-clé refusé par le mode strict : `minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum`, `multipleOf`, `minLength`, `maxLength`. Les bornes s'écrivent dans la description et se vérifient dans le code.

   | Outil | Propriétés | Requises |
   |---|---|---|
   | `search_customers` | `query` (string), `cursor` (string), `limit` (integer) | `query` seulement |
   | `get_purchase_history` | `customer_id` (string), `format` (string, enum `concise` / `detailed`) | `customer_id` seulement |
   | `create_voucher` | `customer_id` (string), `order_id` (string), `amount_eur` (integer), `reason` (string, enum `retard_livraison` / `produit_defectueux` / `erreur_preparation` / `geste_fidelite`), `comment` (string) | les cinq |

4. **`search_customers`** (TODO 2) :
   - cherche `query`, normalisée avec `normaliser` (sans majuscules ni accents), comme sous-chaîne du nom, de l'e-mail ou de la ville normalisés ; moins de 2 caractères après normalisation : erreur prévue ;
   - trie les clients trouvés par `customer_id` croissant ; `limit` vaut 5 par défaut et est ramené entre 1 et 10 ;
   - renvoie `{ "total_matches", "customers", "next_cursor" }`, où chaque client a **exactement** `customer_id`, `name`, `email`, `city` et `orders_count` (son nombre de commandes) ;
   - s'il reste des clients après la page : `next_cursor` = `encoderCurseur(query, position de la page suivante)`, plus `remaining` (nombre de clients restants) et `note` (une phrase qui dit comment obtenir la suite) ; sinon `next_cursor` vaut `null` ;
   - aucun client trouvé n'est **pas** une erreur : `total_matches` 0, `customers` vide, `next_cursor` `null` et une `note` qui suggère une autre recherche ;
   - un `cursor` illisible (`decoderCurseur` renvoie `null`) ou produit pour une autre recherche : erreur prévue dont le message contient le mot `cursor` (relancer sans cursor).
5. **`get_purchase_history`** (TODO 3) :
   - client inconnu : erreur prévue dont le message cite l'identifiant demandé et le nom d'outil `search_customers` ;
   - renvoie `customer_id`, `name`, `orders_count` (toutes ses commandes), `total_spent_eur` (somme des `total_eur` des commandes ni `cancelled` ni `returned`, arrondie au centime), `orders` et `vouchers` ;
   - `orders` : les **10** commandes les plus récentes au plus, de la plus récente à la plus ancienne, chacune avec `order_id`, `date`, `status`, `total_eur` ; s'il y en a davantage : `omitted_orders` (nombre de commandes non listées) et une `note` ;
   - `vouchers` : les gestes du client parmi `gestesExistants()`, chacun avec `code`, `order_id`, `amount_eur`, `reason` ;
   - `format` vaut `concise` par défaut. En `detailed`, chaque commande a en plus `items` (`name`, `quantity`, `unit_price_eur`), et le résultat a en plus `interactions` : tous les échanges du client, du plus récent au plus ancien (`date`, `channel`, `order_id`, `summary`). En `concise`, ni `items` ni `interactions`.
6. **`create_voucher`** (TODO 4), contrôles **dans cet ordre** :
   1. client inconnu, ou commande inexistante ou appartenant à un autre client : erreur prévue ; pour la commande, le message cite le numéro demandé et le nom d'outil `get_purchase_history` ;
   2. **idempotence** : la clé est `"<order_id>:<reason>"` (ex. `CMD-1046:retard_livraison`). Si un geste de `gestesExistants()` a déjà cette `idempotency_key`, renvoie-le sans rien écrire ni demander : `{ "status": "already_exists", "code", "customer_id", "order_id", "amount_eur", "reason" }` avec les valeurs du geste existant ;
   3. montant : entier de 5 à 50 € ; au-delà de 50 €, erreur prévue dont le message cite le plafond (`50`) ; en dessous de 5 €, erreur prévue ;
   4. au-delà de **20 €**, `demanderConfirmation(...)` ; si le conseiller refuse, erreur prévue (rien n'est écrit) ;
   5. création : ajoute au journal, avec `journaliserGeste`, `{ code, customer_id, order_id, amount_eur, reason, comment, idempotency_key, confirmed_by_human, created_at }` : `confirmed_by_human` vaut `true` si le conseiller a confirmé, `created_at` est la date ISO 8601. Le code du bon est `BON-<numéro de commande>-<RET|DEF|PRE|FID>` selon le motif (ex. `BON-1046-RET`) : voir `CODES_MOTIF`. Renvoie `{ "status": "created", "code", "customer_id", "order_id", "amount_eur", "reason" }`.
7. **Les erreurs** : une erreur prévue se signale en levant `ErreurOutil` avec un message **écrit pour Claude**, qui dit quoi faire ensuite ; l'exécution fournie le renvoie en `is_error: true`. Toute autre exception est traitée comme un bug : sa trace s'affiche sur la sortie d'erreur et Claude reçoit un message générique.

### Les données

| Fichier | Contenu |
|---|---|
| `data/customers.json` | `customer_id` (CLI-0001 à CLI-0036), `name`, `email`, `phone`, `address`, `city`, `postal_code`, `segment`, `customer_since`, `newsletter` |
| `data/orders.json` | `order_id`, `customer_id`, `date`, `status` (`pending_payment`, `preparing`, `shipped`, `partially_shipped`, `delivered`, `cancelled`, `returned`), `items`, `shipping_eur`, `total_eur` |
| `data/interactions.json` | `customer_id`, `date`, `channel` (`mail`, `téléphone`, `chat`), `order_id` (ou `null`), `summary` |
| `data/vouchers.json` | gestes déjà accordés, au même format que le journal |
| `out/vouchers.jsonl` | journal des gestes créés par ton programme (une ligne JSON par geste, en ajout) |

`crm.ts` / `crm.py` exposent `clients`, `commandes`, `interactions`, `normaliser`, `encoderCurseur` / `decoderCurseur`, `gestesExistants`, `journaliserGeste`, `demanderConfirmation` et `ErreurOutil` (en Python : `encoder_curseur`, `gestes_existants`…).

## Vérifier

```bash
pnpm verify 06          # ou : pnpm verify 06 --py
pnpm verify 06 -v       # pour voir les requêtes et les résultats d'outils envoyés à Claude
```

Les tests jouent le rôle de Claude : ils appellent tes outils et vérifient ce que tu renvoies.

- la qualité des définitions (descriptions, propriétés, enums, `required`, `strict`, aucun mot-clé refusé) ;
- la pagination de « LYON » (8 clients) : page 1, curseur, page 2, sans doublon ; `limit` (3, et 25 ramené à 10) ; une recherche sans accent (« chambery ») ;
- l'historique d'un client à 15 commandes : troncature annoncée, formats concise et detailed ;
- les erreurs actionnables (client inconnu, curseur inventé ou d'une autre recherche, commande d'un autre client, requête trop courte, montant sous 5 €) et la recherche sans résultat ;
- le plafond de 50 € (sans confirmation demandée ni écriture) ;
- la confirmation au-delà de 20 € : un refus puis un accord, et la ligne de journal complète ;
- l'idempotence dans une exécution, avec un geste du CRM, sans redemander de confirmation ;
- le journal complété (jamais écrasé) d'une exécution à l'autre.

Essaie-le ensuite pour de vrai, avec des homonymes (« Léa Moreau »), une demande de 80 €, une recherche très large (« an »). Enfin, fais relire ton code : `pnpm review 06`.

## Indices

- Pour la recherche, normalise une fois la requête, puis compare-la aux trois champs normalisés de chaque client. Pour le tri, compare les chaînes caractère par caractère (`a < b`), pas avec les règles d'une langue.
- La position de la page suivante vaut `position de cette page + nombre de clients renvoyés`. Le curseur encode la requête **normalisée** : compare-la à celle de l'appel en cours.
- Les dates sont au format `AAAA-MM-JJ` : les trier comme des chaînes donne l'ordre chronologique.
- Pour l'idempotence, `gestesExistants()` relit le journal à chaque appel : un geste créé plus tôt dans la même exécution est donc retrouvé.
- TS : `createVoucher` est `async` à cause de `await demanderConfirmation(...)`.
- Python : `entree.get("cursor")` vaut `None` quand Claude omet la propriété.
- `pnpm verify 06 -v` montre exactement ce que chaque outil renvoie : relis-le comme si tu étais Claude.

## Pour aller plus loin

- **Plafond annuel par client** : refuse un geste si le cumul de l'année civile dépasse 80 €, avec un message qui donne le montant encore disponible.
- **Mesure** : ajoute un compteur d'appels et d'erreurs par outil (voir le cours) et teste une dizaine de demandes réelles. Quel outil est appelé pour rien ? Quelle erreur revient ?
- **Format** : mesure avec `client.messages.countTokens` (module 08) la taille d'un historique concise et detailed pour CLI-0004.
- **Tool search** : ajoute une vingtaine d'outils fictifs différés (`defer_loading: true`) et l'outil `tool_search_tool_bm25_20251119` ; vérifie que Claude trouve toujours le bon outil.
