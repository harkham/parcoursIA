# Sorties structurées : obtenir du JSON fiable

Vendredi, 8 h, boîte `sav@cordee.example` : 63 mails arrivés depuis la veille. Un client furieux dont la tente est arrivée cassée, un moniteur qui signale un mousqueton défectueux, une demande de devis, deux spams, un mail en italien… Avant de répondre, quelqu'un les lit tous pour les trier. L'équipe veut automatiser ce tri : chaque mail doit devenir une **fiche** (catégorie, urgence, langue, résumé, actions) qu'un programme range dans la bonne file et dont il compte les urgences.

Au module 02, Claude écrivait pour un humain. Ici, c'est **un programme** qui lit la réponse. Et un programme ne tolère pas l'à-peu-près : il lui faut du JSON valide, avec les bons champs, les bons types, les bonnes valeurs. Ce module t'apprend à l'obtenir à coup sûr, puis à vérifier ce que la garantie ne couvre pas.

## Le problème : « réponds en JSON » ne suffit pas

Le premier réflexe est de le demander dans le prompt :

:::tabs
```ts
const response = await client.messages.create({
  model: "claude-sonnet-5-5",
  max_tokens: 16000,
  system:
    "Tu tries les mails du service client. Réponds UNIQUEMENT en JSON avec les champs " +
    "categorie (commande, retour, reclamation…), urgence (1 à 3), langue, resume et actions.",
  messages: [{ role: "user", content: mail }],
});
const texte = response.content.find((b) => b.type === "text")?.text ?? "";
const fiche = JSON.parse(texte); // en espérant que ce soit bien du JSON…
```
```python
response = client.messages.create(
    model="claude-sonnet-5-5",
    max_tokens=16000,
    system=(
        "Tu tries les mails du service client. Réponds UNIQUEMENT en JSON avec les champs "
        "categorie (commande, retour, reclamation…), urgence (1 à 3), langue, resume et actions."
    ),
    messages=[{"role": "user", "content": mail}],
)
texte = next((b.text for b in response.content if b.type == "text"), "")
fiche = json.loads(texte)  # en espérant que ce soit bien du JSON…
```
:::

Ça marche sur tes trois essais. Puis, sur un lot de 200 mails, tu tombes sur des réponses comme celle-ci :

````text
Voici la fiche de triage :

```json
{
  "categorie": "réclamation",
  "urgence": "haute",
  "langue": "fr",
  "resume": "Tente reçue avec un arceau cassé."
}
```
````

| Ce que Claude renvoie | Ce qui casse dans ton programme |
|---|---|
| Une phrase avant le JSON, ou le JSON dans un bloc ` ```json ` | `JSON.parse` lève une exception : le lot s'arrête |
| `"categorie": "réclamation"` (avec accent) ou une catégorie inventée (`"remboursement"`) | le mail tombe dans aucune file ; ta statistique est fausse, **sans erreur** |
| `"urgence": "haute"` au lieu de `3` | `fiche.urgence === 3` est faux : l'urgence passe inaperçue, **sans erreur** |
| Un champ oublié (`actions`) | `fiche.actions.length` plante dix lignes plus loin |
| Un champ en plus (`"confiance": 0.8`) | stocké en base sans que personne ne l'ait décidé |

Une consigne bien écrite rend ces écarts rares, pas impossibles : le texte est **généré**, token par token, et rien n'empêche le modèle d'écrire `"haute"`. À 99 % de réussite et 200 mails par jour, ce sont deux fiches fausses par jour, et les pires sont celles qui ne lèvent aucune erreur. On peut parer avec des regex qui retirent les blocs de code, des nouveaux essais, des valeurs par défaut… c'est fragile et ça ne règle pas les erreurs silencieuses.

## Le principe : contraindre la génération

Les **sorties structurées** règlent le problème à la source. Tu joins à la requête un **JSON Schema** dans `output_config.format`. L'API compile ce schéma en grammaire et **contraint la génération** : à chaque token, le modèle ne peut choisir que parmi ceux qui gardent le texte conforme au schéma. Pas de phrase d'introduction possible, pas de `"haute"` dans un champ entier, pas de catégorie hors liste, pas de champ oublié.

```mermaid
sequenceDiagram
    participant P as Ton programme
    participant S as SDK
    participant A as API Claude
    P->>S: schéma Zod ou Pydantic + mail
    S->>A: POST /v1/messages<br/>output_config.format = JSON Schema
    Note over A: le schéma est compilé en grammaire<br/>chaque token doit rester conforme
    A-->>S: content : thinking, puis text = le JSON<br/>stop_reason end_turn
    S->>S: JSON.parse + validation par le même schéma
    S-->>P: objet typé (parsed_output)
```

Voici ce qui part réellement sur le réseau (schéma abrégé) :

```json
{
  "model": "claude-sonnet-5-5",
  "max_tokens": 16000,
  "system": "Tu tries les mails reçus par le service client de Cordée…",
  "messages": [{ "role": "user", "content": "<mail>\nDe : Karim Benali…\n</mail>" }],
  "output_config": {
    "format": {
      "type": "json_schema",
      "schema": {
        "type": "object",
        "properties": {
          "categorie": { "enum": ["commande", "retour", "reclamation", "question_produit", "partenariat", "spam", "autre"] },
          "urgence": { "type": "integer", "description": "1 = quelques jours, 2 = dans la journée, 3 = dans l'heure." },
          "langue": { "type": "string" },
          "resume": { "type": "string" },
          "actions": { "type": "array", "items": { "type": "string" } }
        },
        "required": ["categorie", "urgence", "langue", "resume", "actions"],
        "additionalProperties": false
      }
    }
  }
}
```

Et la réponse :

```json
{
  "content": [
    { "type": "thinking", "thinking": "", "signature": "EqQBCgIYAhIM…" },
    { "type": "text", "text": "{\"categorie\":\"reclamation\",\"urgence\":3,\"langue\":\"fr\",\"resume\":\"Tente Refuge 2 places (CMD-1074) livrée avec un arceau cassé, départ samedi.\",\"actions\":[\"Expédier une tente de remplacement en express\"]}" }
  ],
  "stop_reason": "end_turn"
}
```

Le JSON arrive dans un bloc `text`, généralement précédé d'un bloc `thinking` (la réflexion adaptative de Sonnet 5.5, comme d'Opus 5.5) : on filtre par `type`, jamais `content[0]`.

:::info
La première requête avec un nouveau schéma est un peu plus lente : l'API le compile, puis le garde en cache 24 heures. Garde donc **le même schéma** d'une requête à l'autre (calcule-le une fois, au démarrage). Les sorties structurées fonctionnent avec la Batch API, le streaming, le comptage de tokens et la réflexion. Elles sont **incompatibles** avec les citations (erreur 400, module 09) et le prefill (déjà refusé sur Sonnet 5.5 et Opus 5.5).
:::

## JSON Schema : ce que tu peux exiger

JSON Schema est un standard pour décrire la forme d'un document JSON. Dans une sortie structurée, tu en utilises un sous-ensemble :

| Pris en charge | Exemple |
|---|---|
| Types de base | `string`, `integer`, `number`, `boolean`, `null`, `object`, `array` |
| `enum`, `const` | `{ "enum": ["commande", "retour"] }`, aussi pour des entiers : `{ "enum": [1, 2, 3] }` |
| `anyOf`, `allOf`, `$ref` / `$defs` | `{ "anyOf": [{ "type": "string" }, { "type": "null" }] }` pour un champ nullable |
| Formats de chaîne | `date-time`, `date`, `time`, `duration`, `email`, `hostname`, `uri`, `ipv4`, `ipv6`, `uuid` |
| `additionalProperties: false` | **obligatoire** sur chaque objet |
| `description` | lue par le modèle : c'est une consigne, au même titre que le prompt |

| Non pris en charge | Conséquence |
|---|---|
| Bornes numériques : `minimum`, `maximum`, `multipleOf` | erreur 400 si tu les envoies |
| Longueurs de chaîne : `minLength`, `maxLength` | erreur 400 |
| Contraintes de tableau complexes, schémas récursifs | schéma refusé par l'API |
| `additionalProperties` autre que `false` | erreur 400 |

Deux règles en découlent :

- **Tout objet ferme sa liste de champs** (`additionalProperties: false`) et déclare ses champs obligatoires dans `required`. Un champ facultatif s'écrit plutôt « obligatoire mais nullable » (`anyOf` avec `null`) : Claude doit alors écrire `null` explicitement, ce qui distingue « absent du mail » de « oublié ».
- **Une contrainte non prise en charge doit être vérifiée par ton code.** « Urgence de 1 à 3 » ne peut pas s'écrire `minimum: 1, maximum: 3`. Deux options : un `enum: [1, 2, 3]`, que l'API garantit, ou un `integer` dont tu vérifies les bornes après coup.

Les SDK t'épargnent le piège : quand tu leur donnes un schéma Zod ou Pydantic avec des bornes, ils **retirent** les mots-clés non pris en charge du schéma envoyé, les **recopient dans la description** (le modèle les lit et les respecte presque toujours) et **les vérifient côté client** à la réception. Voici ce que devient `urgence: z.number().int().min(1).max(3).describe("…")` :

```json
{ "type": "integer", "description": "1 = quelques jours, 2 = dans la journée, 3 = dans l'heure.\n\n{minimum: 1, maximum: 3}" }
```

« Presque toujours » n'est pas « toujours » : une urgence 5 peut sortir de l'API. C'est la validation côté client qui la rattrape.

## Zod et Pydantic : une seule source de vérité

Écrire le JSON Schema à la main, puis un type TypeScript ou une classe Python qui lui correspond, puis un validateur : trois copies de la même information, qui finissent toujours par diverger. Avec **Zod** (TypeScript) ou **Pydantic** (Python), une seule définition sert à tout :

| Usage | Zod | Pydantic |
|---|---|---|
| JSON Schema envoyé à l'API | `zodOutputFormat(Triage)` | `output_format=Triage` (ou `anthropic.transform_schema(Triage)`) |
| Type statique | `z.infer<typeof Triage>` | la classe `Triage` elle-même |
| Validation à l'exécution | `Triage.safeParse(donnees)` | `Triage.model_validate_json(texte)` |

Le SDK fournit `client.messages.parse()`, qui envoie le schéma, analyse le JSON reçu, le valide et te rend un objet typé dans **`response.parsed_output`** :

:::tabs
```ts
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";

const CATEGORIES = ["commande", "retour", "reclamation", "question_produit", "partenariat", "spam", "autre"] as const;

const Triage = z.object({
  categorie: z.enum(CATEGORIES).describe("Catégorie du mail."),
  urgence: z.number().int().min(1).max(3).describe("1 = quelques jours, 2 = dans la journée, 3 = dans l'heure."),
  langue: z.string().describe("Code ISO 639-1 de la langue du mail : fr, en, it…"),
  resume: z.string().min(1).describe("Une phrase en français, avec les références utiles."),
  actions: z.array(z.string()).describe("Prochaines actions concrètes pour le conseiller, à l'infinitif."),
});
type Triage = z.infer<typeof Triage>; // le type TypeScript, déduit du schéma

const client = new Anthropic();
const response = await client.messages.parse({
  model: "claude-sonnet-5-5",
  max_tokens: 16000,
  system: SYSTEM,
  messages: [{ role: "user", content: mail }],
  output_config: { format: zodOutputFormat(Triage) },
});

const fiche = response.parsed_output; // Triage | null
if (fiche) console.log(fiche.categorie, fiche.urgence); // autocomplétion, vérification de types
```
```python
from typing import Literal

import anthropic
from pydantic import BaseModel, Field

Categorie = Literal["commande", "retour", "reclamation", "question_produit", "partenariat", "spam", "autre"]


class Triage(BaseModel):
    """Fiche de triage d'un mail du service client."""

    categorie: Categorie = Field(description="Catégorie du mail.")
    urgence: int = Field(ge=1, le=3, description="1 = quelques jours, 2 = dans la journée, 3 = dans l'heure.")
    langue: str = Field(description="Code ISO 639-1 de la langue du mail : fr, en, it…")
    resume: str = Field(min_length=1, description="Une phrase en français, avec les références utiles.")
    actions: list[str] = Field(description="Prochaines actions concrètes pour le conseiller, à l'infinitif.")


client = anthropic.Anthropic()
response = client.messages.parse(
    model="claude-sonnet-5-5",
    max_tokens=16000,
    system=SYSTEM,
    messages=[{"role": "user", "content": mail}],
    output_format=Triage,
)

fiche = response.parsed_output  # Triage | None
if fiche:
    print(fiche.categorie, fiche.urgence)
```
:::

Lance l'exemple complet, une extraction de demande de retour : `pnpm example 03 extraction` (ou `--py`).

:::warning[Les descriptions partent chez Claude]
Chaque `.describe(...)` (Zod) ou `Field(description=...)` (Pydantic) devient une `description` du schéma, que le modèle lit comme une consigne. En Pydantic, **la docstring de la classe** devient aussi la description de l'objet racine : n'y écris pas une note pour tes collègues développeurs, écris une phrase utile au modèle (ou rien).
:::

## Sans helper : le format brut

`messages.parse` n'est qu'un confort. Le paramètre de l'API est `output_config.format`, que tu peux passer à `messages.create` avec un schéma écrit à la main. Tu analyses alors le texte toi-même :

:::tabs
```ts
const response = await client.messages.create({
  model: "claude-sonnet-5-5",
  max_tokens: 16000,
  messages: [{ role: "user", content: "Extrait : Julie Morel (julie@example-fr.example) veut échanger ses chaussons en 40." }],
  output_config: {
    format: {
      type: "json_schema",
      schema: {
        type: "object",
        properties: {
          nom: { type: "string" },
          email: { type: "string", format: "email" },
          demande: { type: "string" },
        },
        required: ["nom", "email", "demande"],
        additionalProperties: false,
      },
    },
  },
});
const texte = response.content.find((b): b is Anthropic.TextBlock => b.type === "text")?.text ?? "";
const donnees = JSON.parse(texte);
```
```python
response = client.messages.create(
    model="claude-sonnet-5-5",
    max_tokens=16000,
    messages=[{"role": "user", "content": "Extrait : Julie Morel (julie@example-fr.example) veut échanger ses chaussons en 40."}],
    output_config={
        "format": {
            "type": "json_schema",
            "schema": {
                "type": "object",
                "properties": {
                    "nom": {"type": "string"},
                    "email": {"type": "string", "format": "email"},
                    "demande": {"type": "string"},
                },
                "required": ["nom", "email", "demande"],
                "additionalProperties": False,
            },
        }
    },
)
texte = next((b.text for b in response.content if b.type == "text"), "")
donnees = json.loads(texte)
```
:::

Tu peux aussi garder ton schéma Zod ou Pydantic **et** utiliser `create` : `zodOutputFormat(Triage)` se passe tel quel à `output_config.format` (sans analyse automatique), et en Python `anthropic.transform_schema(Triage)` produit le schéma prêt à envoyer (avec `additionalProperties: false` partout et les contraintes non prises en charge déplacées). On verra plus bas pourquoi c'est la bonne combinaison pour un traitement par lot.

:::tip
`output_config` porte aussi le réglage `effort` (module 01). Les deux se combinent : `output_config: { format: …, effort: "low" }`. Sur Sonnet 5.5, l'effort par défaut est `high` ; `low` est le point de départ conseillé pour une classification ou une extraction : la réflexion devient courte, voire absente sur les cas simples, ce qui réduit le coût et la latence. Mesure la qualité avant de l'adopter (module 10).
:::

## Extraction ou classification

Les sorties structurées servent surtout à deux familles de tâches, qui ne se conçoivent pas de la même façon.

| | Extraction | Classification |
|---|---|---|
| Question posée | « Qu'est-ce que le texte **dit** ? » | « Dans quelle **case** va ce texte ? » |
| Exemple chez Cordée | numéro de commande, produits et pointure d'une demande de retour | catégorie et urgence d'un mail |
| Champs typiques | chaînes, nombres, dates, listes d'objets | `enum`, entiers bornés, booléens |
| Risque principal | **inventer** une valeur absente du texte | des cases floues, qui se recouvrent |
| Parade | champs nullables + « une information absente vaut `null` » | une définition par valeur d'`enum`, une case `autre` |

Pour une **extraction**, le danger est que le modèle remplisse un champ obligatoire avec une valeur plausible : sans numéro de commande dans le mail, un schéma qui exige une chaîne pousse à en fabriquer un. Rends ce champ nullable et dis-le :

:::tabs
```ts
const DemandeRetour = z.object({
  numero_commande: z.string().nullable().describe("Numéro au format CMD-1234, ou null s'il n'est pas cité."),
  articles: z.array(z.object({ produit: z.string(), quantite: z.number().int() })),
  souhait: z.enum(["remboursement", "echange", "avoir", "non_precise"]),
});
```
```python
class Article(BaseModel):
    produit: str
    quantite: int


class DemandeRetour(BaseModel):
    numero_commande: str | None = Field(description="Numéro au format CMD-1234, ou null s'il n'est pas cité.")
    articles: list[Article]
    souhait: Literal["remboursement", "echange", "avoir", "non_precise"]
```
:::

Remarque la valeur `non_precise` : c'est le même principe qu'un `null`, appliqué à un `enum`.

Pour une **classification**, l'`enum` garantit que la valeur est dans la liste, pas qu'elle est la bonne. La qualité vient des **définitions** : que range-t-on dans `reclamation` plutôt que dans `retour` ? Un client qui attend son remboursement depuis trois semaines, c'est l'un ou l'autre ? Écris la frontière dans le system prompt (ou dans les descriptions), et prévois une case `autre` pour que le modèle ne force pas un mail inclassable dans une mauvaise case. Mesurer la qualité d'un classifieur sur un jeu de mails annotés, c'est l'objet du module 10.

## Toujours lire `stop_reason`

La garantie des sorties structurées a une condition : que la génération se termine normalement. `stop_reason` te dit si c'est le cas.

| `stop_reason` | Le texte reçu | Que faire |
|---|---|---|
| `end_turn` | un JSON complet, conforme au schéma | le valider côté client (bornes, règles métier), puis l'utiliser |
| `max_tokens` | un JSON **coupé net** : `{"categorie": "partenariat", "resume": "Le club Grimpe Se` | ne pas l'analyser ; signaler, ou relancer avec plus de `max_tokens` |
| `refusal` | souvent aucun bloc `text`, parfois un texte non conforme | ne pas l'analyser ; transmettre à un humain (`stop_details` donne la raison) |

Et voici le piège : **`messages.parse` lève une exception** quand le texte n'est pas du JSON valide ou ne respecte pas le schéma (`AnthropicError` en TypeScript, `pydantic.ValidationError` en Python). Sur une réponse tronquée, tu reçois donc une exception… sans la réponse : impossible de lire `stop_reason` pour savoir ce qui s'est passé. `parsed_output` ne vaut `null` que lorsqu'il n'y a **aucun** bloc `text`, comme sur un refus typique.

`parse` reste parfait pour un appel isolé où « ça a échoué » suffit. Pour un **traitement par lot**, où chaque cas doit être identifié et le lot doit continuer, utilise le motif robuste :

```mermaid
flowchart TD
    A["messages.create<br/>+ output_config.format"] --> SR{"stop_reason ?"}
    SR -- refusal --> R["entrée en erreur : refus<br/>le lot continue"]
    SR -- max_tokens --> T["entrée en erreur : tronquée<br/>le lot continue"]
    SR -- end_turn --> TXT["bloc text → JSON.parse"]
    TXT --> V{"valide pour le schéma ?<br/>bornes, longueurs"}
    V -- non --> I["entrée en erreur : invalide"]
    V -- oui --> M{"règles métier ?"}
    M -- non --> I
    M -- oui --> OK["fiche exploitable"]
```

:::tabs
```ts
const Analyse = z.object({
  sentiment: z.enum(["positif", "neutre", "negatif"]),
  note: z.number().int().min(1).max(5).describe("Note sur 5 que l'avis laisse deviner."),
  a_traiter: z.boolean(),
});
type Analyse = z.infer<typeof Analyse>;
const FORMAT = zodOutputFormat(Analyse); // une fois, réutilisé pour chaque avis

async function analyser(avis: string): Promise<Analyse | string> {
  const response = await client.messages.create({
    model: "claude-sonnet-5-5",
    max_tokens: 16000,
    messages: [{ role: "user", content: `<avis>\n${avis}\n</avis>` }],
    output_config: { format: FORMAT }, // create : pas d'analyse automatique, pas d'exception
  });

  // 1. Pourquoi la génération s'est-elle arrêtée ?
  if (response.stop_reason === "refusal") return "refus";
  if (response.stop_reason === "max_tokens") return "tronqué";

  // 2. Le JSON, validé par le MÊME schéma (la note entre 1 et 5 n'est pas garantie par l'API).
  const texte = response.content.find((b): b is Anthropic.TextBlock => b.type === "text")?.text ?? "";
  let brut: unknown;
  try {
    brut = JSON.parse(texte);
  } catch {
    return "pas du JSON";
  }
  const resultat = Analyse.safeParse(brut);
  if (!resultat.success) return resultat.error.issues.map((i) => `${i.path.join(".")} : ${i.message}`).join(" ; ");

  // 3. Conforme ne veut pas dire cohérent (section suivante).
  if (resultat.data.sentiment === "positif" && resultat.data.note <= 2) return "incohérent";
  return resultat.data;
}
```
```python
class Analyse(BaseModel):
    sentiment: Literal["positif", "neutre", "negatif"]
    note: int = Field(ge=1, le=5, description="Note sur 5 que l'avis laisse deviner.")
    a_traiter: bool


FORMAT = {"type": "json_schema", "schema": anthropic.transform_schema(Analyse)}  # une fois


def analyser(avis: str) -> Analyse | str:
    response = client.messages.create(
        model="claude-sonnet-5-5",
        max_tokens=16000,
        messages=[{"role": "user", "content": f"<avis>\n{avis}\n</avis>"}],
        output_config={"format": FORMAT},  # create : pas d'analyse automatique, pas d'exception
    )

    # 1. Pourquoi la génération s'est-elle arrêtée ?
    if response.stop_reason == "refusal":
        return "refus"
    if response.stop_reason == "max_tokens":
        return "tronqué"

    # 2. Le JSON, validé par le MÊME modèle (la note entre 1 et 5 n'est pas garantie par l'API).
    texte = next((b.text for b in response.content if b.type == "text"), "")
    try:
        analyse = Analyse.model_validate_json(texte)
    except pydantic.ValidationError as err:
        return "; ".join(f"{'.'.join(map(str, e['loc'])) or 'json'} : {e['msg']}" for e in err.errors())

    # 3. Conforme ne veut pas dire cohérent (section suivante).
    if analyse.sentiment == "positif" and analyse.note <= 2:
        return "incohérent"
    return analyse
```
:::

Le schéma reste la source unique : il part dans la requête **et** il valide la réponse. Lance-le : `pnpm example 03 classification-robuste`.

:::info
Sur une réponse `max_tokens`, deux réflexes possibles : relancer avec un `max_tokens` plus grand, ou réduire ce que tu demandes (un résumé plus court, moins d'actions). Rappelle-toi que la réflexion de Sonnet 5.5 compte dans `max_tokens` : un plafond trop serré coupe parfois la réponse avant même le premier caractère du JSON.
:::

## Valider côté métier

Le schéma garantit la **forme**. Il ne dit rien du **sens**. Une fiche peut être parfaitement conforme et pourtant inexploitable :

- une urgence 3 sans aucune action : le conseiller sait que c'est pressé, pas quoi faire ;
- une demande de retour sans article ;
- une date de livraison souhaitée antérieure à la date du mail ;
- un total qui ne correspond pas à la somme des lignes.

Ces règles portent sur **plusieurs champs à la fois**, ou sur le monde extérieur (la commande existe-t-elle ?) : aucun JSON Schema ne les exprime. Écris-les dans une fonction à part, appelée après la validation du schéma :

:::tabs
```ts
function verifierCoherence(fiche: Triage): string | null {
  if (fiche.urgence === 3 && fiche.actions.length === 0) return "urgence 3 sans aucune action";
  return null;
}
```
```python
def verifier_coherence(fiche: Triage) -> str | None:
    if fiche.urgence == 3 and not fiche.actions:
        return "urgence 3 sans aucune action"
    return None
```
:::

Que faire d'une fiche incohérente ? Le plus simple et le plus sûr : la **signaler** pour qu'un humain la reprenne. On peut aussi redemander une fois à Claude en lui expliquant le problème (« ta fiche a une urgence 3 mais aucune action : corrige-la »), ce qui coûte un appel de plus et doit rester borné.

:::tip
Zod sait exprimer des règles sur plusieurs champs (`.refine`, `.superRefine`) et Pydantic aussi (`@model_validator`). C'est pratique, mais garde à l'esprit que ces règles **ne partent pas** dans le schéma envoyé à l'API : elles ne servent qu'à la validation côté client. Une fonction séparée le rend explicite.
:::

## Outil strict ou sortie structurée ?

Il existe une deuxième façon d'obtenir du JSON garanti, que le module 05 développera : les **outils**. Un outil est une fonction de ton programme que tu décris à Claude (un nom, une description, un `input_schema` en JSON Schema, dans le paramètre `tools`). Quand Claude veut l'utiliser, il ne répond pas par du texte mais par un bloc `tool_use` dont l'`input` contient les arguments, et c'est ton programme qui exécute la fonction. Avec **`strict: true`** sur l'outil, l'`input` profite de la même génération contrainte que les sorties structurées : il est toujours conforme à l'`input_schema`.

Les deux garantissent donc un JSON conforme ; la différence est **ce que tu demandes à Claude**.

```mermaid
flowchart TD
    Q{"Que veux-tu obtenir ?"} -- "la réponse elle-même,<br/>dans un format fixe" --> F["Sortie structurée<br/>output_config.format"]
    Q -- "que Claude décide d'agir,<br/>avec des arguments fiables" --> T["Outil avec strict: true<br/>tool_choice auto"]
    Q -- "les deux : des outils pendant le travail,<br/>une réponse finale formatée" --> B["Outils stricts<br/>+ output_config.format"]
```

| Situation chez Cordée | Choix | Pourquoi |
|---|---|---|
| Trier un mail en fiche | sortie structurée | la fiche **est** la réponse ; aucune décision d'agir |
| Extraire une demande de retour | sortie structurée | idem |
| Créer un bon de retour **si** le client a donné son numéro de commande | outil strict | Claude choisit entre agir et demander l'information manquante |
| Agent qui consulte commandes et colis puis rend un rapport JSON | les deux | outils pour enquêter, format pour la réponse finale |

Avec un outil, rien n'oblige Claude à l'appeler : le paramètre `tool_choice` reste à sa valeur par défaut, `auto` (Claude décide), et il peut répondre en texte (« Pourriez-vous me donner votre numéro de commande ? »). C'est voulu quand la décision lui revient. L'exemple `pnpm example 03 outil-strict` montre les deux issues.

:::tabs
```ts
const response = await client.messages.create({
  model: "claude-sonnet-5-5",
  max_tokens: 16000,
  tools: [
    {
      name: "creer_bon_de_retour",
      description: "Crée un bon de retour. Utilise cet outil uniquement si le client a donné son numéro de commande.",
      strict: true,
      input_schema: {
        type: "object",
        properties: {
          numero_commande: { type: "string" },
          motif: { type: "string", enum: ["taille", "defaut", "ne_convient_pas", "erreur_livraison", "autre"] },
        },
        required: ["numero_commande", "motif"],
        additionalProperties: false,
      },
    },
  ],
  messages: [{ role: "user", content: demande }],
});
```
```python
response = client.messages.create(
    model="claude-sonnet-5-5",
    max_tokens=16000,
    tools=[
        {
            "name": "creer_bon_de_retour",
            "description": "Crée un bon de retour. Utilise cet outil uniquement si le client a donné son numéro de commande.",
            "strict": True,
            "input_schema": {
                "type": "object",
                "properties": {
                    "numero_commande": {"type": "string"},
                    "motif": {"type": "string", "enum": ["taille", "defaut", "ne_convient_pas", "erreur_livraison", "autre"]},
                },
                "required": ["numero_commande", "motif"],
                "additionalProperties": False,
            },
        }
    ],
    messages=[{"role": "user", "content": demande}],
)
```
:::

## L'ancien contournement : `tool_choice` forcé

Avant les sorties structurées, l'astuce répandue était de déclarer un faux outil dont le schéma décrivait la sortie voulue, puis de **forcer** son appel pour lire son `input`. Tu la trouveras dans beaucoup d'articles :

```json
{
  "tools": [{ "name": "enregistrer_triage", "description": "Enregistre la fiche.", "input_schema": { "type": "object", "properties": { "categorie": { "type": "string" } } } }],
  "tool_choice": { "type": "tool", "name": "enregistrer_triage" },
  "messages": [{ "role": "user", "content": "<mail>…</mail>" }]
}
```

Sur Opus 5.5 et Sonnet 5.5, cette requête renvoie une **erreur 400** : `tool_choice` `any` et `tool` y sont refusés. La migration est mécanique : l'`input_schema` du faux outil devient le `schema` de `output_config.format`, et tu lis le bloc `text` au lieu du bloc `tool_use`.

```json
{
  "output_config": {
    "format": {
      "type": "json_schema",
      "schema": { "type": "object", "properties": { "categorie": { "type": "string" } }, "required": ["categorie"], "additionalProperties": false }
    }
  },
  "messages": [{ "role": "user", "content": "<mail>…</mail>" }]
}
```

Même chose pour l'autre vieille astuce, le **prefill** (terminer `messages` par un message `assistant` qui contient `{` pour forcer le début du JSON) : refusé sur Sonnet 5.5 et Opus 5.5, et incompatible avec les sorties structurées de toute façon.

## Pièges à éviter

- **Croire que la consigne suffit** : « réponds en JSON » donne du JSON la plupart du temps, ce qui est pire que jamais, car tu ne t'en méfies plus.
- **Écrire `minimum`, `maximum`, `minLength` dans un schéma brut** : erreur 400. Passe par Zod / Pydantic (le SDK les déplace) ou vérifie-les toi-même.
- **Oublier `additionalProperties: false`** dans un schéma brut, sur un objet imbriqué par exemple : erreur 400.
- **Lire `content[0]`** : le premier bloc est un `thinking`. Filtre par `type`.
- **Analyser le JSON avant de lire `stop_reason`** : un `max_tokens` donne un JSON tronqué, un refus peut ne contenir aucun texte. Et `messages.parse` lève une exception avant que tu puisses vérifier.
- **Faire confiance à un JSON conforme** : la forme est garantie, pas le sens. Valide les bornes non prises en charge et les règles métier.
- **Rendre obligatoire un champ qui peut manquer** : le modèle invente. Rends-le nullable.
- **Changer de schéma à chaque requête** (un `enum` construit à la volée dans un ordre différent, par exemple) : chaque variante est recompilée, la latence augmente.
- **Copier un `tool_choice: { type: "tool" }` d'un vieil article** pour obtenir du JSON : erreur 400 sur Sonnet 5.5 et Opus 5.5.

## À retenir

- Quand un programme lit la réponse, utilise une **sortie structurée** : `output_config.format` avec un JSON Schema contraint la génération elle-même.
- Le sous-ensemble de JSON Schema est limité : `enum`, `required`, `additionalProperties: false` sur chaque objet, champs nullables via `anyOf` ; pas de bornes ni de longueurs.
- **Zod / Pydantic** sont la source unique : schéma envoyé, type statique, validation. `messages.parse` rend `parsed_output` typé.
- **`stop_reason` d'abord** : seul `end_turn` garantit un JSON complet. `parse` lève une exception sur un JSON tronqué ; pour un lot, `create` + format + validation par le même schéma.
- La garantie porte sur la **forme** : vérifie côté client les contraintes non prises en charge et les **règles métier**.
- Extraction : champs nullables, rien d'inventé. Classification : `enum` + définitions claires + une case `autre`.
- Sortie structurée pour la **réponse**, outil strict pour une **action** que Claude décide ; `tool_choice` forcé et prefill sont refusés sur Sonnet 5.5 et Opus 5.5.

Place à l'exercice : le trieur de la boîte mail de Cordée, quinze mails réels à transformer en fiches fiables, sans qu'un refus ou une réponse coupée n'arrête le lot.
