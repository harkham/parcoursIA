"""
Exemple 12 — un client MCP « à la main », sans SDK : pour voir le protocole tel qu'il passe sur le fil.

Il lance le serveur serveur-horaires.py comme le ferait Claude Code (un processus enfant),
puis lui envoie des messages JSON-RPC sur stdin, une ligne par message, et affiche tout :
poignée de main, liste des outils, appels réussis, erreur d'outil, erreur de protocole, fermeture.

Lancer : pnpm example 12 client-brut --py
"""
import json
import queue
import subprocess
import sys
import threading

# Le serveur est un programme comme un autre : ici, l'interpréteur Python courant sur le fichier voisin.
# Son stderr est hérité : ses logs s'affichent dans le terminal sans gêner le protocole.
serveur = subprocess.Popen(
    [sys.executable, "serveur-horaires.py"],
    stdin=subprocess.PIPE,
    stdout=subprocess.PIPE,
    text=True,
    encoding="utf-8",
)

# Chaque ligne de stdout est un message JSON-RPC. Un fil de lecture les dépose dans une file.
recus: queue.Queue[dict] = queue.Queue()


def lire_stdout() -> None:
    for ligne in serveur.stdout:
        message = json.loads(ligne)
        print(f"← {json.dumps(message, indent=2, ensure_ascii=False)}\n")
        recus.put(message)


threading.Thread(target=lire_stdout, daemon=True).start()
prochain_id = 1


def envoyer(message: dict) -> None:
    print(f"→ {json.dumps(message, ensure_ascii=False)}\n")
    serveur.stdin.write(json.dumps(message) + "\n")  # une ligne = un message
    serveur.stdin.flush()


def requete(method: str, params: dict | None = None) -> dict:
    """Requête : porte un id, attend LA réponse qui a le même id."""
    global prochain_id
    id_ = prochain_id
    prochain_id += 1
    envoyer({"jsonrpc": "2.0", "id": id_, "method": method, **({"params": params} if params else {})})
    while True:
        message = recus.get(timeout=10)  # lève queue.Empty si le serveur ne répond pas
        if message.get("id") == id_ and "method" not in message:
            return message


def notifier(method: str) -> None:
    """Notification : pas d'id, pas de réponse."""
    envoyer({"jsonrpc": "2.0", "method": method})


print("=== 1. Poignée de main ===\n")
requete(
    "initialize",
    {"protocolVersion": "2025-11-25", "capabilities": {}, "clientInfo": {"name": "client-brut", "version": "1.0.0"}},
)
notifier("notifications/initialized")

print("=== 2. Découverte des outils ===\n")
requete("tools/list")

print("=== 3. Appel réussi ===\n")
requete("tools/call", {"name": "horaires_magasin", "arguments": {"magasin": "annecy", "jour": "samedi"}})

print("=== 4. Erreur d'OUTIL : argument hors schéma (réponse normale, isError: true) ===\n")
requete("tools/call", {"name": "horaires_magasin", "arguments": {"magasin": "lyon"}})

print("=== 5. Erreur de PROTOCOLE : méthode inconnue (champ error, code -32601) ===\n")
requete("outils/lister")

print("=== 6. Fin de session : on ferme stdin, le serveur s'arrête ===\n")
serveur.stdin.close()
print(f"serveur terminé (code {serveur.wait(timeout=10)})")
