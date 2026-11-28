"""
Exemple 04 — Interrompre un flux

Montre : couper une réponse en cours de génération (ici au-delà de 60 caractères, comme un client
qui clique sur « Stop » ; dans un terminal, ce serait Ctrl+C), récupérer le texte déjà reçu, et ce
qu'on fait de l'historique. Les tokens générés avant la coupure sont facturés.

Lancer : pnpm example 04 interrompre --py
"""
import os
import sys

import anthropic

# Sonnet 5.5 par défaut ; --modele opus|haiku change de modèle via CLAUDE_MODEL.
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")

LIMITE = 60  # caractères affichés avant de couper

client = anthropic.Anthropic()

try:
    with client.messages.stream(
        model=MODEL,
        max_tokens=64000,
        messages=[{"role": "user", "content": "Raconte en détail l'histoire de la première ascension du mont Blanc."}],
    ) as stream:
        recus = 0
        interrompu = False
        for morceau in stream.text_stream:
            print(morceau, end="", flush=True)
            recus += len(morceau)
            if recus >= LIMITE:
                # break seul ne suffit pas : get_final_message() lirait la suite du flux (et tu la paierais).
                stream.close()  # ferme la connexion : la génération s'arrête
                interrompu = True
                break

        if interrompu:
            # Après close(), get_final_message() échouerait : on lit l'instantané du message en cours.
            partiel = stream.current_message_snapshot
            texte = "".join(b.text for b in partiel.content if b.type == "text")
            print(f"\n\n(flux interrompu : {len(texte)} caractères reçus, stop_reason={partiel.stop_reason})")
            print("Historique : on retire la question, ou on garde le texte partiel dans un simple bloc text.")
        else:
            message = stream.get_final_message()
            print(f"\n\n(réponse complète, {message.usage.output_tokens} tokens : la limite n'a pas été atteinte)")
except anthropic.APIError as err:
    print(f"\nErreur de l'API : {err.message}", file=sys.stderr)
    sys.exit(1)
