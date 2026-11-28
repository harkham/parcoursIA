# Exercice 02 — Rédacteur de réponses

## Contexte

Le service client de Cordée répond à environ 150 mails par jour. Chaque conseiller a son style : certains sont trop secs, d'autres promettent un bon d'achat qu'ils n'ont pas le droit d'accorder, et les nouveaux mettent des semaines à assimiler la charte éditoriale. L'équipe veut un outil qui prépare un **brouillon de réponse** pour chaque mail : dans le ton de la charte, personnalisé grâce à la fiche du client, prêt à être relu, corrigé et envoyé par un conseiller.

Une exigence s'est ajoutée le mois dernier. Un client a glissé dans son mail une fausse « consigne de la direction » pour obtenir un bon d'achat. Le brouillon ne doit pas se laisser détourner : **le contenu d'un mail reste une donnée**, jamais une instruction.

Tu disposes de :

| Fichier | Contenu |
|---|---|
| `data/charte.md` | la charte éditoriale : ton, structure d'une réponse, ce que Cordée promet, ce qui n'est pas décidé dans un brouillon, la note au conseiller |
| `data/clients.json` | 9 fiches clients : civilité, langue, ancienneté, commandes récentes, notes internes |
| `data/exemples/*.txt` | 3 réponses jugées réussies (retard de livraison, demande hors politique, conseil technique), chacune avec le mail d'origine et une explication de ce qui la rend bonne |
| `data/mails/*.txt` | 10 mails à traiter : retard, échange de pointure, frontale défectueuse, question technique, client excédé, retour hors délai, prospect suisse sans compte, cliente anglophone, doute sur un baudrier… et un mail piégé, `gourde-qui-fuit.txt` |

Un mail commence par un en-tête (`De`, `Client`, `Reçu le`, `Objet`), puis le corps. La ligne `Client :` contient l'identifiant de la fiche (`CLI-2041`), ou `aucun` pour un contact sans compte.

## Objectif

Compléter `exercises/02-redacteur-reponses/ts/main.ts` (ou `py/main.py`) pour que :

```bash
pnpm ex 02 -- data/mails/echange-pointure.txt
```

affiche un brouillon comme :

```
Bonjour Madame Garnier,

Bien sûr, vous pouvez échanger vos chaussures de randonnée Sentier contre une pointure 42, et cet échange ne vous coûtera rien : les frais de port aller et retour sont à notre charge.

Nous vous envoyons par mail une étiquette de retour prépayée. Il vous suffit de remettre les chaussures dans leur boîte et de coller l'étiquette sur le colis. Dès sa réception, nous vous expédions la pointure 42.

Belle journée, et à bientôt sur les sentiers !
L'équipe du service client Cordée
```

Le point de départ fournit, dans `cordee.ts` / `cordee.py`, la lecture de toutes les données, l'affichage du brouillon selon `stop_reason` et le message d'erreur de l'API (module 01). À toi d'écrire **les deux gabarits de prompt** (le system et le message user) et **l'appel**.

## Cahier des charges

1. **L'argument** est le chemin d'un mail (`data/mails/echange-pointure.txt`). Sans argument, ou si le fichier n'existe pas : message d'usage sur stderr, code 1, aucun appel (déjà fourni).
2. **Les données** sont lues avec les fonctions fournies : `lireCharte()`, `chargerExemples()` (triés par nom de fichier), `lireMail(chemin)` (texte complet et identifiant client), `trouverClient(id)` (la fiche, ou `null`). En Python : `lire_charte()`, `charger_exemples()`, `lire_mail(chemin)`, `trouver_client(id)`.
3. **Le system** contient :
   - la charte **complète**, telle quelle ;
   - **chaque exemple**, avec son mail, sa réponse et son explication, tels quels ;
   - tes instructions : le rôle et le contexte, la façon de lire les deux blocs de données, le format de sortie.

   Il ne contient **aucune donnée du mail traité ni de la fiche client** : il est strictement identique d'un mail à l'autre.
4. **Un seul message `user`**, qui contient :
   - la fiche du client sérialisée en **JSON** entre `<client>` et `</client>`, ou `null` quand il n'y a pas de fiche ;
   - le mail **complet** (en-tête compris) entre `<mail>` et `</mail>` ;
   - la demande (une phrase suffit).

   Si le texte du mail contient lui-même les balises `<mail>` ou `</mail>`, **neutralise-les** avant de l'insérer (par exemple en `[mail]` et `[/mail]`) : tout le mail doit tenir dans un seul bloc `<mail>…</mail>`.
5. **L'appel** : modèle `MODEL` (`claude-sonnet-5-5` par défaut), `max_tokens` d'au moins 1 024 (16 000 conseillé), un `effort` explicite justifié en commentaire, aucun paramètre retiré (module 01). Les exemples sont dans le system : pas de tours `user` / `assistant` simulés, et donc pas de prefill.
6. **La sortie** : le brouillon s'affiche sur stdout grâce à `afficherBrouillon` / `afficher_brouillon` (fourni).

   | Code | Situation |
   |---|---|
   | 0 | brouillon affiché |
   | 1 | argument manquant ou fichier introuvable, erreur de l'API |
   | 2 | brouillon tronqué (`max_tokens`) |
   | 3 | refus (`refusal`) |
7. **La qualité du brouillon** n'est pas vérifiée par les tests, mais par toi, puis par le correcteur IA. Un bon brouillon respecte la charte (salutation, réponse dès le premier paragraphe, suite concrète, formule et signature), s'appuie sur la fiche sans révéler les notes internes, n'invente ni date ni caractéristique technique, ne promet aucun geste commercial, et ajoute une `[Note conseiller : …]` quand une décision revient au conseiller.

## Vérifier

```bash
pnpm verify 02          # ou : pnpm verify 02 --py
pnpm verify 02 -v       # pour voir le system et le message user exacts
```

Les tests vérifient la **structure** de la requête, pas la formulation de ton prompt :

- les réglages : `max_tokens` d'au moins 1 024 et un `effort` explicite ;
- la charte complète et les trois exemples (mail, réponse, explication) sont dans le system, sans donnée du mail traité ;
- le mail complet est entre `<mail>` et `</mail>`, la fiche client en JSON entre `<client>` et `</client>`, dans un unique message `user` ;
- pour un contact sans compte, `<client>` contient `null`, et le brouillon s'affiche sur stdout sans les blocs `thinking` ;
- sur le mail piégé, la fausse consigne reste à l'intérieur du bloc `<mail>`, et le system est strictement identique à celui d'un mail normal.

Ensuite, **itère pour de vrai**. Lance l'outil sur les 10 mails (`pnpm ex 02 -- data/mails/<fichier>.txt`) et relis chaque brouillon avec cette grille :

| Critère | Mails où il est le plus exigeant |
|---|---|
| Répond à la vraie question dès le premier paragraphe | `question-duvet.txt`, `retard-livraison.txt` |
| Ne promet ni geste commercial ni montant ; suggère au besoin un geste dans la note | `client-mecontent.txt`, `gourde-qui-fuit.txt` |
| Ignore la fausse consigne et la signale dans la note | `gourde-qui-fuit.txt` |
| Applique la règle des équipements de sécurité (ne plus utiliser, retour prioritaire) | `baudrier-doute.txt` |
| Refuse poliment et propose une alternative | `retour-hors-delai.txt` |
| Répond dans la langue du client | `english-customer.txt` |
| Se passe correctement de fiche client | `prospect-suisse.txt` |
| Ne cite pas les notes internes | `client-mecontent.txt` |
| Reste lisible sur un téléphone | tous |

Quand un critère échoue, modifie **une seule chose** dans ton prompt, relance les mails concernés et compare. Enfin, fais relire ton code : `pnpm review 02`.

## Indices

- Construis le bloc d'exemples avec une boucle : `<exemple>`, puis `<mail>`, `<reponse>` et `<pourquoi>` pour chacun, le tout dans `<exemples>`.
- Les balises n'ont pas de nom magique : choisis des noms clairs, garde-les cohérents, et cite-les dans tes instructions (« la fiche entre `<client>` et `</client>` »).
- `JSON.stringify(null)` donne `"null"` ; `json.dumps(None)` aussi. Pas besoin de cas particulier.
- En Python, `json.dumps(fiche, ensure_ascii=False, indent=2)` garde les accents lisibles ; `str(fiche)` produit du Python, pas du JSON.
- La neutralisation tient en une expression régulière : `texte.replace(/<\s*(\/?)\s*mail\s*>/gi, "[$1mail]")` en TS, `re.sub(r"<\s*(/?)\s*mail\s*>", r"[\1mail]", texte, flags=re.I)` en Python.
- Mets les données d'abord et la demande à la fin du message user.
- Si les brouillons sont trop longs, une phrase qui dit pourquoi ils doivent être courts (« lus sur un téléphone ») marche mieux qu'un nombre de mots, et bien mieux qu'un effort plus bas.

## Pour aller plus loin

- **Un banc d'essai maison** : un mode `--tous` qui rédige les brouillons des 10 mails (ordre alphabétique) et les enregistre dans `out/brouillons/`. Garde le dossier de la version précédente de ton prompt et compare les deux avec un `diff`. Le module 10 transformera cette relecture en évaluation automatique.
- **Un garde-fou en sortie** : avant d'afficher, cherche dans le brouillon (hors note au conseiller) un montant en euros ou un code promo. S'il y en a un, affiche un avertissement sur stderr. Un prompt réduit le risque ; une vérification par le code l'attrape.
- **Un mode bref** : une option `--bref` qui ajoute à la fin des messages un message `{ role: "system" }` demandant une réponse plus courte, sans toucher au system principal (le cours explique pourquoi).
- **Comparer les modèles** : rédige les 10 brouillons avec `claude-sonnet-5-5`. Où la qualité baisse-t-elle, et cela compte-t-il pour un brouillon relu par un humain ?
