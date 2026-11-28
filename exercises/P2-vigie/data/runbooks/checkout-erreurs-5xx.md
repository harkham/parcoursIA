# Runbook : erreurs 5xx sur le checkout ou le panier

_Propriétaire : équipe e-commerce. Dernière révision : 12 octobre 2026._

## Symptômes

- `nginx-access.log` : réponses `502`, `503` ou `504` sur `POST /api/panier` ou `POST /api/checkout`, souvent avec un temps de réponse (`rt=`) proche de 5 s (délai d'attente du checkout).
- `checkout.log` : lignes `ERROR`, en particulier « pool db épuisé ».

## Diagnostic, dans cet ordre

1. **Un déploiement récent ?** Consulter l'historique des déploiements et `systeme.log` (lignes `deploy[...]`). Un incident qui commence dans les 3 heures après un déploiement du checkout est suspect par défaut.
2. **La base de données ?** Requêtes lentes dans `postgres.log`, état du pool dans `checkout.log` (« état du pool db » : connexions actives, en attente). Voir `base-de-donnees-lenteurs.md`.
3. **Le paiement ?** Si seules les validations de commande échouent et que `paiement.log` montre des délais dépassés, voir `paiement-prestataire.md`.
4. **La charge ?** Comparer le nombre de requêtes aux valeurs normales (`astreinte.md`).

## Actions

- Cause = déploiement : **retour arrière** vers la version précédente (`deploy rollback checkout`). Attention : le retour arrière ne défait **pas** les migrations de base de données ; vérifier si la migration doit être corrigée à la main.
- Cause = base : voir le runbook correspondant.
- Prévenir le service client (Claire Montet) si l'incident dure plus de 15 minutes pendant les heures d'ouverture, ou s'il a touché plus de 50 commandes.

## Après l'incident

Rapport d'incident sous 48 h : chronologie, impact (requêtes en erreur, commandes perdues estimées), cause racine, actions correctives.
