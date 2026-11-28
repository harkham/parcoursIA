"""
Projet P2 — Vigie : surveillance de logs
Guide du projet    : modules/P2-vigie/cours.md
Cahier des charges : modules/P2-vigie/exercice.md (grille d'évaluation incluse)

Sous-commandes imposées (options libres) :
  surveiller              démon : surveille logs/ jusqu'à Ctrl+C
  surveiller --une-passe  une passe (pour cron), puis arrêt
  recap                   récapitulatif de la nuit → out/recap.md
  eval                    jeu d'évaluation (eval/*.json) → out/eval.json, out/eval.md

Le dossier courant est exercises/P2-vigie/ : la vigie lit logs/ (écrit par data/simulateur.py),
data/runbooks/ et data/deploiements.json, et écrit dans out/. Les alertes partent vers
data/webhook.py (http://127.0.0.1:8787/alertes par défaut).
Tests sans API : ../../.venv/bin/python -m unittest discover -s py/tests (faux serveur, module 10).
"""
import os
import anthropic

MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")
DOSSIER_LOGS = "logs"
WEBHOOK_URL = "http://127.0.0.1:8787/alertes"
BUDGET_TOKENS_PAR_HEURE = 300_000
Client = anthropic.Anthropic

raise NotImplementedError("TODO : concevoir et écrire la vigie (voir le guide et le cahier des charges du projet P2)")
