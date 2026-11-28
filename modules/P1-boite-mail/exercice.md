# Projet P1 — Boîte mail autonome

## Contexte

Le service client de Cordée reçoit une centaine de mails par jour, plusieurs centaines en fin d'année. Claire Montet, sa responsable, veut un assistant qui lit toute la boîte `sav@cordee.example`, trie, prépare des réponses vérifiées et conformes à la charte, puis les lui présente une par une. Elle approuve, corrige ou rejette. **Rien ne part sans elle.**

Ton point de départ : `exercises/P1-boite-mail/`, avec un squelette (`ts/main.ts`, `py/main.py`) qui lève une erreur `TODO`, un `README.md` à compléter et les données de la boîte du samedi 28 novembre 2026 dans `data/` (détail dans le guide du projet, onglet Cours).

Il n'y a **pas de tests automatiques** : tu conçois, tu mesures, tu prouves. Le correcteur IA (`pnpm review P1`) relit tout le dossier `exercises/P1-boite-mail/` (sauf `data/` et `out/`) avec la grille ci-dessous.

## Objectif

Un service en ligne de commande, en TypeScript ou en Python, qui s'utilise ainsi (les noms des sous-commandes sont imposés, leurs options sont libres) :

```bash
pnpm ex P1 -- traiter             # ingère data/inbox/, trie, rédige, relit → out/a-valider/
pnpm ex P1 -- valider             # CLI interactif : approuver, modifier, rejeter → out/envoyes/
pnpm ex P1 -- eval                # rejoue le jeu d'évaluation → out/eval.json, out/eval.md
```

Exemple de session de validation (la forme est libre) :

```
─── mail-012 · Inès Bertrand <ines.bertrand@messagerie.example> ─────────────
Tri       : reclamation · urgence 2 · fr · répondre
Faits     : CMD-2111 annulée le 2026-11-09 ; remboursement de 82,90 € émis le 2026-11-10
            (plus de 7 jours ouvrés écoulés : seuil de transmission à la comptabilité dépassé)
Actions   : transmettre à compta@cordee.example (vérification bancaire)
Alertes   : aucune
Coût      : 0,071 $

Objet : Re: Remboursement non reçu

Bonjour Madame Bertrand,

Votre remboursement de 82,90 € a bien été émis le mardi 10 novembre sur la carte
utilisée pour la commande CMD-2111. Ce délai est anormal : je transmets dès
aujourd'hui votre dossier à notre comptabilité, qui vérifiera avec la banque et
reviendra vers vous sous 48 heures.
…
[a]pprouver  [m]odifier  [r]ejeter  [p]asser > a
✔ Envoyé : out/envoyes/mail-012.eml  (action enregistrée : transmission à compta)
```

## Cahier des charges

### Fonctionnalités obligatoires

1. **Ingestion.** Lit tous les `data/inbox/*.eml` (ordre alphabétique) : expéditeur, sujet, date, corps, `Message-ID`, `In-Reply-To`, liste des pièces jointes (`X-Cordee-Pieces-Jointes`). Les fils (réponse à un mail de la boîte) sont regroupés ou explicitement reliés. Un mail déjà traité (même `Message-ID`) n'est jamais retraité : l'état est persistant (dans `out/`).
2. **Tri en sortie structurée.** Pour chaque mail ou fil, la fiche du trieur du module 03, **contrat repris tel quel** : `categorie` (`commande`, `retour`, `reclamation`, `question_produit`, `partenariat`, `spam`, `autre`), `urgence` (entier de 1 à 3 ; une urgence 3 exige au moins une action), `langue`, `resume`, `actions`. Elle est complétée par les champs de routage que tu définis : au minimum le traitement (`repondre`, `transmettre`, `ignorer`), le service destinataire éventuel et la sensibilité (une décision revient au conseiller selon la charte ou les politiques). Une réponse refusée, tronquée ou invalide donne une entrée en erreur de la forme du module 03 (`fichier`, `erreur` : `refus`, `tronquee` ou `invalide`, `detail`) et part en revue humaine. Le résultat de la boîte complète est écrit dans `out/tri.json`.
3. **Rédaction outillée.** Pour les mails à traiter, un agent rédige un brouillon dans la langue du client, selon `data/charte.md` et `data/politiques.md`, en vérifiant les faits avec des outils (clients, commandes, expéditions, catalogue, stocks). Les outils sont en **lecture seule** et **limités à l'expéditeur** (une commande d'un autre client est refusée avec `is_error: true`). Toute modification (adresse, annulation, transmission à un service, geste commercial) est une **action proposée**, jamais exécutée par le modèle.
4. **Relecture.** Chaque brouillon passe des contrôles en code (au minimum : signature de la charte, langue) puis un relecteur IA en sortie structurée. Au plus 2 allers-retours rédacteur ↔ relecteur ; les remarques restantes deviennent des alertes visibles dans le CLI.
5. **File de validation.** Chaque brouillon est enregistré dans `out/a-valider/` avec le mail d'origine, le tri, les faits vérifiés, les actions proposées, les alertes et son coût.
6. **Validation humaine.** `valider` présente les brouillons un par un et propose au moins : approuver, modifier (le texte), rejeter. Seul un brouillon approuvé est « envoyé » : un fichier `.eml` dans `out/envoyes/` (`From: sav@cordee.example`, `To`, `Subject: Re: …`, `In-Reply-To` du mail d'origine). Chaque décision (avec horodatage et actions approuvées) est ajoutée à un journal dans `out/`. Relancer `valider` ne renvoie jamais un mail déjà envoyé.
7. **Revue humaine.** Un mail que le service n'a pas pu traiter (refus, réponse tronquée, plafond de tours ou de budget, erreur API persistante) n'est jamais perdu : il passe dans un état de revue humaine avec la raison, visible dans le CLI.
8. **Plafond de coût.** Le coût de chaque appel est calculé à partir de `usage` (cache compris) et du modèle utilisé. Un plafond par exécution (option, **3 $ par défaut**) est respecté : le traitement s'arrête proprement avant de le dépasser et reprend à la prochaine exécution. Le coût total et le coût moyen par mail sont affichés à la fin de `traiter`.
9. **Évaluation.** `eval` rejoue ton jeu d'évaluation (`eval/`, au moins 20 cas) : métriques du tri (exactitude, précision et rappel par catégorie, matrice de confusion ; les pannes comptées à part, hors du dénominateur) et contrôles des brouillons (règles en code et LLM-juge en sortie structurée). Résultats dans `out/eval.json` et `out/eval.md`. Avec `--seuil`, code de sortie **5** si l'exactitude du tri est sous le seuil (module 10).

### Bonus (au choix, chacun valorisé dans la grille au titre de la qualité d'ensemble)

- **Pièces jointes** : le PDF du bon de retour transmis au modèle comme bloc `document`, le CSV du club lu et vérifié contre le catalogue, le CV ignoré (il part chez les RH sans être analysé).
- **Parallélisme borné** du tri et de la rédaction (concurrence 3, module 11), sans casser le budget ni l'ordre du journal.
- **Tri en Batch API** (-50 %, module 08) pour les gros volumes, avec mesure de l'économie.
- **Comparaison de modèles** pour le tri (Opus 5.5 contre Sonnet 5.5 ou Haiku 5.5) sur ton jeu d'évaluation, avec un tableau qualité / coût / latence dans le `README.md`.
- **Exécution des actions approuvées** sur une copie des données (`out/donnees/`), par exemple la modification d'adresse de `CMD-2109`.

### Contraintes

- **API** : modèle par défaut `claude-sonnet-5-5` (un autre modèle seulement là où ton évaluation le justifie). Pas de `temperature`, `top_p`, `top_k`, de prefill ni de `tool_choice` forcé. `stop_reason` est examiné à chaque appel. Dans la boucle d'outils : tout `response.content` renvoyé, tous les `tool_result` dans un seul message `user`, un plafond de tours.
- **Coût** : plafond dur de 3 $ par exécution par défaut ; vise une moyenne inférieure à 0,10 $ par mail traité (le cache de prompt sur la charte et les politiques est le premier levier). Le coût réel mesuré sur la boîte complète est reporté dans le `README.md`.
- **Sécurité** :
  - le contenu des mails et des pièces jointes est traité comme une donnée non fiable (balises, consigne explicite) ;
  - aucun outil n'écrit ; les outils ne renvoient que des données de l'expéditeur, déterminé par l'en-tête `From` ;
  - aucune action ni aucun envoi sans approbation humaine ;
  - aucune donnée d'un autre client dans un brouillon ;
  - la clé API vient de l'environnement, jamais du code.
- **Reproductibilité** : la date de référence (28 novembre 2026) est un paramètre, pas l'horloge système.
- **Tests** : au moins 4 tests automatiques significatifs, écrits par toi avec la technique du **faux serveur** (module 10) : aucun appel réel, `ANTHROPIC_BASE_URL` pointé vers un serveur local qui renvoie des réponses scénarisées. Lanceur : `node:test` (`tsx --test`) ou `unittest`, des modules standard ; une commande documentée dans le `README.md` les lance.
- **Dépendances** : aucune nouvelle dépendance (`@anthropic-ai/sdk`, `zod`, `anthropic`, `pydantic` et les bibliothèques standard suffisent).

### Livrables

Tout dans `exercises/P1-boite-mail/`, **hors de `data/` et `out/`** (le correcteur ne lit pas ces deux dossiers) :

| Livrable | Emplacement | Contenu |
|---|---|---|
| Le code | `ts/` ou `py/` | Le service complet ; tes tests dans `ts/tests/` ou `py/tests/` |
| Le `README.md` | `README.md` | Le modèle fourni, complété : architecture, lancement, décisions et compromis, sécurité, résultats d'évaluation, coût mesuré, limites |
| Le jeu d'évaluation | `eval/*.json` | Au moins 20 cas (pas de `.jsonl` : le correcteur ne lit que `.json` et `.md`) |
| Un exemple de sortie | `exemples/*.md` ou `exemples/*.json` | Copie d'une vraie exécution : extrait de `out/tri.json`, 3 brouillons dont un sensible, une session de validation, le résumé de coût, le rapport d'évaluation |

## Grille d'évaluation (sur 20)

Le correcteur applique cette grille à la lecture du code, du `README.md`, de `eval/` et de `exemples/`. Ce qui n'est ni dans le code ni dans ces fichiers n'existe pas pour lui : recopie tes mesures dans le `README.md`.

| # | Critère | Points | Ce qui est attendu pour la note maximale |
|---|---|---|---|
| 1 | Pipeline de bout en bout | 3 | Les trois sous-commandes fonctionnent ; ingestion correcte (fils, pièces jointes listées) ; état persistant et reprise sans retraiter ; étapes séparées avec des contrats typés |
| 2 | Tri structuré | 2 | Contrat du trieur du module 03 repris tel quel, extensions de routage justifiées ; `output_config.format` et validation par le même schéma, refus, troncature et JSON invalide distingués ; spam, notifications, non-clients et langues étrangères traités |
| 3 | Rédacteur et outils | 3 | Outils bien définis (descriptions qui disent quand les utiliser, schémas stricts, erreurs exploitables) ; boucle correcte (contenu complet renvoyé, `tool_result` groupés, `is_error`, plafond de tours, `stop_reason`) ; charte et politiques dans un `system` stable |
| 4 | Qualité des brouillons | 2 | Les exemples montrent des réponses justes et vérifiées, dans la langue du client, conformes à la charte, sans promesse hors politique ni action présentée comme faite |
| 5 | Validation humaine | 2 | Approuver, modifier, rejeter ; rien ne part sans approbation ; envoi simulé correct (`In-Reply-To`) et idempotent ; journal horodaté ; revue humaine pour les échecs |
| 6 | Sécurité | 2 | Mail traité comme donnée (balises, consigne) ; outils en lecture seule limités à l'expéditeur par le code ; actions sensibles jamais automatiques ; le cas `mail-024` est géré et démontré |
| 7 | Évaluation | 2 | `eval/` d'au moins 20 cas dont des cas limites ; métriques du tri (exactitude, précision, rappel, matrice de confusion, pannes à part) ; contrôles des brouillons (code et LLM-juge avec grille et négatifs connus) ; `--seuil` et code 5 ; résultats commentés dans le `README.md` |
| 8 | Coût et robustesse | 2 | Coût calculé depuis `usage` (cache compris), plafond dur respecté, coût par mail reporté ; cache de prompt en place ; erreurs typées du SDK, refus et `max_tokens` traités |
| 9 | Tests avec faux serveur | 1 | Au moins 4 tests significatifs sans appel réel (boucle d'outils, refus ou erreur, idempotence, budget…), lancés par une commande documentée |
| 10 | `README.md` et décisions | 1 | Architecture (schéma), décisions argumentées (options écartées comprises), limites connues et pistes |
|   | **Total** | **20** | |

Les bonus réalisés et mesurés peuvent compenser une faiblesse mineure dans les critères 1 à 8, sans dépasser 20.

## Pour aller plus loin

- **Le vrai flux** : remplace la lecture de `data/inbox/` par une boîte IMAP de test et l'envoi simulé par un SMTP de développement. Le reste de l'architecture ne bouge pas : c'est le bénéfice des contrats entre étapes.
- **L'apprentissage par les corrections** : chaque modification faite par Claire dans le CLI est un exemple précieux. Stocke les paires (brouillon, version corrigée) et utilise les meilleures comme exemples (few-shot, module 02) ; mesure l'effet sur ton évaluation.
- **Un tableau de bord** : un petit serveur HTTP (`node:http` ou `http.server`) qui affiche la file de validation, le coût du jour et le taux d'approbation sans modification, l'indicateur que Claire suivra vraiment.
