# Exercice 10 — Banc d'essai du trieur

## Contexte

Le trieur de mails de Cordée (module 03) tourne en production. L'équipe veut pouvoir retoucher son prompt, ou essayer un modèle moins cher, **sans croiser les doigts** : chaque changement doit être mesuré sur un jeu de mails étiquetés par le service client, et une baisse de qualité doit bloquer la mise en production.

Tu disposes de `data/dataset.jsonl` : 28 mails réels anonymisés, 4 par catégorie, avec la catégorie attendue et une indication de difficulté. Les cas difficiles sont là exprès : une facture demandée par un club (commande ou partenariat ?), un échange de pointure (retour ou commande ?), un hameçonnage déguisé en mail de transporteur (spam ou commande ?).

## Objectif

Compléter `exercises/10-banc-d-essai/ts/main.ts` (ou `py/main.py`) pour que :

```bash
pnpm ex 10 -- --seuil 0.8
```

évalue le trieur sur tout le jeu de données, affiche :

```
Exactitude : 85.7 % (24/28), erreurs d'exécution : 0
Résumés : 4.39 / 5 en moyenne (juge : claude-opus-5-5)
Coût : 0.2310 $ — rapport : out/eval.md
```

(avec une ligne de progression par mail sur stderr), écrive `out/eval.json` et `out/eval.md`, et quitte avec le code **5** si l'exactitude est sous le seuil.

Le point de départ fournit le trieur à évaluer (`trieur.ts` / `trieur.py`, la version du module 03 réduite à la catégorie et au résumé), la lecture du jeu de données, les tarifs, la lecture des arguments et le rendu Markdown du rapport (`banc.ts` / `banc.py`). À toi d'écrire **le LLM-juge, la boucle d'évaluation, les métriques et le verdict**.

## Cahier des charges

1. **Arguments** (lecture fournie, `lireArguments` / `lire_arguments`) : `--seuil <nombre entre 0 et 1>` (facultatif) et `--modele <id>` (facultatif, `claude-sonnet-5-5` par défaut ou la valeur de `CLAUDE_MODEL`, sinon `claude-opus-5-5`, `claude-haiku-5-5`). Argument invalide : message d'usage, code 1, aucun appel.
2. **Le jeu de données** : `data/dataset.jsonl`, une ligne JSON par mail (`id`, `de`, `objet`, `corps`, `categorie` attendue, `difficulte`), traité **dans l'ordre du fichier**.
3. **Le système évalué** : pour chaque mail, `trier(client, mail, modele)` (fourni), qui renvoie `{ categorie, resume, usage }` ou `{ erreur, usage }` (refus, réponse tronquée, JSON hors schéma), et lève une `APIError` si l'API échoue.
4. **Le juge** : pour chaque mail **trié avec succès**, un appel au modèle `claude-opus-5-5` (constante `JUGE` : plus fort que le modèle évalué, et jamais lui-même) :
   - en **sortie structurée** (`output_config.format` de type `json_schema`), avec deux champs requis : `justification` (chaîne) et `score` (entier de 1 à 5) ;
   - avec la grille `GRILLE` (fournie) **en entier**, dans le prompt système ou dans le message ;
   - avec le mail (`formaterMail` / `formater_mail`) et le résumé du trieur dans le message.
5. **Les erreurs** sont rangées dans la liste `erreurs`, jamais comptées comme des mauvaises réponses :
   - tri en `APIError` ou résultat `{ erreur }` : `{ id, etape: "tri", raison }`, le mail est exclu des métriques et n'est pas jugé ;
   - juge en `APIError`, arrêt autre que `end_turn` ou JSON invalide : `{ id, etape: "juge", raison }`, le mail reste dans les métriques de classement avec `score_resume` et `justification` à `null`.
6. **Les métriques**, calculées sur les mails évalués (tri réussi) :
   - `exactitude` = bien classés / évalués ;
   - `matrice_confusion[attendue][predite]` = nombre de mails, les 7 catégories en lignes **et** en colonnes, 0 par défaut ;
   - pour chaque catégorie `c` des 7 : `support` = mails attendus `c` ; `precision` = bien classés `c` / prédits `c` (**`null`** si `c` n'a jamais été prédite) ; `rappel` = bien classés `c` / attendus `c` (**`null`** si `support` vaut 0).
7. **Le coût** de l'évaluation : la somme, sur **tous** les appels qui ont reçu une réponse (même inexploitable), de `coutAppel(modèle, usage)` / `cout_appel(modèle, usage)`, séparée entre `classifieur` (le trieur, au tarif de `--modele`) et `juge` (au tarif de `claude-opus-5-5`).
8. **`out/eval.json`** :

   ```json
   {
     "modele": "claude-sonnet-5-5",
     "juge": "claude-sonnet-5-5",
     "n_exemples": 28,
     "n_evalues": 28,
     "exactitude": 0.8571,
     "par_categorie": {
       "commande": { "precision": 0.6667, "rappel": 1, "support": 4 },
       "…": "les 7 catégories"
     },
     "matrice_confusion": {
       "commande": { "commande": 4, "retour": 0, "reclamation": 0, "question_produit": 0, "partenariat": 0, "spam": 0, "autre": 0 },
       "…": "les 7 catégories"
     },
     "resumes": { "score_moyen": 4.39, "distribution": { "1": 0, "2": 1, "3": 3, "4": 8, "5": 16 } },
     "cout": { "classifieur": 0.1456, "juge": 0.0854, "total": 0.231 },
     "seuil": 0.8,
     "reussi": true,
     "erreurs": [],
     "exemples": [
       { "id": "M01", "attendue": "commande", "predite": "commande", "resume": "…", "score_resume": 5, "justification": "…" }
     ]
   }
   ```

   - les taux sont des nombres entre 0 et 1, arrondis ou non (les tests tolèrent un écart de 0,005) ;
   - `score_moyen` : moyenne des scores obtenus (`null` s'il n'y en a aucun) ; `distribution` : nombre de résumés par score, clés `"1"` à `"5"` toutes présentes ;
   - `seuil` : la valeur de `--seuil`, ou `null` ; `reussi` : `exactitude >= seuil`, ou `null` sans seuil ;
   - `exemples` : un élément par mail évalué, dans l'ordre du jeu de données.
9. **`out/eval.md`** : le rendu de `rapportMarkdown(resultat)` / `rapport_markdown(resultat)` (fourni). Les deux fichiers sont écrits **même** quand l'exactitude est sous le seuil.
10. **Sorties** : un résumé sur stdout (exactitude, score moyen des résumés, coût), la progression sur stderr (libre).
11. **Codes de sortie** :

    | Code | Situation |
    |---|---|
    | 0 | évaluation terminée, sans seuil ou avec une exactitude ≥ seuil |
    | 1 | argument invalide, ou aucun mail n'a pu être évalué |
    | 5 | exactitude sous le seuil : régression, la CI doit bloquer |

## Vérifier

```bash
pnpm verify 10          # ou : pnpm verify 10 --py
pnpm verify 10 -v       # pour voir les requêtes du trieur et du juge
```

Le faux serveur des tests renvoie des catégories **déterministes** selon l'identifiant du mail (8 erreurs de classement prévues, dont des confusions vers `commande`) et des notes fixes pour le juge. Les tests vérifient :

- l'exactitude, la précision et le rappel de chaque catégorie et la matrice de confusion, au centième ;
- les requêtes du juge (modèle, sortie structurée, grille complète, mail et résumé), le score moyen et la distribution ;
- le code de sortie 5 sous le seuil, 0 au-dessus, avec les rapports écrits dans les deux cas ;
- la conformité de `out/eval.json` et `out/eval.md` sur un petit jeu de 3 mails (une catégorie jamais prédite, une catégorie absente) ;
- qu'une erreur 500 sur un mail est rangée dans `erreurs` et sort des métriques ;
- `--modele claude-haiku-5-5` et le coût de l'évaluation aux bons tarifs.

Puis lance-le pour de vrai : `pnpm ex 10` (environ 56 appels, regarde le coût affiché), puis `pnpm ex 10 -- --modele claude-haiku-5-5` et compare les deux `out/eval.md`. Ouvre les mails mal classés : le trieur avait-il tort, ou l'étiquette est-elle discutable ? Enfin, fais relire ton code : `pnpm review 10`.

## Indices

- Le juge s'écrit comme `trier()` dans `trieur.ts` / `trieur.py` : même structure d'appel, même vérification de `stop_reason`, même validation du JSON avec le schéma.
- TS : `z.number().int().min(1).max(5)` ; le SDK retire les bornes du schéma envoyé (l'API ne les accepte pas) et Zod les vérifie à la lecture. Python : `int = Field(ge=1, le=5)` avec `anthropic.transform_schema(Jugement)`.
- Un échec du juge ne doit pas empêcher d'ajouter l'exemple : prépare `score = null` avant l'appel.
- La matrice d'abord : avec elle, la précision de `c` se lit dans la **colonne** `c`, le rappel dans la **ligne** `c`.
- Python : `json.dumps(resultat, ensure_ascii=False, indent=2)` ; `None` devient bien `null`.
- Le seuil se compare à l'exactitude brute, pas à une valeur arrondie pour l'affichage.

## Pour aller plus loin

- **Exactitude par difficulté** : ajoute au rapport l'exactitude sur les cas `facile` et `difficile`. Où se concentrent les erreurs ?
- **Répétitions** : une option `--repetitions 3` qui relance chaque mail trois fois, et affiche la moyenne et l'écart entre passes. Le bruit est-il proche de `1 / √(n × R)` ?
- **Comparaison à une référence** : enregistre un `eval.json` de référence et affiche l'écart par catégorie avec la nouvelle passe.
- **Parallélisme** : traite 4 mails à la fois (module 11) et mesure le gain de temps. Garde l'ordre des `exemples`.
- **Calibrer le juge** : note toi-même 10 résumés sans regarder les notes du juge, puis mesure l'accord. Ajuste la grille si l'accord est faible.
- **Batch API** (module 08) : soumets tous les appels du trieur en un lot à −50 %, puis le juge en un second lot.
