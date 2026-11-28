"""
La plomberie HTTP du service (fournie, rien à modifier) : routes, lecture du JSON, réponses, journal JSONL.

  GET  /health → 200 {"status": "ok"}
  POST /avis   → appelle traiter_avis(corps) et renvoie sa réponse
  le reste     → 404 {"erreur": {"code": "introuvable", ...}}

Une exception imprévue dans traiter_avis donne une 500 {"erreur": {"code": "erreur_interne", ...}},
sans détail technique pour le client (la trace part sur stderr).
Le serveur traite chaque requête dans son propre fil (ThreadingHTTPServer).
"""
import json
import sys
import threading
import traceback
from collections.abc import Callable
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

# Une réponse : (code HTTP, corps JSON).
Reponse = tuple[int, Any]

TAILLE_MAX_CORPS = 64 * 1024  # un avis tient largement en 64 Ko
_verrou_log = threading.Lock()


def erreur(statut: int, code: str, message: str) -> Reponse:
    """Erreur renvoyée au client : toujours cette forme, quel que soit le code HTTP."""
    return statut, {"erreur": {"code": code, "message": message}}


def ecrire_log(ligne: dict[str, Any]) -> None:
    """Ajoute une ligne JSON à out/logs.jsonl (un objet par ligne)."""
    Path("out").mkdir(exist_ok=True)
    with _verrou_log, open("out/logs.jsonl", "a", encoding="utf-8") as f:
        f.write(json.dumps(ligne, ensure_ascii=False) + "\n")


def demarrer_serveur(port: int, traiter_avis: Callable[[Any], Reponse]) -> None:
    """Démarre le serveur sur `port` et ne rend plus la main.
    `traiter_avis` reçoit le corps de POST /avis déjà décodé (None si ce n'est pas du JSON valide)
    et renvoie (code HTTP, corps)."""

    class Gestionnaire(BaseHTTPRequestHandler):
        def _envoyer(self, reponse: Reponse) -> None:
            statut, corps = reponse
            donnees = json.dumps(corps, ensure_ascii=False).encode("utf-8")
            self.send_response(statut)
            self.send_header("content-type", "application/json; charset=utf-8")
            self.send_header("content-length", str(len(donnees)))
            self.end_headers()
            self.wfile.write(donnees)

        def do_GET(self) -> None:
            if urlparse(self.path).path == "/health":
                self._envoyer((200, {"status": "ok"}))
            else:
                self._envoyer(erreur(404, "introuvable", f"Aucune route GET {urlparse(self.path).path}."))

        def do_POST(self) -> None:
            chemin = urlparse(self.path).path
            if chemin != "/avis":
                self._envoyer(erreur(404, "introuvable", f"Aucune route POST {chemin}."))
                return
            taille = int(self.headers.get("content-length") or 0)
            if taille > TAILLE_MAX_CORPS:
                self._envoyer(erreur(413, "corps_trop_grand", "Le corps de la requête dépasse 64 Ko."))
                return
            brut = self.rfile.read(taille)
            try:
                corps = json.loads(brut)
            except (json.JSONDecodeError, UnicodeDecodeError):
                corps = None
            try:
                self._envoyer(traiter_avis(corps))
            except Exception:
                traceback.print_exc()
                self._envoyer(erreur(500, "erreur_interne", "Erreur interne du service."))

        def log_message(self, format: str, *args: Any) -> None:
            pass  # le journal du service, c'est out/logs.jsonl

    serveur = ThreadingHTTPServer(("127.0.0.1", port), Gestionnaire)
    print(f"Service de modération à l'écoute sur http://127.0.0.1:{port}", flush=True)
    try:
        serveur.serve_forever()
    except KeyboardInterrupt:
        print("Arrêt du service.", file=sys.stderr)
