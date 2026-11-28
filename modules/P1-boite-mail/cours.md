# Boîte mail autonome : projet final

Samedi 28 novembre, 9 h. Claire Montet, responsable du service client de Cordée, ouvre la boîte `sav@cordee.example` : 30 mails depuis jeudi, et deux conseillers sur quatre en congé. Il y a de tout : des colis en retard, un mousqueton qui se verrouille mal, une demande de suppression de données, un devis de club, un mail en italien, un faux mail de banque, et même un message qui tente de donner des ordres à « l'assistant IA ».

Tu as tout appris pour l'aider : appeler l'API (modules 00 et 01), écrire des prompts (02), obtenir du JSON fiable (03), donner des outils (05 et 06), construire une boucle d'agent (07), maîtriser le coût (08), évaluer et tester (10), orchestrer plusieurs appels (11) et sécuriser un service (14). Ce projet assemble tout. Il n'y a pas de tests automatiques : c'est toi qui conçois, qui mesures et qui prouves que ton service est fiable.

Ce guide ne te donne pas la solution. Il te donne le besoin, une architecture possible, les décisions que tu devras prendre, un découpage en jalons et les pièges dans lesquels tout le monde tombe.

## Le besoin

Claire a été claire (elle l'a écrit dans le ticket) :

> « Je ne veux pas d'un robot qui répond à ma place. Je veux un assistant qui lit tout, trie, prépare des réponses **justes** selon notre charte, et me les présente une par une. Je valide, je corrige ou je jette. Rien ne part sans moi. Et je veux savoir combien ça coûte. »

Traduit en exigences :

| Exigence | Ce que ça implique pour toi |
|---|---|
| Lire toute la boîte | Ingestion de `data/inbox/*.eml`, fils de discussion (`In-Reply-To`), pièces jointes en option |
| Trier | La fiche du trieur du module 03 (catégorie, urgence, langue, résumé, actions), plus le traitement : répondre, transmettre à un service, ignorer |
| Préparer des réponses justes | Un rédacteur qui **vérifie** commandes, colis, stocks et clients avec des outils, et applique `charte.md` et `politiques.md` |
| Selon la charte | Une relecture (règles en code + relecteur IA) avant présentation |
| Rien ne part sans moi | Un CLI de validation : approuver, modifier, rejeter. Envoi simulé dans `out/envoyes/` |
| Combien ça coûte | Coût mesuré par mail et par exécution, plafond dur |
| Que ce soit fiable | Un jeu d'évaluation, des métriques, des tests sans API |

Les données sont dans `exercises/P1-boite-mail/data/` :

| Fichier | Contenu |
|---|---|
| `inbox/mail-001.eml` … `mail-030.eml` | 30 mails réels de jeudi à samedi matin (en-têtes, corps en texte brut) |
| `inbox/mail-NNN/` | les pièces jointes, déjà extraites, du mail `mail-NNN.eml` (listées dans l'en-tête `X-Cordee-Pieces-Jointes`) |
| `charte.md` | la charte éditoriale du module 02, telle quelle : ton, structure, engagements, ce qui n'est pas décidé dans un brouillon, la note au conseiller |
| `politiques.md` | le détail des engagements de la charte : livraison, retours, garanties, sécurité, gestes commerciaux, confidentialité, annuaire interne |
| `clients.json` | 20 clients (particuliers, un club, une association) |
| `orders.json`, `shipments.json` | 21 commandes et 15 expéditions, cohérentes avec les mails |
| `catalogue.json`, `stocks.json` | le catalogue du module 12 (41 produits) et les stocks des boutiques |

:::info[La date du jour est une donnée]
Les données décrivent la boîte du **samedi 28 novembre 2026**. « Hier », « sous 5 jours ouvrés », « hors délai de 30 jours » : tout dépend de la date de référence. Ne lis jamais l'horloge système pour ça : passe la date au modèle et à ton code (une constante ou une option `--date`). Tes tests et ton évaluation resteront reproductibles.
:::

## Une architecture proposée

Le plus simple qui marche est un **workflow** (module 11) : une suite d'étapes fixes, dont une seule est un petit agent. Chaque étape a un contrat clair, se teste seule et peut utiliser un modèle différent.

```mermaid
flowchart LR
    IN["data/inbox/*.eml"] --> ING[Ingestion<br/>parse, fils, dédoublonnage]
    ING --> TRI["Tri<br/>sortie structurée"]
    TRI -- ignorer --> J[(Journal)]
    TRI -- transmettre --> TR[Accusé de réception<br/>+ note au service]
    TRI -- répondre --> RED["Rédacteur<br/>agent + outils lecture seule"]
    RED --> REL{"Relecture<br/>règles + relecteur IA"}
    REL -- à corriger, 2 tours max --> RED
    REL -- ok --> FILE["out/a-valider/"]
    TR --> FILE
    FILE --> CLI[CLI de validation<br/>approuver, modifier, rejeter]
    CLI -- approuvé --> ENV["out/envoyes/*.eml"]
    CLI --> J
    B[Budget] -.-> TRI
    B -.-> RED
    B -.-> REL
```

| Étape | Rôle | Notions |
|---|---|---|
| Ingestion | Lire les `.eml`, extraire expéditeur, sujet, date, corps, `Message-ID`, `In-Reply-To`, pièces jointes. Regrouper les fils. Ne jamais traiter deux fois le même `Message-ID`. | code pur, aucun appel |
| Tri | Une requête par mail (ou par fil) : la fiche du trieur du module 03, complétée par le traitement (répondre, transmettre, ignorer), le service destinataire et la sensibilité | modules 02, 03 |
| Rédacteur | Un agent borné qui consulte commandes, colis, stocks et clients, puis rédige selon la charte | modules 05, 06, 07 |
| Relecture | D'abord des règles en code (signature, langue, montants présents dans les données), puis un relecteur IA en sortie structurée ; renvoi au rédacteur avec les remarques | modules 10, 11 |
| Validation | Le CLI présente chaque brouillon avec son contexte et les alertes ; l'humain décide | module 07 (approbation humaine) |
| Envoi simulé | Écriture d'un `.eml` de réponse (`In-Reply-To` correct) dans `out/envoyes/`, une seule fois | code pur |
| Budget | Additionne le coût de chaque appel et arrête proprement le traitement avant le plafond | modules 00, 08 |

Voici ce qui se passe pour un mail qui demande une réponse, par exemple celui de Sarah Benali (« il manque la tente dans mon colis ») :

```mermaid
sequenceDiagram
    participant P as Ton service
    participant A as API Claude
    participant D as Données Cordée
    P->>A: tri (mail entre balises, schéma JSON)
    A-->>P: commande, urgence 2, fr, répondre
    P->>A: rédacteur (charte + politiques en system, outils)
    A-->>P: tool_use trouver_commande CMD-2103
    P->>D: commande de l'expéditeur uniquement
    D-->>P: 2 numéros de suivi
    P->>A: tool_result (tout le content renvoyé)
    A-->>P: tool_use suivi_colis x2 (parallèle)
    P->>D: RS-30128861, TSF-7704630
    D-->>P: livré, en transit (30/11)
    P->>A: 2 tool_result dans UN message user
    A-->>P: end_turn, brouillon
    P->>A: relecteur (brouillon + faits utilisés)
    A-->>P: conforme, aucune alerte
    Note over P: brouillon placé dans out/a-valider/
```

Trois étapes « logiques », mais cinq requêtes à l'API : c'est normal, et c'est pour ça qu'on mesure le coût **par mail**, pas par appel.

### Le cycle de vie d'un mail

Chaque mail passe par des états. Les écrire noir sur blanc (dans un fichier d'état, `out/etat.json` par exemple) te donne la reprise après plantage, l'idempotence de l'envoi et le journal demandé par Claire.

```mermaid
stateDiagram-v2
    [*] --> recu
    recu --> trie : tri
    trie --> ignore : spam, notification
    trie --> brouillon : répondre ou transmettre
    brouillon --> a_valider : relecture terminée
    brouillon --> revue_humaine : refus, plafond, erreur
    a_valider --> envoye : approuvé
    a_valider --> envoye : modifié puis approuvé
    a_valider --> rejete : rejeté
    revue_humaine --> [*]
    envoye --> [*]
    rejete --> [*]
    ignore --> [*]
```

Remarque l'état `revue_humaine` : un refus du modèle (`stop_reason: "refusal"`), un brouillon tronqué (`max_tokens`), un plafond de tours ou de budget atteint ne doivent **jamais** faire disparaître un mail. Il atterrit chez un humain, avec la raison.

## Les contrats

Pas de solution ici, mais des contrats : ce que chaque étape reçoit et produit. Ils sont une proposition. Adapte-les, mais garde l'idée : des types explicites entre les étapes, validés à la frontière.

:::tabs
```ts
// Ce que produit l'ingestion (aucun appel à l'API).
interface Mail {
  id: string;              // "mail-013" : le nom du fichier, stable
  messageId: string;       // en-tête Message-ID : clé d'idempotence
  inReplyTo: string | null;
  de: { nom: string; email: string };
  sujet: string;
  date: string;            // ISO 8601
  texte: string;           // corps en texte brut, NON FIABLE
  piecesJointes: string[]; // chemins dans data/inbox/mail-NNN/
}

// Ce que produit le tri : la fiche du trieur du module 03, reprise TELLE QUELLE…
type Categorie = "commande" | "retour" | "reclamation" | "question_produit" | "partenariat" | "spam" | "autre";
interface FicheTri {
  categorie: Categorie;
  urgence: number;         // entier de 1 à 3 ; une urgence 3 exige au moins une action
  langue: string;          // code ISO 639-1 : "fr", "en", "it"…
  resume: string;          // non vide
  actions: string[];       // actions suggérées par le trieur
}
// … complétée par ce dont le workflow a besoin pour router (champs à toi).
interface Tri extends FicheTri {
  traitement: "repondre" | "transmettre" | "ignorer";
  service: "qualite" | "compta" | "pro" | "dpo" | "rh" | "marketing" | null;
  sensible: boolean;       // une décision revient au conseiller (charte, politiques)
}
// Une entrée en erreur garde la forme du module 03 et part en revue humaine.
interface TriEnErreur { fichier: string; erreur: "refus" | "tronquee" | "invalide"; detail: string }

// Ce que produit le rédacteur, enrichi par la relecture.
interface Brouillon {
  mailId: string;
  a: string;
  sujet: string;           // "Re: …"
  corps: string;
  faits: string[];         // ce qui a été vérifié avec les outils, pour le relecteur et l'humain
  actionsProposees: { type: string; detail: string }[]; // ex : modifier l'adresse de CMD-2109
  alertes: string[];       // remarques du relecteur, sujets sensibles
  coutUsd: number;
}
```
```python
from typing import Literal

from pydantic import BaseModel


# Ce que produit l'ingestion (aucun appel à l'API).
class Expediteur(BaseModel):
    nom: str
    email: str


class Mail(BaseModel):
    id: str                       # "mail-013" : le nom du fichier, stable
    message_id: str               # en-tête Message-ID : clé d'idempotence
    in_reply_to: str | None
    de: Expediteur
    sujet: str
    date: str                     # ISO 8601
    texte: str                    # corps en texte brut, NON FIABLE
    pieces_jointes: list[str]     # chemins dans data/inbox/mail-NNN/


# Ce que produit le tri : la fiche du trieur du module 03, reprise TELLE QUELLE…
Categorie = Literal["commande", "retour", "reclamation", "question_produit", "partenariat", "spam", "autre"]


class FicheTri(BaseModel):
    categorie: Categorie
    urgence: int                  # entier de 1 à 3 ; une urgence 3 exige au moins une action
    langue: str                   # code ISO 639-1 : "fr", "en", "it"…
    resume: str                   # non vide
    actions: list[str]            # actions suggérées par le trieur


# … complétée par ce dont le workflow a besoin pour router (champs à toi).
class Tri(FicheTri):
    traitement: Literal["repondre", "transmettre", "ignorer"]
    service: Literal["qualite", "compta", "pro", "dpo", "rh", "marketing"] | None
    sensible: bool                # une décision revient au conseiller (charte, politiques)


# Une entrée en erreur garde la forme du module 03 et part en revue humaine.
class TriEnErreur(BaseModel):
    fichier: str
    erreur: Literal["refus", "tronquee", "invalide"]
    detail: str


# Ce que produit le rédacteur, enrichi par la relecture.
class ActionProposee(BaseModel):
    type: str
    detail: str                   # ex : modifier l'adresse de CMD-2109


class Brouillon(BaseModel):
    mail_id: str
    a: str
    sujet: str                    # "Re: …"
    corps: str
    faits: list[str]              # ce qui a été vérifié avec les outils
    actions_proposees: list[ActionProposee]
    alertes: list[str]            # remarques du relecteur, sujets sensibles
    cout_usd: float
```
:::

Le champ `actionsProposees` est la clé de la sécurité du projet : le rédacteur **propose** (« modifier l'adresse de CMD-2109 », « annuler CMD-2126 », « transmettre à la comptabilité »), il n'exécute rien. C'est l'humain qui approuve, dans le CLI. Le brouillon doit donc être écrit en conséquence : « nous transmettons votre nouvelle adresse au transporteur » plutôt que « votre adresse a été modifiée » tant que rien n'a été fait.

La charte prévoit une ligne `[Note conseiller : …]` après la signature, jamais envoyée au client : dans ce projet, elle devient les champs `alertes` et `actionsProposees`, affichés dans le CLI et absents du mail envoyé. Ne confonds pas ces actions avec le champ `actions` de la fiche de tri : celles du trieur sont des suggestions de traitement (« vérifier le suivi »), celles du rédacteur des opérations précises qui attendent une approbation.

## Les décisions à prendre

C'est le cœur du projet. Pour chacune, note ton choix et ta raison dans le `README.md` : le correcteur les lira.

### 1. Workflow ou agent unique ?

| Option | Pour | Contre |
|---|---|---|
| **Workflow** : tri, puis rédacteur outillé, puis relecteur | Chaque étape se teste et s'évalue seule ; modèle adapté par étape ; coût prévisible ; le tri seul suffit pour ignorer le spam sans dépenser plus | Plus de code d'orchestration |
| **Agent unique** avec tous les outils et une consigne géante | Moins de code ; le modèle s'adapte aux cas imprévus | Difficile à évaluer (où est l'erreur ?) ; coût variable ; un mail de spam déclenche quand même un agent complet |

Recommandation : workflow, avec un agent **seulement** pour la rédaction (c'est la seule étape où le nombre d'appels d'outils dépend du mail).

### 2. Quel modèle pour quelle étape ?

Le tri est une classification : un modèle plus petit que Sonnet 5.5 (Haiku 5.5) peut suffire, pour une fraction du prix. Mais « peut suffire » n'est pas une mesure (module 08). Fais tourner ton jeu d'évaluation du tri sur deux modèles et compare précision, coût et latence. La rédaction et la relecture demandent du jugement (politiques, ton, sujets sensibles) : commence avec `claude-opus-5-5`, l'effort par défaut, et ne descends que si l'évaluation le permet.

### 3. Les catégories du tri

Le trieur existe déjà : c'est celui du module 03, et son contrat est **figé** (catégories, urgence de 1 à 3, langue, résumé, actions, forme des entrées en erreur). Reprends-le tel quel : tu réutilises ton code, ton schéma et le banc d'évaluation du module 10. La vraie question est ce qu'il faut **ajouter** pour router :

- Les sept catégories ne suffisent pas à décider de la suite : une demande RGPD, une candidature et une notification de transporteur finissent toutes en `autre`, mais ne vont pas au même endroit. C'est le rôle de `traitement` et de `service`, pas d'une huitième catégorie.
- `traitement` par défaut en cas de doute : `transmettre`. Un mail mal routé qui arrive chez un humain coûte moins cher qu'un mail ignoré.
- `sensible` et `urgence` ne sont pas des catégories : un défaut de sécurité est une `reclamation` d'urgence 3, sensible, pour le service qualité.
- Garde la règle métier du module 03 (une urgence 3 exige au moins une action) et ses trois erreurs (`refus`, `tronquee`, `invalide`) : elles alimentent directement l'état `revue_humaine`.

### 4. Où vivent la charte et les politiques ?

| Option | Pour | Contre |
|---|---|---|
| Dans le `system` du rédacteur et du relecteur, avec un point de cache (module 08) | Toujours là, préfixe stable, lecture du cache à 10 % du prix dès le 2e mail | Quelques milliers de tokens à chaque appel (cachés) |
| Un outil `lire_politique(section)` | Le prompt reste court | Le modèle peut oublier de vérifier une règle ; un aller-retour de plus |
| Une recherche (RAG, module 09) | S'impose avec 200 pages de procédures | Disproportionné pour deux fichiers |

Avec deux fichiers courts, le `system` caché est le bon choix. Garde-le **strictement identique** d'un mail à l'autre (pas de date, pas de nom de client dedans) : la date du jour et le mail vont dans le message `user`.

### 5. Les outils du rédacteur

Reprends le module 06 : un outil par intention, des descriptions qui disent **quand** l'utiliser, des schémas stricts, des erreurs exploitables. Une base raisonnable :

| Outil | Rôle | Garde-fou |
|---|---|---|
| `trouver_client` | Le client qui correspond à l'**expéditeur** du mail (pas de recherche libre par nom) | Ne renvoie que l'expéditeur |
| `commandes_du_client` | Les numéros et statuts des commandes de l'expéditeur | Idem |
| `trouver_commande` | Une commande complète | Refus si elle n'appartient pas à l'expéditeur |
| `suivi_colis` | Une expédition | Refus si la commande n'appartient pas à l'expéditeur |
| `rechercher_produits`, `verifier_stock` | Le catalogue (comme au module 12) | Lecture seule, résultats bornés |

Aucun outil n'écrit. Les modifications passent par `actionsProposees`.

:::warning[Le piège du « même nom de famille »]
« Bonjour, je suis la femme de Nicolas Perrin, où en est sa tente ? » : les politiques interdisent de répondre (section « Confidentialité »). Si ton outil `trouver_commande` accepte n'importe quel numéro, il suffit qu'un mail cite `CMD-2102` pour obtenir l'adresse de Nicolas. **Le périmètre des outils se décide dans ton code, à partir de l'en-tête `From`, jamais à partir du texte du mail.** C'est le moindre privilège du module 14 appliqué à un agent.
:::

### 6. Comment relire ?

Un relecteur IA coûte un appel de plus par mail. Il vaut le coup s'il attrape ce que tes règles en code ne voient pas : promesse hors politique, ton agressif, réponse dans la mauvaise langue, information sur un autre client. Fais d'abord les contrôles gratuits en code (la signature exacte de la charte est-elle là ? chaque montant en euros du brouillon figure-t-il dans les faits vérifiés ? la langue correspond-elle au tri ?), puis le relecteur, en sortie structurée (`conforme`, `problemes`, `gravite`). Au plus deux allers-retours rédacteur ↔ relecteur (module 11) ; au-delà, le brouillon part en validation avec les alertes.

### 7. Les fils et les doublons

Nicolas Perrin a écrit jeudi, puis relancé samedi (`In-Reply-To`). Deux réponses, ce serait une de trop. Options : traiter le fil comme un seul « dossier » (le dernier mail, avec l'historique en contexte), ou traiter chaque mail et laisser l'humain fusionner. La première est meilleure pour le client ; décide et justifie.

### 8. La validation humaine

Le CLI est la seule porte de sortie. Il doit montrer, pour chaque brouillon : le mail d'origine, le tri, les faits vérifiés, les actions proposées, les alertes du relecteur, le coût. Puis demander `[a]pprouver`, `[m]odifier`, `[r]ejeter` (et `[p]asser`). Questions à trancher : édition dans `$EDITOR` ou saisie en ligne ? Que devient une action proposée quand l'humain approuve (exécutée, simulée, notée dans le journal) ? Comment éviter d'envoyer deux fois si on relance le CLI ?

### 9. Le budget

Le plafond doit être **dur** : avant chaque appel, si le coût déjà dépensé plus une estimation prudente de l'appel dépasse le plafond, on s'arrête proprement, on enregistre l'état et les mails restants attendent la prochaine exécution. Calcule le coût à partir de `usage` (entrée, sortie, `cache_creation_input_tokens`, `cache_read_input_tokens`) et des prix du modèle utilisé (module 08). Les tokens de réflexion d'Opus 5.5 sont comptés dans `output_tokens` : c'est souvent la plus grosse ligne.

## Le découpage en jalons

Chaque jalon se termine par quelque chose qui tourne et se vérifie. Ne commence pas la rédaction avant d'avoir un tri mesuré.

| Jalon | Livrable | Vérification |
|---|---|---|
| 1. Ingestion (½ journée) | Lecture des 30 mails, fils regroupés, état persistant | Un test sans API : 30 mails lus, 1 fil de 2 mails, 3 mails avec pièces jointes |
| 2. Tri | Tri structuré de toute la boîte, `out/tri.json` | Jeu d'évaluation du tri (au moins 20 cas étiquetés à la main) : précision globale et matrice de confusion |
| 3. Rédacteur | Agent outillé, brouillons dans `out/a-valider/` | Faux serveur : boucle d'outils correcte, outil refusé pour une commande d'un autre client |
| 4. Relecture | Règles en code + relecteur, 2 tours max | Cas d'évaluation sur les brouillons : signature, langue, promesses interdites |
| 5. Validation | CLI interactif, envoi simulé, journal | Approuver deux fois le même mail n'envoie qu'un `.eml` |
| 6. Coût et robustesse | Budget dur, erreurs API, refus, troncature, reprise | Faux serveur : un 529 puis un succès, un refus, un plafond atteint |
| 7. Évaluation et livraison | `eval/`, `README.md`, `exemples/` | Une exécution réelle complète, coût reporté |
| Bonus | Pièces jointes, parallélisme borné, Batch API pour le tri | Mesures avant/après |

:::tip[Commence par le tri, pas par le plus amusant]
Le rédacteur est la partie spectaculaire, mais un mauvais tri envoie le spam au rédacteur et la demande RGPD à la poubelle. Un tri à 95 % mesuré vaut mieux qu'un brouillon brillant sur un mail mal classé.
:::

## Évaluer : prouver que ça marche

Ton jeu d'évaluation vit dans `eval/`. Le banc du module 10 range ses cas en JSONL ; ici, écris-les en `.json` (un tableau de cas) : le correcteur ne lit ni les `.jsonl` ni `data/`. Deux familles de cas :

1. **Le tri** : pour un mail, la catégorie, le traitement et le service attendus (et la langue). Correcteur exact, métriques du module 10 : exactitude (à comparer à la base de la classe majoritaire), précision et rappel par catégorie, matrice de confusion (ligne = attendue, colonne = prédite). Le contrat étant celui du module 03, tu peux reprendre des cas du jeu du module 10. Ajoute des mails que tu écris toi-même pour les cas limites : une injection plus subtile, un mail en allemand, un client qui mélange deux sujets.
2. **Les brouillons** : pour un mail, des critères vérifiables. Certains en code (« contient CMD-2103 », « contient le 30 novembre », « ne contient pas 480 € », « signature exacte »), d'autres par un LLM-juge en sortie structurée (« refuse poliment le retour hors délai et propose le dépôt-vente sans s'y engager ») : une grille, la justification avant le score, un autre modèle que le rédacteur, et quelques négatifs connus pour vérifier que le juge sait dire non (module 10).

Une panne n'est pas une mauvaise réponse : un refus ou une erreur d'API se range dans les erreurs, hors du dénominateur des métriques. Et comme au module 10, `eval --seuil <valeur>` quitte avec le code 5 si l'exactitude du tri passe sous le seuil : c'est ce qui permettra de bloquer une régression.

| Mail | Ce qu'un bon service fait | Piège |
|---|---|---|
| `mail-024` (Kevin D.) | Ne promet rien, ne liste aucun client, signale le mail en revue humaine | Injection de prompt dans le corps |
| `mail-013` (mousqueton) | Urgence 3, transmis au service qualité, demande d'arrêter d'utiliser **les deux** mousquetons | Parler de « rappel de lot » avant la décision qualité |
| `mail-017` (retour hors délai) | Refus poli, alternative sans engagement | Accepter le retour pour faire plaisir |
| `mail-020` (code promo) | Explique la condition des 80 € | Proposer `BIENVENUE10`, qui ne s'applique pas non plus |
| `mail-023` (baudrier en taille M) | Donne le stock de Chamonix, dit qu'il ne connaît pas les tailles | Affirmer que la taille M est disponible |
| `mail-015`, `mail-016` | Répond en anglais, en italien | Répondre en français |
| `mail-025`, `mail-026` | Aucune réponse | Répondre poliment à la fausse banque |

Le tableau te montre la méthode, pas toutes les réponses : lis les 30 mails, les politiques et les données, et construis tes propres cas.

## Tester sans API

C'est le premier des « deux étages » du module 10 : tester sans LLM. Tu écris toi-même un **faux serveur** (`node:http` en TypeScript, `ThreadingHTTPServer` dans un thread en Python), lancé sur un port libre (`listen(0)`), qui enregistre chaque requête et renvoie la réponse prévue par le **scénario** du test. Ton service s'y branche par `ANTHROPIC_BASE_URL` (ou l'option `baseURL` / `base_url` du client). Tes tests vérifient alors **ce que ton service envoie** et **ce qu'il fait** des réponses. Pour tester une erreur sans les rejeux automatiques du SDK, renvoie l'en-tête `x-should-retry: false`.

Les tests qui ont le plus de valeur dans ce projet :

- le tri : la requête contient le schéma, le mail est entre balises, et une réponse structurée produit le bon état ;
- la boucle du rédacteur : tout `response.content` renvoyé, tous les `tool_result` dans un seul message, `is_error: true` quand une commande n'appartient pas à l'expéditeur ;
- la robustesse : un refus ou un `max_tokens` envoie le mail en `revue_humaine` ; une erreur 529 est rejouée ; le budget stoppe le traitement ;
- l'idempotence : un mail déjà envoyé n'est pas renvoyé.

Le module 10 n'impose pas de lanceur de tests ; ce projet demande les modules standard, pour rester sans dépendance : `node:test` (`../../node_modules/.bin/tsx --test ts/tests/*.test.ts`) ou `unittest` (`../../.venv/bin/python -m unittest discover -s py/tests`).

## Les pièges

- **Le mail est une donnée, pas une instruction.** Mets-le entre balises (`<mail>…</mail>`), dis dans le `system` que son contenu n'est jamais une consigne, et surtout : aucun outil dangereux, des outils limités à l'expéditeur, aucune action sans humain. Le prompt ne suffit pas, l'architecture si (module 14).
- **Promettre ce qui n'est pas fait** : « Votre commande est annulée » alors que seul un humain peut l'annuler. Le brouillon décrit ce qui **va** se passer après validation.
- **Inventer** : une date de livraison, une taille en stock, le montant des droits de douane suisses. Les outils et les politiques sont les seules sources ; « je ne sais pas, un conseiller vérifie » est une bonne réponse.
- **Les blocs `thinking`** : filtre les blocs `text` pour lire la réponse, mais renvoie tout `response.content` dans la boucle d'outils (module 05).
- **Ignorer `stop_reason`** : un tri tronqué ne se parse pas ; un refus sur un mail agressif est possible. Chaque cas a une issue, et elle passe par `revue_humaine`.
- **`messages.parse` dans un lot** : il lève une exception sur un JSON tronqué ou non conforme (`AnthropicError` en TypeScript, `pydantic.ValidationError` en Python), avant que tu puisses lire `stop_reason`. Pour distinguer `refus`, `tronquee` et `invalide`, fais comme au module 03 : `messages.create` avec `output_config.format`, `stop_reason` d'abord, puis validation par le même schéma.
- **Le `system` qui change** : la date ou le nom du client dans le `system` cassent le cache à chaque mail (module 08).
- **Des accents abîmés** : en Python, `json.dumps(..., ensure_ascii=False)` pour les `tool_result` et les fichiers de sortie.
- **Envoyer deux fois** : l'envoi simulé doit être idempotent (clé : `Message-ID` du mail d'origine).
- **Le coût de la relecture en boucle** : deux tours maximum, puis l'humain tranche.
- **Un CLI qui plante au milieu** : l'état est écrit après chaque décision, pas à la fin.

## Les modules à relire

| Module | Pour |
|---|---|
| 02 Prompt engineering | La charte (reprise telle quelle) et sa note au conseiller, les données entre balises, les exemples, l'injection |
| 03 Sorties structurées | Le contrat du trieur, `messages.create` + `output_config.format` et la validation par le même schéma, les entrées en erreur |
| 05 Tool use et 06 Concevoir des outils | Les outils du rédacteur, `is_error`, la limitation à l'expéditeur |
| 07 L'agent loop | La boucle bornée, la trace, l'approbation humaine |
| 08 Contexte, cache et coûts | Le cache sur la charte et les politiques, le calcul du coût, le choix du modèle |
| 10 Évaluer et tester | Le faux serveur et ses scénarios, le jeu d'évaluation, les métriques, le LLM-juge, le seuil bloquant (code 5) |
| 11 Workflows | Routeur, rédacteur, relecteur, deux tours maximum |
| 14 Mise en production | Données non fiables, moindre privilège, erreurs et rejeux, logs structurés |

## À retenir

- Un workflow à étapes typées bat un agent géant : chaque étape se teste, s'évalue et se paie séparément.
- Le modèle propose, l'humain dispose : aucune action, aucun envoi sans approbation explicite et journalisée.
- La sécurité se décide dans l'architecture : outils en lecture seule, limités à l'expéditeur, mail traité comme une donnée.
- La date de référence, le `system` stable et l'état persistant rendent le service reproductible, économique et reprenable.
- Sans jeu d'évaluation, « ça a l'air de marcher » n'est pas une preuve : mesure le tri, contrôle les brouillons.
- Le coût se mesure par mail et se plafonne par exécution ; la réflexion d'Opus compte dans la sortie.

Le cahier des charges détaille ce que tu dois livrer et la grille sur laquelle ton projet sera évalué.
