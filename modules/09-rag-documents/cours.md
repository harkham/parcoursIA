# RAG et documents : répondre à partir de tes données

Mardi, 10 h. Pour la troisième fois de la semaine, quelqu'un demande au service RH de Cordée combien est remboursé le kilomètre en voiture personnelle. La réponse est dans `notes-de-frais.md`, entre deux paragraphes sur les repas et les péages. Personne ne lit les douze documents de l'intranet RH ; tout le monde pose la question.

Claude rédigerait une réponse claire en deux secondes… s'il connaissait le barème interne de Cordée. Ce module t'apprend à **retrouver** les bons passages de tes documents, à les **donner** à Claude, et à **afficher les sources** qu'il cite. C'est le RAG (*Retrieval-Augmented Generation*, génération augmentée par la recherche), la technique derrière la plupart des assistants « qui connaissent tes données ».

## Quand le contexte ne suffit plus

Le module 05 a posé la question : comment donner à Claude des informations qu'il n'a pas ? La réponse la plus simple est de **tout mettre dans le prompt**. La documentation RH de Cordée fait aujourd'hui environ 3 200 mots, soit à peu près 6 000 tokens : elle tient sans problème dans la fenêtre d'Opus 5.5 (1 million de tokens).

| Critère | Tout dans le prompt (+ cache, module 08) | Recherche, puis seulement les bons passages (RAG) |
|---|---|---|
| **Taille** | limitée par la fenêtre de contexte, et la qualité baisse quand le modèle doit trouver une aiguille dans une botte de foin | illimitée : seul le résultat de la recherche part dans la requête |
| **Coût par question** | tout le corpus à chaque appel : 6 000 tokens × 4 $ / M = 0,024 $, ou 0,0012 $ en lecture de cache (0,20 $ / M) | quelques morceaux : 500 à 2 000 tokens |
| **Fraîcheur** | renvoyer le corpus à jour suffit, mais chaque modification invalide le cache | on réindexe le document modifié, rien d'autre |
| **Droits d'accès** | tout le monde voit tout ce qui est dans le prompt | on filtre les documents **avant** la recherche selon les droits de l'utilisateur |
| **Traçabilité** | possible avec les citations | naturelle : on sait quels passages ont servi |
| **Complexité** | aucune | un index, un découpage, un seuil à régler… et une étape de plus qui peut rater |

Sois honnête avec toi-même : pour 12 documents stables et lisibles par tous, **tout envoyer avec le cache est plus simple et à peine plus cher**. Le RAG devient nécessaire quand le corpus grossit (la convention collective, les procédures de l'entrepôt, cinq ans de notes de service), quand il change souvent, quand tous les salariés ne doivent pas tout voir, ou quand tu veux citer précisément tes sources. Cordée en est là : le service RH veut ajouter les documents réservés aux managers. L'exercice travaille sur 12 documents, mais le mécanisme est celui qui tient à 12 000.

:::info[Et le fine-tuning ?]
Réentraîner un modèle sur tes documents ne lui apprend pas à les citer, coûte cher, et tout est à refaire à chaque mise à jour du barème. Pour des **faits** qui changent, la recherche gagne. Le fine-tuning sert à changer un style ou un comportement, pas à apprendre une base documentaire.
:::

## Le pipeline RAG

Un système RAG a deux temps. **Hors ligne**, on prépare les documents une fois pour toutes (et à chaque mise à jour). **En ligne**, à chaque question, on cherche, on assemble, on génère.

```mermaid
flowchart LR
    subgraph IDX["Indexation (hors ligne)"]
        D["data/docs/*.md"] --> C["Découpage<br/>en morceaux"]
        C --> T["Tokenisation<br/>ou embeddings"]
        T --> I[("Index<br/>BM25 / vecteurs")]
    end
    subgraph REQ["Requête (en ligne)"]
        Q["Question du salarié"] --> R["Recherche<br/>score de chaque morceau"]
        I --> R
        R --> S{"Score >= seuil ?"}
        S -- non --> N["« Aucun document »<br/>pas d'appel à l'API"]
        S -- oui --> A["Assemblage<br/>top 3 en blocs document"]
        A --> G["Claude<br/>génère la réponse"]
        G --> CI["Citations<br/>section Sources"]
    end
```

| Étape | Rôle | Ce qui se règle |
|---|---|---|
| Découpage | transformer des documents en unités qu'on peut retrouver et envoyer | taille, frontières (titres, paragraphes), chevauchement, métadonnées |
| Indexation | précalculer ce qui rend la recherche rapide | lexicale (BM25), sémantique (embeddings), ou les deux |
| Recherche | noter chaque morceau par rapport à la question | formule de score, nombre de résultats (k) |
| Seuil | refuser de répondre quand rien n'est pertinent | valeur du seuil, calibrée sur des questions réelles |
| Assemblage | construire la requête | blocs `document`, titres, citations, ordre |
| Génération | Claude répond à partir des passages | consigne « réponds seulement avec les documents, sinon dis que tu ne sais pas » |
| Citation | montrer d'où vient chaque affirmation | affichage des sources |

Chaque étape peut rater indépendamment : un bon modèle ne rattrape pas une recherche qui a ramené le mauvais passage. Quand une réponse est fausse, regarde **d'abord** ce qui a été envoyé.

## Découper les documents

Le **morceau** (*chunk*) est l'unité que l'on retrouve et que l'on envoie. Trop gros, il dilue l'information et coûte cher ; trop petit, il perd son contexte (« Le plafond est de 20 € » : 20 € pour quoi ?).

| Stratégie | Principe | Bon pour | Limite |
|---|---|---|---|
| Taille fixe | tous les N tokens (ou caractères), avec un chevauchement de 10 à 20 % | texte sans structure (transcriptions, mails) | coupe au milieu d'une phrase ou d'une règle |
| Par structure | une section Markdown, un article de règlement, une page de FAQ | documents rédigés avec des titres | sections de tailles très inégales |
| Par paragraphe ou phrase | regrouper des paragraphes jusqu'à une taille cible | prose | fragmente les listes et les tableaux |
| Sémantique | couper là où le sujet change (similarité entre phrases) | longs textes sans titres | plus lent, demande des embeddings |

Repères pratiques : vise 100 à 800 tokens par morceau, garde des **métadonnées** avec chaque morceau (fichier, titre, section, date de version, droits d'accès) et commence par la structure quand elle existe. Les documents RH de Cordée sont en Markdown avec des titres `##` : une section = un morceau.

:::tabs
```ts
import fs from "node:fs";

interface Morceau {
  fichier: string;
  titre: string; // « Document › Section » : servira de titre au bloc document
  texte: string;
}

function decouper(fichier: string): Morceau[] {
  const contenu = fs.readFileSync(`data/docs/${fichier}`, "utf8");
  const document = contenu.match(/^# (.+)$/m)?.[1] ?? fichier;
  return contenu
    .split(/^## /m) // une section Markdown = un morceau
    .slice(1) // ce qui précède la première section (titre, version) n'est pas indexé
    .map((bloc) => {
      const [section, ...lignes] = bloc.split("\n");
      return { fichier, titre: `${document} › ${section.trim()}`, texte: lignes.join("\n").trim() };
    });
}
```
```python
import re
from dataclasses import dataclass
from pathlib import Path


@dataclass
class Morceau:
    fichier: str
    titre: str  # « Document › Section » : servira de titre au bloc document
    texte: str


def decouper(fichier: str) -> list[Morceau]:
    contenu = Path("data/docs", fichier).read_text(encoding="utf-8")
    titre = re.search(r"^# (.+)$", contenu, re.MULTILINE)
    document = titre.group(1) if titre else fichier
    morceaux = []
    # une section Markdown = un morceau ; ce qui précède la première section n'est pas indexé
    for bloc in re.split(r"^## ", contenu, flags=re.MULTILINE)[1:]:
        section, _, texte = bloc.partition("\n")
        morceaux.append(Morceau(fichier, f"{document} › {section.strip()}", texte.strip()))
    return morceaux
```
:::

## La recherche lexicale : BM25

Première idée pour retrouver un morceau : compter les mots de la question qu'il contient. Elle a trois défauts. Un mot banal (« jour », présent partout) pèse autant qu'un mot rare (« kilométrique ») ; un morceau qui répète « voiture » dix fois écrase tout ; et un long morceau contient mécaniquement plus de mots. **BM25** (*Best Matching 25*), la formule de référence des moteurs de recherche depuis les années 1990, corrige les trois.

Pour une question de termes `t` et un morceau `d` :

```
idf(t)   = ln(1 + (N − df(t) + 0,5) / (df(t) + 0,5))
score(d) = Σ   idf(t) × tf(t, d) × (k1 + 1) / (tf(t, d) + k1 × (1 − b + b × |d| / avgdl))
           t
```

| Symbole | Sens | Ce qu'il corrige |
|---|---|---|
| `N` | nombre de morceaux de l'index | |
| `df(t)` | nombre de morceaux qui contiennent `t` | **rareté** : un terme présent partout a un `idf` proche de 0, un terme rare un `idf` élevé |
| `tf(t, d)` | nombre d'occurrences de `t` dans `d` | |
| `k1` (souvent 1,2) | vitesse de saturation | **saturation** : la contribution d'un terme plafonne à `idf × (k1 + 1)`, même s'il est répété 50 fois |
| `|d|`, `avgdl` | longueur du morceau, longueur moyenne | **longueur** : à occurrences égales, un morceau long compte moins qu'un morceau court |
| `b` (souvent 0,75) | poids de la normalisation par la longueur | `b = 0` : pas de normalisation ; `b = 1` : normalisation complète |

Un exemple à la main, sur quatre morceaux (c'est l'exemple `bm25` de ce module) et la question « Combien est remboursée la voiture personnelle ? » :

| Morceau | Longueur | Termes trouvés | Score |
|---|---|---|---|
| D1 « Frais kilométriques : la voiture personnelle est remboursée 0,42 € par kilomètre. » | 7 | rembou, voitur, person (tf = 1 chacun) | **2,287** |
| D2 « Repas : un repas en déplacement est remboursé jusqu'à 20 €… » | 7 | rembou | 0,762 |
| D3 « Télétravail : deux jours par semaine… » | 8 | aucun | 0 |
| D4 « Véhicules de service : réserve la voiture partagée… La voiture personnelle reste le dernier recours, la voiture partagée est prioritaire. » | 14 | voitur (tf = 3), person (tf = 1) | 1,538 |

Chaque terme présent dans 2 morceaux sur 4 a un `idf` de ln(1 + 2,5 / 2,5) = 0,693. Regarde D4 : « voiture » y apparaît trois fois mais ne rapporte que 0,973, pas 3 × 0,762 (saturation) ; et « personnelle », présent une fois comme dans D1, ne rapporte que 0,565 parce que D4 est deux fois plus long que la moyenne (normalisation). D1, court et qui contient les trois termes, gagne.

### Avant de compter : tokeniser

« Kilomètre », « kilomètres » et « kilométriques » doivent se retrouver. Le **tokeniseur** transforme un texte en termes comparables, et il doit traiter la question **exactement** comme les documents :

1. minuscules, accents retirés (`é` → `e`), découpage sur tout ce qui n'est ni lettre ni chiffre ;
2. **mots vides** retirés (le, de, est, pour, combien…) : ils sont partout et ne discriminent rien ;
3. **racinisation** : ramener les variantes d'un mot à une forme commune. Une version grossière suffit pour commencer : retirer le pluriel, puis garder les 6 premières lettres (`kilometriques` → `kilome`, `remboursement` → `rembou`). Les vrais racinisateurs du français (Snowball, par exemple) sont plus fins.

Le tokeniseur fait partie du contrat de l'index : si tu le modifies, il faut réindexer.

### BM25 en code

:::tabs
```ts
const K1 = 1.2;
const B = 0.75;

/** Scores BM25 de chaque morceau (déjà tokenisé) pour les termes d'une question. */
function scoresBM25(morceaux: string[][], question: string[]): number[] {
  const N = morceaux.length;
  const avgdl = morceaux.reduce((total, m) => total + m.length, 0) / N;
  const df = new Map<string, number>();
  for (const m of morceaux) for (const terme of new Set(m)) df.set(terme, (df.get(terme) ?? 0) + 1);

  const termes = [...new Set(question)]; // chaque terme de la question compte une fois
  return morceaux.map((m) => {
    let score = 0;
    for (const terme of termes) {
      const tf = m.filter((x) => x === terme).length;
      if (tf === 0) continue;
      const n = df.get(terme) ?? 0;
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      score += (idf * tf * (K1 + 1)) / (tf + K1 * (1 - B + (B * m.length) / avgdl));
    }
    return score;
  });
}
```
```python
import math

K1 = 1.2
B = 0.75


def scores_bm25(morceaux: list[list[str]], question: list[str]) -> list[float]:
    """Scores BM25 de chaque morceau (déjà tokenisé) pour les termes d'une question."""
    n_morceaux = len(morceaux)
    avgdl = sum(len(m) for m in morceaux) / n_morceaux
    df: dict[str, int] = {}
    for m in morceaux:
        for terme in set(m):
            df[terme] = df.get(terme, 0) + 1

    termes = dict.fromkeys(question)  # chaque terme de la question compte une fois
    scores = []
    for m in morceaux:
        score = 0.0
        for terme in termes:
            tf = m.count(terme)
            if tf == 0:
                continue
            n = df.get(terme, 0)
            idf = math.log(1 + (n_morceaux - n + 0.5) / (n + 0.5))
            score += idf * tf * (K1 + 1) / (tf + K1 * (1 - B + B * len(m) / avgdl))
        scores.append(score)
    return scores
```
:::

Cette version recalcule `df` à chaque question : en production, on construit l'index une fois (les `tf` de chaque morceau, les `df`, `avgdl`) et on ne fait plus que le calcul du score. C'est ce que tu feras dans l'exercice. Au-delà de quelques milliers de morceaux, on passe à un moteur qui stocke un index inversé (terme → morceaux) : la recherche plein texte de ta base de données ou un moteur de recherche dédié, qui implémentent BM25.

:::warning[Un score BM25 n'est pas une probabilité]
Il n'a pas d'échelle fixe : il dépend du corpus, de la longueur de la question, du nombre de termes rares. Une question d'un seul mot (« télétravail ? ») plafonne bien plus bas qu'une question de cinq mots. Un seuil absolu se calibre donc **sur ton corpus et des questions réelles** (module 10), et se recalibre quand le corpus change beaucoup.
:::

## Embeddings et recherche hybride

BM25 ne comprend pas le sens : « voiture perso » ne trouve pas « véhicule personnel » (tokens `voitur`, `perso` contre `vehicu`, `person`). Les **embeddings** répondent à ce problème : un modèle transforme chaque texte en un vecteur de quelques centaines de nombres, tel que deux textes de sens proche ont des vecteurs proches. On compare la question aux morceaux par **similarité cosinus**.

Anthropic ne propose **pas** de modèle d'embeddings : sa documentation renvoie vers des fournisseurs tiers (Voyage AI, par exemple). En pratique : tu appelles l'API du fournisseur pour vectoriser chaque morceau à l'indexation, puis chaque question ; tu stockes les vecteurs dans une base vectorielle (une extension de ta base SQL ou un service dédié) qui renvoie les plus proches voisins.

| | Lexicale (BM25) | Sémantique (embeddings) |
|---|---|---|
| Trouve | les mots exacts : codes, références, noms propres (« CACES », « CMD-1042 ») | les reformulations, les synonymes, une autre langue |
| Rate | les synonymes et les fautes de frappe | les identifiants rares, les négations, les chiffres précis |
| Coût | nul, local | un appel à un fournisseur par morceau et par question, un stockage vectoriel |
| Explicable | oui : on voit quels termes ont compté | peu |

Les deux se complètent : la **recherche hybride** lance les deux recherches et fusionne les classements. La fusion la plus simple et la plus robuste est la **Reciprocal Rank Fusion** (RRF) : chaque morceau reçoit `1 / (60 + rang)` dans chaque classement, et on additionne. Elle ne compare que des rangs, donc peu importe que les scores BM25 et cosinus n'aient pas la même échelle.

:::tabs
```ts
/** Fusionne plusieurs classements (listes d'identifiants, du meilleur au moins bon). */
function fusionRRF(classements: string[][], k = 60): string[] {
  const scores = new Map<string, number>();
  for (const classement of classements) {
    classement.forEach((id, rang) => scores.set(id, (scores.get(id) ?? 0) + 1 / (k + rang + 1)));
  }
  return [...scores.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

// const resultats = fusionRRF([classementBM25, classementEmbeddings]).slice(0, 3);
```
```python
def fusion_rrf(classements: list[list[str]], k: int = 60) -> list[str]:
    """Fusionne plusieurs classements (listes d'identifiants, du meilleur au moins bon)."""
    scores: dict[str, float] = {}
    for classement in classements:
        for rang, identifiant in enumerate(classement, start=1):
            scores[identifiant] = scores.get(identifiant, 0.0) + 1 / (k + rang)
    return sorted(scores, key=scores.get, reverse=True)


# resultats = fusion_rrf([classement_bm25, classement_embeddings])[:3]
```
:::

Étape suivante, si la qualité ne suffit pas : un **reranker**, un modèle qui relit la question et chacun des 20 à 50 meilleurs candidats ensemble et les reclasse plus finement. Chaque brique ajoutée se justifie par une mesure : construis d'abord un jeu de questions avec les morceaux attendus (module 10), puis compare.

## Le contextual retrieval

Un morceau isolé perd son contexte. La section « Délais de remboursement » commence par « Les notes de frais d'un mois sont à saisir avant le 5 du mois suivant » : rien n'y dit que c'est la politique de Cordée, ni que les frais kilométriques en font partie. Deux remèdes, du plus simple au plus efficace :

1. **Des en-têtes contextuels** : indexer le titre du document et de la section avec le texte. C'est ce que fait l'exercice (`tokens` = document + section + texte) : la section « Frais kilométriques » contient ainsi le mot « frais » de son titre de document.
2. **Le contextual retrieval** (technique publiée par Anthropic) : à l'indexation, demander à Claude, pour chaque morceau, une ou deux phrases qui le situent dans son document, puis indexer `contexte + morceau` en BM25 et en embeddings. Dans les mesures publiées par Anthropic, les échecs de recherche baissent d'environ moitié, davantage avec un reranker.

```mermaid
flowchart LR
    DOC["Document complet<br/>mis en cache"] --> P["Claude : situe ce morceau<br/>dans le document"]
    M["Morceau n"] --> P
    P --> CTX["« Section de la politique de notes de frais<br/>de Cordée sur les délais… »"]
    CTX --> IDX[("Index : contexte + morceau")]
    M --> IDX
```

Le document entier est le même pour tous ses morceaux : on le place en tête de la requête avec un `cache_control` (module 08), et seuls le morceau et la consigne changent d'un appel à l'autre. Le coût d'indexation baisse d'autant.

:::tabs
```ts
const response = await client.messages.create({
  model: "claude-sonnet-5-5",
  max_tokens: 16000,
  output_config: { effort: "low" }, // tâche courte, répétée sur tout le corpus
  messages: [
    {
      role: "user",
      content: [
        { type: "text", text: `<document>\n${document}\n</document>`, cache_control: { type: "ephemeral" } },
        {
          type: "text",
          text:
            `Voici un morceau de ce document :\n<morceau>\n${morceau}\n</morceau>\n` +
            "Écris une ou deux phrases qui situent ce morceau dans l'ensemble du document, pour améliorer sa recherche. " +
            "Réponds uniquement par ces phrases.",
        },
      ],
    },
  ],
});
```
```python
response = client.messages.create(
    model="claude-sonnet-5-5",
    max_tokens=16000,
    output_config={"effort": "low"},  # tâche courte, répétée sur tout le corpus
    messages=[
        {
            "role": "user",
            "content": [
                {"type": "text", "text": f"<document>\n{document}\n</document>", "cache_control": {"type": "ephemeral"}},
                {
                    "type": "text",
                    "text": (
                        f"Voici un morceau de ce document :\n<morceau>\n{morceau}\n</morceau>\n"
                        "Écris une ou deux phrases qui situent ce morceau dans l'ensemble du document, pour améliorer sa recherche. "
                        "Réponds uniquement par ces phrases."
                    ),
                },
            ],
        }
    ],
)
```
:::

Sur un gros corpus, c'est typiquement le travail d'un modèle moins cher, lancé en Batch API (−50 %, module 08) : à condition de **mesurer** que la recherche s'améliore vraiment (module 10). Le contexte généré sert à la **recherche** ; ce que tu envoies ensuite à Claude pour répondre reste le morceau d'origine.

## Les blocs document et les citations

Tu as retrouvé trois morceaux. Tu pourrais les coller dans le prompt entre des balises `<doc>` (module 02). L'API propose mieux : le bloc **`document`**, qui porte un titre et peut activer les **citations**. Claude indique alors, pour chaque affirmation, le passage exact qui la justifie.

```mermaid
sequenceDiagram
    participant U as Salarié
    participant P as Ton programme
    participant X as Index BM25
    participant A as API Claude
    U->>P: « Combien est remboursé un trajet en voiture personnelle ? »
    P->>X: rechercher(question)
    X-->>P: 10,89 Frais kilométriques<br/>7,84 Choisir son moyen de transport<br/>2,93 … (sous le seuil)
    P->>A: system + 1 message user :<br/>2 blocs document (titre, citations) + question
    A-->>P: blocs text, dont certains<br/>portent des citations char_location
    P->>U: réponse recollée<br/>puis Sources : titre et extrait cité
```

### La requête

```json
{
  "model": "claude-sonnet-5-5",
  "max_tokens": 16000,
  "system": "Tu es l'assistant RH de Cordée… Réponds uniquement à partir des documents fournis…",
  "messages": [
    {
      "role": "user",
      "content": [
        {
          "type": "document",
          "source": { "type": "text", "media_type": "text/plain", "data": "Les trajets professionnels effectués avec votre véhicule personnel sont remboursés selon le barème interne : 0,42 € par kilomètre pour une voiture…" },
          "title": "Notes de frais et frais kilométriques › Frais kilométriques",
          "citations": { "enabled": true }
        },
        {
          "type": "document",
          "source": { "type": "text", "media_type": "text/plain", "data": "Le train est la règle pour les trajets de moins de quatre heures…" },
          "title": "Déplacements professionnels › Choisir son moyen de transport",
          "citations": { "enabled": true }
        },
        { "type": "text", "text": "Combien est remboursé un trajet en voiture personnelle ?" }
      ]
    }
  ]
}
```

| Champ | Rôle |
|---|---|
| `source` | `{ type: "text", media_type: "text/plain", data }` pour du texte brut ; d'autres sources plus bas (PDF, fichier, contenu personnalisé) |
| `title` | repris dans chaque citation (`document_title`) : c'est ce que tu afficheras dans les sources |
| `citations` | `{ enabled: true }` : à mettre sur **tous** les documents de la requête, ou sur aucun |
| `context` (optionnel) | informations sur le document (date de version, auteur) que Claude lit mais ne cite pas |

Les documents viennent **avant** la question : avec de longs contextes, c'est l'ordre qui donne les meilleurs résultats.

### La réponse

Avec les citations, la réponse n'est plus un seul bloc `text` : elle est **découpée** là où les sources changent, et les blocs qui s'appuient sur un document portent un tableau `citations`.

```json
{
  "content": [
    { "type": "thinking", "thinking": "", "signature": "EqQBCgIYAhIM…" },
    { "type": "text", "text": "Avec ta voiture personnelle, tu es remboursé " },
    {
      "type": "text",
      "text": "0,42 € par kilomètre",
      "citations": [
        {
          "type": "char_location",
          "cited_text": "Les trajets professionnels effectués avec votre véhicule personnel sont remboursés selon le barème interne : 0,42 € par kilomètre pour une voiture, 0,18 € par kilomètre pour un deux-roues motorisé et 0,25 € par kilomètre pour un vélo, électrique ou non.",
          "document_index": 0,
          "document_title": "Notes de frais et frais kilométriques › Frais kilométriques",
          "start_char_index": 0,
          "end_char_index": 253
        }
      ]
    },
    { "type": "text", "text": ", hors trajet entre ton domicile et ton lieu de travail." }
  ],
  "stop_reason": "end_turn"
}
```

| Champ d'une citation | Contenu |
|---|---|
| `type` | dépend du document cité : `char_location` (texte brut), `page_location` (PDF), `content_block_location` (contenu personnalisé) |
| `cited_text` | le passage cité, mot pour mot. Il n'est pas compté dans les tokens de sortie |
| `document_index` | position du document dans la requête, à partir de 0 |
| `document_title` | le `title` que tu as donné au document |
| localisation | `start_char_index` / `end_char_index` (caractères, à partir de 0) ; `start_page_number` / `end_page_number` (pages, à partir de 1) ; `start_block_index` / `end_block_index` (blocs, à partir de 0, fin exclue) |

Pour afficher la réponse : **recolle** tous les blocs `text` sans séparateur (un `console.log` par bloc couperait les phrases), puis construis les sources à partir des citations, sans doublon.

:::tabs
```ts
function afficherAvecSources(response: Anthropic.Message) {
  const blocs = response.content.filter((b): b is Anthropic.TextBlock => b.type === "text");
  console.log(blocs.map((b) => b.text).join(""));

  const sources = new Map<string, string>(); // clé : document + extrait
  for (const bloc of blocs) {
    for (const c of bloc.citations ?? []) {
      if (c.type !== "char_location" && c.type !== "page_location" && c.type !== "content_block_location") continue;
      sources.set(`${c.document_index}|${c.cited_text}`, `- ${c.document_title} : « ${c.cited_text.trim()} »`);
    }
  }
  console.log(sources.size ? `\nSources :\n${[...sources.values()].join("\n")}` : "\nSources : aucune citation");
}
```
```python
def afficher_avec_sources(response: Message) -> None:
    blocs = [b for b in response.content if b.type == "text"]
    print("".join(b.text for b in blocs))

    sources: dict[tuple[int, str], str] = {}  # clé : document + extrait
    for bloc in blocs:
        for c in bloc.citations or []:
            if c.type in ("char_location", "page_location", "content_block_location"):
                sources.setdefault((c.document_index, c.cited_text), f"- {c.document_title} : « {c.cited_text.strip()} »")
    print("\nSources :\n" + "\n".join(sources.values()) if sources else "\nSources : aucune citation")
```
:::

En TypeScript, `bloc.citations` est une union de cinq types de citations : le test sur `c.type` donne accès à `document_title` et `document_index`, que les citations de recherche web n'ont pas.

### Les règles à connaître

- **Pas de bêta** : les citations font partie de l'API standard.
- **Tous ou aucun** : active `citations` sur chaque bloc document de la requête.
- **Incompatibles avec les sorties structurées** : `output_config.format` et les citations dans la même requête donnent une erreur 400. Si tu veux du JSON *et* des sources, fais deux étapes, ou demande la réponse en texte et extrais ensuite.
- **Ne renvoie pas des citations dans un message `user`** : avec la version d'API actuelle (`2026-10-21`, celle des SDK installés), un bloc `text` qui porte des `citations` dans un message `user` donne une erreur 400. Renvoyer la réponse de Claude **telle quelle** comme message `assistant` dans une conversation reste valide ; mais si tu transmets cette réponse à un autre appel (un relecteur, un second agent), envoie son texte sans les citations.
- **Le contenu personnalisé** (`source: { type: "content", content: [blocs text] }`) te laisse choisir la granularité : chaque bloc text est une unité citable, et la citation renvoie des indices de blocs (`content_block_location`).

:::info[Variante : les blocs `search_result`]
L'API a aussi un bloc `search_result` (`source`, `title`, `content` : liste de blocs text, `citations: { enabled: true }`) pensé pour des résultats de recherche, avec des citations `search_result_location`. Son intérêt : il peut être renvoyé **par un outil**, dans un `tool_result`. C'est la base du *RAG agentique* : au lieu de chercher une fois avant d'appeler Claude, tu lui donnes un outil `rechercher_docs` (modules 05 et 07), il reformule et cherche autant de fois que nécessaire, et cite les résultats.
:::

## PDF et Files API

Les documents de l'intranet sont souvent des PDF : le règlement intérieur, le livret d'accueil, la notice de la mutuelle. Claude lit les PDF directement, texte **et** mise en page : chaque page est analysée comme du texte extrait et comme une image, ce qui permet de lire les tableaux et les schémas. Compte de l'ordre de 1 500 à 3 000 tokens par page selon la densité.

Le plus direct : le PDF en base64 dans un bloc document, **avant** la question.

:::tabs
```ts
import fs from "node:fs";

const pdf = fs.readFileSync("livret-accueil.pdf").toString("base64"); // base64 sans retour à la ligne

const response = await client.messages.create({
  model: "claude-sonnet-5-5",
  max_tokens: 16000,
  messages: [
    {
      role: "user",
      content: [
        {
          type: "document",
          source: { type: "base64", media_type: "application/pdf", data: pdf },
          title: "Livret d'accueil",
          citations: { enabled: true }, // citations page_location, pages numérotées à partir de 1
        },
        { type: "text", text: "Que faire si je perds mon badge ?" },
      ],
    },
  ],
});
```
```python
import base64
from pathlib import Path

pdf = base64.standard_b64encode(Path("livret-accueil.pdf").read_bytes()).decode()  # sans retour à la ligne

response = client.messages.create(
    model="claude-sonnet-5-5",
    max_tokens=16000,
    messages=[
        {
            "role": "user",
            "content": [
                {
                    "type": "document",
                    "source": {"type": "base64", "media_type": "application/pdf", "data": pdf},
                    "title": "Livret d'accueil",
                    "citations": {"enabled": True},  # citations page_location, pages numérotées à partir de 1
                },
                {"type": "text", "text": "Que faire si je perds mon badge ?"},
            ],
        }
    ],
)
```
:::

| Limite des PDF | Valeur |
|---|---|
| Taille d'une requête | 32 Mo |
| Pages par requête | 600 |
| Source acceptée | `base64`, `url` (PDF accessible publiquement) ou `file` (Files API) |

Quand le même PDF sert à plusieurs questions, le renvoyer en base64 à chaque fois alourdit chaque requête. La **Files API** (sortie de bêta) permet de le téléverser **une fois** puis de le référencer par son identifiant :

:::tabs
```ts
import fs from "node:fs";
import Anthropic, { toFile } from "@anthropic-ai/sdk";

const fichier = await client.files.upload({
  file: await toFile(fs.createReadStream("livret-accueil.pdf"), "livret-accueil.pdf", { type: "application/pdf" }),
});

const response = await client.messages.create({
  model: "claude-sonnet-5-5",
  max_tokens: 16000,
  messages: [
    {
      role: "user",
      content: [
        { type: "document", source: { type: "file", file_id: fichier.id }, title: "Livret d'accueil", citations: { enabled: true } },
        { type: "text", text: "Que faire si je perds mon badge ?" },
      ],
    },
  ],
});

await client.files.delete(fichier.id); // un fichier reste stocké jusqu'à sa suppression
```
```python
from pathlib import Path

fichier = client.files.upload(
    file=("livret-accueil.pdf", Path("livret-accueil.pdf").read_bytes(), "application/pdf"),
)

response = client.messages.create(
    model="claude-sonnet-5-5",
    max_tokens=16000,
    messages=[
        {
            "role": "user",
            "content": [
                {"type": "document", "source": {"type": "file", "file_id": fichier.id}, "title": "Livret d'accueil", "citations": {"enabled": True}},
                {"type": "text", "text": "Que faire si je perds mon badge ?"},
            ],
        }
    ],
)

client.files.delete(fichier.id)  # un fichier reste stocké jusqu'à sa suppression
```
:::

| Files API | |
|---|---|
| Taille maximale d'un fichier | 500 Mo |
| Stockage | 100 Go par organisation ; un fichier reste jusqu'à sa suppression (ou jusqu'à `expires_in_seconds` si tu le fixes au téléversement) |
| Prix | téléverser, lister, supprimer : gratuit ; le contenu utilisé dans un message est facturé comme des tokens d'entrée, à chaque requête |
| Disponibilité | API Claude ; pas sur Amazon Bedrock ni Google Vertex AI |

La Files API évite de **retransmettre** le fichier, pas de le **payer** : chaque question qui référence le PDF paie ses tokens. Pour un PDF interrogé souvent, ajoute le cache de prompt (module 08). Et pour un corpus de PDF trop gros pour une requête, on revient au pipeline RAG : extraire le texte, découper par page ou par section, indexer.

## Quand ça rate : les échecs typiques

| Symptôme | Cause probable | Remède |
|---|---|---|
| Claude répond « je ne sais pas » alors que l'info existe | le bon morceau n'a pas été retrouvé (synonyme, question trop courte, mauvais découpage) | affiche la trace de recherche ; en-têtes contextuels, recherche hybride, découpage par structure |
| Réponse juste mais sources hors sujet en plus | des morceaux faibles ont été envoyés pour « faire 3 » | un seuil de score, et ne jamais compléter jusqu'à k |
| Réponse inventée, plausible | rien de pertinent n'a été envoyé et Claude a comblé avec ses connaissances générales | seuil : **pas d'appel** sous le seuil ; consigne « uniquement à partir des documents, sinon dis que tu ne sais pas » |
| Réponse qui mélange deux règles | deux morceaux se ressemblent (frais kilométriques et forfait mobilités) | titres explicites sur les documents, citations affichées pour que l'utilisateur vérifie |
| Information périmée | deux versions d'un document dans l'index | une seule version indexée, la date en métadonnée (`context`), réindexation à chaque mise à jour |
| Fuite d'information | un document réservé aux managers retrouvé pour un salarié | filtrer par droits **avant** la recherche, jamais en demandant à Claude de « ne pas en parler » |

Deux garde-fous travaillent ensemble contre les réponses inventées. Le **seuil** agit avant l'appel : sous le seuil, ton programme répond lui-même qu'il n'a rien trouvé, sans dépenser un token. La **consigne** agit pendant la génération, pour les cas où un morceau passe le seuil sans contenir la réponse :

:::tabs
```ts
const SYSTEM = `Tu es l'assistant RH de Cordée. Tu réponds aux questions des salariés sur les règles internes.
- Réponds uniquement à partir des documents fournis dans le message, jamais à partir de tes connaissances générales.
- Certains documents peuvent être hors sujet : ignore-les.
- Si les documents ne permettent pas de répondre, dis-le clairement (« Je ne trouve pas la réponse dans la documentation RH. »)
  et propose de contacter le service RH. N'invente jamais un montant, un délai ou une règle.`;

const SCORE_MIN = 4.0; // calibré sur les questions réelles du service RH
const selection = resultats.filter((r) => r.score >= SCORE_MIN).slice(0, 3);
if (selection.length === 0) {
  console.log("Je ne trouve aucun document sur ce sujet dans la documentation RH.");
  process.exit(0); // pas d'appel : rien à donner à Claude
}
```
```python
SYSTEM = """Tu es l'assistant RH de Cordée. Tu réponds aux questions des salariés sur les règles internes.
- Réponds uniquement à partir des documents fournis dans le message, jamais à partir de tes connaissances générales.
- Certains documents peuvent être hors sujet : ignore-les.
- Si les documents ne permettent pas de répondre, dis-le clairement (« Je ne trouve pas la réponse dans la documentation RH. »)
  et propose de contacter le service RH. N'invente jamais un montant, un délai ou une règle."""

SCORE_MIN = 4.0  # calibré sur les questions réelles du service RH
selection = [r for r in resultats if r.score >= SCORE_MIN][:3]
if not selection:
    print("Je ne trouve aucun document sur ce sujet dans la documentation RH.")
    sys.exit(0)  # pas d'appel : rien à donner à Claude
```
:::

Sur le corpus de l'exercice, « Qui va gagner le championnat de France de foot ? » obtient un meilleur score de 3,13 (le mot « France », dans « attestation destinée à France Travail ») : sous le seuil de 4, pas d'appel. « Quel temps fera-t-il demain à Annecy ? » atteint 4,48 (« temps de travail », « magasin d'Annecy ») : le morceau part, et c'est la consigne qui doit faire répondre « je ne sais pas ». Et « Combien de télétravail ? », une vraie question, n'obtient que 3,76 : un seul terme, score bas. Aucun seuil ne sépare parfaitement ces cas ; c'est un compromis, que l'on mesure sur un jeu de questions étiquetées (module 10).

## Pièges à éviter

- **Envoyer k morceaux quoi qu'il arrive** : sous le seuil, un morceau ne fait que distraire le modèle et coûter des tokens.
- **Un `console.log` / `print` par bloc text** : avec les citations, les phrases arrivent en morceaux ; recolle-les.
- **Activer les citations sur certains documents seulement** : c'est tous ou aucun.
- **Combiner citations et `output_config.format`** : erreur 400.
- **Tokeniser la question autrement que les documents** : les termes ne se rencontrent plus, la recherche rend des zéros.
- **Juger le modèle avant la recherche** : quand une réponse est fausse, regarde d'abord la trace des morceaux envoyés.
- **Confier les droits d'accès au prompt** : un document qui ne doit pas être vu ne doit pas être envoyé.
- **Renvoyer un bloc text avec ses citations dans un message `user`** : erreur 400 avec la version d'API actuelle.

## À retenir

- Pour un petit corpus stable, tout mettre dans le prompt avec le cache est souvent le plus simple ; le RAG s'impose avec la taille, la fraîcheur, les droits d'accès et le besoin de sources.
- Le pipeline : découper (avec métadonnées), indexer, rechercher, filtrer par un seuil, assembler en blocs document, générer, citer.
- BM25 note un morceau par la rareté des termes (idf), leur fréquence saturée (k1) et la longueur du morceau (b) ; son score n'a pas d'échelle fixe et le seuil se calibre.
- Les embeddings (fournisseur tiers) trouvent les reformulations ; la recherche hybride fusionne les deux classements (RRF) ; le contextual retrieval situe chaque morceau dans son document avant de l'indexer.
- Un bloc `document` porte une source, un `title` et `citations: { enabled: true }` sur tous les documents ; les documents se placent avant la question.
- La réponse citée arrive en plusieurs blocs `text` ; chaque citation donne `cited_text`, `document_index`, `document_title` et une localisation (caractères, pages ou blocs).
- PDF : en base64, par URL ou par `file_id` avec la Files API (téléversé une fois, payé à chaque usage) ; citations par pages.
- Contre les réponses inventées : pas d'appel sous le seuil, et une consigne explicite « sinon, dis que tu ne sais pas ».

Place à l'exercice : un assistant RH qui cherche lui-même dans la documentation de Cordée avec un BM25 que tu écris, envoie les bons passages à Claude et affiche les sources qu'il cite.
