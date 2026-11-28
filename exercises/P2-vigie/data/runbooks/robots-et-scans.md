# Runbook : robots, scans et pics de 404

_Propriétaire : infrastructure. Dernière révision : 9 mars 2026._

## Contexte

Le site reçoit en permanence des visites de robots qui cherchent des failles connues : `/wp-login.php`, `/.env`, `/.git/config`, `/phpmyadmin/`, `/xmlrpc.php`… Le site de Cordée n'utilise ni WordPress ni PHP : ces requêtes finissent en `404` (ou `403`) et ne présentent aucun risque en elles-mêmes.

## Comment les reconnaître

- Une seule adresse IP (ou un petit groupe) en rafale, des chemins sans rapport avec le catalogue, un agent utilisateur d'outil (`zgrab`, `masscan`, `python-requests`, `curl`) ou absent, pas de référent.
- Durée typique : quelques minutes.

## Quand agir

- Un scan bloqué en 404 : **aucune action**, une ligne dans le récapitulatif du matin (`info`).
- Un scan qui obtient des réponses `200` sur des chemins sensibles, ou qui dépasse 20 requêtes par seconde pendant plus de 10 minutes : bloquer l'adresse au niveau du pare-feu applicatif et prévenir l'infrastructure (`avertissement`).
- Ne pas confondre avec un pic de 404 **légitime** : liens cassés après une mise à jour du catalogue (beaucoup d'adresses différentes, chemins `/produit/...`).
