# Exercice 09 — Assistant RH

## Contexte

Le service RH de Cordée répond chaque semaine aux mêmes questions : le barème kilométrique, le nombre de jours de télétravail, les jours accordés pour un mariage, le prêt d'une tente pour le week-end… Les réponses sont toutes dans les douze documents de l'intranet RH (`data/docs/*.md`), mais personne ne les lit.

L'équipe veut un assistant en ligne de commande : on lui pose une question, il **cherche lui-même** les passages pertinents, les donne à Claude, et affiche la réponse **avec ses sources**, pour que chacun puisse vérifier. S'il ne trouve rien de pertinent, il le dit sans déranger Claude : une réponse inventée sur un remboursement serait pire que pas de réponse.

## Objectif

Compléter `exercises/09-assistant-rh/ts/main.ts` (ou `py/main.py`) pour que :

```bash
pnpm ex 09 -- "Combien est remboursé un trajet en voiture personnelle ?"
```

affiche quelque chose comme :

```
[recherche] 10.89  Notes de frais et frais kilométriques › Frais kilométriques
[recherche] 7.84  Déplacements professionnels › Choisir son moyen de transport
[recherche] 2.93  Notes de frais et frais kilométriques › Délais de remboursement
[recherche] 2.82  Mutuelle et prévoyance › Remboursements et carte de tiers payant
[recherche] 2.78  Notes de frais et frais kilométriques › Repas et hébergement
Avec ta voiture personnelle, tes trajets professionnels sont remboursés 0,42 € par kilomètre, hors trajet entre ton domicile et ton lieu de travail habituel. Les péages et le stationnement s'ajoutent sur justificatif. Garde toutefois la voiture personnelle pour le dernier recours : le train ou un véhicule de service passent avant.

Sources :
- Notes de frais et frais kilométriques › Frais kilométriques : « Les trajets professionnels effectués avec votre véhicule personnel sont remboursés selon le barème interne : 0,42 € par kilomètre pour une voiture, 0,18 € par kilomètre pour un deux-roues motorisé et 0,25 € par kilomètre pour un vélo, électrique ou non. »
- Notes de frais et frais kilométriques › Frais kilométriques : « Le trajet entre le domicile et le lieu de travail habituel n'est jamais remboursé à ce titre. »
- Notes de frais et frais kilométriques › Frais kilométriques : « Les péages et le stationnement sont remboursés en plus, sur justificatif. »
- Déplacements professionnels › Choisir son moyen de transport : « La voiture personnelle n'est utilisée qu'en dernier recours ; ses frais suivent la politique des notes de frais. »
```

Les lignes `[recherche]` partent sur la sortie d'erreur (stderr), la réponse et les sources sur la sortie standard (stdout). Seuls les deux premiers morceaux dépassent le seuil : ce sont les seuls envoyés à Claude.

Le point de départ fournit déjà le chargement et le découpage des documents, la tokenisation, l'affichage de la trace de recherche (`docs.ts` / `docs.py`), le prompt système et le contrôle de la question. À toi d'écrire **l'index BM25, la sélection, la requête avec les blocs document et l'affichage des sources**.

## Cahier des charges

1. **La question** est formée de tous les arguments de la ligne de commande, joints par des espaces. Sans question : message d'usage sur stderr, code de sortie 1, aucun appel à l'API (déjà fourni).
2. **La base documentaire** est chargée par `chargerMorceaux()` / `charger_morceaux()` (fourni, à ne pas modifier) : les fichiers `data/docs/*.md` par ordre alphabétique, découpés en un morceau par section `##`. Chaque morceau a un `titre` de la forme `Document › Section`, un `texte` (la section sans son titre) et des `tokens` (titre du document, titre de section et texte, passés par `tokeniser`).
3. **La recherche** est un BM25 calculé sur **tous** les morceaux, avec `K1 = 1.2` et `B = 0.75` :
   - `N` : nombre de morceaux ; `df(t)` : nombre de morceaux dont les `tokens` contiennent `t` ; `|d|` : nombre de tokens du morceau ; `avgdl` : moyenne des `|d|` ;
   - `idf(t) = ln(1 + (N − df(t) + 0,5) / (df(t) + 0,5))` ;
   - `score(d) = Σ idf(t) × tf × (K1 + 1) / (tf + K1 × (1 − B + B × |d| / avgdl))`, où `tf` est le nombre d'occurrences de `t` dans les tokens de `d`, sur les termes **distincts** de `tokeniser(question)` ;
   - les résultats sont les morceaux de score strictement positif, triés par score décroissant (à score égal, dans l'ordre des morceaux). Ils sont affichés avec `afficherResultats` / `afficher_resultats` (fourni) : les 5 premiers, score à deux décimales, sur stderr.
4. **La sélection** garde les morceaux de score **supérieur ou égal à `SCORE_MIN = 4.0`**, dans l'ordre du classement, **au plus `TOP_K = 3`**. S'il n'en reste qu'un ou deux, on n'en ajoute pas. S'il n'en reste aucun : un message contenant « aucun document » sur stdout, code de sortie 0, **aucun appel à l'API** (déjà fourni, une fois `selectionner` écrit).
5. **La requête** : modèle `MODEL` (`claude-sonnet-5-5` par défaut), `max_tokens` 16 000, le prompt système fourni, et **un seul message `user`** dont le contenu est :
   - un bloc document par morceau sélectionné, dans l'ordre du classement :
     ```json
     { "type": "document",
       "source": { "type": "text", "media_type": "text/plain", "data": "<morceau.texte>" },
       "title": "<morceau.titre>",
       "citations": { "enabled": true } }
     ```
   - puis, en dernier, la question dans un bloc `{ "type": "text", "text": "<question>" }`.

   Pas d'`output_config.format` (incompatible avec les citations), pas d'outils.
6. **La fin** :
   - `stop_reason` `"max_tokens"` : message sur stderr, code de sortie **2** ;
   - `"refusal"` : message sur stderr (avec `stop_details.explanation` si présent), code de sortie **3**, pas de section Sources.
7. **L'affichage** sur stdout :
   - la réponse : le texte de **tous** les blocs `text`, recollés **sans séparateur** (sans espace ni saut de ligne ajouté) ;
   - une ligne vide, la ligne `Sources :`, puis une ligne par citation **distincte** (même `document_index` et même `cited_text` : une seule ligne), dans l'ordre d'apparition :
     ```
     - <document_title> : « <cited_text> »
     ```
     Dans l'extrait, les espaces multiples et sauts de ligne deviennent un espace. Si `document_title` est absent, prends le titre du morceau envoyé à la position `document_index`.
   - si la réponse ne contient aucune citation : la ligne `Sources : aucune citation`.
8. **Codes de sortie** :

   | Code | Situation |
   |---|---|
   | 0 | réponse affichée, ou aucun document pertinent (pas d'appel) |
   | 1 | pas de question, ou erreur de l'API |
   | 2 | réponse tronquée (`max_tokens`) |
   | 3 | refus (`refusal`) |

### Les données

| Fichier | Document |
|---|---|
| `arrivee-depart.md` | premier jour, période d'essai, entretien annuel, démission et préavis, dernier jour |
| `avantages-salaries.md` | remise salariés, titres-restaurant, prime de fin de saison, CSE |
| `conges-absences.md` | acquisition et pose des congés, congé d'été, maladie, événements familiaux |
| `deplacements-professionnels.md` | validation, choix du transport, salons, forfait mobilités durables |
| `formation.md` | plan de formation, demandes, CPF, formations obligatoires et produits |
| `horaires-temps-travail.md` | horaires variables, entrepôt, magasin, heures supplémentaires |
| `materiel-prete.md` | informatique, téléphone, matériel outdoor en test, casse, restitution |
| `mutuelle-prevoyance.md` | mutuelle, ayants droit, dispenses, remboursements, prévoyance |
| `notes-de-frais.md` | principe, frais kilométriques, repas et hôtel, délais, avance |
| `retours-clients.md` | politique de retour des clients (document interne du service client) |
| `securite-magasin-entrepot.md` | EPI, port de charges, chariot, mur d'essai, incendie, accident du travail |
| `teletravail.md` | éligibilité, nombre de jours, lieu et horaires, équipement et indemnité |

Au total : 57 morceaux.

## Vérifier

```bash
pnpm verify 09          # ou : pnpm verify 09 --py
pnpm verify 09 -v       # pour voir la requête exacte : blocs document, titres, question
```

Les tests vérifient :

- la question sur les frais kilométriques envoie exactement 3 morceaux, dont la section « Frais kilométriques » avec son texte, puis la question en dernier ;
- chaque document a une source texte, un titre « Document › Section » et les citations activées, sans `output_config.format` ;
- les scores BM25 de la trace (au centième) et l'ordre des documents envoyés pour une question sur les retours clients ;
- l'affichage de la réponse recollée et de la section Sources construite à partir de citations `char_location` simulées, sans doublon ;
- une question hors sujet dont le meilleur score est sous le seuil ne déclenche aucun appel ;
- un seul morceau au-dessus du seuil donne un seul document envoyé ;
- le refus (code 3).

Puis essaie-le pour de vrai : « Puis-je emprunter une tente pour le week-end ? », « Combien de jours pour un mariage ? », « Quel temps fera-t-il demain à Annecy ? » (un morceau passe le seuil : Claude doit répondre qu'il ne sait pas), « Combien de télétravail ? » (une vraie question, mais sous le seuil : pourquoi ?). Enfin, fais relire ton code : `pnpm review 09`.

## Indices

- Les fréquences d'un morceau : une `Map<string, number>` (TS) ou un `Counter(morceau.tokens)` (Python). Pour `df`, compte chaque terme **une fois par morceau** : parcours les clés de ces compteurs.
- `Math.log` (TS) et `math.log` (Python) sont des logarithmes naturels (ln).
- Termes distincts de la question : `[...new Set(tokeniser(question))]` (TS), `dict.fromkeys(tokeniser(question))` (Python, garde l'ordre).
- Les tris de TS (`sort`) et de Python (`sorted(..., reverse=True)`) sont stables : à score égal, l'ordre d'origine est conservé.
- Pour vérifier ton BM25 avant d'appeler l'API : « Le client peut-il retourner une corde coupée ? » doit afficher 11.67, 5.60, 5.52, 4.85 et 4.75.
- TS : `block.citations` est une union de types ; après `if (c.type === "char_location")`, `c.document_title` et `c.document_index` sont accessibles. Le module 09 envoie du texte brut, donc des citations `char_location`.
- Python : `block.citations` vaut `None` quand le bloc n'est pas cité : `for c in block.citations or []`.
- Pour dédoublonner en gardant l'ordre : une `Map` / un `dict` dont la clé est `document_index` + extrait.

## Pour aller plus loin

- **Renvois dans le texte** : ajoute `[1]`, `[2]`… après chaque bloc cité et numérote les sources en conséquence (voir l'exemple `document-cite`).
- **Seuil relatif** : « Combien de télétravail ? » échoue parce qu'un seul terme ne peut pas dépasser 4. Essaie un seuil qui dépend de la question (par exemple une fraction du score maximal atteignable par ses termes) et compare sur une dizaine de questions.
- **Contextual retrieval** : génère une phrase de contexte par morceau (exemple `contexte-morceaux`), stocke-la dans un fichier, ajoute ses tokens à l'index et regarde si les classements s'améliorent.
- **Droits d'accès** : ajoute une ligne `Visibilité : managers` à un document, une option `--profil salarie|manager`, et filtre les morceaux **avant** la recherche.
- **RAG agentique** : transforme la recherche en outil `rechercher_docs` (module 05) qui renvoie des blocs `search_result`, et laisse Claude chercher plusieurs fois.
