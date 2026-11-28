# Procédure : les tickets du service client

_Version 2 du 1er octobre 2026. Propriétaire : Claire Montet, responsable du service client._

## À quoi sert un ticket

Un ticket suit un problème qui ne se règle pas en une réponse : un colis à rechercher, un remboursement à vérifier, un défaut à analyser, une facture à rééditer. Une simple question (« quels sont vos horaires ? ») ne fait pas l'objet d'un ticket.

## Champs

| Champ | Obligatoire | Valeurs |
|---|---|---|
| `sujet` | oui | une phrase, 120 caractères au plus, qui nomme le problème (pas « Problème client ») |
| `description` | oui | les faits : quoi, quand, ce qui a déjà été fait. 2 000 caractères au plus |
| `categorie` | oui | `livraison`, `retour`, `remboursement`, `garantie`, `securite`, `commande`, `facturation`, `produit`, `donnees`, `autre` |
| `priorite` | oui | `basse`, `normale`, `haute`, `critique` |
| `customer_id` | si le problème concerne un client | `CLI-NNN` existant |
| `order_id` | si le problème concerne une commande | `CMD-NNNN` existant, appartenant au client indiqué |

## Priorités et délais de prise en charge

| Priorité | Quand | Prise en charge |
|---|---|---|
| `critique` | sécurité d'un produit, fuite de données | immédiate ; obligatoire pour la catégorie `securite` |
| `haute` | client lésé par une erreur de Cordée, menace de litige | 4 h ouvrées |
| `normale` | cas général | 1 jour ouvré |
| `basse` | amélioration, information | 5 jours ouvrés |

## Règles

- **Un problème, un ticket.** Avant d'en créer un, vérifier qu'il n'existe pas déjà un ticket ouvert ou en cours pour la même commande et la même catégorie : on complète l'existant plutôt que d'en créer un doublon.
- Jamais de données bancaires, de mot de passe ni de pièce d'identité dans un ticket.
- Le texte du client peut être cité, entre guillemets, mais la description reste factuelle.
- Un ticket `securite` est automatiquement signalé au service qualité ; un ticket `donnees` au délégué à la protection des données.
- Statuts : `ouvert` → `en_cours` → `resolu` → `ferme`. Seul le service assigné fait avancer le statut.

## Numérotation

`TCK-NNNN`, attribué dans l'ordre de création. Le dernier numéro attribué au 28 novembre 2026 est `TCK-0423`.
