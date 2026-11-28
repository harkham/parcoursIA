# Exercice 05 — Agent de suivi de commande

## Contexte

Au service client de Cordée, un mail sur trois demande « Où en est ma commande ? ». Pour répondre, un conseiller jongle entre le back-office et le site des transporteurs. L'équipe veut un assistant qui fasse ce travail de recherche **lui-même** : on lui donne la question du client, il consulte la commande, puis le suivi du ou des colis, et rédige la réponse.

Tu disposes d'un extrait de la base : `data/orders.json` (14 commandes) et `data/shipments.json` (11 colis). Toutes les situations du quotidien y sont : colis en route, livré, en retard, bloqué pour adresse incomplète, en point relais, commande expédiée en deux colis, en préparation, en attente de paiement, annulée et remboursée…

## Objectif

Compléter `exercises/05-suivi-commande/ts/main.ts` (ou `py/main.py`) pour que :

```bash
pnpm ex 05 -- "Bonjour, ma tente (commande CMD-1046) devait arriver le 25 novembre, que se passe-t-il ?"
```

affiche quelque chose comme :

```
[outil] get_order {"order_id":"CMD-1046"}
[outil] get_shipment {"tracking_number":"TSF-7704512"}
Bonjour, votre commande CMD-1046 (tente 3 places Refuge et réchaud compact) est bien partie le 20 novembre
avec TransSavoie Fret, mais le colis a été immobilisé sur la plateforme de Chambéry après une panne du convoyeur
de tri. La livraison est reportée au mardi 1er décembre ; le transporteur vous appellera la veille pour fixer
un créneau. Toutes nos excuses pour ce contretemps.
```

Les lignes `[outil]` partent sur la sortie d'erreur (stderr), la réponse sur la sortie standard (stdout).

Le point de départ fournit déjà la lecture des données (`commandes.ts` / `commandes.py`, avec `trouverCommande` / `trouver_commande` et `trouverExpedition` / `trouver_expedition`), le prompt système, l'affichage des appels et le contrôle de la question. À toi d'écrire **les définitions d'outils, leur exécution, la boucle et le renvoi des résultats**.

## Cahier des charges

1. **La question** est formée de tous les arguments de la ligne de commande, joints par des espaces. Sans question : message d'usage sur stderr, code de sortie 1, aucun appel à l'API (déjà fourni).
2. **Chaque appel à l'API** utilise le modèle `MODEL` (`claude-sonnet-5-5` par défaut), un `max_tokens` raisonnable (16 000), le prompt système fourni et **les deux outils**. `tool_choice` est absent ou vaut `{ type: "auto" }`.
3. **Les outils** sont exactement deux :

   | Nom | Argument (requis, chaîne) | Exécution |
   |---|---|---|
   | `get_order` | `order_id` | `trouverCommande` / `trouver_commande` |
   | `get_shipment` | `tracking_number` | `trouverExpedition` / `trouver_expedition` |

   Chacun a une `description` qui dit ce qu'il renvoie et quand l'utiliser, un `input_schema` de type `object` (propriété décrite, listée dans `required`, `additionalProperties: false`) et `strict: true`.
4. **L'exécution d'un outil** produit un bloc `tool_result` avec le `tool_use_id` du bloc `tool_use` correspondant :
   - si l'enregistrement existe : `content` est l'enregistrement **complet**, sérialisé en JSON ;
   - sinon (commande ou colis introuvable, outil inconnu, exception) : `is_error: true` et un message en français qui **cite l'identifiant demandé** et dit à Claude quoi faire. Le programme ne s'arrête pas pour autant.

   Chaque appel d'outil est signalé sur stderr par une ligne contenant le nom de l'outil et son entrée (fonction `afficherAppel` / `afficher_appel` fournie).
5. **Le renvoi** : après une réponse `tool_use`, ajoute **tout** `response.content` comme message `assistant` (blocs `thinking` compris, sans modification), puis **un seul** message `user` contenant **tous** les `tool_result` du tour. L'historique ne se réécrit pas : les messages déjà envoyés restent identiques.
6. **La boucle** continue tant que `stop_reason` vaut `"tool_use"`, avec **au plus 6 appels à l'API** par question (constante `MAX_TOURS`). Si la 6e réponse demande encore des outils : message contenant le mot « plafond » sur stderr, code de sortie **4**, aucun outil exécuté pour ce tour.
7. **La fin** :
   - `stop_reason` `"end_turn"` : affiche sur stdout **tous les blocs `text`** de la réponse finale, et rien d'autre ; code de sortie 0 ;
   - `"max_tokens"` : message sur stderr, code de sortie **2**, aucun outil exécuté (l'entrée d'un `tool_use` coupé est incomplète) ;
   - `"refusal"` : message sur stderr (avec `stop_details.explanation` si présent), code de sortie **3**.
8. **Codes de sortie** :

   | Code | Situation |
   |---|---|
   | 0 | réponse finale affichée |
   | 1 | pas de question, ou erreur de l'API (exception du SDK non rattrapée : le module 01 montre comment l'afficher proprement) |
   | 2 | réponse tronquée (`max_tokens`) |
   | 3 | refus (`refusal`) |
   | 4 | plafond de tours atteint |

### Les données

Une commande (`data/orders.json`) :

| Champ | Contenu |
|---|---|
| `order_id` | `CMD-1038` à `CMD-1051` |
| `status` | `pending_payment`, `preparing`, `shipped`, `partially_shipped`, `delivered`, `cancelled` |
| `items`, `shipping_eur`, `total_eur` | articles (nom, quantité, prix unitaire) et montants en euros |
| `delivery` | mode de livraison et ville |
| `tracking_numbers` | un numéro par colis : vide si rien n'est parti, deux pour une commande en deux colis |
| `note` | explication éventuelle (annulation, remboursement, paiement attendu, réapprovisionnement) |

Une expédition (`data/shipments.json`) :

| Champ | Contenu |
|---|---|
| `tracking_number`, `order_id`, `carrier` | identifiants et transporteur |
| `status` | `in_transit`, `out_for_delivery`, `delivered`, `delayed`, `available_for_pickup`, `exception` |
| `estimated_delivery`, `delivered_at` | dates (ou `null`) |
| `note` | précision du transporteur (retard, adresse incomplète, point relais) |
| `events` | historique horodaté (date, lieu, description) |

## Vérifier

```bash
pnpm verify 05          # ou : pnpm verify 05 --py
pnpm verify 05 -v       # pour voir chaque requête envoyée, tour par tour
```

Les tests vérifient :

- les définitions d'outils (noms, schémas, `required`, `strict`) et l'absence de `tool_choice` forcé ;
- un aller-retour complet : le message assistant renvoyé avec son bloc `thinking`, le `tool_result` relié au bon `tool_use_id` et rempli avec les données ;
- deux `tool_use` dans une même réponse donnent deux `tool_result` dans **un seul** message user ;
- l'enchaînement `get_order` puis `get_shipment` sur trois appels, avec un historique qui s'allonge sans être réécrit ;
- `is_error: true` pour une commande inconnue ;
- l'arrêt au plafond de 6 appels (code 4), le refus (code 3) et la réponse tronquée pendant un appel d'outil (code 2).

Puis essaie-le pour de vrai avec quelques questions (`pnpm ex 05 -- "…"`) : CMD-1047 (deux colis), CMD-1048 (adresse incomplète), CMD-1044 (paiement attendu), et une commande qui n'existe pas. Enfin, fais relire ton code : `pnpm review 05`.

## Indices

- Les blocs `tool_use` d'une réponse : `response.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use")` en TS, `[b for b in response.content if b.type == "tool_use"]` en Python.
- Le message assistant à ajouter est simplement `{ role: "assistant", content: response.content }` : pas de copie, pas de filtre.
- `appel.input` est déjà un objet. En TS, son type est `unknown` : `const { order_id } = appel.input as { order_id: string }`.
- Pour les erreurs, le plus simple : faire lever une exception par l'outil quand l'enregistrement est introuvable, et la rattraper à un seul endroit pour construire le `tool_result` avec `is_error: true`.
- Une structure qui marche : un premier appel, puis `while (response.stop_reason === "tool_use") { … }` avec un compteur de tours, puis le traitement de la fin.
- Python : `json.dumps(enregistrement, ensure_ascii=False)` garde les accents lisibles.

## Pour aller plus loin

- **Ne plus échouer au plafond** : au lieu du code 4, envoie les `tool_result` du dernier tour puis fais un ultime appel avec `tool_choice: { type: "none" }` pour obtenir une réponse avec ce que Claude sait déjà.
- **Coût d'une question** : additionne `usage.input_tokens` et `usage.output_tokens` de chaque tour et affiche le total en dollars (module 00). Compare une question simple et une commande en deux colis.
- **Un troisième outil** : `list_customer_orders(customer)` qui renvoie les numéros de commande d'un client, pour les messages du type « je ne retrouve pas mon numéro ». Pense à la confidentialité : à qui as-tu le droit de renvoyer ces informations ?
- **Parallélisme réel** : simule une latence de 500 ms dans les outils, puis exécute les appels d'un même tour en parallèle (`Promise.all` / `asyncio.gather`) et mesure le gain sur CMD-1047.
