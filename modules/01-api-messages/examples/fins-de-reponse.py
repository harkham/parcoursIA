"""
Exemple 01 — deux façons de s'arrêter avant end_turn : max_tokens et stop_sequence.
1. Un plafond max_tokens trop bas : la réflexion le grignote, la réponse est coupée.
2. Une séquence d'arrêt : la génération s'interrompt dès qu'elle apparaît.
Lancer : pnpm example 01 fins-de-reponse --py
"""
import os
import anthropic
from anthropic.types import Message
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")  # --modele opus|haiku pour changer

client = anthropic.Anthropic()


def decrire(titre: str, response: Message) -> None:
    """Décrit une réponse : pourquoi elle s'arrête, combien de réflexion, et le texte obtenu."""
    texte = "\n".join(b.text for b in response.content if b.type == "text")
    details = response.usage.output_tokens_details
    print(f"\n=== {titre} ===")
    print(f"stop_reason : {response.stop_reason}")
    if response.stop_reason == "stop_sequence":
        print(f"séquence    : {response.stop_sequence!r}")
    print(f"sortie      : {response.usage.output_tokens} tokens, dont réflexion : {details.thinking_tokens if details else '?'}")
    print(f"texte       : {f'{len(texte)} caractères' if texte else 'AUCUN bloc text'}")
    if texte:
        print(texte[:400] + (" […] [tronqué]" if response.stop_reason == "max_tokens" else ""))


# 1. Un guide détaillé avec seulement 300 tokens de sortie autorisés : il sera coupé.
coupe = client.messages.create(
    model=MODEL,
    max_tokens=300,  # volontairement trop bas : ne fais jamais ça en vrai
    messages=[{"role": "user", "content": "Rédige un guide détaillé (environ 800 mots) pour choisir sa première corde d'escalade."}],
)
decrire("max_tokens=300", coupe)

# 2. Une réplique de conseiller dans un dialogue de formation : on s'arrête avant que Claude écrive la suite du client.
replique = client.messages.create(
    model=MODEL,
    max_tokens=16000,
    system="Tu joues un conseiller du SAV de Cordée dans un dialogue de formation. Écris la prochaine réplique du conseiller.",
    stop_sequences=["\nClient :"],
    messages=[{"role": "user", "content": "Client : Ma corde est effilochée après deux sorties.\nConseiller :"}],
)
decrire('stop_sequences=["\\nClient :"]', replique)
