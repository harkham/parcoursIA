# Exercice 03 — Trieur de boîte mail

## Contexte

Chaque matin, une conseillère de Cordée passe sa première heure à lire la boîte `sav@cordee.example` pour trier les mails : commandes, retours, réclamations, questions sur un produit, propositions de partenariat, spams… et surtout repérer ceux qui ne peuvent pas attendre. L'équipe veut que ce tri soit fait automatiquement avant son arrivée, sous forme de **fiches JSON** qu'un autre programme rangera dans les files du logiciel de support.

Tu disposes d'un extrait de la boîte : `data/inbox/`, 15 mails reçus entre jeudi soir et vendredi midi. Tout y est : une tente livrée cassée par un client furieux, un mousqueton qui se dévisse tout seul la veille d'une sortie avec des ados, une adresse à corriger avant l'expédition, une demande de devis d'un collège, un mail en anglais, un autre en italien, deux spams dont un hameçonnage…

## Objectif

Compléter `exercises/03-trieur-inbox/ts/main.ts` (ou `py/main.py`) pour que :

```bash
pnpm ex 03
```

trie les 15 mails, écrive `out/triage.json` et affiche un récapitulatif, par exemple :

```
15 mails traités : 15 triés, 0 en erreur → out/triage.json

Par catégorie :
  commande : 3
  retour : 2
  reclamation : 2
  question_produit : 3
  partenariat : 2
  spam : 2
  autre : 1

Urgence 3 : 3
  ! mail-2026-11-27-0712.eml : Un moniteur signale qu'un mousqueton HMS Verrou (MOU-103, CMD-1071) se dévisse seul, avant une sortie de groupe samedi.
  ! mail-2026-11-27-0738.eml : Tente Refuge 2 places (CMD-1074) livrée avec un arceau cassé ; départ samedi, menace de litige bancaire.
  ! mail-2026-11-27-0819.eml : Erreur d'adresse sur la commande CMD-1079, pas encore expédiée : livrer à Grenoble au lieu de Lyon.

En erreur : 0
```

`out/triage.json` contient une entrée par mail :

```json
[
  {
    "fichier": "mail-2026-11-26-2247.eml",
    "categorie": "spam",
    "urgence": 1,
    "langue": "fr",
    "resume": "Faux mail de sécurité imitant Cordée qui demande des informations de paiement : hameçonnage.",
    "actions": []
  },
  {
    "fichier": "mail-2026-11-27-0712.eml",
    "categorie": "reclamation",
    "urgence": 3,
    "langue": "fr",
    "resume": "Un moniteur signale qu'un mousqueton HMS Verrou (MOU-103, CMD-1071) se dévisse seul, avant une sortie de groupe samedi.",
    "actions": ["Transmettre au responsable qualité", "Proposer le remplacement des 6 mousquetons avant samedi"]
  }
]
```

Un mail qu'on n'a pas pu trier (refus, réponse coupée, fiche invalide) ne bloque pas les autres : son entrée le signale, par exemple `{ "fichier": "mail-2026-11-27-1104.eml", "erreur": "refus", "detail": "…" }`.

Le module `inbox.ts` / `inbox.py` est **fourni** : il lit et découpe les mails, met un mail en forme pour le message (`formaterMail` / `formater_mail`), écrit le JSON et affiche le récapitulatif. Le system prompt est fourni aussi. Ton travail : le schéma, l'appel en sortie structurée et le traitement de chaque réponse.

## Cahier des charges

1. **Lancement.** Le programme se lance sans argument, avec `exercises/03-trieur-inbox/` comme dossier courant. Il lit tous les fichiers `data/inbox/*.eml`, **par ordre alphabétique** de nom (`lireMails` / `lire_mails` le fait).
2. **Une requête par mail**, dans cet ordre, l'une après l'autre. Chaque requête utilise le modèle `MODEL` (constante fournie : `claude-sonnet-5-5` par défaut, ou la valeur de `CLAUDE_MODEL` que pose `pnpm ex 03 --modele opus|haiku`), un `max_tokens` raisonnable, le system prompt fourni, et contient **un seul message `user`** : le mail. Pas d'historique d'un mail à l'autre, pas de prefill.
3. **Sortie structurée.** Chaque requête porte `output_config.format` de la forme `{ "type": "json_schema", "schema": … }`. Le schéma décrit un objet fermé (`additionalProperties: false`) avec **exactement** ces cinq champs, tous dans `required` :

   | Champ | Type | Contraintes |
   |---|---|---|
   | `categorie` | texte | **enum** : `commande`, `retour`, `reclamation`, `question_produit`, `partenariat`, `spam`, `autre` (`CATEGORIES` / `Categorie`) |
   | `urgence` | entier | de 1 à 3 |
   | `langue` | texte | code ISO 639-1 (`fr`, `en`, `it`…) |
   | `resume` | texte | non vide |
   | `actions` | tableau de textes | peut être vide |

   `fichier` n'en fait **pas** partie : le programme le connaît, il l'ajoute lui-même. Le schéma envoyé ne contient aucun mot-clé non pris en charge par l'API (`minimum`, `maximum`, `multipleOf`, `minLength`, `maxLength`) : les bornes sont vérifiées côté client. Pas d'outil, pas de `tool_choice`.
4. **Traitement d'une réponse**, dans cet ordre :
   - `stop_reason` vaut `"refusal"` → entrée en erreur `"refus"` ;
   - `stop_reason` vaut `"max_tokens"` → entrée en erreur `"tronquee"` ;
   - sinon, le JSON du bloc `text` est validé côté client par **le même schéma**, bornes comprises (urgence de 1 à 3, résumé non vide) ; s'il ne passe pas → entrée en erreur `"invalide"` ;
   - puis la **règle métier** : une fiche d'urgence 3 doit proposer au moins une action ; sinon → entrée en erreur `"invalide"` ;
   - sinon, l'entrée est réussie.

   Aucun nouvel essai : exactement une requête par mail.
5. **`out/triage.json`** : un tableau JSON, une entrée par mail, dans l'ordre de traitement.
   - Entrée réussie : `fichier` (nom du fichier sans dossier, par exemple `"mail-2026-11-27-0712.eml"`) et les cinq champs **tels que Claude les a renvoyés**. Aucun autre champ.
   - Entrée en erreur : `fichier`, `erreur` (`"refus"`, `"tronquee"` ou `"invalide"`) et `detail` (une explication lisible, libre). Pas de `categorie` ni des autres champs de la fiche.
6. **Affichage.** Le récapitulatif va sur stdout, au format ci-dessus (`afficherRecapitulatif` / `afficher_recapitulatif`, fourni) : une ligne `  <categorie> : <nombre>` par catégorie (les entrées en erreur ne comptent dans aucune), une ligne `  ! <fichier> : <résumé>` par mail d'urgence 3, une ligne `  x <fichier> : <erreur> (<détail>)` par entrée en erreur. La progression (`[tri] <fichier>`) va sur stderr.
7. **Codes de sortie.**
   - `0` : le lot est allé jusqu'au bout et `out/triage.json` est écrit, **même si des entrées sont en erreur** ;
   - `1` : erreur de l'API (exception du SDK, après ses nouvelles tentatives automatiques) : message clair sur stderr, sans trace de pile, le lot s'arrête et `out/triage.json` n'est **pas** écrit (l'échafaudage fourni le fait déjà).

   Les codes `2` (troncature) et `3` (refus) du parcours concernent un appel unique. Dans un lot, une troncature ou un refus ne touche qu'un mail : il est consigné dans son entrée et le lot continue.

## Vérifier

```bash
pnpm verify 03          # ou : pnpm verify 03 --py
pnpm verify 03 -v       # pour voir le schéma exact que ton programme envoie
```

Les tests vérifient : le schéma de chaque requête (enum, champs requis, objet fermé, aucune contrainte non prise en charge), un mail par requête dans l'ordre alphabétique et sans historique, le contenu exact de `out/triage.json`, les refus et réponses tronquées, la validation côté client (urgence hors bornes, résumé vide, urgence 3 sans action), le récapitulatif et l'arrêt propre sur une erreur de l'API.

Puis fais relire ton code : `pnpm review 03`.

## Indices

- **TypeScript** : `zodOutputFormat(Triage)` se passe tel quel à `output_config.format` de `client.messages.create` (le schéma part, sans analyse automatique). `z.number().int().min(1).max(3)` et `z.string().min(1)` : le SDK retire les bornes du schéma envoyé, et `Triage.safeParse(...)` les vérifie.
- **Python** : `anthropic.transform_schema(Triage)` produit le schéma prêt à envoyer (avec `additionalProperties: false`, bornes déplacées dans la description). `Triage.model_validate_json(texte)` lève `pydantic.ValidationError` si la fiche ne respecte pas le modèle.
- Calcule le format **une fois**, au démarrage : le même schéma pour toutes les requêtes.
- Pourquoi pas `messages.parse` ? Il lève une exception sur un JSON tronqué, et tu perds alors `stop_reason`. Essaie : remplace un instant `create` par `parse` (en Python, avec `output_format=Triage` à la place de `output_config`) et lance `pnpm verify 03` pour voir quel test échoue.
- L'explication d'un refus : `response.stop_details?.explanation` (TS), `response.stop_details.explanation` (Python, `stop_details` peut valoir `None`).
- L'entrée réussie : `{ fichier: mail.fichier, ...resultat.data }` (TS), `{"fichier": mail.fichier, **triage.model_dump()}` (Python).
- En Python, la docstring de la classe `Triage` part dans le schéma : écris-y une phrase utile au modèle, ou rien.

## Pour aller plus loin

- Ajoute `effort: "low"` dans `output_config` (le défaut de Sonnet 5.5 est `high`) et compare, sur les 15 mails, la qualité du tri et le coût (`usage`). Refais la comparaison avec `pnpm ex 03 --modele haiku`. Le module 10 te donnera les outils pour mesurer ça proprement.
- Quand une fiche est `invalide`, redemande **une fois** à Claude en lui expliquant le problème, puis marque-la en erreur si la deuxième tentative échoue aussi. Combien d'appels en plus sur un lot de 200 mails ?
- Ajoute un champ d'extraction : `numero_commande`, nullable, au format `CMD-1234`. Que se passe-t-il pour les mails qui n'en citent pas ?
- Sur 200 mails par jour, la Batch API divise le coût par deux (module 08) : le schéma, lui, ne change pas.
