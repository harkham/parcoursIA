# Exercice 04 — Conseiller vendeur en chat

## Contexte

Le soir et le week-end, personne ne répond aux questions posées sur le site de Cordée, alors que c'est justement là que les clients préparent leurs sorties. L'équipe veut un **conseiller virtuel** : un chat qui connaît le catalogue, aide à choisir un baudrier, une corde ou une tente, et tient une vraie conversation (« Il existe en taille S ? » doit être compris).

Avant de l'intégrer au site, on le construit en ligne de commande. Tu disposes d'un extrait du catalogue : `data/catalogue.json`, 25 produits (cordes, baudriers, chaussons, casques, dégaines, assurage, sacs, chaussures, vêtements, bivouac), avec leur prix, leurs caractéristiques et leur disponibilité (deux sont en rupture de stock).

## Objectif

Compléter `exercises/04-conseiller-chat/ts/main.ts` (ou `py/main.py`) pour qu'une session ressemble à ceci :

```
$ pnpm ex 04
Conseiller Cordée : posez votre question. /reset pour recommencer, /quit pour quitter.
> Je débute en salle, quel baudrier me conseillez-vous ?
Pour débuter en salle, le Baudrier Salève (BAU-101, 59,90 €) est un très bon choix : confortable, simple à régler, avec 4 porte-matériels. Et n'oubliez pas qu'on apprend l'assurage avec un encadrant, en salle ou en club.
[tokens] entrée=2316 sortie=164 coût=0.006272$ cumul=0.006272$
> Il existe en taille S ?
Oui, le Salève est proposé du XS au XL. Ses tours de cuisse ne se règlent pas : si vous hésitez entre deux tailles, essayez-le en boutique.
[tokens] entrée=2511 sortie=95 coût=0.005972$ cumul=0.012244$
> /reset
(nouvelle conversation)
> /quit

À bientôt sur les sentiers !
```

Le texte de chaque réponse s'affiche **au fur et à mesure** qu'il est généré. Remarque `entrée=` qui grossit au deuxième tour : c'est l'historique renvoyé.

Le module `catalogue.ts` / `catalogue.py` est **fourni** : il charge le catalogue et le met en texte (une ligne par produit). La boucle de lecture de stdin, les consignes du conseiller et l'affichage de la consommation sont fournis aussi. Ton travail : le system prompt, la réponse streamée, l'historique et les commandes.

## Cahier des charges

1. **Lancement.** Le programme se lance sans argument, avec `exercises/04-conseiller-chat/` comme dossier courant. Il lit `data/catalogue.json` **une fois**, au démarrage, et affiche une ligne d'accueil.
2. **Entrée.** Chaque ligne de stdin est un message du client (espaces de début et de fin retirés). Une invite (`> `) est affichée avant chaque saisie.
   - Une ligne vide est ignorée : aucun appel à l'API.
   - `/reset` vide l'historique et affiche une ligne qui contient « nouvelle conversation », sans appel à l'API.
   - `/quit` termine le programme avec le code **0**, sans attendre la fin de l'entrée standard.
   - La fin de l'entrée standard (Ctrl+D) termine aussi le programme avec le code 0.
3. **System prompt.** Les consignes fournies (`CONSIGNES`), puis le catalogue complet (`catalogueEnTexte` / `catalogue_en_texte`) entre les balises `<catalogue>` et `</catalogue>`. Il est construit une fois et envoyé **strictement identique** à chaque requête, y compris après `/reset` : ni date, ni compteur, ni morceau d'historique dedans.
4. **Requêtes.** Chaque question donne **une** requête : modèle `MODEL` (constante fournie : `claude-sonnet-5-5` par défaut, ou la valeur de `CLAUDE_MODEL` que pose `pnpm ex 04 --modele opus|haiku`), **streamée** (`stream: true`, via `messages.stream`), `max_tokens` de 64 000, le system prompt, et dans `messages` l'**historique complet** de la conversation en cours : chaque question précédente suivie de la réponse de l'assistant **telle que reçue** (tout `content`, blocs `thinking` compris), puis la nouvelle question. Les messages d'une requête forment donc toujours le début, à l'identique, de ceux de la requête suivante.
5. **Affichage d'une réponse.** Le texte est écrit sur stdout **au fur et à mesure** qu'il arrive, puis un retour à la ligne, puis la ligne de consommation, au format exact (fonction fournie) :
   ```
   [tokens] entrée=<input_tokens> sortie=<output_tokens> coût=<coût>$ cumul=<cumul>$
   ```
   avec l'`usage` du message final, le coût aux tarifs du modèle utilisé (table `TARIFS` fournie ; Sonnet 5.5 : 2 $ / 10 $ par million de tokens) et le cumul depuis le lancement (`/reset` ne le remet pas à zéro), 6 décimales. Cette ligne marque la fin de la réponse.
6. **Refus.** Si `stop_reason` vaut `"refusal"` : une ligne qui commence par `[refus]` sur **stderr**, pas de ligne `[tokens]`, la question est **retirée** de l'historique, et le chat continue.
7. **Erreur de l'API**, avant le flux ou **pendant** (exception du SDK) : le texte déjà affiché reste, on passe à la ligne, une ligne qui commence par `[erreur]` sur **stderr**, la question est **retirée** de l'historique, et le chat continue. L'historique ne contient jamais de question sans réponse ni de réponse incomplète.
8. **Troncature.** Si `stop_reason` vaut `"max_tokens"`, la réponse partielle est gardée dans l'historique et signalée sur stderr (rare avec 64 000 tokens de plafond).

## Vérifier

```bash
pnpm verify 04          # ou : pnpm verify 04 --py
pnpm verify 04 -v       # pour voir les requêtes successives : compare leurs messages
```

Les tests pilotent ton programme comme un client : ils écrivent des lignes sur stdin et attendent la ligne `[tokens]` (ou `[refus]` / `[erreur]`) avant d'écrire la suivante. Ils vérifient : le streaming et le catalogue dans le system, l'affichage complet du texte et la ligne de consommation, l'historique qui grossit avec la réponse complète de l'assistant, le system identique d'un tour à l'autre, `/reset`, `/quit` et la ligne vide, et le comportement sur un refus et sur une erreur en plein flux.

Puis fais relire ton code : `pnpm review 04`.

## Indices

- **Afficher sans retour à la ligne** : `process.stdout.write(morceau)` en TypeScript, `print(morceau, end="", flush=True)` en Python.
- **TypeScript** : `stream.on("text", (morceau) => …)` reçoit chaque morceau de texte ; `await stream.finalMessage()` rend le message complet (et lève l'erreur si le flux échoue).
- **Python** : `for morceau in stream.text_stream:` dans le bloc `with`, puis `stream.get_final_message()` ; une erreur en plein flux est levée pendant la boucle.
- **Retirer la question** : elle est le dernier élément de l'historique, `historique.pop()` dans les deux langages.
- **`/reset` en Python** : `historique.clear()` vide la liste existante ; `historique = []` dans une fonction créerait une variable locale (il faudrait `global`).
- L'explication d'un refus : `message.stop_details?.explanation` (TS), `message.stop_details.explanation` (Python, `stop_details` peut valoir `None`).
- Pour tester à la main sans payer : `pnpm ex 04 --mock` répond un texte générique, mais tout le reste (historique, commandes, consommation) fonctionne.

## Pour aller plus loin

- Ajoute une **fenêtre glissante** : n'envoie que les 10 derniers échanges, sans les blocs `thinking` des messages conservés (voir le cours). Vérifie avec `-v` que l'historique envoyé commence toujours par un message `user`.
- Gère **Ctrl+C pendant une réponse** : la génération s'arrête (`stream.abort()` / `stream.close()`), la question est retirée de l'historique et le chat continue. Un deuxième Ctrl+C à l'invite quitte le programme.
- Passe `output_config: { effort: "low" }` (le défaut de Sonnet 5.5 est `high`) : sur les questions simples, la réflexion disparaît et le premier mot arrive plus vite. Garde le même effort à chaque tour.
- Affiche « le conseiller réfléchit… » pendant le bloc `thinking` (événement `content_block_start`), effacé dès le premier morceau de texte.
- Ajoute une commande `/cout` qui affiche le nombre de tours et le coût moyen par tour. Lance une conversation de 15 tours et regarde `entrée=` monter : le module 08 te montrera comment le cache de prompt divise la facture de ce préfixe répété.
