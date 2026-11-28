"""
Exercice 00 — Hello Claude
Énoncé : modules/00-demarrage/exercice.md (ou dans la plateforme : pnpm dev)

Lancer pour de vrai : pnpm ex 00 --py -- "Ta question"   (ajoute --modele opus|haiku pour changer de modèle)
Vérifier            : pnpm verify 00 --py
"""
import os
import sys

import anthropic

# Sonnet 5.5 par défaut ; `--modele opus|haiku` sur pnpm ex change de modèle via CLAUDE_MODEL.
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")
# Tarifs en $ par million de tokens (entrée, sortie).
TARIFS = {
    "claude-opus-5-5": (4, 20),
    "claude-sonnet-5-5": (2, 10),
    "claude-haiku-5-5": (0.1, 0.5),
}

question = " ".join(sys.argv[1:]).strip()

# TODO 1 : sans question → message d'usage sur stderr (print(..., file=sys.stderr)) et sys.exit(1)

# TODO 2 : créer le client et envoyer la question au modèle MODEL

# TODO 3 : afficher le texte de la réponse (rappel : content est une LISTE de blocs)

# TODO 4 : afficher la ligne : [tokens] entrée=… sortie=… coût=…$  (tarifs du modèle MODEL dans TARIFS)

raise NotImplementedError("TODO : exercice à compléter")
