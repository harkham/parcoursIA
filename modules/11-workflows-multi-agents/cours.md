# Workflows et multi-agents : orchestrer plusieurs appels

Lundi, 9 h, service client de Cordée : 140 mails en attente. Au module 02, tu as écrit un rédacteur qui prépare la réponse à **un** mail. Il est bon, mais il ne suffit plus : il faut trier la boîte, confier chaque mail au bon spécialiste (un conseiller technique ne répond pas comme le SAV), vérifier chaque brouillon par rapport à la charte avant qu'il arrive chez un conseiller, traiter les 140 mails en moins d'une heure, et garder la facture sous contrôle.

Tu pourrais tout demander à un seul appel : « classe ce mail, rédige la réponse adaptée, vérifie-la selon la charte ». Ça marche pour une démo. En production, ce prompt-fleuve fait tout sur le modèle le plus cher, ne laisse aucun point de contrôle à ton code, et quand une réponse est mauvaise, impossible de savoir quelle partie du travail a échoué.

Ce module t'apprend à **découper** un travail en plusieurs appels et à les **orchestrer** : cinq motifs éprouvés, le parallélisme sous contrôle, le coût par étape, et le moment où une architecture multi-agents vaut vraiment ce qu'elle coûte.

## Un appel, un workflow ou un agent ?

Trois niveaux d'architecture, du plus simple au plus autonome :

| | Appel unique | Workflow | Agent |
|---|---|---|---|
| Qui décide de l'enchaînement | personne : un seul appel | **ton code** : le graphe des étapes est écrit à l'avance | **le modèle** : il choisit ses outils tour après tour (module 07) |
| Nombre d'appels | 1 | fixe ou borné, connu à l'avance | variable, borné par un plafond |
| Coût et latence | minimaux, prévisibles | prévisibles | variables |
| Débogage | lire une réponse | étape par étape | relire une trace |
| Flexibilité | faible | moyenne | maximale |
| Chez Cordée | résumer un ticket (module 01) | le pipeline de mails de ce module | l'analyste de logs (module 07) |

Un workflow n'est pas « sans IA » : chaque étape est un appel au modèle. Ce qui est figé, c'est **l'enchaînement**. Un agent, lui, décide de la suite : c'est puissant quand on ne peut pas savoir à l'avance quoi faire (enquêter sur un incident), et superflu quand on le sait (trier, rédiger, relire).

La règle : **pars du plus simple** et ne monte d'un niveau que si tu peux dire ce que ça apporte.

```mermaid
flowchart TD
    T["Une tâche à automatiser"] --> Q1{"Un seul appel bien prompté<br/>(modules 02 et 03) suffit-il ?"}
    Q1 -- oui --> A1["Appel unique"]
    Q1 -- non --> Q2{"Les étapes sont-elles<br/>connues à l'avance ?"}
    Q2 -- oui --> A2["Workflow<br/>chaînage, routage, parallélisation,<br/>évaluateur-optimiseur"]
    Q2 -- "non : le chemin dépend<br/>de ce qu'on découvre" --> Q3{"Le travail se découpe-t-il en<br/>beaucoup de morceaux indépendants ?"}
    Q3 -- non --> A3["Un agent<br/>une boucle d'outils (module 07)"]
    Q3 -- oui --> A4["Orchestrateur-travailleurs<br/>ou multi-agents"]
```

Les raisons qui justifient de passer d'un appel à un workflow :

- **des sous-tâches de nature différente** : classer et rédiger ne demandent ni le même prompt, ni le même modèle ;
- **un point de contrôle** : vérifier un résultat intermédiaire avant de continuer (sortie valide, mail à escalader) ;
- **du volume** : des éléments indépendants à traiter en parallèle ;
- **la mesure** : une étape isolée se teste et s'améliore seule (module 10).

## Motif 1 : le chaînage

Le **chaînage** (*prompt chaining*) découpe une tâche en étapes successives : la sortie de l'une nourrit l'entrée de la suivante. Chaque étape a un prompt court et ciblé, donc plus fiable. Entre deux étapes, ton code peut placer une **porte** : un contrôle programmatique qui décide de continuer, d'arrêter ou de bifurquer.

```mermaid
flowchart LR
    M["Mail client"] --> E["Étape 1 : extraire<br/>Haiku 5.5, sortie structurée"]
    E --> G{"Porte (code)<br/>extraction valide ?<br/>client furieux ?"}
    G -- "furieux" --> H["Responsable<br/>(humain)"]
    G -- "invalide" --> X["Conseiller<br/>(humain)"]
    G -- ok --> R["Étape 2 : rédiger<br/>Opus 5.5, avec l'extraction"]
    R --> S["Brouillon"]
```

:::tabs
```ts
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";

const client = new Anthropic();

const Extraction = z.object({
  numero_commande: z.string().nullable(),
  demande: z.string(),
  ton: z.enum(["calme", "agace", "furieux"]),
});

async function repondre(mail: string): Promise<string | null> {
  // Étape 1 : extraire, sur le petit modèle.
  let infos: z.infer<typeof Extraction> | null;
  try {
    const etape1 = await client.messages.parse({
      model: "claude-haiku-5-5",
      max_tokens: 2000,
      output_config: { format: zodOutputFormat(Extraction) },
      messages: [{ role: "user", content: `Extrais les informations de ce mail.\n<mail>\n${mail}\n</mail>` }],
    });
    infos = etape1.parsed_output; // null sur un refus (aucun bloc texte)
  } catch (err) {
    if (err instanceof Anthropic.APIError) throw err; // une vraie erreur d'API remonte
    infos = null; // JSON tronqué ou non conforme : parse lève une exception
  }

  // La porte : du code, pas un modèle.
  if (!infos) return null; // refus ou sortie inexploitable : un conseiller prend la main
  if (infos.ton === "furieux") return null; // escalade vers un responsable

  // Étape 2 : rédiger, sur le grand modèle, avec le résultat de l'étape 1.
  const etape2 = await client.messages.create({
    model: "claude-sonnet-5-5",
    max_tokens: 16000,
    system: SYSTEM_REDACTEUR,
    messages: [
      {
        role: "user",
        content: `<mail>\n${mail}\n</mail>\n<analyse>\n${JSON.stringify(infos)}\n</analyse>\n\nRédige la réponse.`,
      },
    ],
  });
  if (etape2.stop_reason !== "end_turn") return null;
  return etape2.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n");
}
```
```python
from typing import Literal

import anthropic
from anthropic.types import TextBlock
from pydantic import BaseModel, ValidationError

client = anthropic.Anthropic()


class Extraction(BaseModel):
    numero_commande: str | None
    demande: str
    ton: Literal["calme", "agace", "furieux"]


def repondre(mail: str) -> str | None:
    # Étape 1 : extraire, sur le petit modèle.
    try:
        etape1 = client.messages.parse(
            model="claude-haiku-5-5",
            max_tokens=2000,
            output_format=Extraction,
            messages=[{"role": "user", "content": f"Extrais les informations de ce mail.\n<mail>\n{mail}\n</mail>"}],
        )
        infos = etape1.parsed_output  # None sur un refus (aucun bloc texte)
    except ValidationError:
        infos = None  # JSON tronqué ou non conforme : parse lève une exception

    # La porte : du code, pas un modèle.
    if infos is None:
        return None  # refus ou sortie inexploitable : un conseiller prend la main
    if infos.ton == "furieux":
        return None  # escalade vers un responsable

    # Étape 2 : rédiger, sur le grand modèle, avec le résultat de l'étape 1.
    etape2 = client.messages.create(
        model="claude-sonnet-5-5",
        max_tokens=16000,
        system=SYSTEM_REDACTEUR,
        messages=[{
            "role": "user",
            "content": f"<mail>\n{mail}\n</mail>\n<analyse>\n{infos.model_dump_json()}\n</analyse>\n\nRédige la réponse.",
        }],
    )
    if etape2.stop_reason != "end_turn":
        return None
    return "\n".join(b.text for b in etape2.content if isinstance(b, TextBlock))
```
:::

Trois remarques :

- Chaque étape est **une conversation séparée**, avec son propre modèle. Ne change jamais de modèle au milieu d'une conversation : le cache repart de zéro et les blocs `thinking` sont liés au modèle qui les a produits. Changer de modèle entre deux appels indépendants, en revanche, ne coûte rien.
- Les erreurs **se propagent** : une extraction fausse donne une réponse fausse, avec beaucoup d'assurance. D'où la porte, et la vérification de `stop_reason` à chaque étape.
- Les latences **s'additionnent** : trois étapes de 4 s font 12 s. Pour un traitement en lot, c'est sans importance ; pour un chat, ça compte.

:::warning[`parse` et les sorties inexploitables]
`messages.parse` ne renvoie `parsed_output` à `null` que s'il n'y a aucun bloc texte, le cas typique d'un refus. Sur un JSON tronqué (`max_tokens`) ou non conforme, il **lève une exception** (`AnthropicError` en TS, `ValidationError` en Python) : `stop_reason` est perdu. Ça suffit quand tout échec mène au même repli, comme ici. Quand une étape doit distinguer refus, troncature et JSON invalide, ou garder `usage` pour le rapport de coût, utilise `messages.create` avec le même `output_config.format`, lis `stop_reason`, puis valide toi-même avec le schéma (module 03). C'est ce que fait la solution de l'exercice.
:::

## Motif 2 : le routage

Le **routage** classe l'entrée, puis l'envoie vers un traitement spécialisé : un prompt, un modèle, des outils, voire pas de modèle du tout (une réponse type, un humain). Chaque spécialiste a un prompt court et focalisé, que tu peux améliorer sans casser les autres.

```mermaid
flowchart LR
    M["Mail"] --> R["Routeur<br/>Haiku 5.5<br/>categorie"]
    R -- livraison --> L["Rédacteur livraison<br/>Opus 5.5"]
    R -- retour --> T["Rédacteur retours<br/>Opus 5.5"]
    R -- conseil --> C["Conseiller technique<br/>Opus 5.5"]
    R -- autre --> A["Rédacteur général<br/>Opus 5.5"]
```

Le routeur est une **classification** : une sortie structurée avec une énumération (module 03), sur le petit modèle, avec un effort réduit. Mais ses valeurs ne sont pas une taxonomie de tri : il y a **une catégorie par traitement**. Le trieur du module 03 distingue sept catégories pour ranger la boîte ; ici, quatre routes suffisent, une par rédacteur. Les spécialistes partagent le modèle mais pas le `system`.

:::tabs
```ts
const CATEGORIES = ["livraison", "retour", "conseil", "autre"] as const;
type Categorie = (typeof CATEGORIES)[number];
const Routage = z.object({ categorie: z.enum(CATEGORIES) });

async function router(mail: string): Promise<Categorie> {
  try {
    const response = await client.messages.parse({
      model: "claude-haiku-5-5",
      max_tokens: 2000, // une classification : quelques tokens suffisent
      system: SYSTEM_ROUTEUR,
      output_config: { effort: "low", format: zodOutputFormat(Routage) },
      messages: [{ role: "user", content: `<mail>\n${mail}\n</mail>` }],
    });
    // Route par défaut si le tri échoue : un routeur ne doit jamais bloquer le flux.
    return response.parsed_output?.categorie ?? "autre"; // refus : parsed_output null
  } catch (err) {
    if (err instanceof Anthropic.APIError) throw err;
    return "autre"; // JSON tronqué ou non conforme
  }
}

const categorie = await router(mail);
const brouillon = await client.messages.create({
  model: "claude-sonnet-5-5",
  max_tokens: 16000,
  system: SYSTEMS_REDACTEUR[categorie], // le spécialiste de la catégorie
  messages: [{ role: "user", content: `<mail>\n${mail}\n</mail>\n\nRédige le brouillon de réponse.` }],
});
```
```python
Categorie = Literal["livraison", "retour", "conseil", "autre"]


class Routage(BaseModel):
    categorie: Categorie


def router(mail: str) -> Categorie:
    try:
        response = client.messages.parse(
            model="claude-haiku-5-5",
            max_tokens=2000,  # une classification : quelques tokens suffisent
            system=SYSTEM_ROUTEUR,
            output_config={"effort": "low"},
            output_format=Routage,
            messages=[{"role": "user", "content": f"<mail>\n{mail}\n</mail>"}],
        )
    except ValidationError:
        return "autre"  # JSON tronqué ou non conforme
    # Route par défaut si le tri échoue : un routeur ne doit jamais bloquer le flux.
    return response.parsed_output.categorie if response.parsed_output else "autre"  # refus : None


categorie = router(mail)
brouillon = client.messages.create(
    model="claude-sonnet-5-5",
    max_tokens=16000,
    system=SYSTEMS_REDACTEUR[categorie],  # le spécialiste de la catégorie
    messages=[{"role": "user", "content": f"<mail>\n{mail}\n</mail>\n\nRédige le brouillon de réponse."}],
)
```
:::

Sur le fil, la requête du routeur et sa réponse ressemblent à ceci :

```json
{
  "model": "claude-haiku-5-5",
  "max_tokens": 2000,
  "system": "Tu tries les mails du service client de Cordée…",
  "output_config": {
    "effort": "low",
    "format": {
      "type": "json_schema",
      "schema": {
        "type": "object",
        "properties": { "categorie": { "enum": ["livraison", "retour", "conseil", "autre"] } },
        "required": ["categorie"],
        "additionalProperties": false
      }
    }
  },
  "messages": [{ "role": "user", "content": "<mail>\nDe : Karim Belkacem…\n</mail>" }]
}
```

```json
{
  "content": [
    { "type": "thinking", "thinking": "", "signature": "…" },
    { "type": "text", "text": "{\"categorie\":\"retour\"}" }
  ],
  "stop_reason": "end_turn",
  "usage": { "input_tokens": 512, "output_tokens": 31 }
}
```

### Le petit modèle pour les sous-tâches… à condition de mesurer

| Modèle | Entrée ($ / M tokens) | Sortie ($ / M tokens) | Pour quoi |
|---|---|---|---|
| `claude-haiku-5-5` | 0,10 | 0,50 | classer, router, extraire, gros volumes |
| `claude-sonnet-5-5` | 2 | 10 | rédiger, relire, raisonner : le modèle par défaut du parcours |
| `claude-opus-5-5` | 4 | 20 | les tâches les plus exigeantes, quand une mesure montre le gain |

Trier 1 000 mails (environ 500 tokens d'entrée et 30 de sortie chacun) coûte environ 0,07 $ sur Haiku et 1,30 $ sur Sonnet. Tentant. Mais une économie ne vaut que si la qualité suit : un mail mal routé part chez le mauvais spécialiste, qui écrit une réponse à côté, que le relecteur refuse, qui est réécrite… L'erreur coûte bien plus que ce que le tri a économisé.

:::warning[Mesure avant de descendre en gamme]
Constitue un jeu de 30 à 50 mails réels avec la catégorie attendue, fais-le classer par Haiku et par Opus, et compare la précision et la matrice de confusion (module 10). Garde Haiku si l'écart est négligeable sur **tes** données, surtout sur les cas difficiles : c'est là que les petits modèles décrochent. Refais la mesure à chaque changement de prompt ou de modèle.
:::

Deux précautions de plus. Prévois toujours une **route par défaut** (`autre`) pour un tri impossible ou refusé : le repli automatique côté serveur du module 14 n'existe pas pour Haiku 5.5, c'est donc à ton code de gérer le refus. Et un routeur n'a pas besoin d'être un modèle : si 30 % des mails contiennent « CMD-1234 » et parlent de livraison, une expression régulière route ceux-là gratuitement.

## Motif 3 : la parallélisation

Quand des sous-tâches sont **indépendantes**, rien n'oblige à les faire l'une après l'autre. Deux variantes :

- le **sectionnement** : découper le travail en morceaux indépendants, traités en même temps (les 140 mails de la boîte ; ou, pour un même brouillon, trois vérifications distinctes : ton, exactitude, sécurité) ;
- le **vote** : faire la **même** tâche plusieurs fois, puis agréger (majorité, unanimité, « un seul non suffit » pour un contrôle de sécurité).

```mermaid
flowchart LR
    subgraph S["Sectionnement : des tâches différentes"]
        B1["Brouillon"] --> V1["Vérifier le ton"]
        B1 --> V2["Vérifier l'exactitude"]
        B1 --> V3["Vérifier la sécurité"]
        V1 --> F1["Agréger : liste des problèmes"]
        V2 --> F1
        V3 --> F1
    end
    subgraph V["Vote : la même tâche N fois"]
        B2["Brouillon"] --> J1["Relecteur 1"]
        B2 --> J2["Relecteur 2"]
        B2 --> J3["Relecteur 3"]
        J1 --> F2["Majorité : 2 sur 3"]
        J2 --> F2
        J3 --> F2
    end
```

Un vote à trois relecteurs, lancés en même temps :

:::tabs
```ts
const Verdict = z.object({ ok: z.boolean(), problemes: z.array(z.string()) });

async function relire(mail: string, brouillon: string, angle: string) {
  try {
    const response = await client.messages.parse({
      model: "claude-sonnet-5-5",
      max_tokens: 16000,
      system: `${SYSTEM_RELECTEUR}\nTon angle de relecture : ${angle}.`,
      output_config: { format: zodOutputFormat(Verdict) },
      messages: [{ role: "user", content: `<mail>\n${mail}\n</mail>\n<brouillon>\n${brouillon}\n</brouillon>` }],
    });
    return response.parsed_output; // null sur un refus
  } catch (err) {
    if (err instanceof Anthropic.APIError) throw err;
    return null; // verdict inexploitable (JSON tronqué ou non conforme)
  }
}

async function voter(mail: string, brouillon: string): Promise<boolean> {
  const angles = ["respect de la charte", "exactitude des faits", "réponse à la demande du client"];
  const verdicts = await Promise.all(angles.map((angle) => relire(mail, brouillon, angle)));
  const pour = verdicts.filter((v) => v?.ok).length;
  return pour >= 2; // majorité ; un verdict absent (refus, JSON inexploitable) compte comme un « non »
}
```
```python
import asyncio

client = anthropic.AsyncAnthropic()


class Verdict(BaseModel):
    ok: bool
    problemes: list[str]


async def relire(mail: str, brouillon: str, angle: str) -> Verdict | None:
    try:
        response = await client.messages.parse(
            model="claude-sonnet-5-5",
            max_tokens=16000,
            system=f"{SYSTEM_RELECTEUR}\nTon angle de relecture : {angle}.",
            output_format=Verdict,
            messages=[{"role": "user", "content": f"<mail>\n{mail}\n</mail>\n<brouillon>\n{brouillon}\n</brouillon>"}],
        )
    except ValidationError:
        return None  # verdict inexploitable (JSON tronqué ou non conforme)
    return response.parsed_output  # None sur un refus


async def voter(mail: str, brouillon: str) -> bool:
    angles = ["respect de la charte", "exactitude des faits", "réponse à la demande du client"]
    verdicts = await asyncio.gather(*(relire(mail, brouillon, a) for a in angles))
    pour = sum(1 for v in verdicts if v and v.ok)
    return pour >= 2  # majorité ; un verdict absent (refus, JSON inexploitable) compte comme un « non »
```
:::

Trois appels en parallèle prennent le temps du plus lent, pas la somme des trois, mais ils coûtent bien **trois fois** le prix. Le vote se réserve aux décisions où une erreur coûte cher. Des appels strictement identiques donnent souvent des verdicts proches : varier l'angle de chaque relecteur, comme ici, rend les votes plus indépendants.

:::info[Python : synchrone ou asynchrone]
Pour paralléliser en Python, le plus naturel est `anthropic.AsyncAnthropic()` avec `await`, `asyncio.gather` et `asyncio.run(main())`. Un programme synchrone peut aussi utiliser `concurrent.futures.ThreadPoolExecutor(max_workers=3)` avec le client `anthropic.Anthropic()` habituel.
:::

## Concurrence bornée : ne pas tout lancer d'un coup

Avec 140 mails, la tentation est un `Promise.all` (ou `asyncio.gather`) sur toute la boîte. Mauvaise idée :

- l'API applique des **limites de débit** par organisation et par modèle : requêtes par minute (RPM), tokens d'entrée par minute (ITPM), tokens de sortie par minute (OTPM). Au-delà : `429 rate_limit_error`, avec un en-tête `retry-after` ;
- le SDK rejoue automatiquement les 429 et les 5xx (2 fois par défaut, avec une attente croissante), puis lève `RateLimitError`. Une rafale de 140 requêtes provoque une tempête de 429, de rejeux et d'échecs ;
- tes propres systèmes (base de données, CRM) n'aiment pas non plus les rafales.

La solution : une **concurrence bornée**. Au plus N éléments en cours ; dès qu'un se termine, le suivant démarre.

```mermaid
sequenceDiagram
    participant P as Pipeline (limite 3)
    participant A as API Claude
    P->>A: mail 1
    P->>A: mail 2
    P->>A: mail 3
    Note over P: mail 4 attend : 3 places occupées
    A-->>P: mail 2 terminé
    P->>A: mail 4 (prend la place libérée)
    A-->>P: mail 1 terminé
    P->>A: mail 5
    A-->>P: mail 3 terminé
    P->>A: mail 6
```

Python a un sémaphore tout prêt, `asyncio.Semaphore`. En TypeScript, quelques lignes suffisent :

:::tabs
```ts
/** Sémaphore minimal : au plus `max` tâches en cours, les autres attendent leur tour. */
function limiteur(max: number) {
  let actifs = 0;
  const enAttente: Array<() => void> = [];
  return async function limiter<T>(tache: () => Promise<T>): Promise<T> {
    if (actifs < max) actifs++;
    else await new Promise<void>((reveil) => enAttente.push(reveil)); // la place nous sera transmise
    try {
      return await tache();
    } finally {
      const suivant = enAttente.shift();
      if (suivant) suivant(); // on transmet notre place : actifs ne bouge pas
      else actifs--;
    }
  };
}

async function traiterLot(mails: Mail[]) {
  const limiter = limiteur(3);
  // Tout est lancé d'un coup, mais 3 traitements au plus avancent en même temps.
  return Promise.allSettled(mails.map((mail) => limiter(() => traiterMail(mail))));
}
```
```python
async def traiter_lot(mails: list[Mail]) -> list:
    limite = asyncio.Semaphore(3)

    async def traiter_avec_limite(mail: Mail):
        async with limite:  # 3 traitements au plus passent ce point en même temps
            return await traiter_mail(mail)

    # Tout est créé d'un coup, mais 3 traitements au plus avancent en même temps.
    return await asyncio.gather(*(traiter_avec_limite(m) for m in mails), return_exceptions=True)
```
:::

Une variante tout aussi correcte, souvent plus lisible : lancer N « ouvriers » qui se partagent la file des mails (`while (reste un mail) { traiter le suivant }`), et attendre les N ouvriers avec `Promise.all`. C'est ce que fait la solution de l'exercice.

:::warning[Le piège du sémaphore maison]
Si, en libérant une place, tu décrémentes `actifs` **puis** réveilles le suivant, une nouvelle tâche peut se glisser entre les deux et dépasser la limite. La version ci-dessus **transmet** la place au suivant sans jamais la rendre au pot commun.
:::

### Un échec ne doit pas faire tomber le lot

| Construction | Si une tâche échoue |
|---|---|
| `Promise.all` (TS) | rejette dès la première erreur ; les autres continuent de tourner, mais leurs résultats sont perdus |
| `Promise.allSettled` (TS) | attend tout, renvoie `{ status: "fulfilled", value }` ou `{ status: "rejected", reason }` pour chacune |
| `asyncio.gather(...)` (Python) | propage la première exception |
| `asyncio.gather(..., return_exceptions=True)` | renvoie l'exception à la place du résultat, sans interrompre les autres |

Le plus simple reste souvent de rattraper l'erreur **au niveau d'un élément** (un `try / catch` autour du traitement d'un mail) et d'en faire une ligne « échec » du rapport. Le lot va au bout, et l'échec est visible.

Comment choisir N ? Commence petit (3 à 5), observe les 429 et la durée, augmente tant que tout passe. Et si personne n'attend le résultat (un traitement de nuit, une évaluation), la **Batch API** (modules 08 et 14) traite des milliers de requêtes en asynchrone pour moitié prix, sans que tu gères la concurrence.

## Motif 4 : orchestrateur-travailleurs

Dans le sectionnement, c'est **ton code** qui découpe le travail. Dans le motif **orchestrateur-travailleurs**, c'est **un modèle** : l'orchestrateur analyse la demande, décide des sous-tâches, les confie à des travailleurs (souvent sur un modèle moins cher), puis assemble leurs résultats.

```mermaid
flowchart TD
    D["Demande : guide d'achat<br/>première via ferrata"] --> O["Orchestrateur, Opus 5.5<br/>plan structuré : N sections"]
    O --> W1["Travailleur, Sonnet 5.5<br/>section 1"]
    O --> W2["Travailleur, Sonnet 5.5<br/>section 2"]
    O --> W3["Travailleur, Sonnet 5.5<br/>section 3"]
    W1 --> S["Orchestrateur, Opus 5.5<br/>synthèse"]
    W2 --> S
    W3 --> S
    S --> G["Guide final"]
```

:::tabs
```ts
const Plan = z.object({ sections: z.array(z.object({ titre: z.string(), consigne: z.string() })) });

async function ecrireGuide(sujet: string): Promise<string> {
  // 1. L'orchestrateur décide du découpage.
  const plan = await client.messages.parse({
    model: "claude-sonnet-5-5",
    max_tokens: 16000,
    system: "Découpe le guide demandé en 3 à 5 sections indépendantes : un titre et une consigne autonome par section.",
    output_config: { format: zodOutputFormat(Plan) },
    messages: [{ role: "user", content: `Guide d'achat : ${sujet}` }],
  });
  const sections = (plan.parsed_output?.sections ?? []).slice(0, 5); // le schéma ne borne pas une liste : le code, si

  // 2. Les travailleurs rédigent en parallèle, chacun sans voir les autres.
  const morceaux = await Promise.all(
    sections.map((s) =>
      client.messages.create({
        model: "claude-sonnet-5-5",
        max_tokens: 16000,
        system: "Tu rédiges UNE section d'un guide d'achat de Cordée : 80 à 120 mots, concret, tutoiement.",
        messages: [{ role: "user", content: `Guide : ${sujet}\nSection : ${s.titre}\nConsigne : ${s.consigne}` }],
      }),
    ),
  );

  // 3. L'orchestrateur assemble.
  const guide = await client.messages.create({
    model: "claude-sonnet-5-5",
    max_tokens: 16000,
    system: "Assemble ces sections en un guide cohérent : introduction, transitions, pas de redites.",
    messages: [{ role: "user", content: `<sections>\n${morceaux.map(texteDe).join("\n\n")}\n</sections>` }],
  });
  return texteDe(guide);
}
```
```python
class Section(BaseModel):
    titre: str
    consigne: str


class Plan(BaseModel):
    sections: list[Section]


async def ecrire_guide(sujet: str) -> str:
    # 1. L'orchestrateur décide du découpage.
    plan = await client.messages.parse(
        model="claude-sonnet-5-5",
        max_tokens=16000,
        system="Découpe le guide demandé en 3 à 5 sections indépendantes : un titre et une consigne autonome par section.",
        output_format=Plan,
        messages=[{"role": "user", "content": f"Guide d'achat : {sujet}"}],
    )
    sections = (plan.parsed_output.sections if plan.parsed_output else [])[:5]  # le schéma ne borne pas une liste : le code, si

    # 2. Les travailleurs rédigent en parallèle, chacun sans voir les autres.
    morceaux = await asyncio.gather(*(
        client.messages.create(
            model="claude-sonnet-5-5",
            max_tokens=16000,
            system="Tu rédiges UNE section d'un guide d'achat de Cordée : 80 à 120 mots, concret, tutoiement.",
            messages=[{"role": "user", "content": f"Guide : {sujet}\nSection : {s.titre}\nConsigne : {s.consigne}"}],
        )
        for s in sections
    ))

    # 3. L'orchestrateur assemble.
    guide = await client.messages.create(
        model="claude-sonnet-5-5",
        max_tokens=16000,
        system="Assemble ces sections en un guide cohérent : introduction, transitions, pas de redites.",
        messages=[{"role": "user", "content": "<sections>\n" + "\n\n".join(texte_de(m) for m in morceaux) + "\n</sections>"}],
    )
    return texte_de(guide)
```
:::

Ici, un plan refusé donne une liste vide et un JSON tronqué lève une exception : l'exemple complet (`pnpm example 11 orchestrateur`) se rabat alors sur un plan par défaut. Ce motif a un coût fixe : un plan, des transmissions, une synthèse. Il ne paie que s'il y a **beaucoup à déléguer** : de nombreux morceaux indépendants, idéalement trop pour tenir dans un seul contexte. Les mesures publiées par Anthropic vont dans ce sens : quand le travail est une seule chaîne dépendante, ou tient dans un contexte, le modèle de l'orchestrateur **seul**, avec un effort plus bas, fait mieux et moins cher. Et comme les travailleurs ne partagent pas le contexte de l'orchestrateur, chaque consigne doit se suffire à elle-même.

## Motif 5 : évaluateur-optimiseur

Un modèle produit, un autre **évalue** selon des critères explicites, et le premier corrige à partir des remarques. La boucle s'arrête quand l'évaluateur accepte, ou au plafond de tours.

```mermaid
flowchart TD
    E["Mail + catégorie"] --> R["Rédacteur<br/>brouillon v1"]
    R --> V{"Relecteur<br/>ok ?"}
    V -- "oui" --> F["Brouillon validé"]
    V -- "non, et tours < 2" --> RW["Réécriture<br/>brouillon + problemes"]
    RW --> V
    V -- "non, plafond atteint" --> H["Brouillon gardé<br/>marqué non validé<br/>pour un conseiller"]
```

Le motif convient quand les critères sont **clairs** (une charte, des tests, une longueur) et qu'un retour précis améliore **mesurablement** le résultat. Il ne rattrape pas un rédacteur mal prompté : commence par améliorer le prompt.

:::tabs
```ts
const MAX_RELECTURES = 2;

async function traiter(mail: Mail, categorie: Categorie) {
  let brouillon = await rediger(mail, categorie);
  let verdict = await relire(mail, brouillon); // sortie structurée { ok, problemes }
  let relectures = 1;

  while (!verdict.ok && relectures < MAX_RELECTURES) {
    // Le retour du relecteur part dans le message user de la réécriture, avec le brouillon refusé.
    brouillon = await rediger(mail, categorie, { brouillon, problemes: verdict.problemes });
    verdict = await relire(mail, brouillon);
    relectures++;
  }

  ecrireBrouillon(mail, brouillon); // même refusé : un conseiller tranchera
  return { relectures, valide: verdict.ok };
}
```
```python
MAX_RELECTURES = 2


async def traiter(mail: Mail, categorie: Categorie) -> dict:
    brouillon = await rediger(mail, categorie)
    verdict = await relire(mail, brouillon)  # sortie structurée { ok, problemes }
    relectures = 1

    while not verdict.ok and relectures < MAX_RELECTURES:
        # Le retour du relecteur part dans le message user de la réécriture, avec le brouillon refusé.
        brouillon = await rediger(mail, categorie, (brouillon, verdict.problemes))
        verdict = await relire(mail, brouillon)
        relectures += 1

    ecrire_brouillon(mail, brouillon)  # même refusé : un conseiller tranchera
    return {"relectures": relectures, "valide": verdict.ok}
```
:::

Deux façons de transmettre le retour au rédacteur :

| | Nouvelle requête | Suite de la conversation |
|---|---|---|
| Principe | un appel neuf : le mail, le brouillon refusé et les remarques dans un seul message user | on ajoute la réponse complète du rédacteur (`response.content`, thinking compris), puis un message user avec les remarques |
| Avantages | sans état, simple à tester, le `system` reste en cache | le rédacteur garde son raisonnement |
| Inconvénients | le rédacteur repart de zéro | l'historique s'allonge à chaque tour |
| Exemple | l'exercice | `pnpm example 11 evaluateur-optimiseur` |

Les pièges du motif :

- **un évaluateur complaisant** : s'il partage le prompt ou la conversation du rédacteur, il valide son propre travail. Un appel séparé, un prompt d'évaluateur, des critères écrits ;
- **des remarques floues** (« améliorer le ton ») : exige des problèmes précis et actionnables, avec la règle concernée et la correction attendue ;
- **pas de plafond** : deux modèles qui ne s'accordent jamais tournent indéfiniment, à 2 appels Opus par tour ;
- **juger par un modèle ce que le code sait vérifier** : longueur, signature, JSON valide, présence du numéro de commande se contrôlent en code, gratuitement et sans erreur. Garde le modèle pour ce que le code ne sait pas juger.

## Agréger les tokens et le coût par étape

Un workflow multiplie les appels, donc les lignes de facture. Chaque réponse porte son `usage` : additionne-le **par étape** et **par modèle**, y compris pour les réponses refusées ou tronquées (elles sont facturées aussi).

:::tabs
```ts
const TARIFS: Record<string, [number, number]> = {
  "claude-haiku-5-5": [0.1, 0.5],
  "claude-sonnet-5-5": [2, 10],
  "claude-opus-5-5": [4, 20],
};

type Ligne = { appels: number; input_tokens: number; output_tokens: number };
const parEtape = new Map<string, Ligne & { modele: string }>();

/** À appeler juste après chaque réponse, avant même de vérifier stop_reason. */
function compter(etape: string, modele: string, usage: Anthropic.Usage) {
  const l = parEtape.get(etape) ?? { modele, appels: 0, input_tokens: 0, output_tokens: 0 };
  l.appels++;
  l.input_tokens += usage.input_tokens;
  l.output_tokens += usage.output_tokens;
  parEtape.set(etape, l);
}

function cout(l: { modele: string; input_tokens: number; output_tokens: number }) {
  const [entree, sortie] = TARIFS[l.modele];
  return (l.input_tokens * entree + l.output_tokens * sortie) / 1_000_000;
}
```
```python
from collections import defaultdict

TARIFS = {"claude-haiku-5-5": (0.10, 0.50), "claude-sonnet-5-5": (2.0, 10.0), "claude-opus-5-5": (4.0, 20.0)}

par_etape: dict[str, dict] = defaultdict(lambda: {"modele": "", "appels": 0, "input_tokens": 0, "output_tokens": 0})


def compter(etape: str, modele: str, usage) -> None:
    """À appeler juste après chaque réponse, avant même de vérifier stop_reason."""
    ligne = par_etape[etape]
    ligne["modele"] = modele
    ligne["appels"] += 1
    ligne["input_tokens"] += usage.input_tokens
    ligne["output_tokens"] += usage.output_tokens


def cout(ligne: dict) -> float:
    entree, sortie = TARIFS[ligne["modele"]]
    return (ligne["input_tokens"] * entree + ligne["output_tokens"] * sortie) / 1_000_000
```
:::

Le résultat sur la boîte du lundi (9 mails, deux réécritures) ressemble à ceci :

| Étape | Modèle | Appels | Entrée | Sortie | Coût | Part |
|---|---|---|---|---|---|---|
| Routage | Haiku 5.5 | 9 | 5 300 | 290 | 0,0007 $ | 0,3 % |
| Rédaction | Sonnet 5.5 | 11 | 23 000 | 6 600 | 0,112 $ | 45 % |
| Relecture | Sonnet 5.5 | 11 | 38 800 | 5 800 | 0,136 $ | 55 % |
| **Total** | | **31** | | | **0,249 $** | |

Ce tableau dit où agir. Le routage est négligeable : inutile de l'optimiser davantage. La relecture coûte plus que la rédaction, car elle relit le mail, le brouillon **et** la charte : c'est là qu'un effort réduit, ou le cache de la charte (préfixe commun à tous les appels, module 08), rapporterait le plus. Les tokens de réflexion sont comptés dans `output_tokens` : ils font partie de la facture.

## Multi-agents : quand ça vaut le coût

Un système **multi-agents** fait coopérer plusieurs agents, chacun étant une boucle d'outils (module 07). Le cas le plus courant : un agent principal délègue des sous-tâches à des **sous-agents** au moyen d'un outil. Chaque sous-agent travaille dans son propre contexte, avec ses outils et éventuellement un modèle moins cher, puis renvoie un résumé.

```mermaid
sequenceDiagram
    participant P as Agent principal (Opus 5.5)
    participant H as Ton harness
    participant S as Sous-agent (Haiku 5.5)
    P->>H: tool_use deleguer(consigne)
    H->>S: nouvelle conversation : system du sous-agent + consigne
    loop sa propre boucle d'outils
        S->>H: tool_use lire_fichier, chercher
        H-->>S: tool_result volumineux
    end
    S-->>H: résumé en quelques lignes
    H-->>P: tool_result : le résumé seulement
    Note over P: le contexte du principal<br/>reste petit
```

Côté code, un sous-agent n'est qu'un **outil** (module 05), par exemple `deleguer_lecture` avec un seul argument `consigne`, dont l'exécution lance une autre conversation :

:::tabs
```ts
/** Exécution de l'outil deleguer_lecture : une conversation neuve, sur le petit modèle, avec sa propre boucle (module 07). */
async function executerDelegation(appel: Anthropic.ToolUseBlock): Promise<Anthropic.ToolResultBlockParam> {
  const { consigne } = appel.input as { consigne: string };
  const resume = await boucleAgent({ model: "claude-haiku-5-5", system: SYSTEM_LECTEUR, tools: OUTILS_LECTURE, consigne });
  return { type: "tool_result", tool_use_id: appel.id, content: resume }; // le principal ne voit que le résumé
}
```
```python
def executer_delegation(appel: ToolUseBlock) -> ToolResultBlockParam:
    """Exécution de l'outil deleguer_lecture : une conversation neuve, sur le petit modèle, avec sa propre boucle (module 07)."""
    resume = boucle_agent(model="claude-haiku-5-5", system=SYSTEM_LECTEUR, tools=OUTILS_LECTURE, consigne=appel.input["consigne"])
    return {"type": "tool_result", "tool_use_id": appel.id, "content": resume}  # le principal ne voit que le résumé
```
:::

| Ça vaut le coût | Ça ne vaut pas le coût |
|---|---|
| beaucoup de morceaux indépendants (dix dossiers de logs, trente sources à lire) | une seule chaîne d'étapes dépendantes |
| des résultats intermédiaires volumineux, inutiles ensuite (le sous-agent les absorbe et rend une ligne) | un travail qui tient dans un seul contexte |
| une exploration parallèle qui raccourcit nettement la durée | une tâche qui exige un contexte partagé (rédiger un document cohérent) |
| une sous-tâche bien délimitée qu'un modèle moins cher sait faire | une décision qui a besoin de tous les détails intermédiaires |

Le prix à payer : chaque sous-agent relit ses consignes et explore à son tour, donc la consommation de tokens se multiplie ; la coordination ajoute des échecs possibles (consigne ambiguë, résumé incomplet) ; le débogage demande des traces par agent. Avant d'empiler des agents, compare avec un seul agent, voire un workflow, sur un jeu d'évaluation.

:::tip[Et sans écrire le harness ?]
Tout ce module construit l'orchestration dans ton code. Anthropic propose aussi **Managed Agents** : des agents hébergés, dont les sessions peuvent faire travailler un coordinateur et des sous-agents (chacun dans son propre fil, avec son modèle et ses outils) sans code d'orchestration. Le module 14 présente quand le préférer à ton propre harness, et ses compromis.
:::

## Pièges à éviter

- **Commencer par un système multi-agents** quand un workflow, ou un seul appel bien prompté, suffit.
- **Un `Promise.all` ou un `asyncio.gather` sur tout le lot** : une rafale de requêtes, une tempête de 429. Borne la concurrence.
- **Laisser une exception faire tomber le lot** : isole chaque élément et fais apparaître l'échec dans le rapport.
- **Changer de modèle au milieu d'une conversation** : un modèle par conversation, des appels séparés par étape.
- **Descendre en gamme sans mesurer** : un tri à 40 fois moins cher qui se trompe coûte plus qu'il ne rapporte.
- **Une boucle évaluateur-optimiseur sans plafond**, ou un évaluateur qui partage le prompt du rédacteur.
- **Mettre les données dans le `system`** : le mail va dans le message user, entre balises. Le `system` reste identique d'un appel à l'autre (consignes stables, cache efficace, données non fiables séparées des instructions).
- **Oublier de compter les réponses refusées ou tronquées** : elles sont facturées.
- **Écrire le rapport dans l'ordre d'arrivée** : en parallèle, l'ordre change à chaque exécution. Range les résultats dans l'ordre des entrées.

## À retenir

- Trois niveaux : appel unique, workflow (ton code décide de l'enchaînement), agent (le modèle décide). Pars du plus simple et justifie chaque niveau de plus.
- Cinq motifs : **chaînage** (avec des portes en code), **routage** (classer puis spécialiser), **parallélisation** (sectionnement ou vote), **orchestrateur-travailleurs** (un modèle découpe), **évaluateur-optimiseur** (produire, juger, corriger, avec un plafond).
- Un petit modèle pour les sous-tâches simples (Haiku 5.5 pour router), **à condition de mesurer** la qualité sur tes données (module 10).
- Le parallélisme se **borne** (sémaphore ou ouvriers) et s'**isole** : un échec reste local et visible.
- Additionne `usage` par étape et par modèle : le tableau de coût dit où optimiser.
- Le multi-agents paie quand il y a beaucoup de morceaux indépendants ou des contextes volumineux à isoler ; sinon, un seul modèle à effort réduit fait mieux et moins cher.

Place à l'exercice : le pipeline complet du service client de Cordée, du tri au rapport de coût, sur toute la boîte du lundi, trois mails à la fois.
