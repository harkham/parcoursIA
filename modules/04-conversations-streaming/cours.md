# Conversations et streaming : des échanges en temps réel

Cordée veut ouvrir une fenêtre de chat sur son site : un conseiller virtuel qui connaît le catalogue et aide à choisir un baudrier, une corde, une tente. Deux exigences tombent dès le premier prototype :

1. Le client écrit « Je débute en salle, quel baudrier ? », puis « Il existe en taille S ? ». La deuxième question n'a de sens que si le conseiller **se souvient** de la première.
2. Une réponse détaillée met plusieurs secondes à être générée. Si l'écran reste vide pendant ce temps, le client croit que le site a planté. Il faut que le texte **s'affiche au fur et à mesure**, comme quelqu'un qui tape.

Ce module traite les deux : la conversation (l'historique que tu gères toi-même) et le streaming (la réponse reçue morceau par morceau). Puis ce qui arrive quand la conversation s'allonge, quand on coupe une réponse en cours, et quand une erreur tombe en pleine génération.

## L'API ne se souvient de rien

Envoie deux requêtes successives :

:::tabs
```ts
await client.messages.create({
  model: "claude-sonnet-5-5",
  max_tokens: 16000,
  messages: [{ role: "user", content: "Je débute en salle, quel baudrier me conseillez-vous ?" }],
});
const suite = await client.messages.create({
  model: "claude-sonnet-5-5",
  max_tokens: 16000,
  messages: [{ role: "user", content: "Il existe en taille S ?" }],
});
// suite : « De quel produit parlez-vous ? »
```
```python
client.messages.create(
    model="claude-sonnet-5-5",
    max_tokens=16000,
    messages=[{"role": "user", "content": "Je débute en salle, quel baudrier me conseillez-vous ?"}],
)
suite = client.messages.create(
    model="claude-sonnet-5-5",
    max_tokens=16000,
    messages=[{"role": "user", "content": "Il existe en taille S ?"}],
)
# suite : « De quel produit parlez-vous ? »
```
:::

La deuxième réponse ne sait rien de la première. L'API est **sans état** (module 00) : chaque requête est traitée seule, rien n'est conservé côté serveur entre deux appels. Une conversation, c'est donc **la liste des messages que ton programme renvoie à chaque tour** : toutes les questions du client et toutes les réponses de Claude, dans l'ordre, plus la nouvelle question à la fin.

```mermaid
sequenceDiagram
    participant C as Client
    participant P as Ton programme
    participant A as API Claude
    C->>P: « Je débute en salle, quel baudrier ? »
    P->>A: system + user 1
    A-->>P: assistant 1 (thinking + text)
    P->>C: « Le Baudrier Salève (BAU-101)… »
    C->>P: « Il existe en taille S ? »
    P->>A: system + user 1, assistant 1, user 2
    A-->>P: assistant 2
    P->>C: « Oui, il va du XS au XL. »
    C->>P: « Et des chaussons pour aller avec ? »
    P->>A: system + user 1, assistant 1, user 2, assistant 2, user 3
    Note over P,A: chaque requête renvoie TOUT : l'entrée grossit à chaque tour
```

En code, une conversation tient dans un tableau qu'on ne fait qu'allonger :

:::tabs
```ts
import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic();
const historique: Anthropic.MessageParam[] = [];

async function tour(question: string): Promise<string> {
  historique.push({ role: "user", content: question });
  const response = await client.messages.create({
    model: "claude-sonnet-5-5",
    max_tokens: 16000,
    system: SYSTEM,
    messages: historique, // TOUT l'historique, à chaque appel
  });
  historique.push({ role: "assistant", content: response.content }); // la réponse complète, telle quelle
  return response.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join("\n");
}

console.log(await tour("Je débute en salle, quel baudrier me conseillez-vous ?"));
console.log(await tour("Il existe en taille S ?")); // cette fois, Claude sait de quoi on parle
```
```python
import anthropic
from anthropic.types import MessageParam

client = anthropic.Anthropic()
historique: list[MessageParam] = []


def tour(question: str) -> str:
    historique.append({"role": "user", "content": question})
    response = client.messages.create(
        model="claude-sonnet-5-5",
        max_tokens=16000,
        system=SYSTEM,
        messages=historique,  # TOUT l'historique, à chaque appel
    )
    historique.append({"role": "assistant", "content": response.content})  # la réponse complète, telle quelle
    return "\n".join(b.text for b in response.content if b.type == "text")


print(tour("Je débute en salle, quel baudrier me conseillez-vous ?"))
print(tour("Il existe en taille S ?"))  # cette fois, Claude sait de quoi on parle
```
:::

Lance `pnpm example 04 historique` : trois tours, et le nombre de tokens d'entrée qui grimpe à chaque fois.

Conséquence directe : **c'est toi qui décides de ce dont Claude se souvient**. Vider le tableau, c'est commencer une nouvelle conversation. Retirer un message, c'est le lui faire oublier. Et rien ne t'empêche (en théorie) de réécrire l'historique… ce qu'on va justement éviter.

:::info
Une bêta de l'API, *message threads*, garde la conversation quelques minutes côté serveur pour que chaque requête n'envoie que les nouveaux messages. Elle réduit ce qui transite sur le réseau, pas la facture, et ton programme doit quand même garder sa propre copie de l'historique, la source de vérité. Le principe de ce module ne change pas.
:::

## Rôles et alternance

| Rôle | Où | Qui l'écrit | Règles |
|---|---|---|---|
| `system` | paramètre `system`, à part | toi | les consignes et le contexte stable (catalogue, ton, règles) ; le même à chaque tour |
| `user` | `messages` | le client, ou ton programme (plus tard, les résultats d'outils du module 05) | le **premier** message est toujours `user` |
| `assistant` | `messages` | Claude | tu le recopies tel que tu l'as reçu |

Les messages alternent normalement `user` / `assistant`. Deux messages consécutifs du même rôle sont acceptés : l'API les fusionne en un seul tour. Le dernier message est `user` : un dernier message `assistant` pré-rempli (« prefill ») est refusé sur Sonnet 5.5 et Opus 5.5.

Sur Sonnet 5.5 et Opus 5.5, tu peux aussi ajouter un message `{ role: "system" }` **dans** `messages`, après un message `user`, pour une consigne d'opérateur qui arrive en cours de route (« le client est authentifié, son prénom est Julie »). Il s'ajoute à la suite de l'historique au lieu de modifier le `system` du début : tout ce qui précède reste intact. On verra pourquoi c'est important.

## Renvoyer la réponse complète

Le message `assistant` de l'historique est **tout** le contenu reçu, tel quel, blocs `thinking` compris. Tu retrouveras cette règle au module 05, où elle devient vitale pour les outils.

```json
{
  "model": "claude-sonnet-5-5",
  "max_tokens": 16000,
  "system": "Tu es le conseiller vendeur de Cordée…",
  "messages": [
    { "role": "user", "content": "Je débute en salle, quel baudrier me conseillez-vous ?" },
    {
      "role": "assistant",
      "content": [
        { "type": "thinking", "thinking": "", "signature": "EqQBCgIYAhIM…" },
        { "type": "text", "text": "Le Baudrier Salève (BAU-101, 59,90 €) est idéal pour débuter : confortable et simple à régler." }
      ]
    },
    { "role": "user", "content": "Il existe en taille S ?" }
  ]
}
```

Pourquoi ne pas garder seulement le texte ? Parce que sur Sonnet 5.5, comme sur Opus 5.5, la `signature` d'un bloc `thinking` contient le raisonnement de Claude, chiffré, **et l'empreinte de la conversation qui l'a produit** : le `system`, les outils et tous les messages qui le précèdent. Quand tu renvoies l'historique, l'API vérifie que ce préfixe n'a pas changé.

| Ce que tu fais | Effet sur les blocs `thinking` déjà dans l'historique |
|---|---|
| Ajouter des messages à la fin | tout reste valide |
| Retirer le dernier échange (une question restée sans réponse, un nouvel essai) | valide |
| Changer `max_tokens`, `effort` ou d'autres paramètres hors `system` / `tools` / `messages` | valide |
| Retirer **tous** les blocs `thinking` de l'historique | accepté, mais Claude perd son raisonnement passé |
| Modifier ou supprimer un message ancien en gardant les suivants | **les blocs suivants sont invalidés** |
| Reconstruire le `system` à chaque requête (avec la date ou un compteur dedans) | **tous les blocs sont invalidés** |

Un bloc invalidé vaut une **erreur 400** (« bound to a different conversation ») sur les comptes où la vérification est appliquée, ce qui est le cas par défaut pour les comptes créés depuis le 31 août 2026. Écris ton code comme si c'était toujours le cas : un historique **qui ne fait que s'allonger**, un `system` **identique** d'un tour à l'autre.

:::warning[Le piège des exemples en ligne]
Beaucoup d'exemples en ligne stockent seulement le texte : `{ role: "assistant", content: texte }`. Ça fonctionne, mais Claude repart sans son raisonnement à chaque tour, et la compaction côté serveur (plus bas) renvoie des blocs qu'il **faut** recopier. Prends l'habitude : `content: response.content`.
:::

## Une conversation coûte de plus en plus cher

Puisque chaque tour renvoie tout l'historique, **chaque tour coûte plus cher que le précédent**. Prenons le chat de Cordée : un `system` de 3 000 tokens (consignes + catalogue), des questions de 50 tokens, des réponses de 200 tokens. Les coûts sont des estimations aux tarifs de Sonnet 5.5 (2 $ / 10 $ par million de tokens) ; sur Opus 5.5, tout est doublé.

| Tour | Tokens d'entrée de ce tour | Entrée cumulée depuis le début | Coût cumulé estimé (entrée + sortie, Sonnet 5.5) |
|---|---|---|---|
| 1 | 3 050 | 3 050 | 0,008 $ |
| 5 | 4 050 | 17 750 | 0,046 $ |
| 10 | 5 300 | 41 750 | 0,10 $ |
| 20 | 7 800 | 108 500 | 0,26 $ |
| 50 | 15 300 | 458 750 | 1,02 $ |

L'entrée d'un tour croît **linéairement** avec le nombre de tours, donc le total croît comme le **carré** : cinq fois plus de tours (50 au lieu de 10), c'est presque dix fois plus cher (1,02 $ au lieu de 0,10 $). Ce qui domine vite, c'est l'historique et le `system` relus à chaque tour, pas les réponses.

Deux leviers, dès maintenant :

- **un `system` stable** : identique au caractère près d'un tour à l'autre (pas de date, pas de compteur, pas de « nombre de messages : 7 »). C'est la condition pour que les blocs `thinking` restent valides, et pour que le **cache de prompt** du module 08 facture ce préfixe répété à une fraction du prix. Ce qui change en cours de route va dans les messages ;
- **une stratégie de mémoire** pour les conversations longues : fin de ce module.

## Le streaming : pourquoi ce n'est pas qu'un confort

Sans streaming, `messages.create` attend que **toute** la réponse soit générée avant de rendre la main. Avec la réflexion de Sonnet 5.5 et une réponse de quelques paragraphes, cela fait de longues secondes d'écran vide. En streaming, l'API envoie la réponse **au fil de la génération** : les premiers mots s'affichent dès qu'ils existent.

Le confort n'est que la moitié de l'histoire. Une requête HTTP qui reste muette pendant de longues minutes se fait couper par un proxy, un équilibreur de charge ou le réseau. Les SDK le savent : ils **refusent** d'envoyer une requête non streamée dont le `max_tokens` laisse prévoir plus de 10 minutes de génération (au-delà d'environ 21 000 tokens), avec l'erreur `Streaming is required for operations that may take longer than 10 minutes`. D'où les valeurs de départ du parcours :

| | `messages.create` | `messages.stream` |
|---|---|---|
| Premier texte visible | quand tout est fini | dès les premiers mots générés, juste après la réflexion |
| `max_tokens` conseillé | ~16 000 | ~64 000 |
| Connexion | muette jusqu'à la fin | des octets circulent en continu |
| Résultat final | le `Message` | le même `Message`, via `finalMessage()` / `get_final_message()` |
| Usage typique | traitement par lot, sortie courte (module 03) | chat, longues générations, tout ce qu'un humain regarde |

## Ce qui passe sur le fil : les événements SSE

En streaming, la réponse HTTP est un flux **SSE** (*Server-Sent Events*) : une suite d'événements texte, chacun formé d'une ligne `event:` et d'une ligne `data:` (du JSON). Voici le début d'une vraie réponse du conseiller :

```text
event: message_start
data: {"type":"message_start","message":{"id":"msg_01HkqU3ZpJvR8wQe","type":"message","role":"assistant","model":"claude-sonnet-5-5","content":[],"stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":2418,"output_tokens":1}}}

event: content_block_start
data: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":"","signature":""}}

event: ping
data: {"type":"ping"}

event: content_block_delta
data: {"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"EqQBCgIYAhIM…"}}

event: content_block_stop
data: {"type":"content_block_stop","index":0}

event: content_block_start
data: {"type":"content_block_start","index":1,"content_block":{"type":"text","text":""}}

event: content_block_delta
data: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"Pour débuter en salle, "}}

event: content_block_delta
data: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"je vous conseille le Baudrier Salève"}}

event: content_block_stop
data: {"type":"content_block_stop","index":1}

event: message_delta
data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":212}}

event: message_stop
data: {"type":"message_stop"}
```

```mermaid
flowchart TD
    MS["message_start<br/>id, modèle, usage.input_tokens"] --> B0["content_block_start index 0<br/>bloc thinking"]
    B0 --> D0["content_block_delta<br/>signature_delta"]
    D0 --> S0["content_block_stop index 0"]
    S0 --> B1["content_block_start index 1<br/>bloc text"]
    B1 --> D1["content_block_delta × N<br/>text_delta : à afficher tout de suite"]
    D1 --> S1["content_block_stop index 1"]
    S1 --> MD["message_delta<br/>stop_reason, usage.output_tokens"]
    MD --> MST["message_stop"]
```

| Événement | Ce qu'il porte | Ce que ton programme en fait |
|---|---|---|
| `message_start` | le message vide : `id`, `model`, `usage.input_tokens` | rien de visible ; tu connais déjà le coût de l'entrée |
| `content_block_start` | le type du bloc qui commence (`thinking`, `text`, `tool_use`…) et son `index` | afficher « … » pendant un bloc `thinking`, par exemple |
| `content_block_delta` | un morceau : `text_delta`, `thinking_delta`, `signature_delta`, `input_json_delta` (outils) | **afficher chaque `text_delta` immédiatement** |
| `content_block_stop` | la fin du bloc `index` | — |
| `message_delta` | `stop_reason`, `stop_details` et `usage.output_tokens` (valeur cumulée) | savoir **pourquoi** ça s'arrête |
| `message_stop` | la fin du flux | — |
| `ping` | rien | ignoré par les SDK |

Remarque le bloc `thinking` en tête : sur Sonnet 5.5 (comme sur Opus 5.5), la réflexion arrive d'abord, et son texte est vide par défaut (seule la `signature` est envoyée). Pendant cette phase, rien à afficher : c'est le bon moment pour un indicateur « le conseiller réfléchit… ». À l'effort par défaut de Sonnet 5.5 (`high`), le modèle réfléchit brièvement avant presque chaque réponse, même à un simple bonjour ; à l'effort `low`, le point de départ conseillé pour un chat, il saute la réflexion sur la plupart des demandes simples et le premier mot arrive plus vite. Choisis un effort et garde-le d'un tour à l'autre : en changer entre deux requêtes fait perdre le cache de prompt (module 08). Pour voir ces événements défiler : `pnpm example 04 evenements-sse`.

## Streamer avec le SDK : `messages.stream` et `finalMessage`

Tu n'as pas à assembler les morceaux toi-même. Le helper `messages.stream` lit le flux, reconstitue le message au fur et à mesure et te donne deux choses : le texte au fil de l'eau, et le **message final complet**, identique à ce que `messages.create` aurait renvoyé.

:::tabs
```ts
const stream = client.messages.stream({
  model: "claude-sonnet-5-5",
  max_tokens: 64000,
  system: SYSTEM,
  messages: historique,
});

// Chaque morceau de texte, dès qu'il arrive (les blocs thinking ne déclenchent pas cet événement).
stream.on("text", (morceau) => process.stdout.write(morceau));

// Attend la fin du flux : un Message complet (content avec thinking, stop_reason, usage).
const message = await stream.finalMessage();
process.stdout.write("\n");
console.log(message.stop_reason, message.usage);
```
```python
with client.messages.stream(
    model="claude-sonnet-5-5",
    max_tokens=64000,
    system=SYSTEM,
    messages=historique,
) as stream:
    # Chaque morceau de texte, dès qu'il arrive (les blocs thinking n'y figurent pas).
    for morceau in stream.text_stream:
        print(morceau, end="", flush=True)
    # Attend la fin du flux : un Message complet (content avec thinking, stop_reason, usage).
    message = stream.get_final_message()
print()
print(message.stop_reason, message.usage)
```
:::

Trois détails comptent :

- **Écris sans retour à la ligne et sans tampon** : `process.stdout.write` en TypeScript, `print(..., end="", flush=True)` en Python. Un `console.log` par morceau mettrait chaque fragment sur sa propre ligne ; un `print` sans `flush` peut garder le texte en mémoire jusqu'à la fin, et tout le bénéfice du streaming disparaît.
- **Le message final** sert à tout le reste : `stop_reason`, `usage` pour le coût, et `content` complet pour l'historique. Inutile de recoller les morceaux.
- **Itérer sur les événements** reste possible quand tu veux réagir à autre chose que le texte : `for await (const event of stream)` en TypeScript, `for event in stream` en Python (le helper Python y ajoute ses propres événements, comme `text`). Et `stream: true` passé à `messages.create` donne le flux brut, sans assemblage.

## La boucle de chat

Streaming et historique s'assemblent naturellement : on streame la réponse pour l'afficher, puis on range le message final dans l'historique.

```mermaid
flowchart TD
    L["lire une ligne sur stdin"] --> Q{"commande ?"}
    Q -- "/quit ou fin de l'entrée" --> FIN["au revoir, code 0"]
    Q -- "/reset" --> R["historique vidé"] --> L
    Q -- "ligne vide" --> L
    Q -- question --> U["ajouter le message user"]
    U --> S["messages.stream<br/>afficher chaque morceau de texte"]
    S --> E{"issue ?"}
    E -- "erreur ou refus" --> RB["retirer le message user<br/>signaler sur stderr"] --> L
    E -- "réponse complète" --> AS["ajouter TOUT message.content<br/>afficher la consommation"] --> L
```

:::tabs
```ts
async function repondre(question: string) {
  historique.push({ role: "user", content: question });
  const stream = client.messages.stream({ model: "claude-sonnet-5-5", max_tokens: 64000, system: SYSTEM, messages: historique });
  stream.on("text", (morceau) => process.stdout.write(morceau));
  const message = await stream.finalMessage();
  process.stdout.write("\n");
  historique.push({ role: "assistant", content: message.content }); // pour le tour suivant
}
```
```python
def repondre(question: str) -> None:
    historique.append({"role": "user", "content": question})
    with client.messages.stream(model="claude-sonnet-5-5", max_tokens=64000, system=SYSTEM, messages=historique) as stream:
        for morceau in stream.text_stream:
            print(morceau, end="", flush=True)
        message = stream.get_final_message()
    print()
    historique.append({"role": "assistant", "content": message.content})  # pour le tour suivant
```
:::

Il manque à ce code deux cas : la réponse qu'on interrompt, et celle qui échoue en route. Dans les deux, la règle est la même : **l'historique ne doit contenir que des échanges complets**.

`stop_reason` garde son sens en streaming. `refusal` : souvent aucun texte, rien d'utile à garder, on retire la question. `max_tokens` : la réponse est coupée ; avec 64 000 tokens de plafond c'est rare, et le texte partiel reste un message valide.

## Interrompre un flux

Le client clique sur « Stop », ou presse Ctrl+C dans un terminal : il faut arrêter la génération. Fermer la connexion suffit, l'API cesse de générer. Les tokens produits jusque-là sont facturés, pas les suivants.

:::tabs
```ts
const stream = client.messages.stream({ model: "claude-sonnet-5-5", max_tokens: 64000, messages: historique });
stream.on("text", (morceau) => process.stdout.write(morceau));
process.once("SIGINT", () => stream.abort()); // Ctrl+C pendant la réponse

try {
  const message = await stream.finalMessage();
  historique.push({ role: "assistant", content: message.content });
} catch (err) {
  if (!(err instanceof Anthropic.APIUserAbortError)) throw err;
  // finalMessage() échoue après abort(), mais l'instantané reste lisible.
  const partiel = stream.currentMessage;
  historique.pop(); // le plus simple : on oublie la question interrompue
}
```
```python
with client.messages.stream(model="claude-sonnet-5-5", max_tokens=64000, messages=historique) as stream:
    try:
        for morceau in stream.text_stream:
            print(morceau, end="", flush=True)
        message = stream.get_final_message()
        historique.append({"role": "assistant", "content": message.content})
    except KeyboardInterrupt:  # Ctrl+C pendant la réponse
        stream.close()  # ferme la connexion : la génération s'arrête
        partiel = stream.current_message_snapshot  # ce qui a été reçu
        historique.pop()  # le plus simple : on oublie la question interrompue
```
:::

:::warning[Python : `break` ne suffit pas]
Sortir de la boucle `text_stream` avec `break` arrête l'affichage, pas la génération. Si tu appelles ensuite `get_final_message()`, le SDK lit **le reste du flux** jusqu'au bout (et tu paies toute la réponse). Pour vraiment couper, appelle `stream.close()` (ou sors du bloc `with`), puis lis `stream.current_message_snapshot` ; `get_final_message()` échouerait après `close()`.
:::

Que mettre dans l'historique après une interruption ? Deux options correctes :

- **retirer la question** : la conversation reprend comme si elle n'avait pas été posée (le plus simple) ;
- **garder la réponse partielle** sous la forme d'un message `assistant` qui ne contient qu'un bloc `text` avec le texte reçu, pour que Claude sache où il en était. Retirer le bloc `thinking` de ce **dernier** message est permis.

Lance `pnpm example 04 interrompre` : la réponse est coupée au 60e caractère.

## Les erreurs en plein flux

Une erreur peut survenir à deux moments.

**Avant le flux** : la requête est refusée d'emblée (400 pour une requête invalide, 429 pour une limite de débit, 529 pour une surcharge). C'est une réponse HTTP d'erreur ordinaire, que le SDK traite comme pour `messages.create` : nouvelles tentatives automatiques sur 429 et 5xx (module 01), puis une exception typée.

**Pendant le flux** : le serveur a déjà répondu `200` et envoyé une partie du texte, puis la génération échoue (surcharge, incident). L'erreur arrive alors comme un **événement** du flux :

```text
event: content_block_delta
data: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"Je regarde le catalogue pour vous, un inst"}}

event: error
data: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}
```

Le SDK lève une exception en pleine lecture : `Anthropic.APIError` en TypeScript (sans code HTTP, puisque l'erreur n'en a pas), `anthropic.APIStatusError` en Python (avec le statut… `200` de la réponse). Il **ne rejoue pas** automatiquement : une partie de la réponse a déjà été affichée, c'est à toi de décider. Dans un chat, le plus sain :

1. terminer proprement la ligne commencée et signaler l'incident au client ;
2. **retirer la question de l'historique** : une réponse à moitié écrite n'a rien à y faire ;
3. laisser le client reposer sa question (ou la rejouer une fois automatiquement).

:::tabs
```ts
historique.push({ role: "user", content: question });
try {
  const stream = client.messages.stream({ model: "claude-sonnet-5-5", max_tokens: 64000, system: SYSTEM, messages: historique });
  stream.on("text", (morceau) => process.stdout.write(morceau));
  const message = await stream.finalMessage();
  historique.push({ role: "assistant", content: message.content });
} catch (err) {
  historique.pop(); // la question repart de l'historique : aucun échange incomplet
  process.stdout.write("\n");
  if (!(err instanceof Anthropic.APIError)) throw err;
  console.error(`[erreur] ${err.message} : vous pouvez reposer votre question.`);
}
```
```python
historique.append({"role": "user", "content": question})
try:
    with client.messages.stream(model="claude-sonnet-5-5", max_tokens=64000, system=SYSTEM, messages=historique) as stream:
        for morceau in stream.text_stream:
            print(morceau, end="", flush=True)
        message = stream.get_final_message()
    historique.append({"role": "assistant", "content": message.content})
except anthropic.APIError as err:
    historique.pop()  # la question repart de l'historique : aucun échange incomplet
    print()
    print(f"[erreur] {err.message} : vous pouvez reposer votre question.", file=sys.stderr)
```
:::

Retirer le dernier message `user` ne touche à aucun bloc `thinking` existant : l'historique reste valide.

## Garder une longue conversation sous contrôle

Une conversation de 300 tours finit par coûter cher, puis par dépasser la fenêtre de contexte (un million de tokens). Trois stratégies, de la plus simple à la plus confortable :

| Stratégie | Principe | Ce qu'on perd | Sur Sonnet 5.5 et Opus 5.5 |
|---|---|---|---|
| **Fenêtre glissante** | ne renvoyer que les N derniers échanges | tout ce qui est plus ancien, d'un coup | retirer le début de l'historique invalide les blocs `thinking` restants : retire-les aussi |
| **Résumé** | quand l'historique devient long, demander à Claude un résumé, puis repartir d'une conversation neuve qui commence par ce résumé | les détails non retenus par le résumé | conversation neuve : aucun bloc ancien à invalider |
| **Compaction côté serveur** (bêta) | l'API résume elle-même l'historique quand l'entrée dépasse un seuil (150 000 tokens par défaut) et renvoie un bloc `compaction` | idem, mais c'est l'API qui choisit | prévu pour : ne compte pas comme une modification |

La fenêtre glissante s'écrit en quelques lignes. Coupe toujours **entre deux échanges** (l'historique doit commencer par un message `user`) et retire les blocs `thinking` des messages conservés :

:::tabs
```ts
function fenetreGlissante(historique: Anthropic.MessageParam[], maxEchanges: number): Anthropic.MessageParam[] {
  if (historique.length <= 2 * maxEchanges) return historique;
  // Les 2 × N derniers messages : N paires user/assistant, la première est un user.
  return historique.slice(-2 * maxEchanges).map((m) =>
    m.role === "assistant" && Array.isArray(m.content)
      ? { ...m, content: m.content.filter((b) => b.type !== "thinking" && b.type !== "redacted_thinking") }
      : m,
  );
}
```
```python
def fenetre_glissante(historique: list[MessageParam], max_echanges: int) -> list[MessageParam]:
    if len(historique) <= 2 * max_echanges:
        return historique
    # Les 2 × N derniers messages : N paires user/assistant, la première est un user.
    garde = []
    for m in historique[-2 * max_echanges :]:
        if m["role"] == "assistant" and isinstance(m["content"], list):
            m = {**m, "content": [b for b in m["content"] if b.type not in ("thinking", "redacted_thinking")]}
        garde.append(m)
    return garde
```
:::

Appelle-la sur la copie envoyée à l'API, avant la nouvelle question, et garde l'historique complet de ton côté si tu veux l'archiver. Tant que la fenêtre ne glisse pas, l'historique est renvoyé intact, blocs `thinking` compris.

Le **résumé** suit le même esprit : un appel à part (« Résume cette conversation : besoins du client, produits déjà proposés, décisions prises »), puis un nouvel historique `[{ role: "user", content: "Résumé de la conversation jusqu'ici : … Nouvelle question : …" }]`.

La **compaction côté serveur** est une option de la requête (bêta `compact-2026-01-12`, `context_management: { edits: [{ type: "compact_20260112" }] }`). Elle renvoie dans `response.content` un bloc `compaction` qu'il faut recopier dans l'historique : encore une raison de toujours renvoyer `response.content` en entier. Le module 08 la détaille, avec le cache de prompt qui rend l'historique beaucoup moins cher.

## Pièges à éviter

- **Oublier l'historique** : chaque requête ne contient que la dernière question, et Claude « oublie » tout. L'API est sans état.
- **Ne garder que le texte de la réponse** : renvoie `response.content` complet, blocs `thinking` compris.
- **Réécrire l'historique** (modifier un ancien message, insérer un rappel puis le retirer) : sur Sonnet 5.5 et Opus 5.5, les blocs `thinking` suivants deviennent invalides (erreur 400).
- **Un `system` qui change à chaque tour** (date, compteur, état) : même effet, et le cache de prompt ne sert plus. Mets ce qui change dans les messages.
- **`console.log` par morceau, ou `print` sans `flush=True`** : le streaming ne se voit plus.
- **Garder une réponse incomplète** après une erreur en plein flux ou un refus : retire la question, l'historique ne doit contenir que des échanges complets.
- **`break` sans `close()` en Python** : la génération continue et tu la paies.
- **Un `max_tokens` de 64 000 sans streaming** : le SDK refuse la requête (« Streaming is required… »).
- **Une fenêtre glissante qui coupe au milieu d'un échange**, ou qui garde les blocs `thinking` : l'historique doit commencer par un `user`, et les anciens blocs `thinking` ne sont plus valides une fois le début retiré.

## À retenir

- L'API est sans état : une conversation est **la liste des messages** que tu renvoies à chaque tour, réponse complète de l'assistant comprise.
- Premier message `user`, rôles alternés, `system` à part et **identique** à chaque tour ; un historique qui ne fait **que s'allonger**.
- Chaque tour relit tout l'historique : le coût total croît comme le carré du nombre de tours.
- Le streaming affiche la réponse au fil de l'eau et évite les coupures des longues requêtes : `messages.stream` + `finalMessage()` / `get_final_message()`, avec ~64 000 de `max_tokens`.
- Le flux SSE : `message_start`, des blocs (`content_block_start` / `delta` / `stop`), `message_delta` (`stop_reason`, usage), `message_stop`.
- Interrompre : `abort()` en TypeScript, `close()` en Python ; après une interruption, une erreur en plein flux ou un refus, **retire la question** de l'historique.
- Pour les longues conversations : fenêtre glissante (sans les anciens blocs `thinking`), résumé, ou compaction côté serveur (module 08).

Place à l'exercice : le conseiller vendeur de Cordée, un chat en ligne de commande qui connaît le catalogue, streame ses réponses et garde le fil de la conversation.
