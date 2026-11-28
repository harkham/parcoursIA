"""
Exemple 10 — tester un programme qui appelle Claude, sans appeler Claude.
Démarre un faux serveur HTTP qui imite l'API Messages (réponses scénarisées, requêtes enregistrées),
pointe le SDK dessus, exécute la fonction testée sur deux scénarios (réponse normale, refus),
puis vérifie ce qu'elle a envoyé et ce qu'elle a renvoyé. Gratuit, déterministe, sans réseau.
Lancer : pnpm example 10 faux-serveur --py
"""
import os
import json
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import anthropic
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")  # --modele opus|haiku pour changer


# ─── La fonction testée : un mini-trieur ──────────────────────────────────────
def classer(client: anthropic.Anthropic, mail: str) -> str:
    response = client.messages.create(
        model=MODEL,
        max_tokens=16000,
        messages=[{"role": "user", "content": f"<mail>\n{mail}\n</mail>"}],
        output_config={
            "format": {
                "type": "json_schema",
                "schema": {
                    "type": "object",
                    "properties": {"categorie": {"type": "string", "enum": ["commande", "retour", "autre"]}},
                    "required": ["categorie"],
                    "additionalProperties": False,
                },
            }
        },
    )
    if response.stop_reason == "refusal":
        return "a_revoir"  # un humain prendra le relais
    texte = next((b.text for b in response.content if b.type == "text"), "{}")
    return json.loads(texte)["categorie"]


# ─── Le faux serveur ───────────────────────────────────────────────────────────
def message(content: list, stop_reason: str) -> dict:
    """Construit un message de l'API Messages, au format JSON qu'attend le SDK."""
    return {
        "id": "msg_faux",
        "type": "message",
        "role": "assistant",
        "model": "claude-sonnet-5-5",
        "content": content,
        "stop_reason": stop_reason,
        "stop_sequence": None,
        "usage": {"input_tokens": 420, "output_tokens": 12},
    }


scenario = [
    message([{"type": "text", "text": '{"categorie": "retour"}'}], "end_turn"),
    message([], "refusal"),
]
requetes: list[dict] = []


class FauxApi(BaseHTTPRequestHandler):
    def do_POST(self) -> None:
        corps = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        requetes.append({"chemin": self.path, "corps": corps})  # on garde tout pour vérifier
        reponse = scenario[len(requetes) - 1] if len(requetes) <= len(scenario) else None
        donnees = json.dumps(reponse or {"type": "error", "error": {"type": "api_error", "message": "requête inattendue"}})
        self.send_response(200 if reponse else 500)
        self.send_header("content-type", "application/json")
        self.send_header("x-should-retry", "false")
        self.end_headers()
        self.wfile.write(donnees.encode())

    def log_message(self, *args) -> None:  # pas de journal HTTP dans la sortie
        pass


serveur = ThreadingHTTPServer(("127.0.0.1", 0), FauxApi)
threading.Thread(target=serveur.serve_forever, daemon=True).start()
port = serveur.server_address[1]

# En production, le SDK lit ANTHROPIC_BASE_URL : c'est par là que la plateforme branche son faux serveur.
# Ici, on passe l'adresse explicitement.
client = anthropic.Anthropic(base_url=f"http://127.0.0.1:{port}", api_key="cle-de-test")

# ─── Les tests ─────────────────────────────────────────────────────────────────
echecs = 0


def verifier(description: str, condition: bool) -> None:
    global echecs
    print(f"{'✔' if condition else '✘'} {description}")
    if not condition:
        echecs += 1


categorie = classer(client, "Bonjour, je voudrais renvoyer ma veste, commande CMD-2187.")
envoye = requetes[0]["corps"]
verifier("appel sur /v1/messages", requetes[0]["chemin"] == "/v1/messages")
verifier("modèle claude-sonnet-5-5", envoye["model"] == "claude-sonnet-5-5")
verifier("sortie structurée demandée", envoye.get("output_config", {}).get("format", {}).get("type") == "json_schema")
verifier("le mail est envoyé entre balises", "<mail>" in envoye["messages"][0]["content"])
verifier("la catégorie renvoyée est lue", categorie == "retour")

sur_refus = classer(client, "Message ambigu.")
verifier("un refus donne « a_revoir » au lieu d'une catégorie inventée", sur_refus == "a_revoir")
verifier("exactement 2 requêtes, aucune requête en trop", len(requetes) == 2)

serveur.shutdown()
print("\nTous les tests passent." if echecs == 0 else f"\n{echecs} test(s) en échec.")
sys.exit(0 if echecs == 0 else 1)
