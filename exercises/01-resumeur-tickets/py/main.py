"""
Exercice 01 — Résumeur de tickets SAV
Énoncé : modules/01-api-messages/exercice.md (ou dans la plateforme : pnpm dev)

Lancer pour de vrai : pnpm ex 01 --py -- data/tickets/colis-abime.txt
Vérifier            : pnpm verify 01 --py
"""
import os
import sys
from pathlib import Path

import anthropic

MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")

# TODO 1 : écrire le prompt système. Il dit à Claude pour qui il travaille (les conseillers du SAV de Cordée),
#          pourquoi (comprendre un ticket en dix secondes) et le format exact du résumé : trois lignes
#          « Problème : … », « Client : … », « Action suggérée : … », en français. Aucune donnée de ticket ici.
SYSTEM = ""

chemin = sys.argv[1] if len(sys.argv) > 1 else ""
if not chemin or not Path(chemin).is_file():
    print("Usage : pnpm ex 01 --py -- data/tickets/<fichier>.txt", file=sys.stderr)
    if chemin:
        print(f"Fichier introuvable : {chemin}", file=sys.stderr)
    sys.exit(1)
ticket = Path(chemin).read_text(encoding="utf-8")

client = anthropic.Anthropic()

# TODO 2 : envoyer le ticket à Claude avec client.messages.create :
#   model, max_tokens (la réflexion compte dedans !), system, output_config={"effort": "low"},
#   et un seul message user qui contient tout le ticket.

# TODO 3 : rattraper les erreurs de l'API autour de cet appel (try/except) :
#   - anthropic.APIStatusError → statut (err.status_code), message de l'API (err.api_message) et identifiant
#     de requête (err.request_id) sur stderr, sans trace de pile, sys.exit(1) ;
#   - anthropic.APIConnectionError → message lisible sur stderr, sys.exit(1).
#   Les erreurs passagères (429, 529…) sont déjà rejouées par le SDK : n'écris pas ta propre boucle.

# TODO 4 : examiner response.stop_reason :
#   - "max_tokens" → texte partiel (s'il y en a) puis une ligne "[tronqué]" sur stdout, explication sur stderr, code 2 ;
#   - "refusal"    → rien sur stdout ; catégorie (response.stop_details.category, ou "non précisée") sur stderr, code 3 ;
#   - "end_turn"   → afficher tous les blocs text sur stdout ;
#   - autre        → message sur stderr, code 1.

raise NotImplementedError("TODO 2 : envoyer le ticket à Claude et traiter la réponse")
