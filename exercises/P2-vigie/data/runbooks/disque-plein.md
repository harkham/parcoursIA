# Runbook : un disque se remplit

_Propriétaire : infrastructure. Dernière révision : 18 juin 2026._

## Contexte

Le volume `/var/log` du serveur `web-01` (40 Go) reçoit les journaux de nginx et des applications. `logrotate` tourne chaque nuit à 3 h : il archive et compresse les journaux de la veille. La sonde `surveillance-disque` écrit l'occupation toutes les 10 minutes dans `systeme.log`.

## Seuils

- 85 % : avertissement.
- 95 % : critique. Au-delà de 98 %, nginx ne peut plus écrire ses journaux et peut refuser des connexions.

## Diagnostic

1. La rotation de 3 h a-t-elle échoué ? Chercher `logrotate` dans `systeme.log`.
2. La pente : à combien de points par heure monte l'occupation ? En déduire l'heure estimée d'atteinte des 95 %.

## Actions

- Échec de `logrotate` sur un problème de droits : relancer à la main (`sudo logrotate -f /etc/logrotate.d/nginx`) après avoir corrigé les droits du dossier.
- Urgence : compresser à la main les journaux de la veille (`gzip`), jamais les supprimer sans accord (ils servent aux enquêtes).
- La nuit, si l'occupation est sous 90 % et que la pente laisse plus de 4 heures avant 95 % : traitement au réveil.
