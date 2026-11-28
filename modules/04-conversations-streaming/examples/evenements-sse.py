"""
Exemple 04 — Les événements d'un flux, un par un

Montre : ce que le SDK reçoit réellement en streaming (stream=True sans helper), un événement SSE
par ligne : message_start, content_block_start / delta / stop (thinking puis text), message_delta
(stop_reason, usage), message_stop. C'est ce que messages.stream() assemble pour toi.

Lancer : pnpm example 04 evenements-sse --py
"""
import json
import os
import sys

import anthropic

# Sonnet 5.5 par défaut ; --modele opus|haiku change de modèle via CLAUDE_MODEL.
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")

client = anthropic.Anthropic()
texte = ""

try:
    flux = client.messages.create(
        model=MODEL,
        max_tokens=64000,
        stream=True,
        messages=[{"role": "user", "content": "En une phrase : pourquoi porter un casque en falaise ?"}],
    )
    for event in flux:
        if event.type == "message_start":
            print(f"message_start        id={event.message.id} input_tokens={event.message.usage.input_tokens}")
        elif event.type == "content_block_start":
            print(f"content_block_start  index={event.index} type={event.content_block.type}")
        elif event.type == "content_block_delta":
            if event.delta.type == "text_delta":
                texte += event.delta.text
                print(f"content_block_delta  index={event.index} text_delta {json.dumps(event.delta.text, ensure_ascii=False)}")
            else:
                print(f"content_block_delta  index={event.index} {event.delta.type}")  # thinking_delta, signature_delta…
        elif event.type == "content_block_stop":
            print(f"content_block_stop   index={event.index}")
        elif event.type == "message_delta":
            print(f"message_delta        stop_reason={event.delta.stop_reason} output_tokens={event.usage.output_tokens}")
        elif event.type == "message_stop":
            print("message_stop")
    print(f"\nTexte reconstitué : {texte}")
except anthropic.APIError as err:
    print(f"Erreur de l'API : {err.message}", file=sys.stderr)
    sys.exit(1)
