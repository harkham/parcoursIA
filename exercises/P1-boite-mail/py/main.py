"""
Projet P1 — Boîte mail autonome
Guide du projet    : modules/P1-boite-mail/cours.md
Cahier des charges : modules/P1-boite-mail/exercice.md (grille d'évaluation incluse)

Sous-commandes imposées (options libres) :
  pnpm ex P1 --py -- traiter    ingestion, tri, rédaction, relecture → out/a-valider/
  pnpm ex P1 --py -- valider    validation humaine interactive       → out/envoyes/
  pnpm ex P1 --py -- eval       jeu d'évaluation (eval/*.json)       → out/eval.json, out/eval.md

Le dossier courant est exercises/P1-boite-mail/ : lis data/…, écris dans out/….
Organise ton code comme tu l'entends (plusieurs modules dans py/, tests dans py/tests/).
Tests sans API : ../../.venv/bin/python -m unittest discover -s py/tests (faux serveur, module 10).
"""
import os
import anthropic

MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")
DATE_REFERENCE = "2026-11-28"  # date de la boîte : un paramètre, jamais l'horloge système
BUDGET_USD_DEFAUT = 3.0  # plafond dur par exécution de « traiter »

# anthropic.Anthropic() lit ANTHROPIC_API_KEY, et ANTHROPIC_BASE_URL quand tes tests pointent vers un faux serveur.
Client = anthropic.Anthropic

raise NotImplementedError("TODO : concevoir et écrire le service (voir le guide et le cahier des charges du projet P1)")
