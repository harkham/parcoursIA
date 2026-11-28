# Runbook : lenteurs de la base de données

_Propriétaire : équipe e-commerce. Dernière révision : 2 septembre 2026._

## Contexte

PostgreSQL 16, base `boutique`. Les requêtes de plus de 500 ms sont journalisées (`log_min_duration_statement = 500`) avec leurs paramètres (ligne `DETAIL`). Le checkout dispose d'un pool de 20 connexions par instance ; une requête attend au plus 5 s une connexion libre, puis échoue avec « pool db épuisé ».

## Mécanisme classique

Requêtes plus lentes → connexions occupées plus longtemps → pool saturé → nouvelles requêtes en attente → délai de 5 s dépassé → erreurs 503 côté web. La base elle-même reste disponible : c'est le débit qui s'effondre.

## Diagnostic

1. Quelle requête est lente ? Regrouper les lignes `duration:` par texte de requête. Une seule requête qui domine = piste sérieuse.
2. Depuis quand ? Comparer le début des lenteurs avec les déploiements et les migrations (`statement: CREATE INDEX`, `DROP INDEX`, `ALTER TABLE` dans `postgres.log`).
3. Un index manquant ou inutilisable ? Une requête qui filtre sur une colonne doit disposer d'un index dont c'est la **première** colonne : un index sur `(created_at, sku)` ne sert pas une recherche `WHERE sku = ...`.
4. Verrous ? Lignes `still waiting for ... Lock`.

## Actions

- Index manquant : `CREATE INDEX CONCURRENTLY` (ne bloque pas les écritures ; plusieurs minutes sur `stock_reservations`, environ 4 millions de lignes).
- Requête introduite par un déploiement : retour arrière **et** correction de la migration.
- Ne jamais redémarrer PostgreSQL pendant les heures de vente sans l'accord du responsable informatique.
