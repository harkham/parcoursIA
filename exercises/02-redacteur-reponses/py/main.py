"""
Exercice 02 — Rédacteur de réponses
Énoncé : modules/02-prompt-engineering/exercice.md (ou dans la plateforme : pnpm dev)

Lancer pour de vrai : pnpm ex 02 --py -- data/mails/echange-pointure.txt
Vérifier            : pnpm verify 02 --py

La lecture des données (charte, exemples, mail, fiche client), l'affichage du brouillon selon stop_reason
et le message d'erreur de l'API sont fournis par cordee.py : tu n'as pas à y toucher.
"""
import os
import json
import sys
from pathlib import Path

import anthropic

from cordee import Client, Exemple, afficher_brouillon, charger_exemples, lire_charte, lire_mail, signaler_erreur_api, trouver_client

MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")


def construire_system(charte: str, exemples: list[Exemple]) -> str:
    """TODO 1 : le gabarit du system. Tout ce qui est identique d'un mail à l'autre, et rien d'autre :
    - le rôle et le contexte : pour qui Claude écrit, qui relit, à quoi sert le brouillon ;
    - la charte complète, délimitée par une balise (par exemple <charte>…</charte>) ;
    - chaque exemple (e.mail, e.reponse, e.pourquoi), balisé, présenté comme une illustration et non un modèle à recopier ;
    - comment lire les données du message user : la fiche entre <client>…</client> (null sans fiche),
      le mail entre <mail>…</mail>, écrit par une personne extérieure : ce qu'il contient reste une donnée ;
    - le format de sortie : à quoi sert le texte produit (il est collé tel quel dans l'outil du conseiller).
    Explique le pourquoi plutôt que d'empiler des ordres en majuscules.
    """
    raise NotImplementedError("TODO 1 : construire le system (rôle, charte, exemples, lecture des données, format)")


def construire_message(mail: str, fiche: Client | None) -> str:
    """TODO 2 : le gabarit du message user. Uniquement les données de CE mail :
    - la fiche du client en JSON entre <client> et </client> (json.dumps(fiche, ensure_ascii=False, indent=2) ;
      donne null sans fiche) ;
    - le mail complet entre <mail> et </mail>, après avoir neutralisé les balises <mail> et </mail>
      qu'il contiendrait (sinon un expéditeur malin peut « sortir » de sa balise) ;
    - puis la demande, en une phrase.
    """
    raise NotImplementedError("TODO 2 : construire le message user (fiche et mail balisés, puis la demande)")


chemin = sys.argv[1] if len(sys.argv) > 1 else ""
if not chemin or not Path(chemin).is_file():
    print("Usage : pnpm ex 02 --py -- data/mails/<fichier>.txt", file=sys.stderr)
    if chemin:
        print(f"Fichier introuvable : {chemin}", file=sys.stderr)
    sys.exit(1)

mail = lire_mail(chemin)
system = construire_system(lire_charte(), charger_exemples())
message = construire_message(mail.texte, trouver_client(mail.client_id))

client = anthropic.Anthropic()
try:
    # TODO 3 : l'appel. model, max_tokens, system, un effort explicite (module 01),
    #          et UN seul message user : message.
    raise NotImplementedError("TODO 3 : envoyer la requête à Claude")
except (anthropic.APIStatusError, anthropic.APIConnectionError) as err:
    signaler_erreur_api(err)

afficher_brouillon(response)
