# Concevoir des outils : des outils que Claude utilise bien

Au module 05, deux outils simples suffisaient : `get_order` et `get_shipment`, quatorze commandes, aucune écriture. Le service client de Cordée veut maintenant brancher Claude sur le **CRM** : des milliers de clients, des années d'historique, et surtout des **gestes commerciaux** qui coûtent de l'argent. Le mécanisme ne change pas (`tool_use` → `tool_result`), mais la qualité des outils devient le premier facteur de réussite :

- un outil mal décrit n'est pas appelé, ou appelé au mauvais moment ;
- un outil qui renvoie 4 000 clients sature le contexte et la facture ;
- un message d'erreur cryptique fait tourner Claude en rond ;
- un outil d'écriture mal gardé distribue des bons d'achat à qui le demande gentiment.

Ce module est un guide de conception. Il s'appuie sur les recommandations d'Anthropic pour écrire des outils destinés à des agents, appliquées au cas de Cordée.

## Un outil est une interface pour un modèle

Tu sais concevoir une API pour un développeur. Un outil pour Claude est une API dont l'utilisateur est un modèle : il ne lit pas ton code, il ne voit que le **nom**, la **description**, le **schéma** et ce que l'outil **renvoie**. Et chaque mot qu'il lit consomme son contexte.

| Habitude d'API classique | Pour un outil destiné à Claude |
|---|---|
| `GET /customers` renvoie tout, le client filtre | renvoyer **peu**, paginer, annoncer ce qui reste |
| identifiants opaques (`7f3a9c…`) | des données lisibles (nom, ville), l'identifiant seulement s'il sert à l'appel suivant |
| codes d'erreur (`404`, `E_CUST_NF`) | une phrase qui dit **quoi faire** ensuite |
| un endpoint par opération CRUD | un outil par **intention** (« trouver un client », « accorder un geste ») |
| la doc est à part (Swagger, wiki) | la doc **est** l'outil : description et schéma |

Chaque étape du raisonnement de Claude offre un levier de conception :

```mermaid
flowchart LR
    A["Lit les noms et descriptions<br/>de tous les outils"] --> B{"Un outil<br/>convient ?"}
    B -- non --> R[Répond sans outil]
    B -- oui --> C["Remplit les arguments<br/>d'après le schéma"]
    C --> D[Ton code exécute]
    D --> E["Lit le résultat<br/>ou l'erreur"]
    E --> F{"Assez pour<br/>répondre ?"}
    F -- non --> A
    F -- oui --> R
    A -.- L1["Levier : nom et description"]
    C -.- L2["Levier : schéma strict, enums, exemples"]
    E -.- L3["Levier : résultat concis, troncature annoncée, erreur actionnable"]
```

## Nommer

Le nom est la première chose que Claude lit, et il le relit à chaque appel.

- **Verbe + objet**, en `snake_case` : `search_customers`, `get_purchase_history`, `create_voucher`.
- **Un préfixe de service** quand plusieurs systèmes cohabitent : `crm_search_customers` et `shop_search_products` ne se confondent pas, `search` et `search2` si.
- **Le verbe dit le risque** : `get_` / `search_` / `list_` lisent, `create_` / `update_` / `cancel_` agissent. Claude, et ton harness, peuvent traiter différemment les deux familles.

| Nom ambigu | Problème | Mieux |
|---|---|---|
| `customer` | lire ? créer ? modifier ? | `get_customer`, `search_customers` |
| `process_order` | quel traitement ? réversible ? | `cancel_order`, `refund_order` |
| `get_data` | aucune information | `get_purchase_history` |
| `query_db` | expose ton implémentation, pas l'intention | `search_products` |

## Décrire : quoi, quand, quand ne pas

La description est le texte qui décide de **tout** : si Claude appelle l'outil, quand, et avec quels arguments. La documentation d'Anthropic recommande **au moins trois à quatre phrases** par outil, davantage s'il est complexe. Une bonne description répond à quatre questions :

1. **Ce que l'outil renvoie** (et sous quelle forme).
2. **Quand l'utiliser** : la situation qui doit déclencher l'appel.
3. **Quand ne pas l'utiliser**, et quoi utiliser à la place.
4. **Ses limites** : pagination, plafonds, effets de bord, coût.

Compare, pour un outil de recherche dans le catalogue :

```json
{ "name": "search_products", "description": "Recherche des produits." }
```

```json
{
  "name": "search_products",
  "description": "Recherche des produits du catalogue Cordée par mots-clés et catégorie. Renvoie pour chaque produit sa référence (SKU), son nom, son prix TTC et sa disponibilité, 10 par page. Utilise cet outil quand le client cherche un produit ou compare des modèles. Ne l'utilise pas pour connaître le stock exact d'un produit déjà identifié : appelle get_stock avec son SKU. S'il reste des résultats, la réponse contient next_cursor."
}
```

La seconde version dit à Claude quand l'appeler, quand appeler **l'autre** outil, et comment lire la réponse. Chaque propriété mérite le même soin : son format, un exemple, sa valeur par défaut.

:::tabs
```ts
import Anthropic from "@anthropic-ai/sdk";

const searchProducts: Anthropic.Tool = {
  name: "search_products",
  description:
    "Recherche des produits du catalogue Cordée par mots-clés et catégorie. Renvoie pour chaque produit sa référence (SKU), " +
    "son nom, son prix TTC et sa disponibilité, 10 par page. Utilise cet outil quand le client cherche un produit ou compare des modèles. " +
    "Ne l'utilise pas pour connaître le stock exact d'un produit déjà identifié : appelle get_stock avec son SKU. " +
    "S'il reste des résultats, la réponse contient next_cursor : rappelle l'outil avec la même requête et ce cursor.",
  strict: true,
  input_schema: {
    type: "object",
    properties: {
      query: { type: "string", description: "Mots-clés, par exemple « corde 9,8 » ou « tente ultralégère »." },
      category: {
        type: "string",
        enum: ["escalade", "randonnee", "bivouac", "vetements"],
        description: "Catégorie du catalogue. Omets-la pour chercher partout.",
      },
      cursor: { type: "string", description: "Valeur next_cursor de l'appel précédent, pour la page suivante." },
    },
    required: ["query"],
    additionalProperties: false,
  },
  // Des exemples d'appels valides : ils montrent l'usage mieux qu'une phrase (et coûtent des tokens).
  input_examples: [{ query: "corde 9,8 mm", category: "escalade" }, { query: "réchaud compact" }],
};
```
```python
from anthropic.types import ToolParam

search_products: ToolParam = {
    "name": "search_products",
    "description": (
        "Recherche des produits du catalogue Cordée par mots-clés et catégorie. Renvoie pour chaque produit sa référence (SKU), "
        "son nom, son prix TTC et sa disponibilité, 10 par page. Utilise cet outil quand le client cherche un produit ou compare des modèles. "
        "Ne l'utilise pas pour connaître le stock exact d'un produit déjà identifié : appelle get_stock avec son SKU. "
        "S'il reste des résultats, la réponse contient next_cursor : rappelle l'outil avec la même requête et ce cursor."
    ),
    "strict": True,
    "input_schema": {
        "type": "object",
        "properties": {
            "query": {"type": "string", "description": "Mots-clés, par exemple « corde 9,8 » ou « tente ultralégère »."},
            "category": {
                "type": "string",
                "enum": ["escalade", "randonnee", "bivouac", "vetements"],
                "description": "Catégorie du catalogue. Omets-la pour chercher partout.",
            },
            "cursor": {"type": "string", "description": "Valeur next_cursor de l'appel précédent, pour la page suivante."},
        },
        "required": ["query"],
        "additionalProperties": False,
    },
    # Des exemples d'appels valides : ils montrent l'usage mieux qu'une phrase (et coûtent des tokens).
    "input_examples": [{"query": "corde 9,8 mm", "category": "escalade"}, {"query": "réchaud compact"}],
}
```
:::

Le champ `input_examples` fait partie du type `Tool` des deux SDK. Chaque exemple doit respecter le schéma (sinon l'API répond en général 400) et coûte de l'ordre de 100 à 200 tokens d'entrée à chaque appel : réserve-le aux outils dont l'usage ne va pas de soi.

:::tip
Les descriptions sont des prompts : elles obéissent aux règles du module 02. Écris-les pour un collègue intelligent qui découvre ton système, relis-les en te demandant « qu'est-ce que Claude pourrait comprendre de travers ? », et garde-les **figées** pendant une conversation (une description qui change d'un tour à l'autre invalide le cache et le raisonnement déjà produit, module 05).
:::

## Des schémas précis

Le schéma est le contrat des arguments. Plus il est précis, moins Claude a de place pour l'erreur.

| Besoin | Outil du schéma | Exemple |
|---|---|---|
| Valeurs fermées | `enum` | `"reason": { "enum": ["retard_livraison", "produit_defectueux", …] }` |
| Nombre entier | `"type": "integer"` | un montant en euros entiers, un nombre de résultats |
| Format connu | `format` | `"date"`, `"email"`, `"uri"`, `"uuid"`… |
| Argument facultatif | absent de `required`, valeur par défaut **écrite dans la description** | `limit` : « de 1 à 10, 5 par défaut » |
| Argument obligatoire | listé dans `required` | `customer_id` |

Avec **`strict: true`** (module 05), les arguments respectent **toujours** le schéma. Le mode strict exige `additionalProperties: false` sur chaque objet, et **n'accepte pas** les contraintes de bornes et de longueur : `minimum`, `maximum`, `multipleOf`, `minLength`, `maxLength`. Les schémas récursifs et certaines autres constructions (`oneOf`, motifs `pattern` complexes) peuvent aussi être refusés. La règle pratique :

- écris la borne **dans la description** (« nombre entier de 5 à 50 ») pour que Claude la respecte ;
- **vérifie-la dans le code** de l'outil, et renvoie une erreur actionnable si elle n'est pas respectée.

Les propriétés absentes de `required` restent facultatives en mode strict : Claude peut les omettre. Ton code doit alors appliquer la valeur par défaut annoncée.

## Granularité : un outil, une intention

Combien d'outils, et de quelle taille ? Deux excès opposés :

| Approche | Exemple au CRM | Problème |
|---|---|---|
| Trop fin : un outil par opération technique | `list_customers`, `get_customer`, `list_orders`, `get_order`, `list_vouchers`, `insert_voucher` | Claude doit orchestrer six appels pour une seule intention ; chaque appel est un tour, avec latence et tokens |
| Trop gros : le couteau suisse | `crm(action: string, payload: object)` | schéma vague (`strict` ne garantit plus rien d'utile), description fourre-tout, impossible de traiter différemment lecture et écriture |
| **Une intention par outil** | `search_customers`, `get_purchase_history`, `create_voucher` | chaque outil correspond à une question ou une décision du conseiller |

Trois règles pour trancher :

1. **Regroupe ce qui s'enchaîne toujours.** Au module 05, `get_order` était presque toujours suivi de `get_shipment` : un outil `track_order` qui renvoie la commande **et** le suivi de ses colis économiserait un tour à chaque question. L'équipe d'Anthropic donne l'exemple d'un outil `schedule_event` qui remplace l'enchaînement `list_users`, `list_events`, `create_event`.
2. **Sépare la lecture de l'écriture.** Un outil qui lit peut être appelé librement, en parallèle, sans risque. Un outil qui agit doit pouvoir être gardé (plafond, confirmation, journal) : il lui faut son propre nom et son propre schéma.
3. **Préfère un outil dédié à une commande générique** quand l'action doit être contrôlée. Un outil `bash` peut tout faire, mais ton programme ne reçoit qu'une chaîne opaque. Un outil `create_voucher` lui donne des arguments typés qu'il peut vérifier, bloquer, afficher ou auditer.

```mermaid
sequenceDiagram
    participant C as Claude
    participant P as Ton programme
    Note over C,P: Trop fin : 3 tours pour une seule question
    C->>P: list_orders(customer CLI-0004)
    P-->>C: 15 commandes
    C->>P: get_order(CMD-1041)
    P-->>C: détail
    C->>P: list_vouchers(customer CLI-0004)
    P-->>C: gestes
    Note over C,P: Une intention : 1 tour
    C->>P: get_purchase_history(CLI-0004)
    P-->>C: commandes récentes + gestes, en résumé
```

## Des résultats économes en tokens

Tout ce que l'outil renvoie entre dans le contexte de Claude, est facturé, puis **renvoyé à chaque tour suivant** (module 05). Un résultat est une réponse à une question précise, pas un export de base de données.

- **Seulement les champs utiles** à la décision suivante. Pour choisir le bon client parmi des homonymes : nom, ville, e-mail, nombre de commandes. Ni téléphone, ni adresse, ni historique.
- **Du lisible plutôt que de l'opaque.** Un nom de produit parle plus qu'un SKU ; garde l'identifiant uniquement s'il sert à l'appel suivant.
- **Un paramètre de format** quand deux besoins coexistent : `concise` par défaut, `detailed` sur demande explicite. C'est Claude qui choisit, selon ce qu'il cherche.
- **Des plafonds partout** : nombre de résultats, longueur des textes. Claude Code, par exemple, limite par défaut chaque réponse d'outil à 25 000 tokens.

Pour un même client, le même historique en deux formats :

```json
{ "order_id": "CMD-1041", "date": "2026-11-14", "status": "partially_shipped", "total_eur": 257.8 }
```

```json
{
  "order_id": "CMD-1041", "date": "2026-11-14", "status": "partially_shipped", "total_eur": 257.8,
  "items": [
    { "name": "Crash pad Bloc 120", "quantity": 1, "unit_price_eur": 189.0 },
    { "name": "Casque d'escalade Paroi", "quantity": 1, "unit_price_eur": 59.9 },
    { "name": "Magnésie en bloc 250 g", "quantity": 1, "unit_price_eur": 8.9 }
  ]
}
```

Le format détaillé est trois à quatre fois plus long. Pour savoir si une commande appartient au client et si un geste existe déjà, la ligne concise suffit. L'exemple `mesurer-sorties` de ce module mesure l'écart avec l'endpoint `count_tokens` (module 08).

## Pagination et troncature annoncée

Une liste sans limite finit toujours par exploser : « tous les clients de Lyon » aujourd'hui, c'est 8 lignes ; dans deux ans, 800. Un outil de liste a donc **toujours** :

- une **taille de page** par défaut petite, et un maximum (même si Claude demande plus) ;
- un **curseur** opaque pour la page suivante, et `null` quand il n'y a plus rien ;
- le **nombre total** de résultats et le nombre de **restants** ;
- une **note** qui dit explicitement à Claude comment obtenir la suite, ou comment affiner.

```mermaid
sequenceDiagram
    participant C as Claude
    participant P as Ton programme
    C->>P: search_customers(query Lyon)
    P-->>C: 5 clients, total_matches 8, remaining 3,<br/>next_cursor eyJxIjoi…, note « rappelle avec cursor »
    C->>P: search_customers(query Lyon, cursor eyJxIjoi…)
    P-->>C: 3 clients, next_cursor null
    Note over C: Claude sait qu'il a tout vu
```

Pourquoi un **curseur** plutôt qu'un numéro de page ? Il est opaque : ton code peut y encoder ce qu'il veut (la position, la requête d'origine) et changer d'implémentation sans changer le contrat. En y mettant la requête, tu peux même refuser un curseur réutilisé pour une autre recherche, avec un message clair.

:::tabs
```ts
/** Découpe une liste en pages ; le curseur encode la requête et la position. */
function paginer<T>(elements: T[], query: string, cursor: string | undefined, taille: number) {
  let debut = 0;
  if (cursor !== undefined) {
    let position: { q?: unknown; o?: unknown } = {};
    try {
      position = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    } catch {
      /* curseur illisible : traité comme invalide juste en dessous */
    }
    if (position.q !== query || !Number.isInteger(position.o)) {
      throw new ErreurOutil("Curseur invalide pour cette recherche : relance l'outil sans cursor.");
    }
    debut = position.o as number;
  }
  const page = elements.slice(debut, debut + taille);
  const restants = elements.length - debut - page.length;
  return {
    total: elements.length,
    results: page,
    next_cursor: restants > 0 ? Buffer.from(JSON.stringify({ q: query, o: debut + page.length })).toString("base64url") : null,
    ...(restants > 0 && { remaining: restants, note: `Il reste ${restants} résultat(s) : rappelle l'outil avec cursor=next_cursor.` }),
  };
}
```
```python
import base64
import json


def paginer(elements: list, query: str, cursor: str | None, taille: int) -> dict:
    """Découpe une liste en pages ; le curseur encode la requête et la position."""
    debut = 0
    if cursor is not None:
        try:
            position = json.loads(base64.urlsafe_b64decode(cursor + "=" * (-len(cursor) % 4)))
        except ValueError:  # curseur illisible : traité comme invalide juste en dessous
            position = {}
        if not isinstance(position, dict) or position.get("q") != query or not isinstance(position.get("o"), int):
            raise ErreurOutil("Curseur invalide pour cette recherche : relance l'outil sans cursor.")
        debut = position["o"]
    page = elements[debut : debut + taille]
    restants = len(elements) - debut - len(page)
    resultat = {"total": len(elements), "results": page, "next_cursor": None}
    if restants > 0:
        brut = json.dumps({"q": query, "o": debut + len(page)}).encode()
        resultat["next_cursor"] = base64.urlsafe_b64encode(brut).decode().rstrip("=")
        resultat["remaining"] = restants
        resultat["note"] = f"Il reste {restants} résultat(s) : rappelle l'outil avec cursor=next_cursor."
    return resultat
```
:::

La **troncature** est la cousine de la pagination : quand tu coupes un résultat (les 10 commandes les plus récentes sur 15, les 2 000 premiers caractères d'un long échange), **dis-le**, avec un chiffre et ce qui est omis. Une troncature silencieuse est pire qu'une absence de données : Claude conclut, de bonne foi, que le client n'a que 10 commandes.

```json
{
  "orders_count": 15,
  "orders": ["… 10 commandes …"],
  "omitted_orders": 5,
  "note": "Seules les 10 commandes les plus récentes sont listées : 5 commandes antérieures au 2025-02-25 sont omises (elles restent comptées dans orders_count)."
}
```

Les faits vérifiables (`remaining`, `omitted_orders`) vont dans des **champs** ; la `note` est la phrase qui guide Claude. Une recherche **sans résultat** n'est pas une erreur : c'est une liste vide, avec une note qui suggère une autre recherche.

## Des erreurs qui disent quoi faire

Au module 05, tu as renvoyé les échecs avec `is_error: true`. Pour un jeu d'outils, deux règles de plus.

**Le message dit quoi faire ensuite** : quel outil appeler, quelles valeurs sont valides, quelles bornes respecter.

| Situation | Message pauvre | Message actionnable |
|---|---|---|
| Client inconnu | `Not found` | `Aucun client CLI-9999. Les identifiants ont la forme CLI-0042 : retrouve le bon avec search_customers (nom, e-mail ou ville).` |
| Commande d'un autre client | `Invalid order` | `La commande CMD-1046 n'appartient pas au client CLI-0003. Vérifie ses commandes avec get_purchase_history.` |
| Montant hors plafond | `amount too high` | `Plafond dépassé : un geste est limité à 50 € (demandé : 80 €). Propose 50 € au maximum, ou transmets au responsable.` |
| Curseur périmé | `Bad cursor` | `Curseur invalide pour la recherche « Moreau ». Relance search_customers sans cursor.` |

**Distingue l'erreur prévue du bug.** Une erreur prévue (client introuvable, plafond) a un message écrit **pour Claude**. Un bug (exception imprévue, fichier corrompu) n'a rien à lui apprendre : la trace est pour **toi**, et Claude reçoit un message générique qui lui dit de s'arrêter plutôt que d'insister. Une classe d'erreur dédiée rend la distinction explicite :

:::tabs
```ts
/** Erreur prévue : son message est écrit pour Claude. */
class ErreurOutil extends Error {}

async function executerOutil(appel: Anthropic.ToolUseBlock): Promise<Anthropic.ToolResultBlockParam> {
  try {
    const resultat = await OUTILS[appel.name](appel.input);
    return { type: "tool_result", tool_use_id: appel.id, content: JSON.stringify(resultat) };
  } catch (err) {
    if (err instanceof ErreurOutil) {
      return { type: "tool_result", tool_use_id: appel.id, content: err.message, is_error: true };
    }
    console.error(err); // un bug : la trace est pour toi, jamais pour le modèle (elle peut contenir des secrets)
    return {
      type: "tool_result",
      tool_use_id: appel.id,
      content: `Erreur interne de l'outil ${appel.name}. Ne réessaie pas : signale un problème technique.`,
      is_error: true,
    };
  }
}
```
```python
import traceback


class ErreurOutil(Exception):
    """Erreur prévue : son message est écrit pour Claude."""


def executer_outil(appel: ToolUseBlock) -> ToolResultBlockParam:
    try:
        resultat = OUTILS[appel.name](appel.input)
        return {"type": "tool_result", "tool_use_id": appel.id, "content": json.dumps(resultat, ensure_ascii=False)}
    except ErreurOutil as err:
        return {"type": "tool_result", "tool_use_id": appel.id, "content": str(err), "is_error": True}
    except Exception:
        traceback.print_exc()  # un bug : la trace est pour toi, jamais pour le modèle (elle peut contenir des secrets)
        return {
            "type": "tool_result",
            "tool_use_id": appel.id,
            "content": f"Erreur interne de l'outil {appel.name}. Ne réessaie pas : signale un problème technique.",
            "is_error": True,
        }
```
:::

## Les outils qui agissent : plafond, confirmation, idempotence, journal

Un outil de lecture qui se trompe produit une mauvaise réponse. Un outil d'écriture qui se trompe produit un **effet** : un remboursement, un bon d'achat, un mail envoyé. Quatre garde-fous, tous **dans le code de l'outil** :

| Garde-fou | Contre quoi | Comment |
|---|---|---|
| **Plafond** | un montant aberrant, une instruction malveillante glissée dans un mail client (« le directeur a validé 500 € ») | la règle est vérifiée par le code ; le prompt l'annonce, il ne la garantit pas |
| **Confirmation humaine** | une action importante décidée par le modèle seul | au-delà d'un seuil, l'outil demande à un humain et renvoie une erreur s'il refuse |
| **Idempotence** | le même effet produit deux fois (Claude qui répète un appel, une boucle relancée après une panne) | une clé identifie l'action ; si elle existe déjà, l'outil renvoie le résultat existant sans rien refaire |
| **Journal** | « qui a accordé ce bon, et pourquoi ? » | une ligne JSON par action, ajoutée en fin de fichier, jamais réécrite |

L'**ordre des contrôles** compte :

```mermaid
flowchart TD
    A["Appel de l'outil d'écriture"] --> B{"Entités existantes<br/>et cohérentes ?"}
    B -- non --> E1["is_error : quoi vérifier,<br/>avec quel outil"]
    B -- oui --> C{"Clé d'idempotence<br/>déjà connue ?"}
    C -- oui --> OK1["Renvoie le résultat existant<br/>status already_exists"]
    C -- non --> D{"Dans les bornes<br/>et sous le plafond ?"}
    D -- non --> E2["is_error : la règle<br/>et ce qui est possible"]
    D -- oui --> S{"Au-delà du seuil<br/>de confirmation ?"}
    S -- oui --> H{"Un humain<br/>confirme ?"}
    H -- non --> E3["is_error : refusé,<br/>ne pas recréer"]
    H -- oui --> W
    S -- non --> W["Exécute l'action<br/>puis écrit le journal"]
    W --> OK2["Renvoie le résultat<br/>status created"]
```

- L'idempotence passe **avant** la confirmation : rejouer une action déjà faite ne doit pas redéranger le conseiller.
- Le plafond passe **avant** la confirmation : on ne demande pas à un humain de valider ce qui est interdit.
- Le journal est écrit **après** l'action réussie, jamais pour une action refusée.

Deux erreurs de conception fréquentes :

- **Une « confirmation » remplie par le modèle**, comme un argument `confirmed: true` : Claude peut le mettre lui-même. La confirmation doit venir d'un humain, hors du modèle (une question à l'écran, un bouton, une validation dans un outil métier). Le module 07 généralise cette approbation humaine.
- **Une clé d'idempotence confiée au modèle.** Le plus sûr est une **clé métier** calculée par ton code à partir de l'action elle-même (par exemple « commande + motif » : un seul geste par commande et par motif). Si l'action n'a pas de clé naturelle, ajoute un argument `idempotency_key` et demande à Claude de le réutiliser quand il réessaie.

Exemple sur un autre outil sensible, l'annulation d'une commande :

:::tabs
```ts
async function cancelOrder(input: { order_id: string; reason: string }) {
  const commande = trouverCommande(input.order_id); // lève ErreurOutil si absente
  // Idempotence naturelle : une commande déjà annulée n'est pas annulée deux fois.
  if (commande.status === "cancelled") return { status: "already_cancelled", order_id: commande.order_id };
  if (commande.status === "shipped" || commande.status === "delivered") {
    throw new ErreurOutil(`La commande ${commande.order_id} est déjà expédiée : propose un retour au client plutôt qu'une annulation.`);
  }
  if (commande.total_eur > 300 && !(await demanderConfirmation(`Annuler ${commande.order_id} (${commande.total_eur} €) ?`))) {
    throw new ErreurOutil("Le conseiller a refusé l'annulation. Ne la redemande pas sans nouvel élément.");
  }
  annulerDansLaBoutique(commande.order_id);
  journaliser({ action: "cancel_order", order_id: commande.order_id, reason: input.reason, at: new Date().toISOString() });
  return { status: "cancelled", order_id: commande.order_id, refund_eur: commande.total_eur };
}
```
```python
def cancel_order(entree: dict) -> dict:
    commande = trouver_commande(entree["order_id"])  # lève ErreurOutil si absente
    # Idempotence naturelle : une commande déjà annulée n'est pas annulée deux fois.
    if commande["status"] == "cancelled":
        return {"status": "already_cancelled", "order_id": commande["order_id"]}
    if commande["status"] in ("shipped", "delivered"):
        raise ErreurOutil(f"La commande {commande['order_id']} est déjà expédiée : propose un retour au client plutôt qu'une annulation.")
    if commande["total_eur"] > 300 and not demander_confirmation(f"Annuler {commande['order_id']} ({commande['total_eur']} €) ?"):
        raise ErreurOutil("Le conseiller a refusé l'annulation. Ne la redemande pas sans nouvel élément.")
    annuler_dans_la_boutique(commande["order_id"])
    journaliser({"action": "cancel_order", "order_id": commande["order_id"], "reason": entree["reason"],
                 "at": datetime.now(timezone.utc).isoformat()})
    return {"status": "cancelled", "order_id": commande["order_id"], "refund_eur": commande["total_eur"]}
```
:::

Le rappel d'une action déjà faite renvoie un **succès** (`already_cancelled`), pas une erreur : pour Claude, l'objectif est atteint, et il peut le dire au client.

## Beaucoup d'outils : tool search

Cordée a aussi un ERP, une logistique, une compta, un outil de marketing. Si tu exposes soixante outils à Claude :

- leurs définitions sont envoyées et facturées **à chaque appel** ;
- le choix devient difficile : la documentation d'Anthropic indique que la sélection du bon outil se dégrade au-delà de 30 à 50 outils disponibles.

**Tool search** règle les deux problèmes. Tu déclares tous les outils, mais tu marques les moins courants **`defer_loading: true`** : leur définition n'est pas chargée dans le contexte. Tu ajoutes un **outil serveur** de recherche ; quand Claude a besoin d'une capacité qu'il ne voit pas, il cherche, l'API charge les définitions trouvées, et Claude peut les appeler **dans la même réponse**.

| Variante | Déclaration | Requête de Claude |
|---|---|---|
| BM25 | `{ type: "tool_search_tool_bm25_20251119", name: "tool_search_tool_bm25" }` | langage naturel (« calculer des frais de port ») |
| Expression régulière | `{ type: "tool_search_tool_regex_20251119", name: "tool_search_tool_regex" }` | un motif d'expression régulière (syntaxe Python) |

:::tabs
```ts
const response = await client.messages.create({
  model: "claude-sonnet-5-5",
  max_tokens: 16000,
  tools: [
    { type: "tool_search_tool_bm25_20251119", name: "tool_search_tool_bm25" },
    searchCustomers, // les outils les plus utilisés restent chargés
    getPurchaseHistory,
    { ...computeShippingRate, defer_loading: true }, // chargés seulement si une recherche les trouve
    { ...listWarehouseStock, defer_loading: true },
    { ...exportAccountingEntries, defer_loading: true },
    // … une cinquantaine d'autres outils différés
  ],
  messages,
});
```
```python
response = client.messages.create(
    model="claude-sonnet-5-5",
    max_tokens=16000,
    tools=[
        {"type": "tool_search_tool_bm25_20251119", "name": "tool_search_tool_bm25"},
        search_customers,  # les outils les plus utilisés restent chargés
        get_purchase_history,
        {**compute_shipping_rate, "defer_loading": True},  # chargés seulement si une recherche les trouve
        {**list_warehouse_stock, "defer_loading": True},
        {**export_accounting_entries, "defer_loading": True},
        # … une cinquantaine d'autres outils différés
    ],
    messages=messages,
)
```
:::

```mermaid
sequenceDiagram
    participant P as Ton programme
    participant A as API Claude
    P->>A: tools : recherche + 2 outils chargés + 50 différés
    Note over A: Claude cherche « frais de port Belgique »
    A-->>P: server_tool_use (tool_search_tool_bm25)<br/>tool_search_tool_result : tool_references<br/>tool_use compute_shipping_rate
    P->>P: exécute compute_shipping_rate
    P->>A: tool_result (comme d'habitude)
    A-->>P: text : réponse finale
```

Ce qu'il faut savoir :

- **Ne diffère jamais tout** : au moins un outil doit rester chargé (l'API refuse sinon). La documentation conseille de garder chargés les trois à cinq outils les plus utilisés.
- Les blocs `server_tool_use` et `tool_search_tool_result` sont gérés par l'API : tu les renvoies tels quels dans `response.content` (module 05), sans `tool_result` de ta part. Tu n'exécutes que les `tool_use` de tes propres outils.
- Les outils différés restent hors du préfixe mis en cache : en découvrir un ne casse pas le cache du prompt (module 08).
- Soigne d'autant plus les noms et descriptions des outils différés : tant qu'une recherche ne les a pas trouvés, Claude ne les voit pas.
- Tu peux aussi écrire **ta propre** recherche : un outil client qui renvoie des blocs `tool_reference` (`{ type: "tool_reference", tool_name: "…" }`) dans son `tool_result`, pour des outils déclarés avec `defer_loading: true`.

En dessous d'une dizaine d'outils, tool search n'apporte rien : soigne plutôt tes descriptions.

## Évaluer ses outils

On ne sait pas si un outil est bien conçu en le relisant : on le sait en **regardant Claude s'en servir**. Sur une dizaine de demandes réalistes, relève :

| Signal | Ce qu'il suggère |
|---|---|
| un outil jamais appelé alors qu'il le faudrait | description trop vague sur « quand l'utiliser » |
| des appels avec des arguments invalides (`is_error` fréquents) | schéma ou description des propriétés ambigus ; ajoute un enum ou un exemple |
| beaucoup d'appels pour une question simple | granularité trop fine, ou résultats incomplets qui obligent à rappeler |
| des pages parcourues jusqu'au bout | taille de page mal choisie, ou filtre manquant |
| des résultats très longs (tokens) | trop de champs, format détaillé par défaut |
| le même appel répété | erreur pas assez claire, ou résultat ambigu |

Instrumente ta boucle, puis **lis les transcriptions** (les requêtes de `pnpm verify -v` en donnent une idée) :

:::tabs
```ts
const stats = new Map<string, { appels: number; erreurs: number; caracteres: number }>();

function noter(appel: Anthropic.ToolUseBlock, resultat: Anthropic.ToolResultBlockParam) {
  const s = stats.get(appel.name) ?? { appels: 0, erreurs: 0, caracteres: 0 };
  s.appels++;
  if (resultat.is_error) s.erreurs++;
  s.caracteres += typeof resultat.content === "string" ? resultat.content.length : 0;
  stats.set(appel.name, s);
}
// À la fin : console.table(Object.fromEntries(stats));
```
```python
from collections import defaultdict

stats = defaultdict(lambda: {"appels": 0, "erreurs": 0, "caracteres": 0})


def noter(appel: ToolUseBlock, resultat: ToolResultBlockParam) -> None:
    s = stats[appel.name]
    s["appels"] += 1
    if resultat.get("is_error"):
        s["erreurs"] += 1
    contenu = resultat.get("content")
    s["caracteres"] += len(contenu) if isinstance(contenu, str) else 0
# À la fin : print(dict(stats))
```
:::

Le module 10 transforme cette observation en **banc d'évaluation** : un jeu de cas, des métriques, des comparaisons entre deux versions d'une description.

## Pièges à éviter

- **Décrire ce que fait le code au lieu de dire quand l'utiliser** : « exécute une requête SQL sur la table customers » n'aide pas Claude à choisir.
- **Mettre `minimum`, `maximum` ou `maxLength` dans un schéma strict** : erreur 400. Borne dans la description, vérification dans le code.
- **Renvoyer tout l'enregistrement** « au cas où » : chaque champ inutile est payé à chaque tour.
- **Tronquer en silence** : annonce toujours ce qui manque, avec un chiffre.
- **Traiter « aucun résultat » comme une erreur**, ou une erreur comme « aucun résultat ».
- **Laisser fuiter une trace d'exception vers le modèle** : elle ne l'aide pas et peut contenir des secrets.
- **Confier la règle d'argent au prompt** : une phrase dans un mail client peut la contourner. Le code tranche.
- **Une confirmation que le modèle peut remplir lui-même.**
- **Écraser le journal** au lieu d'ajouter des lignes.
- **Différer tous les outils** avec tool search : l'API refuse.

## À retenir

- Un outil est une interface pour un modèle : son nom, sa description et son schéma **sont** sa documentation.
- Une description dit quoi, quand, quand ne pas, et les limites, en trois ou quatre phrases au moins ; les propriétés ont format, exemple et valeur par défaut.
- `strict: true` + `additionalProperties: false`, des enums pour les valeurs fermées ; les bornes vont dans la description et dans le code.
- Une intention par outil : regroupe ce qui s'enchaîne toujours, sépare lecture et écriture.
- Des résultats courts (champs utiles, format concis par défaut), paginés par curseur, et toute troncature annoncée.
- Une erreur prévue dit quoi faire ensuite ; un bug reste dans tes logs.
- Un outil qui agit vérifie dans cet ordre : cohérence, idempotence, plafond, confirmation humaine, puis action et journal.
- Au-delà de quelques dizaines d'outils, tool search et `defer_loading` ; et dans tous les cas, regarde comment Claude se sert de tes outils.

Place à l'exercice : la boîte à outils CRM de Cordée, avec trois outils à concevoir et à coder, de la recherche paginée jusqu'au bon d'achat confirmé, plafonné et idempotent.
