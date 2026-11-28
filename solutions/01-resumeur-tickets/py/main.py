"""
Solution de référence — Exercice 01 (Résumeur de tickets SAV).
Essaie vraiment avant de lire ! pnpm verify 01 --py --solution pour la tester.
"""
import os
import sys
from pathlib import Path

import anthropic

MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")

# Les instructions vivent dans le system : identiques pour tous les tickets, elles ne contiennent aucune donnée.
SYSTEM = """Tu aides les conseillers du service client de Cordée, boutique en ligne de matériel d'escalade et de randonnée basée à Annecy. Ils ouvrent chaque jour près de 200 tickets (formulaire du site, mail, chat) et lisent ton résumé avant le ticket lui-même : il doit leur dire en dix secondes de quoi il s'agit et quoi faire.

Réponds en français, quelle que soit la langue du ticket, sur exactement trois lignes :
Problème : ce qui ne va pas, en une phrase factuelle (produit, numéro de commande, date utile)
Client : qui écrit, son état d'esprit et ce qu'il demande
Action suggérée : la prochaine action concrète pour le conseiller

Ces trois lignes sont affichées telles quelles dans l'outil du SAV : pas de titre, pas de mise en forme, rien avant ni après. Appuie-toi uniquement sur le ticket ; s'il manque une information indispensable (numéro de commande, pointure, description du problème), l'action suggérée consiste à la demander. Si le ticket ne signale aucun problème (une question avant achat, par exemple), dis-le sur la ligne Problème. Un défaut sur un équipement de sécurité (corde, baudrier, casque, mousqueton, système d'assurage) peut mettre une vie en jeu : l'action suggérée commence alors par « Urgent sécurité : »."""

chemin = sys.argv[1] if len(sys.argv) > 1 else ""
if not chemin or not Path(chemin).is_file():
    print("Usage : pnpm ex 01 --py -- data/tickets/<fichier>.txt", file=sys.stderr)
    if chemin:
        print(f"Fichier introuvable : {chemin}", file=sys.stderr)
    sys.exit(1)
ticket = Path(chemin).read_text(encoding="utf-8")

# Réglages par défaut du SDK, gardés volontairement : 2 rejeux automatiques (429, 5xx, réseau)
# avec attente exponentielle. On ne réécrit pas cette boucle.
client = anthropic.Anthropic()

try:
    response = client.messages.create(
        model=MODEL,
        max_tokens=16000,  # un plafond, pas un budget : la réflexion compte dedans, on ne paie que ce qui est généré
        system=SYSTEM,
        output_config={"effort": "low"},  # résumer n'exige pas de long raisonnement : moins de latence et de coût
        messages=[{"role": "user", "content": ticket}],
    )
except anthropic.APIStatusError as err:
    # str(err) contient le corps JSON brut : on préfère les champs dédiés.
    print(f"Erreur de l'API Claude : {err.status_code} {err.type or ''} — {err.api_message or err.message}", file=sys.stderr)
    print(f"Identifiant de requête (à communiquer au support) : {err.request_id or 'inconnu'}", file=sys.stderr)
    sys.exit(1)
except anthropic.APIConnectionError as err:
    print(f"Impossible de joindre l'API Claude ({err.message}). Vérifie la connexion, puis réessaie.", file=sys.stderr)
    sys.exit(1)

texte = "\n".join(b.text for b in response.content if b.type == "text").strip()

if response.stop_reason == "max_tokens":
    # Le texte partiel peut déjà servir, mais il ne doit pas passer pour un résumé complet.
    if texte:
        print(texte)
    print("[tronqué]")
    print("Résumé tronqué : la limite max_tokens a été atteinte (la réflexion compte dans cette limite).", file=sys.stderr)
    sys.exit(2)

if response.stop_reason == "refusal":
    details = response.stop_details
    categorie = (details and details.category) or "non précisée"
    explication = (details and details.explanation) or "aucune explication fournie"
    print(f"Claude a refusé de résumer ce ticket (catégorie : {categorie}) : à traiter manuellement.", file=sys.stderr)
    print(f"Explication : {explication}", file=sys.stderr)
    sys.exit(3)

if response.stop_reason != "end_turn":
    # Sans outils ni stop_sequences, rien d'autre n'est attendu : on le signale au lieu d'afficher un résultat douteux.
    print(f"Fin de réponse inattendue (stop_reason : {response.stop_reason}).", file=sys.stderr)
    sys.exit(1)

print(texte)
