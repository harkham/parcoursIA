# Vigie : projet final

Vendredi 27 novembre, soir du Black Friday. À 23 h 32, Léa Guérin, d'astreinte, est réveillée par un message de Claire Montet : « Des clients nous écrivent sur les réseaux, ils ne peuvent plus valider leur panier. » Léa ouvre les logs : des erreurs depuis 22 h 58, des requêtes lentes depuis 21 h 36, un déploiement à 21 h 30. Elle fait un retour arrière à 23 h 41. Bilan : 45 minutes d'erreurs en pleine soirée de vente, découvertes par les clients avant l'équipe.

Samir Aït, responsable informatique, veut que ça n'arrive plus : « Il nous faut une vigie. Quelque chose qui lit les logs en continu, qui sait faire la différence entre un robot qui scanne et un vrai incident, qui enquête avant de réveiller quelqu'un, et qui ne réveille qu'une fois. » Ce projet, c'est cette vigie.

Ce guide te donne le besoin, une architecture, les décisions à prendre, les jalons et les pièges. Pas la solution.

## Le besoin

| Exigence | Ce que ça implique |
|---|---|
| Lire les logs en continu | Suivre plusieurs fichiers qui grossissent, survivre à une rotation, reprendre où on en était après un redémarrage |
| Ne pas se ruiner | Claude ne lit **jamais** le flux brut : des règles en code filtrent d'abord, Claude qualifie ensuite un résumé borné |
| Faire la différence | Un scan de robots, une erreur isolée, un avertissement connu ne réveillent personne |
| Enquêter avant d'alerter | Un agent en lecture seule cherche la cause (déploiement, base, prestataire) et rédige un rapport |
| Réveiller une fois | Une alerte par incident, des mises à jour espacées, un message de résolution |
| Tenir un budget | Un plafond de tokens par heure, et un mode dégradé quand il est atteint |
| Tourner tout seul | En démon ou en passes planifiées (cron), avec un récapitulatif du matin |

### Les données

Tout est dans `exercises/P2-vigie/data/` :

| Fichier | Contenu |
|---|---|
| `scenario/nuit-black-friday.tsv` | La nuit du 27 au 28 novembre 2026, de 20 h à 6 h : 6 897 lignes de logs horodatées et une rotation |
| `simulateur.ts`, `simulateur.py` | Le **simulateur de production** : rejoue le scénario dans `logs/`, en accéléré (×120 par défaut, la nuit en 5 minutes), puis s'arrête |
| `webhook.ts`, `webhook.py` | La **messagerie d'astreinte** simulée : un petit serveur qui reçoit tes alertes, peut exiger une signature, simuler des pannes, et signale les doublons à l'arrêt |
| `runbooks/*.md` | Les procédures : règles d'astreinte et valeurs normales, erreurs 5xx, base de données, prestataire de paiement, disque, robots |
| `deploiements.json` | L'historique des déploiements des deux dernières semaines |

Les fichiers que produit le simulateur dans `logs/` :

| Fichier | Format | Exemple |
|---|---|---|
| `nginx-access.log` | combiné nginx + temps de réponse | `198.51.100.135 - - [27/Nov/2026:20:00:00 +0100] "POST /api/panier HTTP/1.1" 200 590 "…" "…" rt=0.060 urt=0.058` |
| `checkout.log` | JSON, une ligne par événement | `{"ts": "…", "niveau": "WARN", "service": "checkout", "msg": "état du pool db", "actives": 14, "max": 20, "en_attente": 3}` |
| `paiement.log` | JSON | `{"ts": "…", "niveau": "WARN", "msg": "délai dépassé chez le prestataire, nouvel essai", "duree_ms": 10000}` |
| `postgres.log` | journal PostgreSQL | `2026-11-27 21:38:50.759 CET [41907] checkout@boutique LOG:  duration: 1039.736 ms  execute <unnamed>: SELECT …` |
| `systeme.log` | syslog | `2026-11-27T21:30:12+01:00 web-01 deploy[3121]: début du déploiement checkout v2.14.0 …` |

Lance-le depuis `exercises/P2-vigie/` (la commande est la même en Python avec `../../.venv/bin/python data/simulateur.py`) :

```bash
../../node_modules/.bin/tsx data/simulateur.ts                                   # la nuit en ≈ 5 min
../../node_modules/.bin/tsx data/simulateur.ts --debut 22:50 --fin 23:55 --vitesse 60
../../node_modules/.bin/tsx data/simulateur.ts --instantane                      # tout d'un coup
../../node_modules/.bin/tsx data/webhook.ts --duree 600                          # dans un autre terminal
```

La nuit contient plusieurs situations, de gravités très différentes, et du bruit. Ne cherche pas la liste dans ce guide : ta vigie doit les trouver, et ton jeu d'évaluation doit le prouver. Lis `runbooks/astreinte.md` en premier : il définit les sévérités et les valeurs normales.

## Une architecture proposée

```mermaid
flowchart LR
    SIM[Simulateur] --> LOGS["logs/*.log"]
    LOGS --> SUIV["Suiveur<br/>positions, rotation"]
    SUIV --> R1["Étage 1 : règles<br/>fenêtres glissantes"]
    R1 -- signal --> R2["Étage 2 : Claude qualifie<br/>sortie structurée"]
    R2 -- bruit --> REC[(Récapitulatif du matin)]
    R2 -- incident --> INC{"Incident déjà ouvert ?"}
    INC -- non --> ENQ["Agent d'enquête<br/>lecture seule, borné"]
    INC -- oui --> MAJ[Mise à jour<br/>si nécessaire]
    ENQ --> RAP["out/incidents/*.md"]
    ENQ --> AL[Alerte]
    MAJ --> AL
    AL -- "POST signé, rejeux" --> WH[Webhook d'astreinte]
    BUD[Budget horaire de tokens] -.-> R2
    BUD -.-> ENQ
```

| Composant | Rôle | Coût en tokens |
|---|---|---|
| Suiveur | Lire les lignes **complètes** ajoutées depuis la dernière position, détecter rotation et troncature, persister les positions | 0 |
| Étage 1 | Parser chaque format, alimenter des compteurs par fenêtre (5xx par minute, latence p95, requêtes lentes, pool en attente, `ERROR` par service…), émettre un **signal** quand un seuil est franchi | 0 |
| Étage 2 | Pour un signal : un appel, entrée bornée (statistiques + échantillon de lignes), sortie structurée : est-ce un incident ? sévérité ? service ? faut-il enquêter ? | faible |
| Agent d'enquête | Pour un incident nouveau et sérieux : une boucle d'outils (module 07) qui cherche la cause et rédige le rapport | moyen |
| Alerte | Une par incident : ouverture, mises à jour espacées, résolution ; rejeux si le webhook échoue | 0 |
| Récapitulatif | À 7 h (ou à la demande) : la nuit en une page, bruit compris | faible |

### Un incident dans le temps

Voici ce que la vigie devrait faire pendant l'incident de Léa (heures des logs) :

```mermaid
sequenceDiagram
    participant L as logs/
    participant V as Vigie
    participant A as API Claude
    participant W as Webhook
    L->>V: 21:30 déploiement checkout v2.14.0
    L->>V: 21:36 et après, requêtes lentes en hausse
    V->>A: signal « requêtes lentes » (stats + échantillon)
    A-->>V: avertissement, à surveiller
    L->>V: 22:58 erreurs 503 sur /api/panier et /api/checkout
    V->>A: signal « 5xx checkout » (stats + échantillon)
    A-->>V: critique, enquêter
    V->>A: agent d'enquête (outils lecture seule)
    A-->>V: tool_use deploiements, search, read_file, lire_runbook…
    V->>W: alerte « ouvert », critique, lien vers le rapport
    Note over V: les signaux suivants rattachés au même incident
    V->>W: mise à jour (30 min plus tard, ou changement de sévérité)
    L->>V: 23:47 plus d'erreurs depuis 10 minutes
    V->>W: alerte « résolu »
```

Remarque le premier signal : bien traité, il aurait permis d'agir avant les clients. C'est tout l'intérêt de l'étage 2 : une règle seule ne sait pas qu'une hausse de requêtes lentes juste après un déploiement est plus inquiétante qu'une requête lente isolée à 3 h du matin.

### Le cycle de vie d'un incident

```mermaid
stateDiagram-v2
    [*] --> ouvert : signal qualifié incident
    ouvert --> ouvert : signal rattaché, pas de nouvelle alerte
    ouvert --> mis_a_jour : 30 min écoulées ou sévérité changée
    mis_a_jour --> mis_a_jour : idem
    ouvert --> resolu : aucun signal pendant N minutes
    mis_a_jour --> resolu : aucun signal pendant N minutes
    resolu --> [*]
```

L'**empreinte** d'un incident (par exemple : service + famille de symptôme) décide si un signal est « le même incident » ou un nouveau. C'est elle qui évite de réveiller Léa 45 fois.

## Les contrats

Des contrats entre composants, pas leur implémentation. Adapte-les.

:::tabs
```ts
// Émis par l'étage 1 (code pur).
interface Signal {
  regle: string;                 // "taux_5xx_checkout", "requetes_lentes_pg"…
  service: string;               // "checkout", "paiement", "postgres", "systeme", "web"
  debut: string;                 // heure des logs (ISO)
  fin: string;
  mesures: Record<string, number>;   // { requetes: 112, erreurs_5xx: 13, p95_ms: 5040 }
  echantillon: string[];         // quelques lignes représentatives, BORNÉES (taille et nombre)
}

// Produit par l'étage 2 (sortie structurée, module 03).
interface Qualification {
  incident: boolean;
  severite: "info" | "avertissement" | "critique";
  famille: string;               // sert à l'empreinte : "erreurs_checkout", "paiement_lent"…
  resume: string;
  enqueter: boolean;
  confiance: "faible" | "moyenne" | "forte";
}

// Ce que ta vigie mémorise (persisté dans out/).
interface Incident {
  id: string;                    // stable : c'est le champ « id » des alertes
  empreinte: string;
  statut: "ouvert" | "mis_a_jour" | "resolu";
  severite: Qualification["severite"];
  debut: string;
  dernierSignal: string;
  derniereAlerte: string | null;
  rapport: string | null;        // chemin du rapport d'enquête
}
```
```python
from typing import Literal

from pydantic import BaseModel


# Émis par l'étage 1 (code pur).
class Signal(BaseModel):
    regle: str                    # "taux_5xx_checkout", "requetes_lentes_pg"…
    service: str                  # "checkout", "paiement", "postgres", "systeme", "web"
    debut: str                    # heure des logs (ISO)
    fin: str
    mesures: dict[str, float]     # {"requetes": 112, "erreurs_5xx": 13, "p95_ms": 5040}
    echantillon: list[str]        # quelques lignes représentatives, BORNÉES (taille et nombre)


# Produit par l'étage 2 (sortie structurée, module 03).
class Qualification(BaseModel):
    incident: bool
    severite: Literal["info", "avertissement", "critique"]
    famille: str                  # sert à l'empreinte : "erreurs_checkout", "paiement_lent"…
    resume: str
    enqueter: bool
    confiance: Literal["faible", "moyenne", "forte"]


# Ce que ta vigie mémorise (persisté dans out/).
class Incident(BaseModel):
    id: str                       # stable : c'est le champ « id » des alertes
    empreinte: str
    statut: Literal["ouvert", "mis_a_jour", "resolu"]
    severite: Literal["info", "avertissement", "critique"]
    debut: str
    dernier_signal: str
    derniere_alerte: str | None
    rapport: str | None           # chemin du rapport d'enquête
```
:::

L'alerte envoyée au webhook respecte le contrat minimal documenté en tête de `data/webhook.ts` : `id`, `statut`, `severite`, `titre`, `resume`, `debut` (champs supplémentaires bienvenus : `fin`, `services`, `rapport`, `hypothese`). Le récepteur refuse une alerte mal formée avec un message qui dit quoi corriger.

Le rapport d'enquête (`out/incidents/<id>.md`) suit une structure fixe, que l'agent remplit : résumé en trois lignes, chronologie horodatée, impact mesuré, cause probable et niveau de confiance, preuves (lignes citées avec fichier et heure), actions recommandées (tirées des runbooks), questions ouvertes.

## Les décisions à prendre

Note chaque choix et sa raison dans le `README.md`.

### 1. Suivre les fichiers

| Option | Pour | Contre |
|---|---|---|
| **Scrutation** : toutes les N secondes, lire depuis la dernière position | Simple, portable, prévisible, facile à tester | Latence de N secondes |
| Notifications du système (`fs.watch`, inotify) | Réactif | Comportements différents selon les systèmes, événements en double ou manqués, rotation délicate |

Dans les deux cas : ne traite que les lignes terminées par `\n` (une ligne en cours d'écriture est incomplète), détecte la **rotation** (le fichier a rapetissé, ou ce n'est plus le même fichier : compare taille et identifiant de fichier) et finis de lire l'ancien fichier (`.1`) avant de passer au nouveau. Le scénario contient une rotation à minuit : ne perds aucune ligne.

### 2. Le temps des logs ou l'horloge ?

Le simulateur rejoue 10 heures en 5 minutes. Les fenêtres de détection (« 5xx sur 5 minutes ») et la déduplication doivent raisonner sur l'**heure des logs**, sinon tout se passe « dans la même minute ». Le budget, lui, compte de l'argent réellement dépensé : l'horloge réelle est défendable. Décide, justifie, et sois cohérent.

### 3. Quelles règles ?

Pars des valeurs normales de `runbooks/astreinte.md`. Quelques familles de règles :

| Famille | Exemple de règle | Source |
|---|---|---|
| Taux | part de 5xx sur 5 min > 2 %, par route | nginx |
| Latence | p95 de `rt` sur `/api/panier` > 1 s | nginx, checkout |
| Fréquence | plus d'une requête lente par minute | postgres |
| État | connexions en attente dans le pool | checkout |
| Motif | `deploy[`, `logrotate` + `erreur`, `sonde-externe` lente | systeme |
| Rafale | plus de N requêtes d'une même IP en 1 min | nginx |

Une règle émet un signal **au franchissement** du seuil, puis se tait tant que la condition dure (ou réémet à intervalle long) : sinon, chaque nouvelle ligne déclenche un appel à Claude.

### 4. Que montrer à Claude, et avec quel modèle ?

Jamais le flux brut. Un signal, c'est quelques mesures et un échantillon borné (par exemple 20 lignes de 300 caractères au plus), plus le contexte utile : les déploiements récents, la règle franchie, les seuils normaux. La qualification est une classification : Sonnet 5.5, voire Haiku 5.5, peut suffire (module 08), à condition de le **mesurer** sur ton jeu d'évaluation. L'enquête demande du raisonnement : Opus 5.5.

### 5. L'agent d'enquête

C'est l'analyste de logs du module 07, transplanté dans un service : reprends son harness et son vocabulaire plutôt que d'en écrire un autre.

- **Les outils du module 07**, en lecture seule, avec leurs arguments : `list_files` (sans argument), `read_file` (`path` relatif au dossier des logs, `offset` en base 1, `limit` de 100 par défaut et 200 au plus), `search` (`pattern` littéral insensible à la casse, `file` facultatif, 50 lignes `fichier:ligne: texte` au plus). Tout `tool_result` est tronqué à `MAX_RESULT_CHARS` (10 000 caractères), avec une mention « tronqué ». Ajoute ce que la vigie sait en plus : les déploiements (`data/deploiements.json`) et la lecture d'un runbook.
- **`write_report`** garde son contrat : `content` seul, destination fixée par ton code. Au module 07, c'était `out/rapport.md` ; ici, `out/incidents/<id>.md`, l'identifiant venant de ta vigie, jamais du modèle.
- **Le bac à sable** du module 07 (`cheminSur` / `chemin_sur`) : résolution du chemin puis contrôle d'inclusion (`path.relative` / `is_relative_to`, jamais `startsWith`). Un chemin qui sort de `logs/` (ou de `data/runbooks/` pour les runbooks) est refusé avant toute lecture, avec `is_error: true`.
- **La trace** JSONL du module 07, une ligne par appel d'outil, écrite dès que l'outil a fini : `tour`, `outil`, `entree`, `ok`, `duree_ms`, plus `tool_use_id` et `erreur` si tu veux. La version enrichie du cours ajoute des lignes `type: "api"` (`stop_reason`, `usage`, `request_id`), précieuses ici pour le budget. Différence avec le module 07 : la vigie mène plusieurs enquêtes, donc un fichier de trace par enquête sous `out/` au lieu d'un `out/trace.jsonl` recréé à chaque lancement.
- **Les bornes** : `MAX_STEPS` = 15 appels à l'API par enquête, et un budget de tokens dur (`BUDGET_TOKENS`, le « pour aller plus loin » du module 07). Ne le confonds pas avec `task_budget` (bêta), un budget indicatif que voit le modèle. Le plafond ou le budget atteint ne fait pas planter la vigie : l'enquête s'arrête, le rapport le dit, l'alerte part quand même.
- Une fin structurée : le rapport, puis l'alerte.

Boucle maison ou Tool Runner du SDK (module 07) : les deux conviennent, à condition de garder le plafond, le budget et la trace.

### 6. La déduplication

| Question | Pistes |
|---|---|
| Qu'est-ce qu'un « même incident » ? | Même empreinte (service + famille) et incident encore ouvert |
| Quand renvoyer une alerte ? | Changement de sévérité, ou 30 minutes depuis la dernière (règles d'astreinte) |
| Quand est-ce résolu ? | Aucun signal de cette empreinte pendant N minutes (heure des logs) |
| Et après un redémarrage de la vigie ? | L'état des incidents est persisté : pas de nouvelle alerte « ouvert » pour un incident déjà signalé |

### 7. Le budget de tokens par heure

Compte les tokens réellement consommés (`usage`, entrée, sortie, cache) sur une fenêtre glissante d'une heure. Avant chaque appel, estime son coût (module 08 : `count_tokens`, ou une estimation prudente). Quand le budget est atteint : plus d'enquête, qualification réservée aux signaux les plus graves (ou aucune), et une alerte `info` « budget atteint, détection par règles seules » envoyée **une** fois. Une vigie qui s'arrête en silence est pire qu'une vigie bavarde.

### 8. Démon ou passes planifiées ?

| Option | Pour | Contre |
|---|---|---|
| **Démon** (`surveiller`) : une boucle qui scrute toutes les N secondes | Réactif, état en mémoire | Doit être supervisé (redémarré s'il tombe) |
| **Passes** (`surveiller --une-passe`) lancées par cron toutes les 5 minutes | Robuste, rien ne tourne entre deux passes, simple à planifier | Latence jusqu'à 5 minutes ; tout l'état doit être persisté |

Les deux reposent sur le même cœur (lire depuis la position, traiter, persister). Le récapitulatif du matin, lui, est une tâche planifiée à part (7 h). Exemple de `crontab` :

```bash
*/5 * * * *  cd /chemin/vers/training_ia/exercises/P2-vigie && ../../node_modules/.bin/tsx ts/main.ts surveiller --une-passe >> out/vigie.log 2>&1
0 7 * * *    cd /chemin/vers/training_ia/exercises/P2-vigie && ../../node_modules/.bin/tsx ts/main.ts recap >> out/vigie.log 2>&1
```

Cron ne charge pas ton `.env` : la clé API doit être fournie à la tâche (variable d'environnement de la `crontab`, ou fichier lu au démarrage avec des droits restreints), jamais écrite dans le code.

### 9. L'envoi au webhook

Une alerte perdue est un incident manqué. Délai d'attente sur la requête, rejeux avec attente croissante sur les 5xx (respecte `Retry-After`), pas de rejeu sur une 400 (corrige le contenu), file d'attente persistée si le webhook reste injoignable. Signe le corps avec un HMAC si le récepteur l'exige (`--secret`), avec un secret fourni par l'environnement.

## Le découpage en jalons

| Jalon | Livrable | Vérification |
|---|---|---|
| 1. Suiveur | Lecture incrémentale de `logs/`, rotation, positions persistées | Test sans API : rejeu instantané en deux moitiés (`--fin 23:00`, puis `--debut 23:00 --conserver`) = exactement les 6 897 lignes, rotation comprise |
| 2. Étage 1 | Parsers des cinq formats, règles par fenêtre, signaux | Test sans API : la nuit en instantané produit les signaux attendus, et pas un par ligne |
| 3. Étage 2 | Qualification structurée, contexte borné | Jeu d'évaluation : signaux étiquetés à la main, précision de la qualification |
| 4. Alerte | Incidents, empreintes, statuts, envoi signé, rejeux | Récepteur avec `--echec-tous 3` : aucune alerte perdue, aucun doublon au bilan |
| 5. Enquête | Agent borné, rapport structuré | Faux serveur : boucle correcte, chemin hors du bac à sable refusé, plafond respecté |
| 6. Budget et planification | Budget horaire, mode dégradé, `--une-passe`, `recap` | Faux serveur avec `usage` gonflé : le mode dégradé s'active et le dit une fois |
| 7. Exécution réelle | La nuit complète en accéléré, contre la vraie API | Bilan du webhook, rapports, coût réel reportés dans le `README.md` et `exemples/` |

:::tip[Développe sur une fenêtre, valide sur la nuit]
`--debut 22:50 --fin 23:55` contient l'incident principal en une heure de logs. Mets au point sur cette fenêtre (en instantané, gratuit si tes appels pointent vers un faux serveur), puis passe à la nuit complète.
:::

## Évaluer

Ton jeu d'évaluation (`eval/*.json`) répond à deux questions.

1. **La qualification est-elle juste ?** Des signaux (ou des fenêtres de logs) étiquetés à la main : incident ou non, sévérité attendue. Prends ceux de la nuit (tu les découvriras en analysant les logs) et ajoutes-en d'autres, que tu fabriques : une erreur isolée en pleine journée, une hausse de 404 légitime après une mise à jour du catalogue, un scan qui obtient des réponses `200`. Mesure la précision et le rappel sur « incident ou non », et la matrice de confusion des sévérités (ligne = attendue, colonne = prédite). Ici, le rappel compte plus que la précision : un incident manqué coûte plus cher qu'un réveil inutile.
2. **L'enquête trouve-t-elle la cause ?** Pour chaque incident sérieux, des critères vérifiables : le rapport cite-t-il le bon déploiement, le bon mécanisme, les bonnes preuves ? Un correcteur en code (« contient `2.14.0` ») et un LLM-juge en sortie structurée pour le reste (module 10).

Mesure aussi ce que voit l'astreinte : le bilan du récepteur (alertes par sévérité, doublons) sur la nuit complète. C'est l'indicateur que Léa jugera.

Comme au module 10 : une panne (refus, erreur d'API) n'est pas une mauvaise réponse, elle se compte à part ; le jeu est en `.json` (le correcteur ne lit pas les `.jsonl`) ; et `eval --seuil <valeur>` quitte avec le code 5 si le rappel passe sous le seuil.

## Tester sans API

- **Le suiveur et les règles sont du code pur** : teste-les sur des fichiers produits par le simulateur en mode instantané, sans aucun appel.
- **La qualification et l'agent** : le faux serveur du module 10, écrit par toi (`node:http`, ou `ThreadingHTTPServer` dans un thread), sur un port libre, branché par `ANTHROPIC_BASE_URL`. Son scénario renvoie des qualifications écrites à l'avance, des `tool_use`, un refus, un `max_tokens`, un `usage` gonflé pour déclencher le budget, une erreur avec `x-should-retry: false` pour éviter les rejeux du SDK.
- **L'alerte** : le récepteur fourni, lancé par tes tests sur un port libre avec `--duree` court, `--secret` et `--echec-tous`. Interroge `GET /alertes` pour vérifier ce qui est arrivé.

Le module 10 n'impose pas de lanceur ; ce projet demande les modules standard, sans dépendance : `../../node_modules/.bin/tsx --test ts/tests/*.test.ts` ou `../../.venv/bin/python -m unittest discover -s py/tests`.

## Les pièges

- **Un appel à Claude par ligne** (ou par signal répété à chaque ligne) : la facture d'une nuit dépasse celle d'un mois. Les règles se déclenchent au franchissement, pas en continu.
- **Les logs sont des données non fiables.** Une URL ou un agent utilisateur peut contenir du texte écrit par un attaquant, y compris des « consignes » adressées à une IA. L'échantillon montré à Claude est une donnée entre balises ; la consigne système le dit ; et aucune décision critique ne repose sur une seule ligne.
- **Une ligne à moitié écrite** lue comme une ligne entière, ou relue au tour suivant.
- **La rotation** : relire tout le nouveau fichier, ou perdre la fin de l'ancien.
- **L'agent qui lit un fichier entier** de 4 000 lignes : des outils bornés, une pagination.
- **L'agent qui « corrige »** : pas de shell, pas d'écriture hors de `out/`. La vigie recommande, l'humain agit.
- **Une tempête d'alertes** après un redémarrage, faute d'état persisté.
- **Un webhook en panne** qui fait perdre l'alerte, ou des rejeux sans fin qui bloquent la surveillance.
- **Le budget épuisé en silence.**
- **`stop_reason` ignoré** dans l'étage 2 et dans l'agent : une qualification tronquée ne se parse pas ; un refus doit produire une alerte par défaut (prudente), pas un silence.
- **`messages.parse` pour la qualification** : il lève une exception sur un JSON tronqué ou non conforme (`AnthropicError` en TypeScript, `pydantic.ValidationError` en Python), avant que tu aies pu lire `stop_reason`. Dans un service qui ne doit jamais s'arrêter, fais comme au module 03 : `messages.create` avec `output_config.format`, puis validation par le même schéma.
- **Le fuseau horaire** : les logs sont en `+01:00` (CET). Compare des instants, pas des chaînes.

## Les modules à relire

| Module | Pour |
|---|---|
| 03 Sorties structurées | La qualification : `messages.create` + `output_config.format` et validation, refus et troncature distingués |
| 04 Conversations et streaming | Garder le contexte d'un incident qui dure sans faire grossir l'historique (résumé, fenêtre glissante) |
| 07 L'agent loop | Le harness de l'enquête, à reprendre : `list_files`, `read_file`, `search`, `write_report`, bac à sable, trace JSONL, `MAX_STEPS`, budget de tokens |
| 08 Contexte, cache et coûts | Compter les tokens, estimer avant d'appeler, choisir le modèle par étage |
| 10 Évaluer et tester | Le faux serveur et ses scénarios, le jeu d'évaluation, précision et rappel, le seuil bloquant (code 5) |
| 14 Mise en production | Données non fiables, rejeux, webhooks, signature, cron, logs structurés |

## À retenir

- Claude ne lit jamais le flux brut : des règles en code filtrent, Claude qualifie un résumé borné, un agent enquête seulement quand c'est sérieux.
- Le temps des logs pilote la détection et la déduplication ; l'argent se compte en temps réel.
- Un incident a une empreinte, un état persisté et un cycle de vie : une alerte à l'ouverture, des mises à jour espacées, une à la résolution.
- L'agent d'enquête est en lecture seule, confiné, plafonné et tracé ; il recommande, l'humain agit.
- Un budget atteint se dit, une fois, et la vigie continue en mode dégradé.
- Tout se teste sans API : le simulateur, le récepteur et le faux serveur sont tes bancs d'essai.

Le cahier des charges précise les livrables et la grille d'évaluation.
