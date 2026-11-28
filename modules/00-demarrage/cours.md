# Démarrage : ton premier appel à Claude

Bienvenue ! Ce parcours a un seul but : qu'à la fin tu saches **concevoir, coder, tester et mettre en production n'importe quel service IA** avec l'API Claude, sans tutoriel sous les yeux.

On avance toujours de la même façon :

1. **Le cours** explique le concept, avec des schémas et du code dans les deux langages (TypeScript et Python, choisis avec le sélecteur en haut).
2. **Les exemples** sont des programmes complets que tu peux lancer (`pnpm example …`).
3. **L'exercice** te donne un objectif concret : un vrai petit service à construire. Des tests automatiques vérifient ton travail, puis un correcteur IA relit ton code.

## Le fil rouge : Cordée

Tous les exercices se passent chez **Cordée**, une boutique en ligne (fictive) de matériel d'escalade et de randonnée basée à Annecy. Elle a 40 salariés, un site e-commerce, un service client débordé, des serveurs qui produisent des logs, une documentation interne mal rangée… bref, tout ce qu'il faut pour construire des services IA utiles :

- un outil qui **trie la boîte mail** du service client ;
- un **agent qui enquête dans les logs** quand le site plante ;
- un **assistant RH** qui répond à partir de la documentation interne ;
- un **serveur MCP** qui donne à Claude l'accès au catalogue ;
- un **service HTTP de modération** des avis clients ;
- et d'autres que tu inventeras toi-même dans les projets finaux.

## Ce qu'est (vraiment) un LLM, côté développeur

Pas besoin de théorie pour construire des services, mais quatre faits conditionnent tout ce que tu vas écrire :

| Fait | Conséquence pour ton code |
|---|---|
| Le modèle lit et écrit des **tokens** (~¾ de mot en français, ~4 caractères). | Tu paies au token, en entrée **et** en sortie. Les limites (`max_tokens`, fenêtre de contexte) sont en tokens. |
| L'API est **sans état** (*stateless*). | Le modèle ne se souvient de rien entre deux appels : c'est **toi** qui renvoies l'historique à chaque fois (module 04). |
| La sortie est **générée**, pas calculée. | Elle peut varier d'un appel à l'autre et doit être **vérifiée** (format, cohérence) avant d'être utilisée. |
| Le modèle **n'agit pas** de lui-même. | Pour qu'il lise un fichier ou interroge une base, ton programme lui donne des **outils** et exécute ses demandes (modules 05 à 07). |

## L'API Claude en un schéma

Tout passe par **un seul endpoint** : `POST https://api.anthropic.com/v1/messages`. Les outils, les sorties JSON, le streaming… ne sont que des options de cette même requête.

```mermaid
sequenceDiagram
    participant P as Ton programme
    participant S as SDK (TS / Python)
    participant A as API Claude
    P->>S: client.messages.create({ model, max_tokens, messages })
    S->>A: POST /v1/messages (JSON + clé API)
    A-->>S: 200 { content, stop_reason, usage }
    S-->>P: objet Message typé
```

Le **SDK officiel** (`@anthropic-ai/sdk` en TypeScript, `anthropic` en Python) construit la requête HTTP, ajoute les en-têtes, gère les erreurs et les nouvelles tentatives automatiques, et te renvoie des objets typés. On l'utilise partout dans ce parcours.

## Étape 1 — Obtenir et ranger sa clé API

1. Crée un compte sur la console Claude (`platform.claude.com`), ajoute quelques euros de crédit, puis crée une clé dans **API Keys**.
2. À la racine du projet : `cp .env.example .env`, puis colle ta clé dans `.env` :

```bash
ANTHROPIC_API_KEY=sk-ant-api03-...
```

:::warning
**Une clé API = ta carte bancaire.** Elle ne doit jamais apparaître dans le code, dans un commit, dans une capture d'écran ou dans un message. Le fichier `.env` est dans `.gitignore`. Si une clé fuit : révoque-la immédiatement dans la console.
:::

Le SDK lit automatiquement la variable d'environnement `ANTHROPIC_API_KEY`. Tu n'as donc **jamais** besoin d'écrire la clé dans ton code : `new Anthropic()` / `anthropic.Anthropic()` suffit. Les commandes de la plateforme (`pnpm ex`, `pnpm example`) chargent `.env` pour toi.

## Étape 2 — Installer l'environnement

Une seule fois, à la racine du projet :

```bash
pnpm install        # dépendances TypeScript (SDK, plateforme web…)
pnpm py:setup       # crée .venv et installe le SDK Python
pnpm dev            # ouvre la plateforme dans ton navigateur
```

## Étape 3 — Le premier appel

Le minimum vital : un **modèle**, une limite de tokens de sortie **`max_tokens`**, et une liste de **messages**.

:::tabs
```ts
import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic(); // lit ANTHROPIC_API_KEY dans l'environnement

const response = await client.messages.create({
  model: "claude-sonnet-5-5",
  max_tokens: 16000,
  messages: [{ role: "user", content: "Donne-moi 3 conseils pour une première grande voie." }],
});

// content est une LISTE de blocs : on ne garde que le texte.
for (const block of response.content) {
  if (block.type === "text") console.log(block.text);
}
console.log(response.usage); // { input_tokens, output_tokens, ... }
```
```python
import anthropic

client = anthropic.Anthropic()  # lit ANTHROPIC_API_KEY dans l'environnement

response = client.messages.create(
    model="claude-sonnet-5-5",
    max_tokens=16000,
    messages=[{"role": "user", "content": "Donne-moi 3 conseils pour une première grande voie."}],
)

# content est une LISTE de blocs : on ne garde que le texte.
for block in response.content:
    if block.type == "text":
        print(block.text)
print(response.usage)  # input_tokens, output_tokens, ...
```
:::

Lance-le : `pnpm example 00 premier-appel` (ou `pnpm example 00 premier-appel --py`).

### Ce qui part sur le réseau

Le SDK n'est qu'un emballage autour d'une requête HTTP. La voici en `curl`, pour que tu voies qu'il n'y a pas de magie :

```bash
curl https://api.anthropic.com/v1/messages \
  -H "x-api-key: $ANTHROPIC_API_KEY" \
  -H "anthropic-version: 2026-10-21" \
  -H "content-type: application/json" \
  -d '{
    "model": "claude-sonnet-5-5",
    "max_tokens": 16000,
    "messages": [{"role": "user", "content": "Bonjour !"}]
  }'
```

### Anatomie de la réponse

```json
{
  "id": "msg_01XFDUDYJgAACzvnptvVoYEL",
  "type": "message",
  "role": "assistant",
  "model": "claude-sonnet-5-5",
  "content": [
    { "type": "thinking", "thinking": "", "signature": "EqQBCgIYAhIM..." },
    { "type": "text", "text": "1. Choisis une voie bien en dessous de ton niveau..." }
  ],
  "stop_reason": "end_turn",
  "stop_sequence": null,
  "usage": {
    "input_tokens": 21,
    "output_tokens": 312,
    "cache_creation_input_tokens": 0,
    "cache_read_input_tokens": 0
  }
}
```

| Champ | Ce qu'il faut retenir |
|---|---|
| `content` | Une **liste de blocs typés** : `text`, `thinking`, `tool_use`… Ne suppose jamais que `content[0]` est du texte : filtre par `type`. |
| `thinking` | Sur les modèles 5.5, la réflexion est active (« adaptative » : le modèle décide combien réfléchir). Par défaut le texte de la réflexion est vide, seule une signature est renvoyée. |
| `stop_reason` | **Pourquoi** le modèle s'est arrêté : `end_turn` (fini), `max_tokens` (coupé !), `tool_use`, `refusal`… On le traite sérieusement au module 01. |
| `usage` | Les tokens consommés : la base de ta facture. |

```mermaid
flowchart LR
    R[Réponse] --> C[content: liste de blocs]
    C --> T1[thinking : réflexion, souvent vide]
    C --> T2[text : la réponse à afficher]
    C --> T3[tool_use : demande d'outil, module 05]
    R --> SR[stop_reason : pourquoi ça s'arrête]
    R --> U[usage : tokens consommés → coût]
```

## Étape 4 — Choisir un modèle et estimer un coût

| Modèle | ID | Prix entrée / sortie (par million de tokens) | Usage typique |
|---|---|---|---|
| Claude Opus 5.5 | `claude-opus-5-5` | 4 $ / 20 $ | Raisonnement poussé, agents complexes, code difficile |
| Claude Sonnet 5.5 | `claude-sonnet-5-5` | 2 $ / 10 $ | **Modèle par défaut du parcours** : très bon niveau, deux fois moins cher qu'Opus |
| Claude Haiku 5.5 | `claude-haiku-5-5` | 0,10 $ / 0,50 $ | Classification, routage, tâches simples et rapides |
| Claude Fable 5.2 | `claude-fable-5-2` | 8 $ / 40 $ | Le plus capable, pour les tâches les plus dures |

Tous ont une fenêtre de contexte d'un million de tokens. **Les exercices et les exemples du parcours tournent sur `claude-sonnet-5-5`** : pour apprendre l'API, il fait très bien le travail, pour la moitié du prix d'Opus. Pour changer de modèle le temps d'un essai, ajoute `--modele opus` ou `--modele haiku` à `pnpm ex` ou `pnpm example` : la commande transmet le choix à ton programme par la variable d'environnement `CLAUDE_MODEL`, que le code lit ainsi :

:::tabs
```ts
const MODEL = process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5";
```
```python
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")
```
:::

Tu apprendras à choisir un modèle selon la tâche (modules 08 et 11), et surtout à **mesurer** si la qualité tient.

Le calcul du coût est une simple règle de trois :

```
coût = input_tokens × prix_entrée / 1 000 000  +  output_tokens × prix_sortie / 1 000 000
```

Exemple : 21 tokens en entrée et 312 en sortie sur Sonnet 5.5 → `21 × 2 / 1e6 + 312 × 10 / 1e6 ≈ 0,0032 $` (le double sur Opus 5.5).

:::tip
La sortie coûte **5 fois plus cher** que l'entrée. Demander des réponses concises est souvent le premier levier d'économie.
:::

## Étape 5 — Comment fonctionne la plateforme

Chaque exercice vit dans `exercises/NN-nom/`, avec un dossier `ts/` et un dossier `py/` : tu choisis ton langage (ou tu fais les deux !).

```mermaid
flowchart LR
    subgraph Toi
      E[exercises/00-hello-claude/ts/main.ts]
    end
    E -- pnpm ex 00 --> API[API Claude réelle<br/>coûte des crédits]
    E -- pnpm verify 00 --> F[Faux serveur API<br/>gratuit, scénarisé]
    F --> T[Tests : requêtes envoyées<br/>+ sortie du programme]
    E -- pnpm review 00 --> R[Correcteur IA<br/>relit ton code]
    T --> W[Plateforme web : progression]
    R --> W
```

| Commande | Ce qu'elle fait | Coût |
|---|---|---|
| `pnpm ex 00 -- "ma question"` | Lance **ton** programme contre la vraie API | crédits API |
| `pnpm verify 00` | Lance les tests contre un **faux serveur** qui imite l'API | gratuit |
| `pnpm verify 00 -v` | Idem, et affiche le JSON exact que ton programme a envoyé | gratuit |
| `pnpm review 00` | Le correcteur IA relit ton code et te fait un retour | ~0,03 $ |
| `pnpm example 00 premier-appel` | Lance un exemple du cours | crédits API |

Ajoute `--py` à n'importe quelle commande pour la version Python, et `--modele opus|sonnet|haiku` à `pnpm ex` / `pnpm example` pour changer de modèle (Sonnet 5.5 par défaut).

:::info
**Comment le faux serveur fonctionne-t-il ?** Les SDK lisent la variable `ANTHROPIC_BASE_URL`. Pendant `pnpm verify`, elle pointe vers un serveur local qui enregistre chaque requête et renvoie des réponses écrites à l'avance (un appel d'outil, un refus, une erreur 429…). C'est exactement la technique que tu utiliseras pour **tester tes propres services IA** (module 10) : on ne teste pas un programme qui appelle un LLM en dépendant du LLM.
:::

## Pièges à éviter dès le premier jour

- **Clé en dur dans le code** → toujours via l'environnement.
- **`response.content[0].text`** → plante dès que le premier bloc est un `thinking` ou un `tool_use`. Filtre par `type`.
- **`max_tokens` trop petit** → la réponse est coupée net (`stop_reason: "max_tokens"`). C'est un plafond de sortie, pas un budget : tu ne paies que ce qui est réellement généré. Et la réflexion du modèle compte dedans ! Valeur de départ conseillée : ~16 000 sans streaming (~64 000 en streaming, module 04), moins seulement pour une raison précise (une classification d'un mot, par exemple).
- **Paramètres d'anciens tutoriels** : `temperature`, `top_p` et `top_k` ont disparu des SDK installés (erreur de type en TypeScript, `TypeError` en Python), et l'API répond par une erreur 400 si on les force ou si on pré-remplit la réponse de l'assistant (le « prefill »). Si un article de blog te les propose, il est périmé.

## À retenir

- Un seul endpoint : `POST /v1/messages`, avec `model`, `max_tokens`, `messages`.
- La réponse contient une **liste de blocs** ; on filtre ceux de type `text`.
- `usage` donne les tokens, donc le coût. La sortie coûte plus cher que l'entrée.
- La clé vit dans `.env`, jamais dans le code.
- `pnpm verify` = tests gratuits contre un faux serveur ; `pnpm ex` = vraie API.

Place à l'exercice : ton premier outil en ligne de commande.
