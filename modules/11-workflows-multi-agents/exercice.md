# Exercice 11 — Pipeline de réponse aux mails

## Contexte

Le lundi matin, la boîte du service client de Cordée déborde : retards de colis, échanges de taille, demandes de conseil, factures… Au module 02, tu as écrit un rédacteur qui prépare la réponse à **un** mail. L'équipe veut maintenant passer toute la boîte au crible, avec trois garanties :

- chaque mail est confié à un rédacteur **spécialisé** (un conseiller technique ne répond pas comme le SAV) ;
- aucun brouillon n'arrive chez un conseiller sans avoir été **relu** selon la charte (`data/charte.md`) ;
- la facture reste **sous contrôle** : le tri se fait sur le petit modèle, et chaque passage produit un rapport de coût.

Tu disposes de 9 mails réels du lundi 23 novembre (`data/inbox/*.txt`) et de la charte des réponses.

## Objectif

Compléter `exercises/11-pipeline-mails/ts/main.ts` (ou `py/main.py`) pour que :

```bash
pnpm ex 11
```

traite toute la boîte, trois mails à la fois, et affiche quelque chose comme :

```
9 mail(s) à traiter, 3 à la fois au plus.

✔ 03-chaussons-premiere-salle.txt : conseil, 1 relecture, validé
✔ 01-colis-tente-en-retard.txt : livraison, 1 relecture, validé
✔ 02-baudrier-trop-petit.txt : retour, 2 relectures, validé
✔ 05-changement-adresse-livraison.txt : livraison, 1 relecture, validé
✔ 04-doudoune-couture-craquee.txt : retour, 2 relectures, à revoir par un conseiller
…

Coût total : 0.4961 $ — rapport dans out/rapport.json, brouillons dans out/brouillons/
```

Les lignes arrivent dans le désordre : c'est le signe que les mails sont traités en parallèle.

Le pipeline d'un mail :

```mermaid
flowchart LR
    M["Mail"] --> R["Routeur<br/>Haiku 5.5<br/>{ categorie }"]
    R --> W["Rédacteur<br/>Opus 5.5<br/>system de la catégorie"]
    W --> V["Relecteur<br/>Opus 5.5<br/>{ ok, problemes }"]
    V -- "ok" --> B["out/brouillons/nom.md"]
    V -- "refusé, 1re relecture" --> W2["Réécriture<br/>avec les problemes"]
    W2 --> V2["2e relecture"]
    V2 --> B
```

Le point de départ fournit `courrier.ts` / `courrier.py` : la lecture des mails (`listerMails` / `lister_mails`), les prompts système (`SYSTEM_ROUTEUR`, `SYSTEMS_REDACTEUR`, `SYSTEM_RELECTEUR`, qui contiennent déjà la charte), les tarifs (`TARIFS`), l'écriture des sorties et l'affichage d'une ligne par mail. À toi d'écrire **les trois étapes, la boucle de relecture, le traitement parallèle borné et le rapport**.

## Cahier des charges

1. **Arguments** : sans argument, tous les mails de `data/inbox`, triés par nom de fichier ; sinon, seulement les fichiers cités (`pnpm ex 11 -- 03-chaussons-premiere-salle.txt`). Un fichier inconnu : message d'usage sur stderr, code 1, aucun appel à l'API (déjà fourni).
2. **Le routeur** : un appel par mail, modèle `claude-haiku-5-5`, `max_tokens` modeste, system `SYSTEM_ROUTEUR`, **sortie structurée** (`output_config.format`) d'un objet `{ categorie }` où `categorie` est une énumération des 4 valeurs `livraison`, `retour`, `conseil`, `autre`. Ce ne sont pas les catégories de tri du module 03 : une route par rédacteur spécialisé, car router, c'est choisir **qui traite**, pas classer la boîte. Le mail complet (en-têtes compris) est dans le message user, entre balises `<mail>`.
3. **Le rédacteur** : modèle `MODELE_REDACTEUR` (fourni : `claude-sonnet-5-5` par défaut, `--modele` pour changer), `max_tokens` 16 000, system `SYSTEMS_REDACTEUR[categorie]` : il dépend de la catégorie, pas du mail. Le mail est dans le message user, jamais dans le system. Réponse en texte libre (pas de sortie structurée) : le brouillon est le texte de tous les blocs `text`.
4. **Le relecteur** : modèle `MODELE_RELECTEUR` (le même que le rédacteur), system `SYSTEM_RELECTEUR`, sortie structurée `{ ok, problemes }` (`ok` booléen, `problemes` liste de chaînes). Le message user contient le mail **et** le brouillon à relire.
5. **La boucle de relecture** : si le verdict refuse le brouillon, réécriture par le même rédacteur (même system), avec dans le message user le brouillon refusé **et** la liste `problemes`, puis nouvelle relecture. **2 relectures au maximum** par mail, donc au plus 5 appels : routeur, rédaction, relecture, réécriture, relecture. Refusé à la 2e relecture : le brouillon est gardé, marqué non validé.
6. **Les sorties d'un mail** : le **dernier** brouillon dans `out/brouillons/<nom du fichier sans .txt>.md`.
7. **Le parallélisme** : les mails sont traités en parallèle, **3 à la fois au maximum** (les étapes d'un même mail restent séquentielles).
8. **Les échecs** : refus (`stop_reason: "refusal"`), réponse tronquée (`max_tokens`), sortie structurée absente ou erreur de l'API arrêtent **le mail concerné** (aucun appel de plus pour lui, aucun brouillon), jamais les autres.
9. **Le rapport** `out/rapport.json` :

   ```json
   {
     "mails": [
       { "fichier": "01-colis-tente-en-retard.txt", "statut": "ok", "categorie": "livraison", "relectures": 1, "valide": true },
       { "fichier": "02-baudrier-trop-petit.txt", "statut": "ok", "categorie": "retour", "relectures": 2, "valide": true },
       …
     ],
     "modeles": {
       "claude-haiku-5-5": { "appels": 9, "input_tokens": 5312, "output_tokens": 288, "cout_usd": 0.0006752 },
       "claude-opus-5-5": { "appels": 22, "input_tokens": 61804, "output_tokens": 12410, "cout_usd": 0.495416 }
     },
     "cout_total_usd": 0.4960912
   }
   ```

   - `mails` : une ligne par mail, **dans l'ordre des noms de fichier** ; `relectures` vaut 1 ou 2, `valide` est le dernier verdict ; un mail en échec donne `{ "fichier": "…", "statut": "echec", "erreur": "message" }` ;
   - `modeles` : une entrée par modèle utilisé, qui cumule **toutes** les réponses reçues (`usage.input_tokens`, `usage.output_tokens`) ; `cout_usd` aux tarifs de `TARIFS` (dollars par million de tokens), sans arrondi ;
   - `cout_total_usd` : la somme des `cout_usd`.
10. **Codes de sortie** : 0 si tous les mails sont traités (même si un brouillon reste non validé) ; 1 si au moins un mail est en échec, ou en cas d'usage incorrect.

## Vérifier

```bash
pnpm verify 11          # ou : pnpm verify 11 --py
pnpm verify 11 -v       # pour voir chaque requête, étape par étape
```

Les tests vérifient :

- le routeur : Haiku, sortie structurée avec l'énumération des 4 catégories, et la catégorie reprise dans le rapport ;
- le rédacteur : Opus, un system identique pour deux mails de même catégorie et différent d'une catégorie à l'autre, le mail hors du system ;
- la boucle : réécriture avec les remarques du relecteur, arrêt après 2 relectures, dernier brouillon écrit, `valide: false` ;
- la concurrence : avec des réponses retardées, entre 2 et 3 requêtes simultanées au plus ;
- le rapport : catégories, relectures, appels, tokens et coûts par modèle ;
- l'isolation des échecs : un refus du rédacteur n'empêche pas les autres mails d'aboutir, code 1.

Le faux serveur reconnaît chaque requête à sa sortie structurée et à l'adresse de l'expéditeur du mail : les noms des champs (`categorie`, `ok`, `problemes`) font donc partie du contrat.

Puis essaie-le pour de vrai, d'abord sur un mail (`pnpm ex 11 -- 04-doudoune-couture-craquee.txt`, quelques centimes), puis sur toute la boîte. Lis les brouillons et le rapport : le relecteur a-t-il raison ? Enfin, fais relire ton code : `pnpm review 11`.

## Indices

- Sorties structurées (module 03) : `client.messages.create` avec `output_config: { format: zodOutputFormat(Schema) }` en TS, `output_config={"format": {"type": "json_schema", "schema": anthropic.transform_schema(Modele)}}` en Python. Pas `messages.parse` ici : il lève une exception sur un JSON tronqué, avant que tu aies pu lire `stop_reason`.
- Après **chaque** appel, dans cet ordre : `compter`, puis `verifierFin` / `verifier_fin` (refus, troncature), puis `lireJson` / `lire_json` (validation par le schéma). Les deux fonctions sont fournies : un refus n'a ni catégorie, ni brouillon, ni verdict.
- Concurrence en TS : lance 3 « ouvriers » qui se partagent la liste des mails (`Promise.all` sur les ouvriers, pas sur les mails). En Python : `asyncio.Semaphore(3)` et `async with` autour du traitement d'un mail, puis `asyncio.gather`.
- Isolation : un `try / catch` (ou `try / except`) autour du traitement **d'un** mail, qui transforme l'exception en ligne `"echec"`.
- L'ordre du rapport : en TS, range chaque résultat à l'indice de son mail ; en Python, `asyncio.gather` renvoie déjà les résultats dans l'ordre des tâches.
- Compte l'usage juste après chaque appel, avant de vérifier `stop_reason` : une réponse refusée a aussi consommé des tokens.

## Pour aller plus loin

- **Mesurer le routeur** : écris à la main la catégorie attendue des 9 mails, fais tourner le routeur seul sur Haiku puis sur Opus, et compare précision et coût (module 10). Le petit modèle se trompe-t-il ? Sur quels mails ?
- **Coût par étape** : en plus du coût par modèle, ventile le rapport par étape (routeur, rédaction, relecture). Quelle part de la facture part dans la relecture ?
- **Effort** : passe le relecteur à `output_config.effort: "low"` et compare les verdicts sur toute la boîte. Les problèmes relevés changent-ils ?
- **Vote** : fais relire chaque brouillon par trois relecteurs en parallèle et ne le valide qu'à la majorité. Combien de brouillons changent de statut, pour quel surcoût ?
- **Limite de débit** : passe `CONCURRENCE` à 9 sur une boîte de 50 mails générés et observe les 429 (le SDK les rejoue), puis ajoute un plafond de requêtes par minute.
