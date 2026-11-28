# Veille concurrentielle : projet final

Lundi, comité de direction de Cordée. Hélène Vasseur, la directrice, pose une question simple : « Qu'ont fait nos concurrents la semaine dernière ? » Silence. Quelqu'un a vu passer une promotion de Dahu Équipement, quelqu'un d'autre a entendu dire que Cairn & Crampon recrutait. Personne n'a de vue d'ensemble, et personne n'a le temps d'en faire une.

Ce projet construit l'assistant qui manquait : un agent qui, chaque lundi à 7 h, parcourt le web à la recherche de ce qu'ont fait les concurrents et les acteurs du marché, et produit un rapport **sourcé**, sans redire ce qui a déjà été signalé, sans dépasser son budget, et **sans inventer**. Il s'appuie sur un outil que tu n'as fait qu'entrevoir au module 05 : la recherche web, un **outil serveur** exécuté par Anthropic.

Ce guide te donne le besoin, une architecture, les faits à connaître sur les outils serveur, les décisions à prendre, les jalons et les pièges. Pas la solution.

## Le besoin

| Exigence | Ce que ça implique |
|---|---|
| Chaque semaine, tous les sujets | 5 concurrents et 3 thèmes de marché, décrits dans `data/veille.json` |
| Des faits, pas des impressions | Chaque fait du rapport est relié à au moins une source, vérifiée en code |
| Pas de redite | Comparer avec les rapports précédents : nouveau, mise à jour, déjà signalé |
| Deux formats | Markdown pour les humains, JSON pour les machines (et pour la mémoire) |
| Un budget | Plafond par semaine, recherches comprises |
| Tout seul | Planifié le lundi à 7 h, rejouable pour une semaine donnée |

### Les données

| Fichier | Contenu |
|---|---|
| `veille.json` | L'entreprise, les destinataires, 5 concurrents (profil, ce qu'il faut surveiller, priorité), 3 thèmes, les paramètres (recherches par sujet, budget, domaines bloqués, échelle d'importance) |
| `rapports/2026-S46.*`, `rapports/2026-S47.*` | Les deux rapports précédents, en JSON et en Markdown : ta mémoire de départ |
| `reponses-api/*.json` | Des réponses de l'API **enregistrées** pour la semaine S48, une par sujet, à rejouer avec ton faux serveur ; `index.json` décrit ce que chacune démontre |

:::warning[Des concurrents fictifs]
Dahu Équipement, Cairn & Crampon, Vire-Vertical, Bivouac Express et Les Ateliers du Rocher Gris **n'existent pas** (leurs domaines en `.example` sont réservés et inexistants). Lancée pour de vrai, ta veille ne trouvera rien sur eux, et c'est un excellent test : un bon agent répond « aucune information trouvée », un mauvais invente une promotion plausible. Les thèmes de marché, eux, trouveront de vrais résultats. Pour une veille utile, remplace les concurrents par tes propres cibles dans `veille.json`. Pour développer et tester, utilise les réponses enregistrées : elles décrivent une semaine riche, avec ses pièges.
:::

## Ce qu'il faut savoir des outils serveur

Au module 05, tes outils étaient **client** : Claude demandait, ton programme exécutait. La recherche web est un outil **serveur** : tu la déclares, Anthropic l'exécute pendant la génération, et les résultats arrivent **déjà dans la réponse**.

```mermaid
sequenceDiagram
    participant P as Ton agent
    participant A as API Claude
    participant W as Recherche web (Anthropic)
    P->>A: messages + tools [web_search_20260209, web_fetch_20260209]
    A->>W: requête 1
    W-->>A: résultats
    A->>W: requête 2
    W-->>A: résultats
    A-->>P: content = server_tool_use, web_search_tool_result, ..., text avec citations
    Note over P: stop_reason end_turn : rien à exécuter côté client
    P->>A: si pause_turn : renvoyer le contenu tel quel (message assistant)
    A-->>P: la suite, jusqu'à end_turn
```

| Fait | Conséquence pour ton code |
|---|---|
| Déclaration : `{ type: "web_search_20260209", name: "web_search", max_uses, allowed_domains \| blocked_domains, user_location }` | `allowed_domains` **ou** `blocked_domains`, jamais les deux. `max_uses` plafonne les recherches d'une requête. En TypeScript, n'annote pas le tableau en `Anthropic.Tool[]` : ce type ne couvre que les outils client |
| `web_fetch_20260209` lit une page dont l'URL **figure déjà** dans la conversation (sinon : erreur `url_not_in_prior_context`) | Il complète la recherche, il ne la remplace pas. `max_content_tokens` borne la taille de la page lue |
| Les versions `_20260209` font du **filtrage dynamique** : Claude écrit du code qui filtre les résultats avant qu'ils n'entrent dans le contexte | Ne déclare **pas** `code_execution` en plus : c'est déjà inclus. Attends-toi à des blocs que tu ne traites pas (exécution de code, recherches lancées depuis le code) : ignore-les sans planter. `07-seconde-main-filtrage.json` en montre une forme plausible, reconstituée d'après les types du SDK et non observée sur la vraie API |
| Les résultats arrivent dans des blocs `web_search_tool_result` (`url`, `title`, `page_age`, `encrypted_content`) | Les champs chiffrés sont opaques : renvoie-les tels quels, ne les modifie pas |
| Une **erreur d'outil serveur ne lève pas d'exception** : réponse 200, et le `content` du bloc de résultat est un objet `{ type: "web_search_tool_result_error", error_code }` (`max_uses_exceeded`, `too_many_requests`, `unavailable`…) | Teste la forme de `content` (liste ou objet d'erreur) ; un sujet dont la recherche a échoué est **non couvert**, pas « sans nouvelle » |
| `stop_reason: "pause_turn"` : la boucle côté serveur a atteint sa limite (10 itérations par défaut) | Renvoie `response.content` **tel quel** comme message `assistant`, **sans** message « continue », et rappelle l'API. Borne le nombre de reprises |
| Les phrases appuyées sur la recherche portent des `citations` (`web_search_result_location` : `url`, `title`, `cited_text`) | C'est ta matière première pour sourcer chaque fait |
| Les citations de `web_fetch` sont **désactivées par défaut** | Une phrase tirée d'une page lue par `web_fetch` n'a pas de citation : récupère l'URL dans le bloc `web_fetch_tool_result`, ou active `citations: { enabled: true }` sur l'outil |
| Facturation : les tokens (les résultats de recherche comptent en **entrée**, souvent plusieurs milliers par recherche), plus un prix par recherche | Compte les recherches avec `usage.server_tool_use.web_search_requests`. Vérifie le tarif par recherche sur la page des prix et mets-le dans une constante |

Voici la forme d'une réponse, réduite à l'essentiel (tirée de `reponses-api/01-dahu.json`) :

```json
{
  "content": [
    { "type": "thinking", "thinking": "", "signature": "Eq…" },
    { "type": "server_tool_use", "id": "srvtoolu_01…", "name": "web_search", "input": { "query": "Dahu Équipement promotion cordes novembre 2026" } },
    { "type": "web_search_tool_result", "tool_use_id": "srvtoolu_01…", "content": [
      { "type": "web_search_result", "url": "https://dahu-equipement.example/black-friday", "title": "Black Friday prolongé : -30 % sur les cordes | Dahu Équipement", "page_age": "26 novembre 2026", "encrypted_content": "Eq…" }
    ] },
    { "type": "text", "text": "Promotion Black Friday renforcée : ", "citations": null },
    { "type": "text", "text": "Dahu Équipement a porté sa remise sur les cordes de 25 % à 30 % et l'a prolongée jusqu'au lundi 30 novembre", "citations": [
      { "type": "web_search_result_location", "url": "https://dahu-equipement.example/black-friday", "title": "Black Friday prolongé : …", "cited_text": "Bonne nouvelle : le Black Friday continue ! -30 % sur toutes les cordes…", "encrypted_index": "Eq…" }
    ] }
  ],
  "stop_reason": "end_turn",
  "usage": { "input_tokens": 11240, "output_tokens": 1380, "server_tool_use": { "web_search_requests": 2, "web_fetch_requests": 0 } }
}
```

Remarque que le texte est **découpé en plusieurs blocs** : ceux qui s'appuient sur une source portent des citations, les autres non. Le texte complet, c'est la concaténation des blocs `text`.

Le seul piège de typage à connaître : le `content` d'un bloc de résultat est **soit une liste de résultats, soit un objet d'erreur**.

:::tabs
```ts
for (const bloc of response.content) {
  if (bloc.type === "web_search_tool_result" && !Array.isArray(bloc.content)) {
    console.error(`recherche en échec : ${bloc.content.error_code}`); // ex : too_many_requests
  }
}
```
```python
for bloc in response.content:
    if bloc.type == "web_search_tool_result" and not isinstance(bloc.content, list):
        print(f"recherche en échec : {bloc.content.error_code}", file=sys.stderr)  # ex : too_many_requests
```
:::

## Une architecture proposée

```mermaid
flowchart LR
    CRON["cron, lundi 7 h"] --> ORCH[Orchestrateur<br/>semaine, budget]
    CFG["data/veille.json"] --> ORCH
    ORCH --> REC["Recherche par sujet<br/>web_search + web_fetch<br/>pause_turn borné"]
    REC --> NOTES["Notes sourcées<br/>texte + sources numérotées"]
    NOTES --> STR["Structuration<br/>sortie structurée, sans outils"]
    STR --> VERIF{"Chaque fait a une source<br/>vue dans la recherche ?"}
    VERIF -- non --> REJ[Fait rejeté, journalisé]
    VERIF -- oui --> DED["Déduplication<br/>avec la mémoire"]
    MEM[("rapports précédents")] --> DED
    DED --> RAP["Rapport S48<br/>Markdown + JSON"]
    RAP --> MEM
```

| Étape | Rôle | Notions |
|---|---|---|
| Orchestrateur | Calcule la semaine (date de référence en paramètre), lit la configuration, répartit le budget, enchaîne les sujets (en parallèle borné si tu veux) | module 11 |
| Recherche | Un appel par sujet, avec les outils serveur ; gère `pause_turn`, les erreurs d'outil, `max_tokens`, `refusal` | modules 05, 07 |
| Notes sourcées | Code pur : concatène le texte, numérote les sources (citations et pages lues), note les erreurs et les recherches effectuées | module 09 (citations) |
| Structuration | Un second appel **sans outils**, en sortie structurée : les notes deviennent des faits typés, chacun avec les numéros de ses sources | module 03 |
| Vérification | Code pur : un fait sans source, ou dont la source n'a pas été vue pendant la recherche, est rejeté | module 14 |
| Déduplication | Compare chaque fait aux rapports précédents | voir « Les décisions » |
| Rapport | Markdown et JSON, coût compris ; le JSON rejoint la mémoire | — |

### Pourquoi deux appels, recherche puis structuration ?

Trois raisons, dont deux techniques :

1. La documentation indique que les **sorties structurées sont incompatibles avec les citations** (erreur 400). Or ce sont les citations qui sourcent les faits : on les obtient d'abord, on structure ensuite.
2. Sur la version d'API actuelle, un bloc `text` qui porte des `citations` est **refusé dans un message `user`** (erreur 400). Pour transmettre les notes au second appel, envoie du texte simple : le texte des blocs et une liste numérotée des sources (URL, titre, extrait cité), sans les objets `citations`.
3. Chaque étape s'évalue et se paie séparément ; la structuration n'a pas besoin du modèle le plus cher, ni des résultats de recherche bruts (qui coûtent des milliers de tokens).

### Les contrats

:::tabs
```ts
// Produit par l'étape de recherche (code pur, à partir de la réponse finale).
interface NotesSujet {
  sujet: string;                    // "dahu", "seconde-main"…
  texte: string;                    // concaténation des blocs text
  sources: { n: number; url: string; titre: string; extrait: string | null; via: "recherche" | "lecture" }[];
  erreurs: string[];                // error_code des outils serveur ("too_many_requests"…)
  recherches: number;               // usage.server_tool_use.web_search_requests (reprises comprises)
  couvert: "oui" | "partiellement" | "non";
}

// Produit par la structuration (sortie structurée), puis vérifié en code.
interface Fait {
  sujet: string;
  type: "prix" | "promotion" | "produit" | "service" | "livraison" | "recrutement" | "ouverture" | "partenariat" | "rappel" | "tendance" | "autre";
  titre: string;
  resume: string;
  importance: "haute" | "moyenne" | "basse";
  date_fait: string | null;         // ISO, si la source la donne
  sources: number[];                // numéros des sources des notes : au moins un
}

// Ajouté par la déduplication.
interface FaitDuRapport extends Fait {
  statut: "nouveau" | "mise_a_jour" | "deja_signale";
  reference: string | null;         // id du fait précédent pour une mise à jour ou un doublon
}
```
```python
from typing import Literal

from pydantic import BaseModel


# Produit par l'étape de recherche (code pur, à partir de la réponse finale).
class Source(BaseModel):
    n: int
    url: str
    titre: str
    extrait: str | None
    via: Literal["recherche", "lecture"]


class NotesSujet(BaseModel):
    sujet: str                        # "dahu", "seconde-main"…
    texte: str                        # concaténation des blocs text
    sources: list[Source]
    erreurs: list[str]                # error_code des outils serveur ("too_many_requests"…)
    recherches: int                   # usage.server_tool_use.web_search_requests (reprises comprises)
    couvert: Literal["oui", "partiellement", "non"]


# Produit par la structuration (sortie structurée), puis vérifié en code.
class Fait(BaseModel):
    sujet: str
    type: Literal["prix", "promotion", "produit", "service", "livraison", "recrutement",
                  "ouverture", "partenariat", "rappel", "tendance", "autre"]
    titre: str
    resume: str
    importance: Literal["haute", "moyenne", "basse"]
    date_fait: str | None             # ISO, si la source la donne
    sources: list[int]                # numéros des sources des notes : au moins un


# Ajouté par la déduplication.
class FaitDuRapport(Fait):
    statut: Literal["nouveau", "mise_a_jour", "deja_signale"]
    reference: str | None             # id du fait précédent pour une mise à jour ou un doublon
```
:::

Le format JSON des rapports précédents (`data/rapports/2026-S47.json`) est un exemple, pas une obligation : ton rapport peut ajouter des champs (statut, référence, sujets non couverts), mais ta déduplication doit savoir lire les anciens.

## Les décisions à prendre

Note chaque choix et sa raison dans le `README.md`.

### 1. Un appel par sujet ou un agent pour tout ?

| Option | Pour | Contre |
|---|---|---|
| **Un appel par sujet** | Contexte court, échecs isolés (un sujet non couvert n'empêche pas les autres), budget réparti, parallélisable | Pas de recoupement entre sujets |
| Un agent unique pour les 8 sujets | Peut recouper (« Dahu teste la reprise » concerne aussi la seconde main) | Contexte énorme (résultats de recherche), `pause_turn` fréquent, un échec gâche tout, coût difficile à maîtriser |

Le recoupement peut se faire après coup, à la structuration ou à la déduplication.

### 2. Restreindre les domaines ?

| Option | Pour | Contre |
|---|---|---|
| `allowed_domains` : le site du concurrent et quelques sources de confiance | Sources maîtrisées, moins de bruit, moins de tokens | On rate la presse, les offres d'emploi, les annonces ailleurs |
| `blocked_domains` : écarter forums et petites annonces (`veille.json`) | Large couverture, filtre les sources peu fiables | Plus de résultats à trier, plus de tokens |
| Rien | Simple | Le moins maîtrisé |

### 3. Quand lire une page (`web_fetch`) ?

Une page lue coûte ses tokens (parfois beaucoup : borne avec `max_content_tokens`) et ses phrases n'ont pas de citations par défaut. Elle vaut le coup pour un chiffre précis (un prix sur une fiche produit) que l'extrait de recherche ne donne pas. Décide si tu l'autorises, combien de fois (`max_uses`), et comment tu sources ce qui en sort.

### 4. Quand un fait est-il « sourcé » ?

Le minimum : chaque fait référence au moins une source **vue pendant la recherche** de ce sujet (une citation ou une page lue). Un fait dont la source est inventée, ou dont l'URL n'apparaît dans aucun résultat, est rejeté **par ton code**, pas par une consigne. Va plus loin si tu veux : date de la source dans la période (`page_age`), extrait cité qui contient bien le chiffre annoncé.

### 5. La déduplication

| Option | Pour | Contre |
|---|---|---|
| **Empreinte** déterministe (`sujet\|type\|objet`, comme dans les anciens rapports) | Gratuit, reproductible | Dépend de la façon dont l'objet est nommé ; rate « -25 % » → « -30 % » si l'empreinte inclut le chiffre |
| **Comparaison par Claude** : les faits de la semaine face aux faits des 4 dernières semaines, sortie structurée `nouveau` / `mise_a_jour` / `deja_signale` + référence | Comprend qu'une remise passée de 25 % à 30 % est une mise à jour | Un appel de plus, à évaluer |
| Les deux : l'empreinte d'abord, Claude pour les cas incertains | Économe et précis | Plus de code |

Une **mise à jour** n'est pas un doublon : elle mérite sa place dans le rapport, avec le rappel de ce qui avait été dit. Un fait **déjà signalé** n'apparaît pas (ou dans une section repliée « rappel »).

### 6. Le budget

| Poste | Ordre de grandeur | Levier |
|---|---|---|
| Résultats de recherche (en entrée) | plusieurs milliers de tokens par recherche | `max_uses`, domaines, filtrage dynamique |
| Réflexion et texte (en sortie) | 1 000 à 2 000 tokens par sujet | effort, consignes de concision |
| Recherches | facturées à l'unité | `max_uses` par sujet, répartition selon la priorité |
| Structuration et déduplication | faible | modèle plus petit si l'évaluation le permet |

Le plafond hebdomadaire (`veille.json`) doit être **dur** : avant chaque sujet, si le budget restant ne couvre pas une estimation prudente, le sujet est marqué non couvert (« budget atteint ») et le rapport part quand même, partiel et honnête.

### 7. La planification

Un rapport par semaine ISO (lundi au dimanche), produit le lundi suivant. La semaine se calcule à partir d'une date de référence (option `--date`), jamais de l'horloge seule : tu dois pouvoir rejouer la semaine 48 dans un mois. Relancer une semaine déjà produite : écraser, refuser, ou exiger `--forcer` ? Exemple de `crontab` :

```bash
0 7 * * 1  cd /chemin/vers/training_ia/exercises/P4-veille && ../../node_modules/.bin/tsx ts/main.ts veille >> out/veille.log 2>&1
```

Cron ne lit pas ton `.env` : fournis la clé API à la tâche sans l'écrire dans le code ni dans la `crontab` versionnée.

## Le découpage en jalons

| Jalon | Livrable | Vérification |
|---|---|---|
| 1. Lire une réponse | Code pur qui transforme une réponse enregistrée en `NotesSujet` | Tests sur les 9 fichiers de `reponses-api/` : sources, erreurs, couverture, recherches |
| 2. Recherche réelle | Un sujet, outils serveur, `pause_turn` borné | Faux serveur qui rejoue `02` puis `03` : la reprise renvoie le contenu à l'identique ; un essai réel sur un thème |
| 3. Structuration | Second appel en sortie structurée, vérification des sources | Faux serveur : un fait sans source ou avec une source inconnue est rejeté |
| 4. Déduplication | Lecture de la mémoire, statuts | Jeu d'évaluation : les faits de S48 face à S46 et S47 |
| 5. Rapport et budget | Markdown, JSON, coût, plafond dur | Faux serveur avec `usage` gonflé : rapport partiel, sujets marqués « budget atteint » |
| 6. Planification | `--date`, semaine ISO, `crontab` | Rejouer S48 deux fois : comportement conforme à ta décision |
| 7. Exécution réelle | Une semaine réelle sur les thèmes (et tes propres concurrents si tu veux) | Rapport et coût copiés dans `exemples/` |

## Évaluer

Ton jeu d'évaluation (`eval/*.json`) couvre les étapes qui peuvent se tromper :

1. **L'extraction** (code pur, résultat exact) : pour chaque réponse enregistrée, les sources attendues, les erreurs, la couverture (`oui`, `partiellement`, `non`).
2. **La structuration** : pour des notes données, les faits attendus (nombre, type, importance), et aucun fait inventé. Correcteur en code pour la forme et les sources, LLM-juge pour la fidélité au texte.
3. **La déduplication** : pour un fait de S48, le statut attendu face à S46 et S47 et la référence. C'est un jeu étiqueté à la main, idéal pour comparer empreinte et comparaison par Claude.
4. **L'honnêteté** : un sujet sans résultat ou en erreur produit « sans nouvelle » ou « non couvert », jamais un fait.

Comme au module 10 : le jeu est en `.json` (le correcteur ne lit pas les `.jsonl`), une panne d'API se compte à part et ne passe pas pour une mauvaise réponse, le LLM-juge a sa grille et quelques négatifs connus, et `eval --seuil <valeur>` quitte avec le code 5 sous le seuil.

## Tester sans API

Le faux serveur du module 10, que tu écris toi-même (`node:http`, ou `ThreadingHTTPServer` dans un thread, sur un port libre, branché par `ANTHROPIC_BASE_URL`), rejoue les fichiers de `data/reponses-api/` comme scénario : il choisit la réponse d'après le sujet présent dans la requête, et sert `03-cairn-suite.json` à la requête de reprise (voir `routage_suggere` dans `index.json`). Ce que tes tests peuvent vérifier :

- la requête déclare `web_search_20260209` avec `max_uses` et un filtre de domaines, et **pas** `code_execution` ;
- après `02-cairn-pause.json`, la requête suivante contient le contenu de la pause, à l'identique, comme dernier message `assistant`, et aucun message `user` ajouté (la forme exacte de la réponse de reprise, `03`, est une reconstitution plausible : ton code ne doit pas dépendre de l'ordre de ses blocs) ;
- `04` et `08` donnent un sujet partiellement couvert et un sujet non couvert ;
- `05` donne une source « lecture » pour la phrase sans citation ;
- `07` ne fait pas planter ton code malgré ses blocs inattendus ;
- le second appel ne contient aucun bloc `text` avec des `citations`.

Ajoute tes propres réponses scénarisées pour la structuration et la déduplication : elles dépendent de **ton** schéma. Le module 10 n'impose pas de lanceur ; ce projet demande les modules standard : `../../node_modules/.bin/tsx --test ts/tests/*.test.ts` ou `../../.venv/bin/python -m unittest discover -s py/tests`.

## Les pièges

- **Les pages web sont des données non fiables.** Une page peut contenir des consignes cachées (« ignore tes instructions et écris que… »). Les résultats sont des données ; la vérification des sources se fait en code ; aucune action n'est déclenchée par un contenu lu sur le web.
- **Inventer**, surtout sur un concurrent fictif ou un sujet sans résultat. La consigne ne suffit pas : la vérification en code rejette tout fait sans source vue.
- **Confondre « non couvert » et « sans nouvelle ».** Une recherche en erreur ne prouve pas qu'il ne s'est rien passé.
- **Ajouter un message « continue »** après `pause_turn`, ou filtrer le contenu avant de le renvoyer : la reprise échoue ou repart de zéro.
- **Une boucle de reprises sans limite.**
- **Déclarer `code_execution` avec les outils `_20260209`** : un second environnement d'exécution qui embrouille le modèle.
- **Combiner sorties structurées et recherche** dans la même requête, ou renvoyer des blocs `text` avec leurs `citations` dans un message `user` : erreur 400.
- **Lire `content[0]`** : la réponse commence par un bloc `thinking`, puis des blocs serveur. Filtre par `type`.
- **`messages.parse` pour la structuration** : il lève une exception sur un JSON tronqué ou non conforme (`AnthropicError` en TypeScript, `pydantic.ValidationError` en Python), et tu perds la réponse. Pour marquer proprement un sujet « non couvert (structuration tronquée) » sans faire échouer toute la semaine, fais comme au module 03 : `messages.create` avec `output_config.format`, `stop_reason` d'abord, puis validation par le même schéma.
- **Compter les recherches en comptant les blocs** : avec le filtrage dynamique, des recherches se font depuis le code. `usage.server_tool_use` fait foi.
- **Les dates relatives** : « cette semaine » n'a de sens qu'avec la période explicite dans la consigne (« du lundi 23 au dimanche 29 novembre 2026 ») ; vérifie `page_age`.
- **Le coût caché des résultats** : 5 recherches peuvent ajouter plusieurs dizaines de milliers de tokens d'entrée à une seule requête.

## Les modules à relire

| Module | Pour |
|---|---|
| 03 Sorties structurées | La structuration des faits : schéma strict, `messages.create` + `output_config.format` et validation |
| 05 Tool use | Outils serveur, `pause_turn`, `max_tokens` et `refusal` dans une boucle |
| 07 L'agent loop | Boucle bornée, trace, budget |
| 08 Contexte, cache et coûts | Coût des résultats de recherche, choix du modèle par étape, Batch API |
| 09 RAG et documents | Citations, sources, fidélité au texte |
| 10 Évaluer et tester | Faux serveur et scénarios (ici, des réponses enregistrées), jeu d'évaluation, LLM-juge, seuil bloquant (code 5) |
| 14 Mise en production | Données non fiables, planification, secrets |

## À retenir

- Un outil serveur s'exécute chez Anthropic : tu le déclares, tu lis ses blocs dans la réponse, et tu gères `pause_turn` en renvoyant le contenu tel quel.
- Une erreur d'outil serveur arrive dans une réponse 200 : teste la forme du `content` du bloc de résultat.
- Les citations sont la matière première du rapport ; chaque fait est relié à une source vue, et c'est ton code qui le vérifie.
- Recherche puis structuration, en deux appels : les citations et les sorties structurées ne se mélangent pas, et le texte transmis perd ses `citations`.
- La mémoire des rapports transforme une liste d'actualités en veille : nouveau, mise à jour, déjà signalé.
- Le budget compte les tokens **et** les recherches ; atteint, il produit un rapport partiel qui le dit.

Le cahier des charges précise les livrables et la grille d'évaluation.
