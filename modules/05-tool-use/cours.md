# Tool use : donner des mains à Claude

Lundi matin, service client de Cordée : 140 mails en attente, dont un sur trois pose la même question, « Où en est ma commande ? ». Pour y répondre, un conseiller ouvre le back-office, cherche la commande, copie le numéro de suivi, ouvre le site du transporteur, puis rédige. Quatre minutes par mail. Claude rédigerait la réponse en quelques secondes… s'il savait où est le colis.

Ce module t'apprend à donner à Claude des **outils** : des fonctions de ton programme qu'il peut demander à appeler. C'est la brique de base de tout agent, et le point de départ des modules 06 (concevoir de bons outils) et 07 (construire un vrai harness d'agent).

## Le problème : Claude ne sait rien de tes commandes

Pose la question telle quelle à l'API :

> « Où en est ma commande CMD-1042 ? »

Au mieux, Claude répond qu'il n'a pas accès à tes commandes. Au pire, il produit une réponse plausible et fausse. Il n'y a pas de magie : le modèle ne connaît que ce qui est dans la requête, et il **n'agit pas** de lui-même (module 00). Trois façons de lui donner l'information :

| Approche | Principe | Limite |
|---|---|---|
| Tout mettre dans le prompt | Coller toutes les commandes et expéditions dans le system prompt | Impossible à l'échelle (des milliers de commandes), payé à chaque appel, et tu envoies les données de tous les clients pour répondre à un seul |
| Pré-chercher soi-même | Ton code repère `CMD-\d{4}` avec une regex, charge la commande et l'ajoute au prompt | Marche pour le cas prévu, casse dès que la question sort du moule : deux commandes, un numéro de suivi, « ma tente n'est pas arrivée » |
| **Des outils** | Claude décide de quelles données il a besoin, ton code les lui fournit | Plusieurs allers-retours à orchestrer : c'est l'objet de ce module |

Pré-chercher reste une bonne idée quand on sait à l'avance ce qu'il faut (c'est le principe du RAG, module 09). Les outils prennent le relais quand c'est **la question** qui détermine ce qu'il faut aller chercher.

## Le principe : Claude demande, ton programme exécute

Claude n'exécute **jamais** rien. Un outil est un contrat : tu décris une fonction (son nom, ce qu'elle fait, ses arguments). Quand Claude en a besoin, il ne répond pas par un texte mais par une **demande structurée**, un bloc `tool_use`. Ton programme exécute la vraie fonction et renvoie le résultat dans un bloc `tool_result`, lors d'un **nouvel appel** à l'API.

```mermaid
sequenceDiagram
    participant C as Client Cordée
    participant P as Ton programme
    participant A as API Claude
    participant D as data/orders.json
    C->>P: « Où en est ma commande CMD-1042 ? »
    P->>A: appel 1 : messages + tools (get_order, get_shipment)
    A-->>P: stop_reason tool_use<br/>bloc tool_use get_order, order_id CMD-1042
    Note over P: Claude n'a rien exécuté :<br/>c'est une demande
    P->>D: trouverCommande("CMD-1042")
    D-->>P: la commande, en JSON
    P->>A: appel 2 : historique complet + tool_result
    A-->>P: stop_reason end_turn<br/>bloc text « Votre commande est en route… »
    P->>C: affiche la réponse
```

| Étape | Qui | Comment |
|---|---|---|
| Décrire les outils disponibles | toi | le paramètre `tools` de la requête |
| Décider d'appeler un outil et choisir les arguments | Claude | un bloc `tool_use` dans la réponse |
| Exécuter | ton programme | ta fonction, ta base de données, ton API interne |
| Renvoyer le résultat | ton programme | un bloc `tool_result` dans un message `user` |
| Formuler la réponse finale | Claude | un bloc `text` |

:::info
C'est aussi une garantie de sécurité : Claude ne touche jamais directement à tes données. Il ne peut faire que ce que tes fonctions permettent, avec les vérifications que tu y mets. Un outil `get_order` en lecture seule ne pourra jamais annuler une commande, quoi qu'écrive le client.
:::

## Définir un outil

Un outil se déclare avec trois champs :

```json
{
  "name": "get_order",
  "description": "Renvoie une commande Cordée : statut, articles, montants, numéros de suivi des colis. Utilise cet outil dès que le client cite un numéro de commande (de la forme CMD-1234).",
  "input_schema": {
    "type": "object",
    "properties": {
      "order_id": { "type": "string", "description": "Numéro de commande, par exemple CMD-1042." }
    },
    "required": ["order_id"]
  }
}
```

| Champ | Rôle | Conseil |
|---|---|---|
| `name` | identifiant de l'outil, repris dans les blocs `tool_use` | lettres, chiffres, `_` et `-`, sans espace ; un verbe et un objet : `get_order`, `search_products` |
| `description` | **le** texte que Claude lit pour décider d'appeler l'outil | dis ce que l'outil renvoie **et quand** l'utiliser |
| `input_schema` | JSON Schema des arguments | toujours `type: "object"` ; une `description` par propriété ; `required` pour ce qui est obligatoire |
| `strict` (optionnel) | garantit des arguments conformes au schéma | exige `additionalProperties: false` (voir plus bas) |

Dans le code, la liste des outils est une simple constante, envoyée **à chaque appel** :

:::tabs
```ts
import Anthropic from "@anthropic-ai/sdk";

const TOOLS: Anthropic.Tool[] = [
  {
    name: "get_order",
    description:
      "Renvoie une commande Cordée : statut, articles, montants, numéros de suivi des colis. " +
      "Utilise cet outil dès que le client cite un numéro de commande (de la forme CMD-1234).",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        order_id: { type: "string", description: "Numéro de commande, par exemple CMD-1042." },
      },
      required: ["order_id"],
      additionalProperties: false,
    },
  },
];
```
```python
from anthropic.types import ToolParam

TOOLS: list[ToolParam] = [
    {
        "name": "get_order",
        "description": (
            "Renvoie une commande Cordée : statut, articles, montants, numéros de suivi des colis. "
            "Utilise cet outil dès que le client cite un numéro de commande (de la forme CMD-1234)."
        ),
        "strict": True,
        "input_schema": {
            "type": "object",
            "properties": {
                "order_id": {"type": "string", "description": "Numéro de commande, par exemple CMD-1042."},
            },
            "required": ["order_id"],
            "additionalProperties": False,
        },
    },
]
```
:::

:::tip
« Quand l'utiliser » compte autant que « ce que ça fait ». Les modèles récents appellent leurs outils avec une certaine retenue : une description qui dit explicitement dans quel cas l'appeler (« dès que le client cite un numéro de commande ») les aide à le faire au bon moment. La conception fine des outils (nommage, granularité, erreurs, taille des résultats) fait l'objet du module 06.
:::

Les définitions d'outils font partie de l'entrée : comme le system prompt, elles sont **facturées à chaque appel**. Garde-les précises, sans roman.

## Un aller-retour, en vrai

Voici ce qui circule réellement sur le réseau (extraits simplifiés).

**Appel 1** : la question, et les outils disponibles.

```json
{
  "model": "claude-sonnet-5-5",
  "max_tokens": 16000,
  "system": "Tu es l'assistant du service client de Cordée…",
  "tools": [{ "name": "get_order", "description": "…", "strict": true, "input_schema": { "…": "…" } }],
  "messages": [{ "role": "user", "content": "Où en est ma commande CMD-1042 ?" }]
}
```

**Réponse 1** : pas de texte, une demande d'outil.

```json
{
  "role": "assistant",
  "content": [
    { "type": "thinking", "thinking": "", "signature": "EqQBCgIYAhIM…" },
    { "type": "tool_use", "id": "toolu_01A9tkXq3", "name": "get_order", "input": { "order_id": "CMD-1042" } }
  ],
  "stop_reason": "tool_use",
  "usage": { "input_tokens": 1012, "output_tokens": 96 }
}
```

Trois choses à remarquer :

- `stop_reason: "tool_use"` signifie « j'attends un résultat avant de continuer ».
- `input` est **déjà un objet** (pas une chaîne JSON à parser), conforme au schéma.
- `id` identifie cette demande précise : ta réponse devra le citer.

**Ton programme exécute** `trouverCommande("CMD-1042")` et obtient l'enregistrement de la commande.

**Appel 2** : tout l'historique, plus le résultat.

```json
{
  "model": "claude-sonnet-5-5",
  "max_tokens": 16000,
  "system": "Tu es l'assistant du service client de Cordée…",
  "tools": [{ "name": "get_order", "…": "…" }],
  "messages": [
    { "role": "user", "content": "Où en est ma commande CMD-1042 ?" },
    {
      "role": "assistant",
      "content": [
        { "type": "thinking", "thinking": "", "signature": "EqQBCgIYAhIM…" },
        { "type": "tool_use", "id": "toolu_01A9tkXq3", "name": "get_order", "input": { "order_id": "CMD-1042" } }
      ]
    },
    {
      "role": "user",
      "content": [
        {
          "type": "tool_result",
          "tool_use_id": "toolu_01A9tkXq3",
          "content": "{\"order_id\":\"CMD-1042\",\"status\":\"shipped\",\"tracking_numbers\":[\"CA-48219077\"],…}"
        }
      ]
    }
  ]
}
```

L'API est **sans état** (module 04) : elle ne se souvient ni de la question, ni de sa propre demande. C'est pour cela que l'appel 2 renvoie tout, y compris `system` et `tools`. Claude peut alors répondre (`end_turn`) ou demander un autre outil, par exemple le suivi du colis `CA-48219077` : on verra la boucle plus bas.

En code, un aller-retour unique ressemble à ceci :

:::tabs
```ts
const client = new Anthropic();
const messages: Anthropic.MessageParam[] = [{ role: "user", content: "Où en est ma commande CMD-1042 ?" }];

const response = await client.messages.create({
  model: "claude-sonnet-5-5",
  max_tokens: 16000,
  system: SYSTEM,
  tools: TOOLS,
  messages,
});

if (response.stop_reason === "tool_use") {
  // 1. La réponse de Claude, COMPLÈTE et telle quelle.
  messages.push({ role: "assistant", content: response.content });

  // 2. Un tool_result par tool_use, avec le même id.
  const resultats: Anthropic.ToolResultBlockParam[] = [];
  for (const block of response.content) {
    if (block.type !== "tool_use") continue;
    const { order_id } = block.input as { order_id: string };
    const commande = trouverCommande(order_id); // ta fonction métier
    resultats.push({ type: "tool_result", tool_use_id: block.id, content: JSON.stringify(commande) });
  }
  messages.push({ role: "user", content: resultats });

  // 3. On rappelle Claude avec l'historique complet.
  const suite = await client.messages.create({ model: "claude-sonnet-5-5", max_tokens: 16000, system: SYSTEM, tools: TOOLS, messages });
  for (const block of suite.content) if (block.type === "text") console.log(block.text);
}
```
```python
import json

import anthropic
from anthropic.types import MessageParam, ToolResultBlockParam

client = anthropic.Anthropic()
messages: list[MessageParam] = [{"role": "user", "content": "Où en est ma commande CMD-1042 ?"}]

response = client.messages.create(
    model="claude-sonnet-5-5",
    max_tokens=16000,
    system=SYSTEM,
    tools=TOOLS,
    messages=messages,
)

if response.stop_reason == "tool_use":
    # 1. La réponse de Claude, COMPLÈTE et telle quelle.
    messages.append({"role": "assistant", "content": response.content})

    # 2. Un tool_result par tool_use, avec le même id.
    resultats: list[ToolResultBlockParam] = []
    for block in response.content:
        if block.type != "tool_use":
            continue
        commande = trouver_commande(block.input["order_id"])  # ta fonction métier
        resultats.append({"type": "tool_result", "tool_use_id": block.id, "content": json.dumps(commande, ensure_ascii=False)})
    messages.append({"role": "user", "content": resultats})

    # 3. On rappelle Claude avec l'historique complet.
    suite = client.messages.create(model="claude-sonnet-5-5", max_tokens=16000, system=SYSTEM, tools=TOOLS, messages=messages)
    for block in suite.content:
        if block.type == "text":
            print(block.text)
```
:::

Le contenu d'un `tool_result` est une chaîne (le plus souvent du JSON, que Claude lit très bien) ou une liste de blocs (`text`, `image`…). Ce code a encore deux défauts : il ne gère ni l'échec de l'outil, ni le cas où Claude enchaîne plusieurs demandes. On y vient.

## Les quatre règles du renvoi

C'est ici que se nichent presque toutes les erreurs des débutants. Quatre règles, et ce qui arrive si tu les enfreins :

| Règle | Si tu l'oublies |
|---|---|
| **1.** Renvoie **tout** `response.content` comme message `assistant`, tel quel, blocs `thinking` compris (avec leur `signature`) | Sans le bloc `tool_use`, ton `tool_result` ne répond à rien : erreur 400. Sans les blocs `thinking`, Claude reprend sans le raisonnement qu'il venait de faire, et retirer ou modifier des blocs peut aussi valoir une 400 (signature invalide). |
| **2.** Un `tool_result` par `tool_use`, avec le **même** `tool_use_id`, dans le message `user` qui suit **immédiatement** | Erreur 400 : `tool_use ids were found without tool_result blocks immediately after`. |
| **3.** **Tous** les résultats d'un même tour dans **un seul** message `user`, les `tool_result` en premier (un texte éventuel après) | Un texte placé avant les résultats : erreur 400. Des résultats éclatés en plusieurs messages : Claude « apprend » dans l'historique à ne plus faire d'appels parallèles. |
| **4.** L'historique ne se réécrit pas : on **ajoute** à la fin, et `system` comme `tools` restent identiques d'un appel à l'autre | Sur Opus 5.5, chaque bloc `thinking` est lié à la conversation qui l'a produit : modifier un message déjà envoyé (ou le system, ou un outil) invalide les blocs suivants, ce qui peut valoir une 400. Et le cache de prompt (module 08) est perdu. |

:::warning[Le piège n°1 : filtrer avant de renvoyer]
Au module 00, tu as filtré `response.content` pour n'**afficher** que les blocs `text`. Pour le **renvoyer**, c'est l'inverse : on ne filtre rien. Le bloc `thinking` paraît vide (son texte n'est pas affiché par défaut), mais sa `signature` contient le raisonnement chiffré de Claude : c'est lui qui permet au modèle de reprendre exactement là où il en était.
:::

La règle 4 a une conséquence pratique : ne mets **rien de variable** dans une description d'outil ou dans le system prompt (date du jour, compteur, liste de stock en direct). Ce qui change d'un tour à l'autre va dans les messages, à la suite de l'historique.

:::info
Sur Opus 5.5, dès qu'elles dépassent une phrase ou deux, les notes que Claude écrit entre deux appels d'outils (« j'ai trouvé la commande, je regarde maintenant le colis… ») arrivent dans des blocs `thinking`, vides par défaut, plutôt qu'en `text`. Ne compte donc pas sur du texte intermédiaire : la réponse à afficher est celle du dernier tour.
:::

## Plusieurs appels dans une même réponse

Quand les demandes sont indépendantes, Claude peut en émettre plusieurs d'un coup. « Où en sont mes commandes CMD-1042 et CMD-1045 ? » donne une seule réponse avec **deux** blocs `tool_use`, chacun avec son `id`.

```mermaid
sequenceDiagram
    participant P as Ton programme
    participant A as API Claude
    P->>A: « Où en sont mes commandes CMD-1042 et CMD-1045 ? »
    A-->>P: thinking + tool_use A (CMD-1042) + tool_use B (CMD-1045)
    par exécution des deux demandes
        P->>P: get_order CMD-1042
    and
        P->>P: get_order CMD-1045
    end
    P->>A: UN SEUL message user : tool_result A, tool_result B
    A-->>P: text : point sur les deux commandes
```

Le message qui part au tour suivant contient les deux résultats, chacun relié à **son** `tool_use` :

```json
{
  "role": "user",
  "content": [
    { "type": "tool_result", "tool_use_id": "toolu_01A9tkXq3", "content": "{\"order_id\":\"CMD-1042\",\"status\":\"shipped\",…}" },
    { "type": "tool_result", "tool_use_id": "toolu_01Bc7Ne2p", "content": "{\"order_id\":\"CMD-1045\",\"status\":\"cancelled\",…}" }
  ]
}
```

Si ton code traite déjà « tous les blocs `tool_use` de la réponse » et construit **une** liste de résultats, il gère les appels parallèles sans rien de plus :

:::tabs
```ts
const appels = response.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
messages.push({ role: "assistant", content: response.content });
messages.push({ role: "user", content: appels.map(executerOutil) }); // un seul message, tous les résultats
```
```python
appels = [b for b in response.content if b.type == "tool_use"]
messages.append({"role": "assistant", "content": response.content})
messages.append({"role": "user", "content": [executer_outil(a) for a in appels]})  # un seul message, tous les résultats
```
:::

« Parallèle » décrit la **demande** : rien ne t'oblige à exécuter les outils en même temps. Ici, ce sont des lectures en mémoire, l'exécution séquentielle suffit. Pour des outils lents (appels HTTP), `Promise.all` ou `asyncio.gather` réduisent l'attente. Si tes outils ne doivent jamais s'exécuter ensemble, `tool_choice: { type: "auto", disable_parallel_tool_use: true }` limite Claude à un appel par réponse.

## Quand un outil échoue : `is_error`

Le client tape `CMD-9999`, qui n'existe pas. Trois réactions possibles de ton programme :

- **planter** : le client n'a aucune réponse ;
- renvoyer un résultat « normal » vide (`null`, `{}`) : Claude doit deviner ce que ça veut dire, et peut se tromper ;
- renvoyer un `tool_result` avec **`is_error: true`** et un message clair : Claude sait que l'outil a échoué, et pourquoi.

La qualité du message change tout, car c'est **Claude** qui le lit :

| Message d'erreur | Ce que Claude peut en faire |
|---|---|
| `Error` | rien : il s'excuse vaguement ou réessaie à l'identique |
| `404 Not Found` | deviner |
| `Aucune commande CMD-9999. Les numéros de commande ont la forme CMD-1234 : demande au client de vérifier le numéro dans son mail de confirmation.` | expliquer au client ce qui se passe et lui demander la bonne information |

Un bon message dit **ce qui n'a pas marché** et **quoi essayer ensuite**. Le schéma le plus robuste : chaque outil **lève une exception** quand il échoue, et une seule fonction transforme tout appel en `tool_result`, succès ou échec. Ainsi, aucune erreur d'outil ne peut tuer la boucle :

:::tabs
```ts
function executerOutil(appel: Anthropic.ToolUseBlock): Anthropic.ToolResultBlockParam {
  try {
    return { type: "tool_result", tool_use_id: appel.id, content: lancerOutil(appel.name, appel.input) };
  } catch (err) {
    // L'échec repart chez Claude, qui peut s'adapter (redemander le numéro au client, essayer autre chose…).
    const message = err instanceof Error ? err.message : String(err);
    return { type: "tool_result", tool_use_id: appel.id, content: message, is_error: true };
  }
}

function lancerOutil(nom: string, input: unknown): string {
  if (nom === "get_order") {
    const { order_id } = input as { order_id: string };
    const commande = trouverCommande(order_id);
    if (!commande) throw new Error(`Aucune commande ${order_id}. Les numéros ont la forme CMD-1234 : demande au client de vérifier son mail de confirmation.`);
    return JSON.stringify(commande);
  }
  throw new Error(`Outil inconnu : ${nom}.`);
}
```
```python
def executer_outil(appel: ToolUseBlock) -> ToolResultBlockParam:
    try:
        return {"type": "tool_result", "tool_use_id": appel.id, "content": lancer_outil(appel.name, appel.input)}
    except Exception as err:  # volontairement large : quelle que soit l'erreur, Claude doit en être informé
        return {"type": "tool_result", "tool_use_id": appel.id, "content": str(err), "is_error": True}


def lancer_outil(nom: str, entree: dict) -> str:
    if nom == "get_order":
        commande = trouver_commande(entree["order_id"])
        if commande is None:
            raise LookupError(f"Aucune commande {entree['order_id']}. Les numéros ont la forme CMD-1234 : demande au client de vérifier son mail de confirmation.")
        return json.dumps(commande, ensure_ascii=False)
    raise ValueError(f"Outil inconnu : {nom}.")
```
:::

:::info[Python et les accents]
Par défaut, `json.dumps` échappe tout caractère non ASCII : `"Réchaud"` devient `"Réchaud"`. Claude le comprend, mais c'est illisible dans tes logs et ça allonge le texte envoyé. Passe `ensure_ascii=False`.
:::

:::warning[Les arguments viennent du modèle]
`input` est écrit par Claude, à partir d'un texte tapé par un client : traite-le comme n'importe quelle entrée utilisateur. Ici on ne fait que lire une commande. Dès qu'un outil écrit, rembourse, supprime ou ouvre un fichier, valide chaque argument côté code : confirmation des actions sensibles au module 06, bac à sable de chemins au module 07, injection de prompt au module 14.
:::

## La boucle : tant que Claude demande des outils

Une seule question peut demander plusieurs tours : `get_order` d'abord, puis `get_shipment` avec le numéro de suivi trouvé, puis la réponse. Ton programme ne sait pas à l'avance combien de tours il faudra : c'est **`stop_reason`** qui pilote.

```mermaid
flowchart TD
    Q[Question du client] --> CALL[Appel à l'API<br/>system + tools + messages]
    CALL --> SR{stop_reason ?}
    SR -- tool_use --> CAP{Plafond de tours<br/>atteint ?}
    CAP -- non --> EXEC[Ajouter l'assistant complet<br/>Exécuter chaque tool_use<br/>Ajouter UN message de tool_result]
    EXEC --> CALL
    CAP -- oui --> PLAF[Arrêt propre<br/>sans réponse]
    SR -- end_turn --> FIN[Afficher les blocs text]
    SR -- max_tokens --> TRONC[Réponse tronquée<br/>ne rien exécuter]
    SR -- refusal --> REF[Refus<br/>passer la main à un humain]
```

| `stop_reason` | Signification | Dans la boucle |
|---|---|---|
| `tool_use` | Claude attend le résultat d'un ou plusieurs outils | exécuter, renvoyer, rappeler |
| `end_turn` | réponse terminée | afficher le texte et sortir |
| `max_tokens` | réponse coupée par la limite de sortie | **ne rien exécuter** : un `tool_use` coupé a une entrée incomplète. Signaler, ou relancer avec plus de `max_tokens` |
| `refusal` | refus des classifieurs de sécurité (`stop_details` donne la catégorie et une explication) | ne rien exécuter, transmettre à un humain |
| `pause_turn` | un **outil serveur** a besoin de plus de temps (voir plus bas) | renvoyer la réponse telle quelle pour que le serveur continue |

Remarque le piège caché dans la ligne `max_tokens` : une boucle écrite « tant qu'il y a un bloc `tool_use` dans la réponse » exécuterait un appel tronqué. Teste `stop_reason`, pas la présence d'un bloc.

Voici la boucle complète, avec un plafond de tours :

:::tabs
```ts
const MAX_TOURS = 6; // appels à l'API au maximum pour une question

async function repondre(question: string): Promise<string> {
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: question }];

  for (let tour = 1; tour <= MAX_TOURS; tour++) {
    const response = await client.messages.create({
      model: "claude-sonnet-5-5",
      max_tokens: 16000,
      system: SYSTEM,
      tools: TOOLS,
      messages,
    });

    if (response.stop_reason === "max_tokens") throw new Error("Réponse tronquée : aucun outil exécuté.");
    if (response.stop_reason === "refusal") throw new Error(`Refus : ${response.stop_details?.explanation ?? "sans explication"}`);
    if (response.stop_reason !== "tool_use") {
      // end_turn : la réponse finale.
      return response.content
        .filter((b): b is Anthropic.TextBlock => b.type === "text")
        .map((b) => b.text)
        .join("\n");
    }
    if (tour === MAX_TOURS) break; // inutile d'exécuter des outils dont personne ne lira le résultat

    messages.push({ role: "assistant", content: response.content });
    const appels = response.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
    messages.push({ role: "user", content: appels.map(executerOutil) });
  }
  throw new Error(`Plafond de ${MAX_TOURS} tours atteint sans réponse finale.`);
}
```
```python
MAX_TOURS = 6  # appels à l'API au maximum pour une question


def repondre(question: str) -> str:
    messages: list[MessageParam] = [{"role": "user", "content": question}]

    for tour in range(1, MAX_TOURS + 1):
        response = client.messages.create(
            model="claude-sonnet-5-5",
            max_tokens=16000,
            system=SYSTEM,
            tools=TOOLS,
            messages=messages,
        )

        if response.stop_reason == "max_tokens":
            raise RuntimeError("Réponse tronquée : aucun outil exécuté.")
        if response.stop_reason == "refusal":
            raison = (response.stop_details and response.stop_details.explanation) or "sans explication"
            raise RuntimeError(f"Refus : {raison}")
        if response.stop_reason != "tool_use":
            # end_turn : la réponse finale.
            return "\n".join(b.text for b in response.content if b.type == "text")
        if tour == MAX_TOURS:
            break  # inutile d'exécuter des outils dont personne ne lira le résultat

        messages.append({"role": "assistant", "content": response.content})
        appels = [b for b in response.content if b.type == "tool_use"]
        messages.append({"role": "user", "content": [executer_outil(a) for a in appels]})

    raise RuntimeError(f"Plafond de {MAX_TOURS} tours atteint sans réponse finale.")
```
:::

:::warning[Pourquoi un plafond]
Rien ne garantit que Claude s'arrête : un outil qui échoue toujours, des données contradictoires, une question ambiguë… Et chaque tour renvoie **tout** l'historique. Avec 1 000 tokens au départ et 500 de plus par tour, six tours consomment 1 000 + 1 500 + 2 000 + 2 500 + 3 000 + 3 500 = 13 500 tokens d'entrée, contre 1 000 pour un appel unique : le coût croît plus vite que le nombre de tours. Un plafond est le garde-fou minimal. Le module 07 ajoute le reste : budget de tokens, trace des étapes, garde-fous, validation humaine, et le Tool Runner du SDK qui écrit cette boucle pour toi. Le module 08 montre comment le cache de prompt fait baisser la facture de l'historique.
:::

## `strict: true` : des arguments garantis

Sans `strict`, Claude respecte le schéma presque toujours, mais ce n'est pas une garantie : un `order_id` envoyé comme nombre, un champ obligatoire oublié, une propriété inventée. Avec **`strict: true`**, l'API contraint la génération : `input` est **toujours** conforme au schéma.

Les règles du mode strict :

- `additionalProperties: false` sur **chaque** objet du schéma ;
- certaines contraintes JSON Schema ne sont pas prises en charge, comme les bornes numériques (`minimum`, `maximum`) ou les longueurs de chaîne (`minLength`, `maxLength`) : l'API répond 400. Vérifie-les dans ton code ;
- la première requête avec un nouveau schéma est un peu plus lente (le schéma est compilé, puis gardé en cache).

`strict` se marie bien avec `enum`, qui restreint un argument à une liste de valeurs :

:::tabs
```ts
const listerParStatut: Anthropic.Tool = {
  name: "list_orders_by_status",
  description: "Liste les numéros des commandes ayant un statut donné. Utilise cet outil pour les questions de pilotage (« combien de commandes en attente de paiement ? »).",
  strict: true,
  input_schema: {
    type: "object",
    properties: {
      status: {
        type: "string",
        enum: ["pending_payment", "preparing", "shipped", "partially_shipped", "delivered", "cancelled"],
        description: "Statut recherché.",
      },
    },
    required: ["status"],
    additionalProperties: false,
  },
};
```
```python
lister_par_statut: ToolParam = {
    "name": "list_orders_by_status",
    "description": "Liste les numéros des commandes ayant un statut donné. Utilise cet outil pour les questions de pilotage (« combien de commandes en attente de paiement ? »).",
    "strict": True,
    "input_schema": {
        "type": "object",
        "properties": {
            "status": {
                "type": "string",
                "enum": ["pending_payment", "preparing", "shipped", "partially_shipped", "delivered", "cancelled"],
                "description": "Statut recherché.",
            },
        },
        "required": ["status"],
        "additionalProperties": False,
    },
}
```
:::

Attention à ce que `strict` garantit : la **forme** des arguments, pas leur **sens**. `"CMD-9999"` est une chaîne parfaitement valide… pour une commande qui n'existe pas. `is_error` reste indispensable.

## `tool_choice` : laisser Claude décider

Le paramètre `tool_choice` indique si Claude peut, doit ou ne doit pas utiliser les outils :

| Valeur | Comportement | Sur Opus 5.5 et Sonnet 5.5 |
|---|---|---|
| `{ type: "auto" }` (par défaut) | Claude choisit : un ou plusieurs outils, ou une réponse directe | accepté |
| `{ type: "none" }` | outils interdits pour cet appel | accepté |
| `{ type: "any" }` | au moins un outil obligatoire | **erreur 400** |
| `{ type: "tool", name: "…" }` | cet outil obligatoire | **erreur 400** |

Tu trouveras `any` et `tool` dans beaucoup d'articles : d'autres modèles les acceptent encore, mais Opus 5.5 et Sonnet 5.5 les refusent. Pour guider Claude sans le forcer :

- une description qui dit **quand** utiliser l'outil ;
- une consigne dans le system prompt (« Vérifie toujours avec les outils avant d'affirmer quoi que ce soit sur une commande ») ;
- `strict: true` pour la forme des arguments ;
- et, si ton traitement **exige** un appel, vérifie qu'un bloc `tool_use` est bien présent et redemande sinon. Pour du simple JSON en sortie, préfère les sorties structurées du module 03.

Dans le suivi de commande, une réponse directe est parfois la bonne : « Livrez-vous en Belgique ? » ne demande aucun outil. On laisse donc `auto`, la valeur par défaut, sans même envoyer le paramètre. Pour limiter Claude à un outil par réponse :

:::tabs
```ts
const response = await client.messages.create({
  model: "claude-sonnet-5-5",
  max_tokens: 16000,
  tools: TOOLS,
  tool_choice: { type: "auto", disable_parallel_tool_use: true }, // au plus un tool_use par réponse
  messages,
});
```
```python
response = client.messages.create(
    model="claude-sonnet-5-5",
    max_tokens=16000,
    tools=TOOLS,
    tool_choice={"type": "auto", "disable_parallel_tool_use": True},  # au plus un tool_use par réponse
    messages=messages,
)
```
:::

## Outils client, outils serveur

Tout ce qui précède concerne les **outils client** : c'est ton programme qui les exécute. Il existe aussi des **outils serveur**, exécutés par Anthropic pendant la génération :

| | Outils client | Outils serveur |
|---|---|---|
| Qui exécute | ton programme | l'infrastructure d'Anthropic |
| Exemples | tes fonctions (`get_order`) ; des outils définis par Anthropic mais exécutés chez toi : `bash`, éditeur de texte, mémoire | recherche web (`web_search`), lecture de page (`web_fetch`), exécution de code |
| Déclaration | `name`, `description`, `input_schema` | `type` versionné et `name`, par exemple `{ type: "web_search_20260209", name: "web_search" }` |
| Dans la réponse | `tool_use`, auquel tu réponds par un `tool_result` | `server_tool_use` puis le bloc de résultat, **déjà dans la même réponse** |
| Facturation | tokens | tokens, plus un tarif propre à l'outil (par recherche, par exemple) |

:::tabs
```ts
const response = await client.messages.create({
  model: "claude-sonnet-5-5",
  max_tokens: 16000,
  tools: [{ type: "web_search_20260209", name: "web_search", max_uses: 3 }], // pas de type Anthropic.Tool ici
  messages: [{ role: "user", content: "Quelles normes encadrent les cordes d'escalade vendues en Europe ?" }],
});

for (const block of response.content) {
  if (block.type === "server_tool_use") console.log(`(recherche : ${JSON.stringify(block.input)})`);
  if (block.type === "text") console.log(block.text);
}
```
```python
response = client.messages.create(
    model="claude-sonnet-5-5",
    max_tokens=16000,
    tools=[{"type": "web_search_20260209", "name": "web_search", "max_uses": 3}],
    messages=[{"role": "user", "content": "Quelles normes encadrent les cordes d'escalade vendues en Europe ?"}],
)

for block in response.content:
    if block.type == "server_tool_use":
        print(f"(recherche : {block.input})")
    if block.type == "text":
        print(block.text)
```
:::

Ta boucle n'exécute rien pour un outil serveur, mais elle doit connaître `pause_turn` : quand la boucle côté serveur atteint sa limite d'itérations, la réponse s'arrête avec ce `stop_reason`. On renvoie alors la réponse **telle quelle** comme message `assistant`, sans ajouter de message « continue », et le serveur reprend où il en était. Les textes produits avec la recherche web portent des `citations` (URL et titre des sources). Outils client et serveur peuvent cohabiter dans la même requête ; le projet final P4 (veille concurrentielle) s'appuie sur la recherche web.

## Pièges à éviter

- **Filtrer `response.content` avant de le renvoyer** : renvoie tout, blocs `thinking` compris.
- **Un message `user` par résultat** : tous les `tool_result` d'un tour vont dans un seul message, en premier.
- **Piloter la boucle par la présence d'un bloc `tool_use`** : c'est `stop_reason === "tool_use"` qui compte ; sur `max_tokens`, l'entrée peut être tronquée.
- **Laisser une exception d'outil remonter** : elle tue le programme. Rattrape-la et renvoie `is_error: true` avec un message qui dit quoi faire.
- **Renvoyer `null` ou une chaîne vide** quand rien n'est trouvé : c'est une erreur, dis-le.
- **Oublier le plafond** : une boucle sans limite est une facture sans limite.
- **Réécrire l'historique ou changer `tools` en cours de route** (une date dans une description, un outil ajouté au 3e tour) : sur Opus 5.5, ça invalide le raisonnement déjà produit et le cache.
- **Copier un `tool_choice: { type: "any" }` d'un vieil article** : erreur 400 sur Opus 5.5.

## À retenir

- Claude n'exécute rien : il émet des blocs `tool_use`, ton programme exécute et répond par des `tool_result`.
- Un outil, c'est un `name`, une `description` qui dit quoi **et quand**, un `input_schema` ; `strict: true` garantit la forme des arguments.
- Renvoie tout `response.content` tel quel comme message `assistant`, puis tous les `tool_result` (même `tool_use_id`) dans **un seul** message `user`.
- L'historique ne fait que s'allonger ; `system` et `tools` restent identiques d'un appel à l'autre.
- Un échec d'outil n'est pas un plantage : `is_error: true` et un message exploitable par le modèle.
- La boucle se pilote avec `stop_reason` et s'arrête à un plafond ; `max_tokens` et `refusal` n'exécutent rien.
- Sur Opus 5.5, `tool_choice` reste `auto` (ou `none`) : on guide par les descriptions et le prompt.
- Les outils serveur (recherche web…) sont exécutés par Anthropic : tu les déclares, tu ne les exécutes pas.

Place à l'exercice : un agent qui répond aux clients de Cordée sur leurs commandes, en allant chercher lui-même la commande et le suivi du colis.
