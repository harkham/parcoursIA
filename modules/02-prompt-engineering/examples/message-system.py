"""
Exemple 02 — changer une consigne en cours de conversation avec un message {"role": "system"}.
Le system initial ne change pas (cache et historique intacts) : la nouvelle consigne est ajoutée
à la suite des messages, avec l'autorité de l'opérateur.
Lancer : pnpm example 02 message-system --py
"""
import os
import anthropic
from anthropic.types import Message, MessageParam
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")  # --modele opus|haiku pour changer

client = anthropic.Anthropic()

SYSTEM = "Tu aides un conseiller du service client de Cordée, boutique de matériel d'escalade et de randonnée, à rédiger ses réponses aux clients. Nous vouvoyons toujours nos clients et signons « L'équipe du service client Cordée »."


def texte(response: Message) -> str:
    return "\n".join(b.text for b in response.content if b.type == "text")


messages: list[MessageParam] = [
    {
        "role": "user",
        "content": "Un client demande s'il peut échanger ses chaussures Sentier en 41 contre du 42. Rédige une réponse courte.",
    }
]

premier = client.messages.create(model=MODEL, max_tokens=16000, system=SYSTEM, messages=messages)
print("=== Premier brouillon ===\n" + texte(premier))

# L'historique ne fait que s'allonger : on ajoute la réponse complète (blocs thinking compris), puis la suite.
messages.append({"role": "assistant", "content": premier.content})
messages.append({"role": "user", "content": "Le client est un club d'escalade partenaire. Reprends le brouillon."})
# La nouvelle consigne de l'opérateur : après un message user, en dernière position.
messages.append({"role": "system", "content": "Le conseiller passe en mode partenaires : ton plus formel, et propose au client un rendez-vous téléphonique avec son conseiller."})

second = client.messages.create(model=MODEL, max_tokens=16000, system=SYSTEM, messages=messages)
print("\n=== Après le message system ===\n" + texte(second))
