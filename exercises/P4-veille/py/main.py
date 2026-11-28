"""
Projet P4 — Veille concurrentielle
Guide du projet    : modules/P4-veille/cours.md
Cahier des charges : modules/P4-veille/exercice.md (grille d'évaluation incluse)

Sous-commandes imposées (options libres) :
  veille [--date AAAA-MM-JJ] [--sujets a,b] [--budget 3]   rapport de la semaine ISO précédente → out/rapports/
  eval                                                    jeu d'évaluation (eval/*.json) → out/eval.json, out/eval.md

Le dossier courant est exercises/P4-veille/ : lis data/veille.json et data/rapports/, écris dans out/.
Pour développer sans API : rejoue data/reponses-api/*.json avec un faux serveur (module 10)
et ANTHROPIC_BASE_URL. Tests : ../../.venv/bin/python -m unittest discover -s py/tests
"""
import os
import anthropic

MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")
BUDGET_USD_PAR_SEMAINE = 3.0
# Tarif d'une recherche web, en dollars : vérifie-le sur la page des prix d'Anthropic et cite ta source.
PRIX_RECHERCHE_USD: float | None = None
Client = anthropic.Anthropic

raise NotImplementedError("TODO : concevoir et écrire l'agent de veille (voir le guide et le cahier des charges du projet P4)")
