# Contexte, cache et coûts : passer à l'échelle sans se ruiner

Fin du premier mois d'utilisation de Claude chez Cordée. L'assistant interne du service client plaît : les conseillers lui posent une soixantaine de questions par jour sur le manuel. La facture, elle, surprend. En regardant de près, l'explication saute aux yeux : chaque question renvoie les 5 000 tokens du manuel, payés plein tarif, pour une question de 30 tokens. Sur un mois, Cordée a payé plus de 1 200 fois la lecture du même document.

Ce module apprend à faire passer un service à l'échelle sans que la facture suive : savoir ce qu'une requête va coûter **avant** de l'envoyer, ne payer qu'une fois ce qui se répète, traiter en lot ce qui peut attendre, choisir le bon modèle et le bon effort, et garder le contexte d'un agent sous contrôle.

## La fenêtre de contexte : grande, pas gratuite

Opus 5.5 accepte jusqu'à **1 million de tokens** en entrée (et produit jusqu'à 128 000 tokens en sortie). Le manuel de Cordée, le catalogue complet, une soirée de logs : tout tient. La tentation est de tout mettre dedans et de laisser Claude trier. Trois raisons de résister :

- **Le prix** : chaque token d'entrée est facturé **à chaque appel**. L'API est sans état (module 04) : un document envoyé avec chaque question est payé à chaque question, et dans une boucle d'agent, chaque tour renvoie tout l'historique (module 07).
- **La latence** : avant d'écrire le premier mot, le modèle doit lire tout ce que tu lui envoies. Plus l'entrée est longue, plus la réponse tarde.
- **Le bruit** : plus il y a de texte sans rapport avec la question, plus le modèle doit trier pour trouver ce qui compte.

Voici ce que coûte chaque type de token sur Opus 5.5 :

| Type de token | Compteur dans `usage` | Prix par million | Par rapport à l'entrée |
|---|---|---|---|
| Entrée, plein tarif | `input_tokens` | 4 $ | 1 × |
| Écriture dans le cache (5 minutes) | `cache_creation_input_tokens` | 5 $ | 1,25 × |
| Écriture dans le cache (1 heure) | `cache_creation_input_tokens` | 8 $ | 2 × |
| Lecture du cache | `cache_read_input_tokens` | 0,20 $ | 0,05 × |
| Sortie (réflexion comprise) | `output_tokens` | 20 $ | 5 × |
| Tout, via la Batch API | les mêmes | moitié prix | 0,5 × |

Deux lignes de ce tableau font tout le module. La **lecture du cache** coûte vingt fois moins cher qu'une entrée normale : c'est le levier le plus puissant. Et la **sortie** coûte cinq fois plus cher que l'entrée : la longueur des réponses et la profondeur de réflexion comptent aussi.

## Compter avant d'envoyer : `count_tokens`

Le point d'accès `POST /v1/messages/count_tokens` reçoit les mêmes paramètres qu'un appel (modèle, `system`, `messages`, `tools`) et renvoie le nombre de tokens d'entrée **sans lancer de génération** :

```json
{
  "model": "claude-sonnet-5-5",
  "system": [{ "type": "text", "text": "Tu es l'assistant interne du service client…" }, { "type": "text", "text": "# Manuel du service client…" }],
  "messages": [{ "role": "user", "content": "Peut-on retourner une corde utilisée une fois ?" }]
}
```

```json
{ "input_tokens": 5412 }
```

Le comptage dépend du modèle : passe le modèle que tu utiliseras. Et n'utilise jamais un tokenizer d'un autre fournisseur pour estimer : il se trompe facilement de 15 à 20 % sur du texte, bien plus sur du code ou du français.

:::tabs
```ts
const { input_tokens } = await client.messages.countTokens({
  model: "claude-sonnet-5-5",
  system: SYSTEM,
  messages: [{ role: "user", content: questions[0] }],
});
const sansCache = (input_tokens * questions.length * 4) / 1_000_000; // 4 $ par million de tokens d'entrée
console.log(`${input_tokens} tokens par question : environ ${sansCache.toFixed(4)} $ d'entrée pour ${questions.length} questions`);
```
```python
input_tokens = client.messages.count_tokens(
    model="claude-sonnet-5-5",
    system=SYSTEM,
    messages=[{"role": "user", "content": questions[0]}],
).input_tokens
sans_cache = input_tokens * len(questions) * 4 / 1_000_000  # 4 $ par million de tokens d'entrée
print(f"{input_tokens} tokens par question : environ {sans_cache:.4f} $ d'entrée pour {len(questions)} questions")
```
:::

Trois usages courants :

- **estimer** le coût d'un traitement avant de le lancer (et refuser de lancer au-delà d'un seuil) ;
- **filtrer à l'entrée** : compter un document envoyé par un utilisateur, puis le tronquer, le résumer ou le refuser s'il est trop gros ;
- **comparer** deux versions d'un prompt : compte chacune et fais la différence.

Le comptage n'est qu'une estimation de l'entrée : la sortie (réflexion comprise) ne se connaît qu'après coup, dans `usage.output_tokens`. Et `count_tokens` refuse les outils serveur (recherche web…) : pour ces requêtes, lis l'entrée facturée dans le `usage` d'un vrai appel.

## Le cache de prompt : payer une fois le préfixe

### Le principe : un préfixe identique

L'API assemble chaque requête dans un ordre fixe : `tools`, puis `system`, puis `messages`. Quand tu poses un **point de cache** (`cache_control`) sur un bloc, l'API mémorise l'état du modèle après la lecture de tout ce qui précède, ce bloc compris. Si la requête suivante commence par **exactement les mêmes octets** jusqu'à ce point, elle reprend cet état au lieu de tout relire : c'est une **lecture du cache**, facturée 0,05 × le prix de l'entrée.

```mermaid
flowchart LR
    T["tools<br/>(aucun ici)"] --> S1["system, bloc 1<br/>instructions"]
    S1 --> S2["system, bloc 2<br/>le manuel<br/>cache_control"]
    S2 --> M["messages<br/>la question"]
    subgraph C["Préfixe mis en cache : identique d'une question à l'autre"]
        T
        S1
        S2
    end
    subgraph V["Partie variable : plein tarif"]
        M
    end
```

Tout repose sur une seule règle : **le cache est une correspondance de préfixe**. Un seul octet différent à la position N (un horodatage, une clé JSON dans un autre ordre, un outil en plus) et rien n'est lu à partir de N. D'où la conception : ce qui ne change jamais au début, ce qui change à la fin, le point de cache à la frontière.

### Écrire, puis lire

La première requête **écrit** le préfixe dans le cache (un peu plus cher que l'entrée normale) ; les suivantes le **lisent**, tant que l'entrée vit. Elle vit 5 minutes par défaut, et chaque lecture remet le compteur à zéro, gratuitement.

```mermaid
sequenceDiagram
    participant P as Ton programme
    participant A as API Claude
    P->>A: question 1 (system avec cache_control)
    Note over A: préfixe absent du cache :<br/>lecture complète, puis écriture
    A-->>P: usage : cache_creation 5372, input 25
    P->>A: question 2, même system
    Note over A: préfixe trouvé :<br/>reprise sans relire le manuel
    A-->>P: usage : cache_read 5372, input 31
    P->>A: question 3, moins de 5 minutes plus tard
    A-->>P: usage : cache_read 5372, input 28
    Note over P,A: chaque lecture relance les 5 minutes de l'entrée
```

Fais le calcul pour la FAQ de l'exercice : 10 questions, 5 400 tokens d'entrée chacune, dont 5 372 de préfixe commun.

| Tokens d'entrée (prix par million) | Sans cache | Avec cache |
|---|---|---|
| Question 1 | 5 400 à 4 $ | 5 372 écrits à 5 $ + 28 à 4 $ |
| Questions 2 à 10, chacune | 5 400 à 4 $ | 5 372 lus à 0,20 $ + 28 à 4 $ |
| Total de l'entrée pour les 10 questions | 0,216 $ | 0,038 $ |

L'entrée coûte **83 % de moins**. Le cache est rentable dès la **deuxième** requête : 1,25 + 0,05 = 1,30 fois le prix d'une lecture normale, contre 2 fois sans cache. Avec le cache d'une heure (`ttl: "1h"`, écriture à 2 ×), il faut au moins trois requêtes.

### Le code

Le point de cache se pose sur un **bloc** : le `system` devient une liste de blocs, et le dernier bloc du préfixe à réutiliser porte `cache_control` :

:::tabs
```ts
// Construit UNE fois : rien de variable dedans.
const SYSTEM: Anthropic.TextBlockParam[] = [
  { type: "text", text: INSTRUCTIONS },
  { type: "text", text: manuel, cache_control: { type: "ephemeral" } }, // 5 minutes ; { type: "ephemeral", ttl: "1h" } pour une heure
];

for (const question of questions) {
  // Une question après l'autre : une entrée n'est lisible qu'une fois commencée la réponse qui l'écrit.
  const response = await client.messages.create({
    model: "claude-sonnet-5-5",
    max_tokens: 16000,
    system: SYSTEM,
    messages: [{ role: "user", content: question }], // la partie variable, après le point de cache
  });
  const u = response.usage;
  console.log(`entrée=${u.input_tokens} écrits=${u.cache_creation_input_tokens ?? 0} lus=${u.cache_read_input_tokens ?? 0}`);
}
```
```python
# Construit UNE fois : rien de variable dedans.
SYSTEM: list[TextBlockParam] = [
    {"type": "text", "text": INSTRUCTIONS},
    {"type": "text", "text": manuel, "cache_control": {"type": "ephemeral"}},  # 5 minutes ; {"type": "ephemeral", "ttl": "1h"} pour une heure
]

for question in questions:
    # Une question après l'autre : une entrée n'est lisible qu'une fois commencée la réponse qui l'écrit.
    response = client.messages.create(
        model="claude-sonnet-5-5",
        max_tokens=16000,
        system=SYSTEM,
        messages=[{"role": "user", "content": question}],  # la partie variable, après le point de cache
    )
    u = response.usage
    print(f"entrée={u.input_tokens} écrits={u.cache_creation_input_tokens or 0} lus={u.cache_read_input_tokens or 0}")
```
:::

Ce qu'il faut savoir sur `cache_control` :

| Règle | Détail |
|---|---|
| Où le poser | sur n'importe quel bloc : texte du `system`, définition d'outil, bloc d'un message (`text`, `image`, `tool_use`, `tool_result`, `document`) |
| Combien | 4 points de cache au plus par requête |
| Taille minimale | 512 tokens de préfixe sur Opus 5.5 (1 024 à 4 096 sur des modèles plus anciens). En dessous, **aucune erreur** : rien n'est mis en cache, `cache_creation_input_tokens` reste à 0 |
| Durée | 5 minutes par défaut, 1 heure avec `ttl: "1h"` ; chaque lecture relance la durée |
| Portée | un cache par espace de travail (workspace) et par modèle ; jamais partagé entre organisations |

### Vérifier qu'on lit vraiment le cache

Le cache n'affiche jamais d'erreur : quand il ne marche pas, les requêtes réussissent, la facture est juste plus lourde. La seule preuve est dans `usage` :

| Champ | Ce qu'il compte |
|---|---|
| `input_tokens` | la partie **non** mise en cache, facturée plein tarif |
| `cache_creation_input_tokens` | les tokens écrits dans le cache par cette requête |
| `cache_read_input_tokens` | les tokens lus depuis le cache |

Attention au piège : `input_tokens` **ne compte pas** les tokens du cache. La taille réelle du prompt est la somme des trois. Un agent qui affiche `input_tokens: 4 000` après deux heures de travail a peut-être lu 300 000 tokens depuis le cache.

Une FAQ en bonne santé écrit le préfixe à la première question, puis le lit à chaque suivante. Si `cache_read_input_tokens` reste à zéro sur des requêtes au préfixe identique, un invalidateur est à l'œuvre. Le bon réflexe en production : un test automatique qui envoie deux fois la même requête et échoue si la seconde ne lit rien (c'est ce que fait l'exemple `sonde-cache`).

### Cache automatique ou point explicite ?

Il existe aussi un `cache_control` **à la racine** de la requête : l'API place alors le point de cache sur le dernier bloc possible, et le déplace à mesure que la conversation s'allonge.

| Situation | Le bon choix |
|---|---|
| Une conversation qui s'allonge (chat du module 04, boucle d'agent du module 07) | le cache automatique : chaque tour relit tout ce qui précède |
| Un préfixe commun suivi d'une partie unique à chaque requête (la FAQ) | un point **explicite** à la fin du préfixe. Le point automatique tomberait **après** la question : chaque requête paierait une écriture que personne ne relira |
| Une boucle d'agent avec un gros `system` | les deux : un point explicite sur le `system`, plus le cache automatique pour la suite de la conversation |

## Ce qui casse le cache sans prévenir

Un octet qui change dans le préfixe suffit. Les coupables habituels :

| Dans le préfixe | Pourquoi ça casse |
|---|---|
| `Date.now()`, `datetime.now()`, « Nous sommes le 28 novembre » dans le `system` | le préfixe change à chaque requête (ou chaque jour) |
| un identifiant de requête, de session, d'utilisateur | chaque requête, ou chaque utilisateur, a son propre préfixe |
| `JSON.stringify` d'un objet construit dans un ordre variable, `json.dumps` sans `sort_keys=True`, le parcours d'un `set` | la sérialisation n'est pas déterministe |
| des sections conditionnelles (`if (premium) system += …`) | chaque combinaison est un préfixe différent |
| une liste d'outils qui varie selon l'utilisateur ou le tour | les outils sont tout au début : rien n'est réutilisé |
| un changement de modèle | le cache est propre à chaque modèle |
| un changement de réflexion ou d'`effort` entre deux requêtes | invalide au moins le cache des messages |

La correction est toujours la même : rendre la partie variable **déterministe**, ou la déplacer **après** le point de cache, dans les messages.

:::tabs
```ts
// ✗ La date en tête du system : un nouveau préfixe chaque jour, ou à chaque appel avec l'heure.
const mauvais = [{ type: "text", text: `Nous sommes le ${new Date().toLocaleDateString("fr-FR")}.\n${INSTRUCTIONS}` }];

// ✓ Le préfixe reste figé ; l'information variable part dans le message, après le point de cache.
const response = await client.messages.create({
  model: "claude-sonnet-5-5",
  max_tokens: 16000,
  system: SYSTEM,
  messages: [{ role: "user", content: `Date du jour : ${new Date().toLocaleDateString("fr-FR")}\n\n${question}` }],
});
```
```python
from datetime import date

# ✗ La date en tête du system : un nouveau préfixe chaque jour, ou à chaque appel avec l'heure.
mauvais = [{"type": "text", "text": f"Nous sommes le {date.today():%d/%m/%Y}.\n{INSTRUCTIONS}"}]

# ✓ Le préfixe reste figé ; l'information variable part dans le message, après le point de cache.
response = client.messages.create(
    model="claude-sonnet-5-5",
    max_tokens=16000,
    system=SYSTEM,
    messages=[{"role": "user", "content": f"Date du jour : {date.today():%d/%m/%Y}\n\n{question}"}],
)
```
:::

Tout changement n'invalide pas tout. Le cache a trois étages, et un changement n'invalide que son étage et ceux qui suivent :

| Changement | Cache des outils | Cache du `system` | Cache des messages |
|---|:---:|:---:|:---:|
| Définitions d'outils (ajout, retrait, ordre) | perdu | perdu | perdu |
| Changement de modèle | perdu | perdu | perdu |
| Contenu du `system` | conservé | perdu | perdu |
| `tool_choice`, images | conservé | conservé | perdu |
| Contenu des messages | conservé | conservé | conservé jusqu'au changement |

Deux autres pièges, plus discrets :

- **Les requêtes simultanées** : une entrée de cache n'est lisible qu'une fois que la réponse qui l'écrit a **commencé**. Dix requêtes envoyées en même temps avec le même préfixe paient toutes l'écriture et n'en lisent aucune. Envoie la première, attends son premier token (ou sa réponse), puis les autres.
- **Le préfixe qu'on croit identique** : pour trouver l'octet qui change, enregistre le corps JSON de deux requêtes successives et compare-les (sur cette plateforme, `pnpm verify NN -v` affiche les requêtes). La plateforme propose aussi un diagnostic de cache côté serveur (bêta), qui indique où deux requêtes ont divergé.

### Pré-chauffer le cache

Pour un service interactif dont la première requête doit répondre vite, on peut écrire le cache **avant** l'arrivée du premier utilisateur : une requête avec `max_tokens: 0` lit le préfixe, écrit le cache et revient aussitôt, sans générer ni facturer de sortie.

:::tabs
```ts
await client.messages.create({
  model: "claude-sonnet-5-5",
  max_tokens: 0, // pas de génération : seulement la lecture du préfixe et l'écriture du cache
  system: SYSTEM, // le point de cache sur le dernier bloc partagé avec les vraies requêtes
  messages: [{ role: "user", content: "préchauffage" }], // texte quelconque, jamais répondu
});
```
```python
client.messages.create(
    model="claude-sonnet-5-5",
    max_tokens=0,  # pas de génération : seulement la lecture du préfixe et l'écriture du cache
    system=SYSTEM,  # le point de cache sur le dernier bloc partagé avec les vraies requêtes
    messages=[{"role": "user", "content": "préchauffage"}],  # texte quelconque, jamais répondu
)
```
:::

Utile au démarrage d'un service ou avant une plage d'activité ; inutile si les requêtes arrivent de toute façon moins de 5 minutes après les autres (elles entretiennent le cache seules). Envoie les mêmes réglages de réflexion et d'effort que les vraies requêtes, sans streaming : `max_tokens: 0` est refusé en streaming, avec une sortie structurée et dans un lot.

## Choisir le modèle et l'effort

On optimise un **coût par tâche réussie**, pas un prix au token. Un modèle moins cher qui se trompe coûte ses tokens, plus la reprise, plus les conséquences de l'erreur.

| Modèle | Entrée | Sortie | Pour quoi |
|---|---|---|---|
| `claude-fable-5-2` | 8 $ | 40 $ | les tâches les plus difficiles et les plus longues |
| `claude-opus-5-5` | 4 $ | 20 $ | raisonnement poussé, agents complexes |
| `claude-sonnet-5-5` | 2 $ | 10 $ | le modèle par défaut du parcours : très bon niveau, deux fois moins cher qu'Opus |
| `claude-haiku-5-5` | 0,10 $ | 0,50 $ | tâches simples et vérifiables : classer, extraire |

Sur Opus 5.5, la réflexion est toujours active et ses tokens sont facturés **en sortie**. Le réglage qui la dose est l'**effort** : `output_config: { effort: "low" | "medium" | "high" | "xhigh" | "max" }`, `medium` par défaut. Pour une question factuelle dont la réponse est dans le manuel, `low` suffit souvent ; pour une analyse, `medium` ou plus.

:::tabs
```ts
const response = await client.messages.create({
  model: "claude-sonnet-5-5",
  max_tokens: 16000,
  output_config: { effort: "low" }, // moins de réflexion, donc moins de tokens de sortie
  system: SYSTEM,
  messages: [{ role: "user", content: question }],
});
```
```python
response = client.messages.create(
    model="claude-sonnet-5-5",
    max_tokens=16000,
    output_config={"effort": "low"},  # moins de réflexion, donc moins de tokens de sortie
    system=SYSTEM,
    messages=[{"role": "user", "content": question}],
)
```
:::

La méthode, dans cet ordre :

1. d'abord les leviers **gratuits**, qui ne changent pas la qualité : cache, envoyer moins (entrée et sortie), Batch API ;
2. ensuite les **compromis**, un à la fois, **mesurés** sur un jeu d'évaluation (module 10) : baisser l'effort d'un cran, puis seulement descendre d'un modèle ;
3. garde le même effort et le même modèle pendant toute une conversation : en changer en cours de route casse le cache (et, sur Opus 5.5, le modèle suivant ne relit pas toujours la réflexion du précédent).

Le module 11 montre comment confier une sous-tâche simple à un modèle moins cher, dans un appel séparé, sans toucher à la conversation principale.

## La Batch API : moitié prix pour ce qui peut attendre

Quand personne n'attend la réponse (le traitement nocturne des avis, une évaluation du module 10, le recalcul d'un millier de fiches produits), la **Batch API** traite les requêtes de façon asynchrone, à **50 % du prix, sur tous les tokens**, cache compris : les deux remises se cumulent.

| Caractéristique | Valeur |
|---|---|
| Taille d'un lot | jusqu'à 100 000 requêtes ou 256 Mo |
| Délai | la plupart des lots finissent en moins d'une heure ; 24 heures au maximum |
| Résultats | disponibles 29 jours, **dans n'importe quel ordre** |
| Paramètres | ceux d'un appel normal, sauf `stream`, `speed`, `fallbacks` et `max_tokens: 0` |
| Limites | une requête du lot = un appel : pas de boucle d'outils à l'intérieur d'un lot ; les lectures de cache entre requêtes d'un même lot se font « au mieux » |

```mermaid
sequenceDiagram
    participant P as Ton programme
    participant A as API Batches
    P->>A: POST /v1/messages/batches<br/>requests : custom_id q01 à q10, params
    A-->>P: lot msgbatch_…, processing_status in_progress
    loop toutes les N secondes
        P->>A: GET /v1/messages/batches/msgbatch_…
        A-->>P: processing_status in_progress, puis ended
    end
    P->>A: résultats (fichier JSONL)
    A-->>P: q07, q02, q10… dans le désordre
    Note over P: ranger par custom_id,<br/>puis traiter dans l'ordre voulu
```

:::tabs
```ts
const lot = await client.messages.batches.create({
  requests: questions.map((question, i) => ({ custom_id: `q${String(i + 1).padStart(2, "0")}`, params: parametres(question) })),
});

let etat = lot;
while (etat.processing_status !== "ended") {
  await new Promise((resolve) => setTimeout(resolve, 30_000));
  etat = await client.messages.batches.retrieve(lot.id);
}

const parId = new Map<string, Anthropic.Messages.MessageBatchResult>();
for await (const ligne of await client.messages.batches.results(lot.id)) parId.set(ligne.custom_id, ligne.result);
// Puis on parcourt les questions dans l'ordre : parId.get("q01"), parId.get("q02")…
// result.type vaut "succeeded" (result.message), "errored", "canceled" ou "expired".
```
```python
lot = client.messages.batches.create(
    requests=[{"custom_id": f"q{i + 1:02d}", "params": parametres(question)} for i, question in enumerate(questions)]
)

while lot.processing_status != "ended":
    time.sleep(30)
    lot = client.messages.batches.retrieve(lot.id)

par_id = {ligne.custom_id: ligne.result for ligne in client.messages.batches.results(lot.id)}
# Puis on parcourt les questions dans l'ordre : par_id["q01"], par_id["q02"]…
# result.type vaut "succeeded" (result.message), "errored", "canceled" ou "expired".
```
:::

Un résultat `errored` de type `invalid_request` signale une requête mal formée, à corriger avant de la renvoyer ; une erreur serveur ou un résultat `expired` peut se renvoyer tel quel dans un nouveau lot. Et la Batch API ne sert jamais un utilisateur qui attend : elle échange de la latence contre de l'argent.

## Garder le contexte sous contrôle : compaction et context editing

Une conversation ou un agent qui dure finit par approcher la limite du contexte (`stop_reason: "model_context_window_exceeded"`, module 07), et son coût grimpe bien avant. Le module 04 a montré la fenêtre glissante et le résumé côté client ; le module 07 a posé les défenses d'un agent : troncature, pagination, résultats courts. L'API propose deux mécanismes de plus, en bêta, qui agissent **côté serveur**.

### La compaction

Quand l'entrée atteint un seuil (150 000 tokens par défaut), l'API **résume** le début de la conversation et renvoie un bloc `compaction` qui le remplace. Ton code n'a qu'une chose à faire : renvoyer **tout** `response.content`, bloc de compaction compris.

:::tabs
```ts
const response = await client.beta.messages.create({
  betas: ["compact-2026-01-12"],
  model: "claude-sonnet-5-5",
  max_tokens: 16000,
  messages,
  context_management: {
    edits: [{ type: "compact_20260112" }],
  },
});

// Renvoyer tout le contenu : les blocs de compaction doivent être conservés.
messages.push({ role: "assistant", content: response.content });
```
```python
response = client.beta.messages.create(
    betas=["compact-2026-01-12"],
    model="claude-sonnet-5-5",
    max_tokens=16000,
    messages=messages,
    context_management={
        "edits": [{"type": "compact_20260112"}]
    }
)

# Renvoyer tout le contenu : les blocs de compaction doivent être conservés.
messages.append({"role": "assistant", "content": response.content})
```
:::

Dans cet appel, `messages` est typé avec les types bêta (`Anthropic.Beta.BetaMessageParam[]` en TypeScript). La compaction ne rapporte que sur les sessions **longues** : sur une session courte, elle n'économise rien. Le seuil (`trigger`) et des consignes de résumé (`instructions`) se règlent dans l'objet `compact_20260112`.

### Le context editing

Plutôt que résumer, le **context editing** efface côté serveur ce qui ne sert plus : les vieux résultats d'outils (`clear_tool_uses_20250919`) ou les vieux blocs de réflexion (`clear_thinking_20251015`). La forme minimale est `edits: [{ type: "clear_tool_uses_20250919" }]` ; l'exemple ci-dessous ajoute les réglages facultatifs, tels que les décrivent les types du SDK (les valeurs sont à adapter à ton agent) :

:::tabs
```ts
const response = await client.beta.messages.create({
  betas: ["context-management-2025-06-27"],
  model: "claude-sonnet-5-5",
  max_tokens: 16000,
  tools: TOOLS,
  messages,
  context_management: {
    edits: [
      {
        type: "clear_tool_uses_20250919",
        trigger: { type: "input_tokens", value: 200_000 }, // se déclenche au-delà de ce volume d'entrée
        keep: { type: "tool_uses", value: 5 }, // garde les 5 derniers appels d'outils
        clear_at_least: { type: "input_tokens", value: 50_000 }, // n'efface que par grosses tranches
      },
    ],
  },
});
```
```python
response = client.beta.messages.create(
    betas=["context-management-2025-06-27"],
    model="claude-sonnet-5-5",
    max_tokens=16000,
    tools=TOOLS,
    messages=messages,
    context_management={
        "edits": [
            {
                "type": "clear_tool_uses_20250919",
                "trigger": {"type": "input_tokens", "value": 200_000},  # se déclenche au-delà de ce volume d'entrée
                "keep": {"type": "tool_uses", "value": 5},  # garde les 5 derniers appels d'outils
                "clear_at_least": {"type": "input_tokens", "value": 50_000},  # n'efface que par grosses tranches
            }
        ]
    },
)
```
:::

Sois lucide sur ce qu'il apporte : le context editing **libère de la place** dans la fenêtre, il n'est pas un levier d'économie. Chaque passe d'effacement réécrit la conversation mise en cache, donc casse le cache à partir de ce point : effacer à chaque tour coûte plus cher que ne rien faire. Règle le déclencheur assez haut et efface par grosses tranches (`clear_at_least`), comme ci-dessus.

:::warning[Raccourcir l'historique côté client]
Le module 04 montre deux techniques côté client : la fenêtre glissante et le résumé. Elles restent valables, à une condition sur Opus 5.5 : retirer le début de l'historique, ou modifier un message déjà envoyé, invalide les blocs `thinking` qui suivent. Une requête qui les renvoie tels quels peut recevoir une 400. Il faut donc retirer ces blocs des messages conservés (fenêtre glissante) ou repartir d'une conversation neuve qui commence par le résumé. Le prix : Claude perd ce raisonnement, et le cache repart de zéro à chaque coupe. La compaction et le context editing, faits côté serveur, n'ont pas cette contrainte.
:::

## Les leviers, par ordre d'impact

Dans l'ordre où les appliquer : d'abord les leviers gratuits, qui ne touchent pas à la qualité, puis les compromis, chacun mesuré.

| # | Levier | Type | Effet typique | Quand | Piège |
|---|---|---|---|---|---|
| 1 | **Cache de prompt** | gratuit | le plus grand : l'entrée répétée coûte 20 fois moins (Opus 5.5) | dès qu'un préfixe de plus de 512 tokens se répète en moins de 5 minutes | un invalidateur silencieux ; des requêtes simultanées |
| 2 | **Envoyer moins** | gratuit | proportionnel à ce qu'on retire | gros documents, résultats d'outils volumineux, images en pleine résolution | retirer ce dont le modèle avait besoin : il ira le chercher en plus d'appels |
| 3 | **Répondre court** | gratuit | la sortie coûte 5 fois l'entrée | réponses longues par habitude | `max_tokens` trop bas coupe la réponse : c'est un filet, pas un réglage |
| 4 | **Batch API** | gratuit (contre de la latence) | − 50 % sur tout, cache compris | traitements que personne n'attend | jamais pour un utilisateur qui attend |
| 5 | **Compaction** | gratuit sur les longues sessions | réduit la facture des sessions qui durent, rien sur les courtes | agents et conversations qui approchent du seuil | le résumé est facturé ; le context editing, lui, libère la fenêtre sans économiser |
| 6 | **Baisser l'effort** | compromis | moins de réflexion facturée | tâches simples, une fois mesurées | une baisse de qualité invisible sans évaluation |
| 7 | **Changer de modèle** | compromis | jusqu'à 40 fois moins cher entre Opus 5.5 et Haiku 5.5 | volumes importants, tâches vérifiables | le coût de la tâche ratée ; à faire en dernier, avec une évaluation |

## Pièges à éviter

- **Mettre la date, un identifiant ou la question dans le `system`** : le préfixe change, le cache ne sert jamais.
- **Croire que `cache_control` a marché** sans regarder `cache_read_input_tokens` : le cache ne signale jamais d'erreur.
- **Lire `input_tokens` comme la taille du prompt** : il exclut le cache. Le coût sans cache se calcule sur entrée + écrits + lus.
- **Un préfixe de moins de 512 tokens** sur Opus 5.5 : aucune erreur, aucun cache.
- **Envoyer en parallèle des requêtes au même préfixe** : aucune ne lit ce que les autres écrivent.
- **Le cache automatique devant une partie unique à chaque requête** : il écrit à chaque fois, ne lit jamais.
- **Changer de modèle, d'outils ou d'effort en cours de conversation** : le cache repart de zéro.
- **Lire les résultats d'un lot dans l'ordre d'arrivée** : ils arrivent dans le désordre, range-les par `custom_id`.
- **Compter sur le context editing pour économiser** : il libère la fenêtre, il casse le cache à chaque passe.

## À retenir

- La fenêtre de 1 M de tokens est une capacité, pas un budget : chaque token d'entrée est payé à chaque appel.
- `count_tokens` mesure l'entrée avant d'envoyer, sans génération, avec le même modèle et les mêmes paramètres.
- Le cache est une correspondance de **préfixe** : le stable au début, le variable à la fin, `cache_control` à la frontière. Sur Opus 5.5, écriture à 1,25 ×, lecture à 0,05 × : rentable dès la deuxième requête.
- La seule preuve que le cache marche est `usage.cache_read_input_tokens` ; `input_tokens` n'en compte que le reste.
- Date, identifiant, JSON non trié, outils ou modèle qui changent, requêtes simultanées : les ennemis silencieux du cache.
- La Batch API divise tout par deux pour ce qui peut attendre ; ses résultats se rangent par `custom_id`.
- Compaction et context editing gardent un long contexte sous contrôle ; le second libère de la place mais n'économise pas.
- D'abord les leviers gratuits (cache, envoyer et répondre moins, lots), puis l'effort, puis le modèle, toujours mesurés.

Place à l'exercice : la FAQ du manuel interne de Cordée, qui paie le manuel une fois au lieu de dix, et le prouve par un rapport chiffré.
