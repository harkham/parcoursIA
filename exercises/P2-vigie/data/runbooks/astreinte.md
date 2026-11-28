# Astreinte technique : règles du jeu

_Version 5 du 3 novembre 2026. Propriétaire : Samir Aït, responsable informatique._

## Qui

Une personne d'astreinte par semaine, joignable de 19 h à 8 h et le week-end. Semaine du 23 novembre : **Léa Guérin** (`l.guerin`). Suppléant : Samir Aït.

## Niveaux de sévérité

| Niveau | Définition | Exemples | Réaction attendue |
|---|---|---|---|
| `critique` | Les clients ne peuvent plus commander ou payer, ou des données sont menacées | Plus de 5 % d'erreurs 5xx sur `/api/checkout` ou `/api/panier` pendant 5 minutes ; base de données injoignable ; disque plein à 95 % | Réveiller l'astreinte, intervention immédiate |
| `avertissement` | Dégradation visible ou risque à court terme, sans blocage | Prestataire de paiement lent avec nouvel essai qui passe ; disque au-delà de 85 % ; latence p95 du checkout au-delà de 2 s | Message à l'astreinte, traitement dans l'heure (ou au réveil si la tendance est stable) |
| `info` | À savoir, aucune action la nuit | Scan automatisé bloqué ; erreur isolée ; avertissement connu d'une tâche planifiée | Récapitulatif du matin seulement |

## Valeurs normales (soirée de forte affluence)

| Mesure | Normal | Inquiétant |
|---|---|---|
| Requêtes web | 5 à 15 par minute le soir, 2 à 5 la nuit (échantillon journalisé) | variation brutale × 3 sans raison commerciale |
| Erreurs 5xx | moins de 0,5 % des requêtes, isolées | plus de 2 % sur 5 minutes |
| Durée de `POST /api/panier` | 50 à 150 ms | p95 au-delà de 1 s |
| Durée de `POST /api/checkout` | 0,6 à 1,5 s (paiement compris) | p95 au-delà de 3 s |
| Requêtes lentes PostgreSQL (journalisées au-delà de 500 ms) | quelques-unes par heure | plus d'une par minute |
| Pool de connexions du checkout | 3 à 8 connexions actives sur 20, aucune en attente | des connexions en attente |
| Paiements PayAlpes | 0,4 à 1,2 s, aucun nouvel essai | nouveaux essais répétés |
| Occupation de `/var/log` | 60 à 75 % | au-delà de 85 % |

## Ce qu'on attend d'une alerte

- **Une alerte par incident**, pas une par ligne de log. Un incident qui dure envoie une mise à jour au plus toutes les 30 minutes (ou à chaque changement de sévérité), puis un message de résolution.
- Un titre qui dit **quoi** et **où** : « Checkout : 11 % d'erreurs 503 depuis 22:58 », pas « Anomalie détectée ».
- Les faits mesurés, l'hypothèse la plus probable avec son niveau de confiance, et ce qui a déjà été vérifié.
- Un lien vers le rapport complet.
- Entre 0 h et 7 h, seuls les incidents `critique` réveillent l'astreinte ; le reste attend le récapitulatif du matin (7 h).

## Les runbooks

| Situation | Runbook |
|---|---|
| Erreurs 5xx sur le checkout ou le panier | `checkout-erreurs-5xx.md` |
| Requêtes lentes, pool de connexions épuisé | `base-de-donnees-lenteurs.md` |
| Prestataire de paiement lent ou en panne | `paiement-prestataire.md` |
| Disque qui se remplit | `disque-plein.md` |
| Scans, robots, pics de 404 | `robots-et-scans.md` |
