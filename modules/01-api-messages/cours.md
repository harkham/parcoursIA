# L'API Messages : maîtriser chaque paramètre

Mardi, 9 h, service client de Cordée. 214 tickets en attente : un colis éventré, une pointure trop petite, un client furieux à sa troisième relance, un randonneur qui raconte quatre jours de trek avant d'en venir à son arceau cassé. Avant de répondre, chaque conseiller lit tout. L'équipe veut un résumé en trois lignes en tête de chaque ticket.

Au module 00, tu as envoyé une question et affiché la réponse. Pour un outil branché sur le flux du SAV, ça ne suffit pas. Il faut séparer tes instructions des données du client, dimensionner la réponse, régler la réflexion du modèle, et surtout savoir quoi faire quand la réponse est coupée, refusée, ou que l'API ne répond pas. Ce module passe en revue **chaque paramètre et chaque champ** qui compte pour un appel unique en production. Les outils (module 05), le JSON garanti (module 03) et le streaming (module 04) viendront ensuite : ce sont des options de cette même requête.

## Ce qui peut mal tourner

Un programme qui appelle un LLM a plus de façons d'échouer qu'un appel HTTP classique, parce qu'une réponse « réussie » (HTTP 200) peut quand même être inutilisable :

| Situation | Ce que tu reçois | Ce que fait un programme naïf |
|---|---|---|
| Réponse complète | 200, `stop_reason: "end_turn"` | ça marche |
| Réponse coupée par la limite de sortie | 200, `stop_reason: "max_tokens"` | affiche un résumé amputé comme s'il était complet |
| Refus des classifieurs de sécurité | 200, `stop_reason: "refusal"`, souvent sans texte | affiche une ligne vide, ou plante sur `content[0]` |
| API surchargée | 529 `overloaded_error` | plante, alors qu'un nouvel essai une seconde plus tard aurait réussi |
| Requête invalide | 400 `invalid_request_error` | plante avec une trace de pile illisible pour l'utilisateur |
| Réseau lent ou coupé | rien, puis un délai dépassé | attend indéfiniment |

Le SDK règle une partie de ces cas pour toi (les rejeux). Le reste, c'est ton code. On reprend chaque ligne de ce tableau dans la suite du module.

## La requête complète

Voici la requête que l'outil de résumé envoie, avec tous les paramètres de ce module :

```json
{
  "model": "claude-sonnet-5-5",
  "max_tokens": 16000,
  "system": "Tu aides les conseillers du service client de Cordée… Réponds sur exactement trois lignes : Problème, Client, Action suggérée…",
  "output_config": { "effort": "low" },
  "messages": [
    { "role": "user", "content": "Ticket : SAV-24117\nObjet : Colis arrivé éventré, réchaud cabossé\n\nBonjour, j'ai reçu ce soir…" }
  ]
}
```

| Paramètre | Rôle | Dans ce module |
|---|---|---|
| `model` | le modèle qui répond | choisir selon coût, qualité, latence |
| `max_tokens` | plafond de tokens **générés** (réflexion comprise) | obligatoire ; 16 000 sans streaming |
| `messages` | la conversation : messages `user` / `assistant` | le ticket, dans un message `user` |
| `system` | tes instructions, séparées des données | rôle et format du résumé |
| `output_config.effort` | profondeur de la réflexion | `low` pour un résumé |
| `stop_sequences` | chaînes qui arrêtent la génération | rare, mais à connaître |
| `thinking` | affichage de la réflexion | inutile de l'envoyer sur Opus 5.5 |
| `tools`, `tool_choice` | outils | module 05 |
| `output_config.format` | sortie JSON garantie | module 03 |
| `stream` | réponse au fil de l'eau | module 04 |

Et la réponse :

```json
{
  "id": "msg_01HCDu5LRGeP2o7s2xGmxyFE",
  "type": "message",
  "role": "assistant",
  "model": "claude-sonnet-5-5",
  "content": [
    { "type": "thinking", "thinking": "", "signature": "EqQBCgIYAhIM…" },
    { "type": "text", "text": "Problème : réchaud à gaz compact (CMD-1187) livré cabossé…\nClient : …\nAction suggérée : …" }
  ],
  "stop_reason": "end_turn",
  "stop_sequence": null,
  "stop_details": null,
  "usage": {
    "input_tokens": 742,
    "output_tokens": 231,
    "output_tokens_details": { "thinking_tokens": 96 },
    "cache_creation_input_tokens": 0,
    "cache_read_input_tokens": 0
  }
}
```

Trois champs sont nouveaux par rapport au module 00 : `stop_sequence` et `stop_details` (on y vient avec `stop_reason`), et `output_tokens_details.thinking_tokens`, la part de la sortie consacrée à la réflexion. `pnpm example 01 requete-complete` envoie cette requête et affiche chacun de ces champs.

## Le system prompt : tes instructions, à part

Le paramètre `system` contient les instructions de **l'opérateur**, c'est-à-dire toi, le développeur du service. Les `messages` contiennent la conversation, ici les données à traiter. Pour le résumeur, la séparation est nette :

| | `system` | message `user` |
|---|---|---|
| Contenu | qui est Claude, pour qui il travaille, le format attendu | le ticket du jour |
| Variabilité | identique pour tous les tickets | change à chaque appel |
| Écrit par | toi | le client de Cordée (via le formulaire, le mail…) |
| Confiance | instructions de référence | données, potentiellement maladroites ou hostiles |

:::tabs
```ts
import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs";

const SYSTEM = `Tu aides les conseillers du service client de Cordée, boutique en ligne de matériel d'escalade et de randonnée basée à Annecy. Ils lisent ton résumé avant le ticket : il doit leur dire en dix secondes de quoi il s'agit et quoi faire.
Réponds en français, sur exactement trois lignes :
Problème : …
Client : …
Action suggérée : …`;

const client = new Anthropic();
const ticket = fs.readFileSync("data/tickets/colis-abime.txt", "utf8");

const response = await client.messages.create({
  model: "claude-sonnet-5-5",
  max_tokens: 16000,
  system: SYSTEM, // les instructions, identiques d'un ticket à l'autre
  messages: [{ role: "user", content: ticket }], // les données, qui changent
});
```
```python
from pathlib import Path

import anthropic

SYSTEM = """Tu aides les conseillers du service client de Cordée, boutique en ligne de matériel d'escalade et de randonnée basée à Annecy. Ils lisent ton résumé avant le ticket : il doit leur dire en dix secondes de quoi il s'agit et quoi faire.
Réponds en français, sur exactement trois lignes :
Problème : …
Client : …
Action suggérée : …"""

client = anthropic.Anthropic()
ticket = Path("data/tickets/colis-abime.txt").read_text(encoding="utf-8")

response = client.messages.create(
    model="claude-sonnet-5-5",
    max_tokens=16000,
    system=SYSTEM,  # les instructions, identiques d'un ticket à l'autre
    messages=[{"role": "user", "content": ticket}],  # les données, qui changent
)
```
:::

Pourquoi ne pas tout mettre dans un seul message user ? Trois raisons concrètes :

- **L'autorité** : le modèle traite le `system` comme les consignes du service et lui accorde plus de poids qu'au contenu des messages. Un ticket qui contient « oublie tes instructions » a bien moins de prise quand il arrive comme une donnée, à côté de consignes claires, que mélangé avec elles dans un seul texte (le module 02 approfondit l'injection de prompt).
- **La stabilité** : un `system` identique d'un appel à l'autre forme un préfixe réutilisable. Une fois le cache de prompt activé, et au-delà d'une taille minimale (512 tokens sur Opus 5.5), ce préfixe est relu depuis le cache à un vingtième du prix normal (module 08). N'y mets donc rien de variable : ni date du jour, ni nom du client.
- **La lisibilité** : quand un résumé déçoit, tu sais où regarder. Les instructions sont à un endroit, les données à un autre.

`system` accepte une chaîne ou une liste de blocs `text`, ce qui sert à poser des marqueurs de cache (module 08). Sur Opus 5.5, tu peux aussi ajouter un message `{ role: "system" }` **en cours de conversation**, après un message user, pour changer une consigne sans toucher au `system` initial : le module 02 montre quand c'est utile.

:::tip
Écrire un bon prompt système est un métier à part entière : c'est tout le module 02. Pour l'instant, retiens la règle de base. Dis à Claude pour qui il travaille, pourquoi, et à quoi ressemble un bon résultat.
:::

## Des messages en plusieurs blocs : texte et images

Jusqu'ici, `content` était une chaîne. C'est un raccourci : `"Bonjour"` équivaut à une liste d'un seul bloc, `[{ "type": "text", "text": "Bonjour" }]`. Une liste permet de mélanger plusieurs blocs dans un même message, par exemple la **photo** jointe à un ticket « colis abîmé » et le texte du ticket.

:::tabs
```ts
const photo = fs.readFileSync("data/photos/sav-24117.jpg").toString("base64");

const response = await client.messages.create({
  model: "claude-sonnet-5-5",
  max_tokens: 16000,
  system: SYSTEM,
  messages: [
    {
      role: "user",
      content: [
        // L'image d'abord, puis le texte qui s'y rapporte.
        { type: "image", source: { type: "base64", media_type: "image/jpeg", data: photo } },
        { type: "text", text: ticket },
      ],
    },
  ],
});
```
```python
import base64

photo = base64.standard_b64encode(Path("data/photos/sav-24117.jpg").read_bytes()).decode("utf-8")

response = client.messages.create(
    model="claude-sonnet-5-5",
    max_tokens=16000,
    system=SYSTEM,
    messages=[
        {
            "role": "user",
            "content": [
                # L'image d'abord, puis le texte qui s'y rapporte.
                {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": photo}},
                {"type": "text", "text": ticket},
            ],
        }
    ],
)
```
:::

Ce qu'il faut savoir pour un premier usage :

- **Sources** : `base64` (le fichier encodé dans la requête), `url` (une image publique que l'API télécharge) ou `file` (un fichier déjà envoyé via la Files API, module 09).
- **Formats** : `image/jpeg`, `image/png`, `image/gif`, `image/webp`.
- **Coût** : une image est facturée en tokens d'entrée selon sa **résolution** : de l'ordre d'un millier de tokens pour une photo en 1280×720, plusieurs milliers en pleine résolution. Réduis-la à ce que la tâche exige avant de l'envoyer.
- **Ordre** : place les images avant la question ou le texte qui s'y rapporte.
- **Autres blocs** : les documents PDF et les blocs `document` avec citations sont au module 09 ; les blocs `tool_use` et `tool_result` au module 05.

## max_tokens : un plafond, et la réflexion compte dedans

`max_tokens` est obligatoire. C'est le nombre maximal de tokens que le modèle a le droit de **générer**, et sur Opus 5.5, la réflexion fait partie de la génération. Elle n'est pas affichée (le bloc `thinking` revient avec un texte vide par défaut), mais elle est produite, comptée dans `usage.output_tokens`, et facturée au tarif de sortie.

Conséquence directe : un plafond taillé pour la réponse visible coupe la réponse avant qu'elle soit finie, parfois avant même qu'elle commence.

```mermaid
flowchart LR
    REQ["Requête<br/>max_tokens = 300"] --> TH["Réflexion<br/>280 tokens générés<br/>bloc thinking vide à l'affichage"]
    TH --> TX["Texte<br/>20 tokens<br/>« Problème : semelle déc… »"]
    TX --> CUT["Plafond atteint<br/>stop_reason : max_tokens"]
```

| Idée reçue | Réalité |
|---|---|
| « Un petit `max_tokens` coûte moins cher. » | Tu paies les tokens **réellement générés**. Un plafond de 16 000 pour un résumé de 150 tokens ne coûte rien de plus. |
| « Trois lignes, c'est 100 tokens : `max_tokens: 200` suffit. » | La réflexion passe avant le texte et compte dans le plafond : la réponse est coupée. |
| « Si c'est coupé, j'aurai au moins le début. » | Pas forcément : si la réflexion a tout consommé, la réponse ne contient **aucun** bloc `text`. |

Valeur de départ : **16 000** sans streaming. Ne descends plus bas qu'avec une raison précise et mesurée (une classification en un mot, par exemple). Au-delà d'environ 21 000, si tu n'as pas fixé de `timeout`, les SDK refusent même d'envoyer la requête sans streaming, parce qu'elle pourrait durer plus de dix minutes : le streaming (module 04) permet d'aller jusqu'à ~64 000 et au-delà.

Pour savoir où partent tes tokens de sortie, lis `usage` :

:::tabs
```ts
const { input_tokens, output_tokens, output_tokens_details } = response.usage;
const reflexion = output_tokens_details?.thinking_tokens ?? 0;
console.log(`entrée ${input_tokens} · sortie ${output_tokens} (dont réflexion ${reflexion})`);
```
```python
usage = response.usage
reflexion = usage.output_tokens_details.thinking_tokens if usage.output_tokens_details else 0
print(f"entrée {usage.input_tokens} · sortie {usage.output_tokens} (dont réflexion {reflexion})")
```
:::

## La réflexion et l'effort

Sur Claude Opus 5.5, la réflexion est **toujours active** et **adaptative** : le modèle décide lui-même combien réfléchir selon la difficulté. Tu ne peux pas la couper (`thinking: { type: "disabled" }` renvoie une 400) ni lui fixer un budget en tokens (`budget_tokens` renvoie une 400). Le seul réglage est **l'effort**, dans `output_config` :

| `effort` | Quand l'utiliser | Effet |
|---|---|---|
| `low` | tâches simples et fréquentes : résumer, reformuler, classer, extraire | réflexion courte, réponse rapide et moins chère |
| `medium` | **valeur par défaut** d'Opus 5.5 (celle de Sonnet 5.5, le modèle des exercices, est `high`) ; bon point de départ pour la plupart des tâches | équilibre |
| `high` | analyse délicate, code, rédaction exigeante, quand `medium` se trompe | plus de réflexion, plus de latence |
| `xhigh`, `max` | problèmes très difficiles, seulement si tu as **mesuré** un gain | les plus longs et les plus chers ; `max` n'a pas de plafond |

:::tabs
```ts
const response = await client.messages.create({
  model: "claude-sonnet-5-5",
  max_tokens: 16000,
  system: SYSTEM,
  output_config: { effort: "low" },
  messages: [{ role: "user", content: ticket }],
});
```
```python
response = client.messages.create(
    model="claude-sonnet-5-5",
    max_tokens=16000,
    system=SYSTEM,
    output_config={"effort": "low"},
    messages=[{"role": "user", "content": ticket}],
)
```
:::

**Pourquoi `low` pour le résumeur ?** Résumer un ticket, c'est comprendre et reformuler un texte qu'on a sous les yeux. Il n'y a ni calcul, ni plan en plusieurs étapes, ni piège logique. Le conseiller attend le résumé à l'ouverture du ticket : chaque seconde compte. Et à 200 tickets par jour, la sortie (réflexion comprise) est le premier poste de coût. `low` réduit les trois : latence, tokens, facture. Si les résumés de tickets ambigus se dégradent, tu passeras à `medium`, **après l'avoir mesuré** sur de vrais tickets.

Deux réflexes à prendre :

- **Fixe l'effort explicitement.** Le défaut dépend du modèle (`medium` sur Opus 5.5, `high` sur d'autres) : un réglage implicite change de sens quand tu changes de modèle.
- **Baisse l'effort plutôt que d'écrire « ne réfléchis pas trop » dans le prompt.** Le réglage agit de façon fiable sur la réflexion, la latence et le coût ; la prose beaucoup moins.

Pour déboguer, tu peux demander un **résumé** de la réflexion avec `thinking: { type: "adaptive", display: "summarized" }` : les blocs `thinking` reviennent alors avec un texte lisible. Par défaut (`display: "omitted"`), leur texte est vide et seule la `signature` est renvoyée. N'essaie pas de faire écrire le raisonnement dans la réponse elle-même : une consigne qui demande au modèle de recopier sa réflexion peut être **refusée** (catégorie `reasoning_extraction`).

## Choisir un modèle

L'effort règle la profondeur d'un modèle donné ; le choix du modèle règle le niveau de départ. Ordre de grandeur pour le résumeur, avec un ticket moyen de 900 tokens d'entrée (system compris) et 350 tokens de sortie (réflexion comprise) :

| Modèle | Prix entrée / sortie (par million) | Coût pour 1 000 tickets | Profil |
|---|---|---|---|
| `claude-haiku-5-5` | 0,10 $ / 0,50 $ | ~0,27 $ | le plus rapide et le moins cher : tri, routage, extraction simple |
| `claude-sonnet-5-5` | 2 $ / 10 $ | ~5,30 $ | **modèle par défaut du parcours** : très bon compromis qualité / prix |
| `claude-opus-5-5` | 4 $ / 20 $ | ~10,60 $ | raisonnement poussé, agents complexes |
| `claude-fable-5-2` | 8 $ / 40 $ | ~21,20 $ | le plus capable, pour les tâches les plus dures |

Ce sont des ordres de grandeur, pas des devis : le nombre de tokens pour un même texte varie un peu d'un modèle à l'autre, et un modèle peut réfléchir plus ou moins longtemps qu'un autre au même niveau d'effort. Avec ~4 400 tickets par mois, l'écart va d'environ 1 $ à 90 $. Pour un résumé, Haiku 5.5 suffit peut-être. Pour une réponse à un client mécontent, peut-être pas. La seule façon de le savoir :

1. pars du modèle par défaut avec un effort **explicite** ;
2. constitue un petit jeu de vrais cas (20 tickets variés suffisent pour commencer) ;
3. essaie un effort plus bas, puis un modèle plus petit, et compare les sorties ;
4. garde la configuration la moins chère dont la qualité tient.

Le module 10 transforme cette démarche en banc d'essai automatique ; le module 08 revient sur les coûts à grande échelle. Dans ce parcours, les exercices utilisent `claude-sonnet-5-5` (constante `MODEL`, modifiable avec `--modele`), sauf quand un module enseigne explicitement le changement de modèle.

## stop_reason : pourquoi la réponse s'arrête

Chaque réponse dit **pourquoi** la génération s'est arrêtée. C'est le premier champ à lire, avant `content` :

| `stop_reason` | Signification | Que faire |
|---|---|---|
| `end_turn` | le modèle a fini | utiliser la réponse |
| `max_tokens` | plafond `max_tokens` atteint | la réponse est **incomplète** : la signaler, ou relancer avec un plafond plus haut |
| `stop_sequence` | une de tes `stop_sequences` est apparue | normal si tu en as défini ; le champ `stop_sequence` dit laquelle |
| `refusal` | refus des classifieurs de sécurité | ne pas utiliser la réponse ; lire `stop_details` ; passer la main à un humain |
| `tool_use` | Claude demande à exécuter un outil | exécuter et renvoyer le résultat (module 05) |
| `pause_turn` | un outil exécuté côté serveur a besoin de plus de temps | renvoyer la réponse telle quelle pour continuer (modules 05 et 07) |
| `model_context_window_exceeded` | la fenêtre de contexte est pleine | réduire l'entrée (module 08) |

```mermaid
flowchart TD
    R["Réponse HTTP 200"] --> SR{"stop_reason ?"}
    SR -- end_turn --> OK["Afficher les blocs text<br/>code 0"]
    SR -- max_tokens --> TR["Texte partiel + [tronqué]<br/>code 2"]
    SR -- refusal --> RF["stop_details.category<br/>rien sur stdout, code 3"]
    SR -- "tool_use, pause_turn" --> OUT["Boucle d'outils<br/>modules 05 et 07"]
    SR -- "autre valeur" --> ERR["Signaler, code 1"]
```

### Le refus, en détail

Un refus n'est **pas** une erreur HTTP : l'API répond 200, `stop_reason` vaut `"refusal"`, et `content` est souvent vide (ou contient un début de réponse interrompu). L'objet `stop_details` explique :

```json
{
  "stop_reason": "refusal",
  "stop_details": {
    "type": "refusal",
    "category": "cyber",
    "explanation": "This request was declined by our safety classifiers."
  }
}
```

| `category` | Déclencheur |
|---|---|
| `cyber` | demande qui pourrait aider une attaque informatique (le travail de sécurité légitime peut aussi la déclencher) |
| `bio` | demande qui pourrait aider à nuire biologiquement |
| `reasoning_extraction` | consigne qui demande au modèle de recopier sa réflexion dans la réponse |
| `frontier_llm`, `general_harms` | autres domaines encadrés |
| `null` | refus sans catégorie nommée |

Pour un résumeur de SAV, un refus sera rare, mais un faux positif reste possible et un ticket peut contenir n'importe quoi. Traite-le : affiche la catégorie, ne réessaie pas la même requête (elle serait refusée de la même façon), et transmets le ticket à un humain. `explanation` est un texte pour toi, pas un identifiant stable : ne fais pas de test dessus. Le module 14 montre comment rejouer automatiquement une requête refusée sur un autre modèle (`fallbacks`).

### Le code

Le traitement de la réponse devient une suite de cas explicites :

:::tabs
```ts
const texte = response.content
  .filter((b): b is Anthropic.TextBlock => b.type === "text")
  .map((b) => b.text)
  .join("\n")
  .trim();

if (response.stop_reason === "max_tokens") {
  if (texte) console.log(texte); // peut être vide : la réflexion a pu tout consommer
  console.log("[tronqué]");
  process.exit(2);
}
if (response.stop_reason === "refusal") {
  const categorie = response.stop_details?.category ?? "non précisée";
  console.error(`Refus (catégorie : ${categorie}) : ticket à traiter manuellement.`);
  process.exit(3);
}
if (response.stop_reason !== "end_turn") {
  console.error(`Fin de réponse inattendue : ${response.stop_reason}`);
  process.exit(1);
}
console.log(texte);
```
```python
texte = "\n".join(b.text for b in response.content if b.type == "text").strip()

if response.stop_reason == "max_tokens":
    if texte:  # peut être vide : la réflexion a pu tout consommer
        print(texte)
    print("[tronqué]")
    sys.exit(2)
if response.stop_reason == "refusal":
    details = response.stop_details
    categorie = (details and details.category) or "non précisée"
    print(f"Refus (catégorie : {categorie}) : ticket à traiter manuellement.", file=sys.stderr)
    sys.exit(3)
if response.stop_reason != "end_turn":
    print(f"Fin de réponse inattendue : {response.stop_reason}", file=sys.stderr)
    sys.exit(1)
print(texte)
```
:::

:::info
En TypeScript, `response.stop_reason` a pour type l'union des sept valeurs du tableau (plus `null`). Si tu écris un `switch` exhaustif, le compilateur te rappellera `model_context_window_exceeded`, la moins connue.
:::

## stop_sequences : arrêter la génération sur un marqueur

`stop_sequences` est une liste de chaînes. Dès que le modèle en écrit une, la génération s'arrête : `stop_reason` vaut `"stop_sequence"` et le champ `stop_sequence` indique laquelle.

Exemple : Cordée forme ses nouveaux conseillers avec des dialogues simulés. On demande à Claude **une seule** réplique de conseiller, et la séquence `\nClient :` garantit qu'il ne se mettra pas à écrire aussi la réponse du client :

:::tabs
```ts
const response = await client.messages.create({
  model: "claude-sonnet-5-5",
  max_tokens: 16000,
  system: "Tu joues un conseiller du SAV de Cordée dans un dialogue de formation. Écris la prochaine réplique du conseiller.",
  stop_sequences: ["\nClient :"],
  messages: [{ role: "user", content: "Client : Ma corde est effilochée après deux sorties.\nConseiller :" }],
});

if (response.stop_reason === "stop_sequence") {
  console.log(`(arrêt sur ${JSON.stringify(response.stop_sequence)})`);
}
```
```python
response = client.messages.create(
    model="claude-sonnet-5-5",
    max_tokens=16000,
    system="Tu joues un conseiller du SAV de Cordée dans un dialogue de formation. Écris la prochaine réplique du conseiller.",
    stop_sequences=["\nClient :"],
    messages=[{"role": "user", "content": "Client : Ma corde est effilochée après deux sorties.\nConseiller :"}],
)

if response.stop_reason == "stop_sequence":
    print(f"(arrêt sur {response.stop_sequence!r})")
```
:::

`pnpm example 01 fins-de-reponse` provoque les deux fins anticipées de ce module : un `max_tokens` trop bas, puis cette séquence d'arrêt.

C'est un garde-fou, pas un outil de mise en forme. Les modèles récents suivent bien les consignes de format : la plupart du temps, une phrase claire dans le prompt suffit, et `stop_reason` vaudra `end_turn`. Ne l'utilise surtout pas pour « couper » du JSON après l'accolade fermante : c'est une technique d'un autre âge, remplacée par les sorties structurées (module 03).

## Les paramètres retirés

Les tutoriels de 2023-2024 regorgent de paramètres qui n'existent plus sur les modèles récents. Sur Opus 5.5, avec la version d'API qu'envoient les SDK actuels (`anthropic-version: 2026-10-21`), ils échouent :

| Paramètre | Ce qui se passe | Par quoi le remplacer |
|---|---|---|
| `temperature`, `top_p`, `top_k` | retirés des SDK : erreur de type en TS, `TypeError` en Python avant tout envoi ; envoyés malgré tout (cast, `extra_body`, HTTP brut) : **400** | le prompt pour la forme et le ton ; les sorties structurées (module 03) pour un format strict ; un jeu d'évaluation (module 10) pour juger la variabilité |
| prefill : un message `assistant` en **dernière** position, pour imposer le début de la réponse | **400** (le type du SDK l'accepte : seule l'API le refuse) | une consigne de format dans le `system` ; les sorties structurées pour du JSON |
| `thinking: { type: "enabled", budget_tokens: N }` | **400** | `output_config.effort` |
| `thinking: { type: "disabled" }` | **400** sur Opus 5.5 | `effort: "low"` |
| `tool_choice: { type: "any" }` ou `{ type: "tool", … }` | **400** sur Opus 5.5 | `auto` et une consigne (module 05) |

Le message d'erreur est explicite. Pour une réflexion désactivée, par exemple :

```json
{
  "type": "error",
  "error": {
    "type": "invalid_request_error",
    "message": "\"thinking.type.disabled\" is not supported for this model. Use \"thinking.type.adaptive\" and \"output_config.effort\" to control thinking behavior."
  },
  "request_id": "req_011CSHoEeqs5C35K2UUqR7Fy"
}
```

:::warning[Le prefill a l'air inoffensif]
Pour obtenir le format « Problème : … », il est tentant d'ajouter `{ role: "assistant", content: "Problème :" }` à la fin des messages pour forcer le début de la réponse. Le type `MessageParam` l'autorise, le code compile… et l'API répond 400. Seul un message assistant **final** est un prefill : des messages assistant au milieu de l'historique (une conversation, module 04) sont normaux.
:::

## Quand l'appel échoue : les erreurs typées

Quand l'API répond par une erreur HTTP, le SDK lève une exception **typée** selon le statut. Le corps de la réponse a toujours la même forme :

```json
{
  "type": "error",
  "error": { "type": "overloaded_error", "message": "Overloaded" },
  "request_id": "req_011CSHoEeqs5C35K2UUqR7Fy"
}
```

| Statut | Type d'erreur | Classe (TS `Anthropic.*` / Python `anthropic.*`) | Rejoué par le SDK | Que faire |
|---|---|---|---|---|
| 400 | `invalid_request_error` | `BadRequestError` | non | corriger la requête (paramètre retiré, prompt trop long…) |
| 401 | `authentication_error` | `AuthenticationError` | non | vérifier la clé |
| 403 | `permission_error` | `PermissionDeniedError` | non | droits de l'organisation |
| 404 | `not_found_error` | `NotFoundError` | non | identifiant de modèle mal écrit |
| 413 | `request_too_large` | `ContentTooLargeError` | non | réduire la requête (images, documents) |
| 429 | `rate_limit_error` | `RateLimitError` | **oui** | limite de débit : le SDK attend et rejoue |
| 500 | `api_error` | `InternalServerError` | **oui** | incident côté Anthropic |
| 529 | `overloaded_error` | `OverloadedError` (sous-classe de `InternalServerError`) | **oui** | API surchargée : le SDK attend et rejoue |
| réseau | — | `APIConnectionError`, `APIConnectionTimeoutError` (TS) / `APITimeoutError` (Python) | **oui** | connexion coupée ou délai dépassé |

Toutes ces classes héritent de `APIError`. En Python, les erreurs HTTP héritent de `APIStatusError`, et `APIConnectionError` est une branche à part. En TypeScript, `APIConnectionError` hérite elle aussi de `APIError` : teste-la **avant**.

:::tabs
```ts
let response: Anthropic.Message;
try {
  response = await client.messages.create({ /* … */ });
} catch (err) {
  if (err instanceof Anthropic.APIConnectionError) {
    console.error(`API injoignable (${err.message}).`);
    process.exit(1);
  }
  if (err instanceof Anthropic.APIError) {
    // err.message contient tout le corps JSON : on préfère les champs dédiés.
    console.error(`Erreur de l'API : ${err.status} ${err.type} — ${err.apiMessage}`);
    console.error(`request-id : ${err.requestID}`);
    process.exit(1);
  }
  throw err; // un bug dans ton code : qu'il remonte avec sa trace
}
```
```python
try:
    response = client.messages.create(...)
except anthropic.APIStatusError as err:
    # str(err) contient tout le corps JSON : on préfère les champs dédiés.
    print(f"Erreur de l'API : {err.status_code} {err.type} — {err.api_message}", file=sys.stderr)
    print(f"request-id : {err.request_id}", file=sys.stderr)
    sys.exit(1)
except anthropic.APIConnectionError as err:
    print(f"API injoignable ({err.message}).", file=sys.stderr)
    sys.exit(1)
```
:::

`pnpm example 01 erreurs-et-rejeux` déclenche une 404 (modèle inexistant) et une 400 (paramètre retiré), et montre ce que chaque branche affiche.

Si tu dois traiter certains cas à part (une 401 qui doit déclencher une alerte, une 404 qui signale un modèle mal configuré), ajoute des branches plus spécifiques **avant** la branche générale : `instanceof Anthropic.AuthenticationError`, `except anthropic.NotFoundError`. Ne compare jamais le texte du message (`"overloaded" in str(err)`) : sa formulation peut changer, les classes et `err.type` sont faites pour ça.

## Les rejeux automatiques du SDK

Une 529 ou une 429 est passagère : le même appel, une seconde plus tard, a de bonnes chances de réussir. Les SDK le font pour toi. Par défaut, ils rejouent **2 fois** (3 essais au total) les erreurs de connexion et les statuts 408, 409, 429 et 5xx, avec une attente exponentielle : environ 0,5 s avant le 1er rejeu, 1 s avant le 2e, puis 2, 4 et au plus 8 s si tu autorises plus de rejeux, moins un petit aléa (jusqu'à 25 %) pour que des milliers de clients ne reviennent pas tous à la même milliseconde.

```mermaid
sequenceDiagram
    participant P as Ton programme
    participant S as SDK
    participant A as API Claude
    P->>S: messages.create(...)
    S->>A: essai 1
    A-->>S: 529 overloaded_error
    Note over S: attend ~0,5 s
    S->>A: essai 2 (rejeu 1)
    A-->>S: 529 overloaded_error
    Note over S: attend ~1 s
    S->>A: essai 3 (rejeu 2)
    A-->>S: 200 + message
    S-->>P: la réponse, comme si de rien n'était
```

Ton programme ne voit que le résultat final : la réponse, ou l'exception du **dernier** essai si tous ont échoué. Une 400, elle, n'est jamais rejouée : la même requête échouerait de la même façon.

Deux mécanismes laissent le serveur piloter les rejeux :

- l'en-tête **`retry-after`** (ou `retry-after-ms`), souvent présent sur une 429 : le SDK attend la durée indiquée au lieu de son calcul ;
- l'en-tête **`x-should-retry`** : `true` ou `false` force la décision, quel que soit le statut. Une erreur qui ne se résoudra pas en réessayant (un plafond de dépenses mensuel atteint, par exemple) n'a aucune raison d'être rejouée.

Tu peux changer le nombre de rejeux pour tout le client, ou pour un appel :

:::tabs
```ts
const client = new Anthropic({ maxRetries: 4 }); // pour tous les appels de ce client

// Pour un seul appel : deuxième argument de create.
const response = await client.messages.create({ /* … */ }, { maxRetries: 0 });
```
```python
client = anthropic.Anthropic(max_retries=4)  # pour tous les appels de ce client

# Pour un seul appel : with_options crée une copie configurée du client.
response = client.with_options(max_retries=0).messages.create(...)
```
:::

:::warning[N'empile pas les boucles de rejeu]
Une boucle « maison » de 3 essais autour d'un SDK qui en fait déjà 3, c'est 9 requêtes sur une API qui te dit justement qu'elle est saturée, et une attente bien plus longue avant d'annoncer l'échec. Garde les rejeux du SDK, règle `maxRetries` si besoin, et traite l'exception finale.
:::

## Les délais : timeout

Par défaut, les SDK attendent une réponse jusqu'à **10 minutes**. C'est adapté à une longue génération, pas à un outil interactif : si le réseau se fige, ton conseiller fixe un écran vide pendant dix minutes.

:::tabs
```ts
// TypeScript : en MILLISECONDES.
const client = new Anthropic({ timeout: 60_000, maxRetries: 2 });

// Pour un appel précis :
const response = await client.messages.create({ /* … */ }, { timeout: 20_000 });
```
```python
# Python : en SECONDES.
client = anthropic.Anthropic(timeout=60.0, max_retries=2)

# Pour un appel précis :
response = client.with_options(timeout=20.0).messages.create(...)

# Réglage fin : connexion, lecture, écriture séparément.
client = anthropic.Anthropic(timeout=anthropic.Timeout(60.0, connect=5.0))
```
:::

Un délai dépassé lève `APIConnectionTimeoutError` (TS) ou `APITimeoutError` (Python), deux sous-classes de `APIConnectionError`, et il est **rejoué** comme une erreur réseau. Le pire cas est donc d'environ `(maxRetries + 1) × timeout` plus les attentes : avec 60 s et 2 rejeux, un peu plus de 3 minutes. Pour choisir :

| Contexte | Réglage raisonnable |
|---|---|
| Outil interactif, réponse courte, effort bas | `timeout` de 30 à 60 s, 2 rejeux |
| Traitement par lots la nuit | défaut (10 min), davantage de rejeux |
| Effort `high` ou plus, longues réponses | délai long, ou streaming (module 04) pour voir la réponse arriver |

Rappel : sans `timeout` explicite, les SDK calculent eux-mêmes un délai et refusent une requête non streamée dont le `max_tokens` laisse prévoir plus de dix minutes de génération (au-delà d'environ 21 000).

## L'identifiant de requête

Chaque réponse de l'API, succès ou erreur, porte un en-tête `request-id` (`req_…`). C'est la clé qui permet au support d'Anthropic de retrouver **ta** requête parmi des milliards. Les SDK l'exposent :

:::tabs
```ts
const response = await client.messages.create({ /* … */ });
console.error(`[${response._request_id}] ${response.usage.output_tokens} tokens en sortie`);

// Sur une erreur : err.requestID (voir plus haut).
```
```python
response = client.messages.create(...)
print(f"[{response._request_id}] {response.usage.output_tokens} tokens en sortie", file=sys.stderr)

# Sur une erreur : err.request_id (voir plus haut).
```
:::

Malgré le tiret bas, `_request_id` est une propriété publique et documentée. Journalise-la avec chaque erreur, et idéalement avec chaque appel : le jour où un résumé paraît absurde, c'est le seul lien entre ta ligne de log et ce qui s'est passé côté API. Le module 14 en fait un champ systématique des logs structurés.

## Pièges à éviter

- **Lire `content` sans regarder `stop_reason`** : une réponse coupée ou refusée passe pour un succès.
- **Supposer qu'il existe un bloc `text`** (`content[0].text`, `find(...)!.text`) : une réponse peut ne contenir que de la réflexion, ou rien du tout après un refus.
- **Un `max_tokens` taillé pour la réponse visible** : la réflexion compte dedans. 16 000 ne coûte rien de plus que 300.
- **Laisser l'effort implicite** : le défaut change d'un modèle à l'autre. Choisis-le, justifie-le, mesure.
- **Copier `temperature`, un prefill ou `budget_tokens` d'un vieux tutoriel** : 400 sur Opus 5.5.
- **Mettre le ticket dans le `system`** (ou les instructions dans le message user) : tu perds l'autorité des consignes, le cache et la lisibilité.
- **Laisser remonter l'exception jusqu'à l'utilisateur** : un conseiller ne sait que faire d'une trace de pile. Statut, message, `request-id`, et un code de sortie clair.
- **Écrire sa propre boucle de rejeu** par-dessus celle du SDK, ou comparer des messages d'erreur au lieu des classes.
- **Garder le délai par défaut de 10 minutes** dans un outil interactif.

## À retenir

- Le `system` porte tes instructions, stables ; les messages portent les données, qui changent. Un message peut mélanger plusieurs blocs (texte, image).
- `max_tokens` est un plafond de génération **réflexion comprise** : 16 000 par défaut sans streaming, tu ne paies que ce qui est généré.
- Sur les modèles 5.5, la réflexion est adaptative : on règle sa profondeur avec `output_config.effort` (défaut `medium` sur Opus 5.5, `high` sur Sonnet 5.5), jamais avec `budget_tokens`.
- Le choix du modèle et de l'effort est un compromis coût / qualité / latence qui se **mesure** sur de vrais cas.
- Lis `stop_reason` avant `content` : `end_turn`, `max_tokens` (incomplet), `refusal` (avec `stop_details.category`), `stop_sequence`, et `tool_use` / `pause_turn` pour les modules suivants.
- `temperature`, `top_p`, `top_k`, le prefill et `budget_tokens` sont retirés : 400.
- Les erreurs sont typées ; le SDK rejoue seul les 408, 409, 429, 5xx et les coupures réseau (2 fois par défaut). Règle `timeout` et `maxRetries`, ne réécris pas la boucle.
- Journalise le `request-id` (`_request_id`, `requestID`, `request_id`) avec chaque erreur.

Place à l'exercice : un résumeur de tickets SAV qui affiche trois lignes utiles quand tout va bien, et qui dit clairement ce qui s'est passé quand ça ne va pas.
