# Runbook : prestataire de paiement lent ou indisponible

_Propriétaire : équipe e-commerce. Dernière révision : 24 novembre 2026 (passage du délai à 10 s)._

## Contexte

Les paiements par carte passent par **PayAlpes**. Le service `paiement` attend 10 s au plus, puis refait **un** essai. Une sonde externe mesure le temps de réponse de `api.payalpes.example` toutes les quelques minutes (lignes `sonde-externe` dans `systeme.log`).

## Symptômes

- `paiement.log` : « délai dépassé chez le prestataire, nouvel essai » (`WARN`), puis « autorisation acceptée » avec une durée de plusieurs secondes, ou « autorisation impossible après 2 essais » (`ERROR`).
- `nginx-access.log` : `POST /api/checkout` en `402` avec un temps de réponse supérieur à 20 s.
- Aucune erreur 5xx : le checkout lui-même fonctionne.

## Diagnostic

1. La sonde externe confirme-t-elle la lenteur ? Si oui, le problème est chez PayAlpes.
2. Tous les paiements sont-ils touchés, ou une partie ? Un taux d'échec final inférieur à 20 % avec nouvel essai qui passe = dégradation, pas panne.

## Actions

- Moins de 15 minutes, échec final inférieur à 20 % : surveiller, aucune action la nuit (sévérité `avertissement`).
- Plus de 15 minutes ou échec final supérieur à 20 % : activer le mode « paiement différé » (commande enregistrée, lien de paiement envoyé par mail) et ouvrir un incident chez PayAlpes (support 24 h/24, contrat CORDEE-PA-2291).
- Le matin : estimer le nombre de commandes non validées et prévenir le service client, qui relancera les clients.
