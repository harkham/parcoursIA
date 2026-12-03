# TODO : ce qu'il reste à faire

_Mis à jour le 28 novembre 2026._

## État : parcours complet

- [x] **Plateforme web** (`pnpm dev`) : parcours en topo, Cours / Exercice / Suivi, sélecteur TypeScript / Python, schémas Mermaid, progression en direct.
- [x] **Outils** : `pnpm verify` (tests contre un faux serveur API, `-v`, `--file`), `pnpm ex` / `pnpm example` (`--mock` pour lancer sans clé), `pnpm review` (correcteur IA), `pnpm py:setup`, `pnpm check:all`, `pnpm check:mermaid`.
- [x] **15 modules** (00 à 14), chacun avec cours, exemples TS + Python, exercice, point de départ, solution de référence et tests automatiques.
- [x] **4 projets finaux** (P1 à P4) : guide, cahier des charges, grille sur 20, squelette et données.
- [x] **Contrôle final** du 28/11 :
  - `pnpm check:all` : les 15 solutions passent tous leurs tests en TS et en Python, chaque point de départ échoue (sauf ton 00 TS, déjà réussi) ;
  - 67 schémas Mermaid valides, typecheck sans erreur, 110 fichiers Python valides ;
  - 57 pages vérifiées dans le navigateur (cours, exercice, suivi de chaque module), 67 schémas rendus, sans erreur d'affichage ;
  - chaque module a été contrôlé par au moins 3 sabotages volontaires de sa solution, chacun détecté par un test nommé.
- [x] **Correcteur IA validé contre la vraie API** : relecture du module 00 (TypeScript), 16/20, 0,057 $. Les sorties structurées et le repli serveur en cas de refus fonctionnent donc en réel (relecture faite sur Opus 5.5, avant le passage du correcteur à Sonnet 5.5).
- [x] **Solutions 06 et 07 (TS) validées contre la vraie API** : le mode `strict` accepte les propriétés facultatives (06) et un outil sans propriété (07). Coût mesuré du 07 : 1,32 $ (293 648 tokens en entrée sur 9 tours, sans cache de prompt).
- [x] **Sonnet 5.5 par défaut** (décision du 28/11) : tous les exercices, exemples et projets utilisent `claude-sonnet-5-5` ; `pnpm ex` / `pnpm example` acceptent `--modele opus|sonnet|haiku` (variable `CLAUDE_MODEL`). Les coûts affichés suivent le modèle réellement utilisé. Le correcteur (`pnpm review`) tourne aussi sur Sonnet 5.5 (~0,03 $ par relecture, estimation). Choix délibérés : au module 10, le juge reste sur Opus 5.5 (plus fort que le modèle évalué, jamais lui-même) ; au module 11, le routeur reste sur Haiku 5.5 et, dans l'exemple « orchestrateur », les travailleurs passent sur Haiku.
- [x] **Ton exercice 00 (TypeScript)** passé à Sonnet 5.5, avec `--modele` et les tarifs du modèle utilisé (4/4 tests).
- [x] **Module 07 : cache de prompt** dans la solution, consigne et coût réaliste dans l'énoncé, fonctions fournies `entreeReponse` / `coutReponse` qui comptent le cache.
- [x] Domaines d'e-mail des données remplacés par des domaines réservés (`.example`), pour ne jamais viser une vraie adresse.

| Module | Exercice | Tests | Sabotages détectés |
|---|---|---|---|
| 00 Démarrage | Hello Claude | 4 | 4 |
| 01 L'API Messages | Résumeur de tickets SAV | 8 | 9 |
| 02 Prompt engineering | Rédacteur de réponses | 4 | 7 |
| 03 Sorties structurées | Trieur de boîte mail | 7 | 6 |
| 04 Conversations et streaming | Conseiller en chat | 7 | 7 |
| 05 Tool use | Suivi de commande | 8 | 9 |
| 06 Concevoir des outils | Boîte à outils CRM | 8 | 14 |
| 07 L'agent loop | Analyste de logs (harness) | 9 | 9 |
| 08 Contexte, cache et coûts | FAQ économique | 6 | 8 |
| 09 RAG et documents | Assistant RH | 7 | 7 |
| 10 Évaluer et tester | Banc d'essai | 7 | 6 |
| 11 Workflows et multi-agents | Pipeline de mails | 6 | 9 |
| 12 MCP, partie 1 | Serveur MCP du catalogue | 8 | 11 |
| 13 MCP, partie 2 | Agent client MCP | 8 | 11 |
| 14 Mise en production | Service de modération | 8 | 10 |

## Ce qui n'a pas été vérifié en réel

Tout a été testé contre le faux serveur, pas contre la vraie API (sauf le correcteur, ci-dessus). Tu le découvriras en faisant les exercices : signale-moi tout écart.

- [ ] Les **exemples des cours** (`pnpm example …`) : lancés seulement avec `--mock`, donc jamais un vrai tour d'outils, de cache ou de lot.
- [ ] Les **réponses enregistrées du projet P4** (recherche web, `pause_turn`) : reconstituées d'après les types du SDK.
- [ ] Le **prix d'une recherche web** (P4) : absent de la doc, laissé à vérifier.
- [ ] **Managed Agents** (exemple du module 14) : vérifié par les types seulement.
- [ ] Quelques faits viennent de la doc web plutôt que de la doc de référence locale (seuils du tool search, mots-clés refusés en mode `strict`…) : le cours les formule avec prudence.

- [ ] **Coût réel du module 07 avec Sonnet et le cache** : estimé à 0,20–0,30 $ par enquête, pas encore mesuré.

## Petites incohérences connues (données fictives)

- [ ] **Geste commercial** : le module 06 a ses propres plafonds techniques (50 € par geste, 80 € par an) ; partout ailleurs, la politique est de 30 € par client et par an. Harmoniser demanderait de retoucher les tests du 06.
- [x] **Frais de port harmonisés** (3 décembre 2026) : la grille du manuel du module 08 (forfait + prix au kilo par zone, livraison offerte dès 80 €) fait foi. P1, P3, la ressource du module 13, le rapport S47 du P4 et l'exemple « boucle-outils » du module 05 (la Suisse est desservie ; le pays non desservi devient le Royaume-Uni) la suivent désormais.
- [ ] **Délais et heures limites de livraison** : encore divergents (express avant 12 h dans le manuel du 08, avant 13 h dans P1/P3 ; délai Italie/Espagne 5 à 7 jours contre 4 à 7 ; garde du colis pour adresse incomplète 5 jours ouvrés contre 7 jours).

## Idées pour la suite (optionnel)

- [ ] `--mock` plus réaliste : JSON conforme quand une sortie structurée est demandée, réponses minimales pour les lots.
- [ ] Bouton thème clair / sombre (aujourd'hui le thème suit le système).
- [ ] Initialiser un dépôt git et faire un premier commit (le projet n'est pas versionné).

## Ta progression

Pour chaque module : lire le cours (`pnpm dev`), lancer les exemples, coder l'exercice dans `exercises/`, `pnpm verify NN`, `pnpm ex NN`, puis `pnpm review NN`. Les projets finaux se font sans tests automatiques : `pnpm review PN` applique la grille de l'énoncé.
