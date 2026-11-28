"""
Récepteur de webhook simulé (fourni) : la « messagerie d'astreinte » de Cordée.

Depuis exercises/P2-vigie/ :
  ../../.venv/bin/python data/webhook.py                           # écoute 15 min sur 127.0.0.1:8787
  ../../.venv/bin/python data/webhook.py --secret dev-vigie --echec-tous 3 --duree 600

Options :
  --port <n>        défaut 8787
  --duree <s>       arrêt automatique après ce nombre de secondes (défaut 900)
  --secret <s>      exige l'en-tête X-Vigie-Signature: sha256=<HMAC-SHA256 hexadécimal du corps brut, clé = secret>
  --echec-tous <n>  répond 503 (Retry-After: 2) à une requête POST sur n, pour tester tes rejeux (0 = jamais)

Routes :
  POST /alertes  une alerte JSON (contrat ci-dessous) → 202, enregistrée dans out/webhook/recues.jsonl
  GET  /alertes  les alertes reçues depuis le démarrage
  GET  /sante    {"ok": true}

Contrat minimal d'une alerte (champs supplémentaires acceptés) :
  id        texte non vide, stable pour un même incident (sert à la déduplication)
  statut    "ouvert" | "mis_a_jour" | "resolu"
  severite  "info" | "avertissement" | "critique"
  titre     texte non vide (200 caractères au plus)
  resume    texte
  debut     horodatage ISO 8601

À l'arrêt, un bilan signale les doublons (même id et même statut reçus plusieurs fois).
Même comportement que data/webhook.ts.
"""
import argparse
import hashlib
import hmac
import json
import signal
import sys
import threading
from collections import Counter
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

parseur = argparse.ArgumentParser(description="Récepteur de webhook simulé (messagerie d'astreinte).")
parseur.add_argument("--port", type=int, default=8787)
parseur.add_argument("--duree", type=float, default=900)
parseur.add_argument("--secret")
parseur.add_argument("--echec-tous", type=int, default=0)
opts = parseur.parse_args()

FICHIER = Path("out") / "webhook" / "recues.jsonl"
TAILLE_MAX = 100 * 1024
STATUTS = ["ouvert", "mis_a_jour", "resolu"]
SEVERITES = ["info", "avertissement", "critique"]

recues: list[dict] = []
compteurs = Counter()
verrou = threading.Lock()


def maintenant() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def verifier(alerte: object) -> list[str]:
    if not isinstance(alerte, dict):
        return ["le corps doit être un objet JSON"]
    problemes = []
    for champ, maxi in (("id", 120), ("titre", 200)):
        v = alerte.get(champ)
        if not isinstance(v, str) or not v.strip():
            problemes.append(f"« {champ} » : texte non vide attendu")
        elif len(v) > maxi:
            problemes.append(f"« {champ} » : {maxi} caractères au plus")
    if not isinstance(alerte.get("resume"), str):
        problemes.append("« resume » : texte attendu")
    if alerte.get("statut") not in STATUTS:
        problemes.append(f"« statut » : une valeur parmi {', '.join(STATUTS)}")
    if alerte.get("severite") not in SEVERITES:
        problemes.append(f"« severite » : une valeur parmi {', '.join(SEVERITES)}")
    debut = alerte.get("debut")
    try:
        if not isinstance(debut, str):
            raise ValueError
        datetime.fromisoformat(debut.replace("Z", "+00:00"))
    except ValueError:
        problemes.append("« debut » : horodatage ISO 8601 attendu")
    return problemes


def signature_valide(corps: bytes, entete: str | None) -> bool:
    if not opts.secret:
        return True
    if not entete or not entete.startswith("sha256="):
        return False
    attendue = hmac.new(opts.secret.encode(), corps, hashlib.sha256).hexdigest()
    return hmac.compare_digest(entete[len("sha256="):], attendue)


class Gestionnaire(BaseHTTPRequestHandler):
    def log_message(self, format, *args):  # noqa: A002 - silence : on affiche nos propres lignes
        pass

    def repondre(self, statut: int, corps: object, entetes: dict[str, str] | None = None) -> None:
        donnees = json.dumps(corps, ensure_ascii=False).encode()
        self.send_response(statut)
        self.send_header("content-type", "application/json; charset=utf-8")
        self.send_header("content-length", str(len(donnees)))
        for cle, valeur in (entetes or {}).items():
            self.send_header(cle, valeur)
        self.end_headers()
        self.wfile.write(donnees)

    def do_GET(self) -> None:
        chemin = self.path.split("?")[0]
        if chemin == "/sante":
            return self.repondre(200, {"ok": True})
        if chemin == "/alertes":
            with verrou:
                return self.repondre(200, recues)
        self.repondre(404, {"erreur": "route inconnue : POST /alertes, GET /alertes, GET /sante"})

    def do_POST(self) -> None:
        if self.path.split("?")[0] != "/alertes":
            return self.repondre(404, {"erreur": "route inconnue : POST /alertes, GET /alertes, GET /sante"})
        taille = int(self.headers.get("content-length") or 0)
        corps = self.rfile.read(taille) if taille <= TAILLE_MAX else b""
        with verrou:
            compteurs["posts"] += 1
            numero_post = compteurs["posts"]
        if taille > TAILLE_MAX:
            return self.repondre(413, {"erreur": f"corps trop volumineux ({TAILLE_MAX} octets au plus)"})
        if opts.echec_tous > 0 and numero_post % opts.echec_tous == 0:
            with verrou:
                compteurs["echecs_simules"] += 1
            print(f"[webhook] {maintenant()[11:19]} 503 simulé (requête n° {numero_post})", flush=True)
            return self.repondre(503, {"erreur": "messagerie d'astreinte indisponible (panne simulée)"}, {"retry-after": "2"})
        if not signature_valide(corps, self.headers.get("x-vigie-signature")):
            with verrou:
                compteurs["signatures_refusees"] += 1
            return self.repondre(401, {"erreur": "signature X-Vigie-Signature absente ou invalide"})
        try:
            alerte = json.loads(corps.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            with verrou:
                compteurs["invalides"] += 1
            return self.repondre(400, {"erreur": "corps JSON invalide"})
        problemes = verifier(alerte)
        if problemes:
            with verrou:
                compteurs["invalides"] += 1
            return self.repondre(400, {"erreur": "alerte invalide", "problemes": problemes})
        recue = {"recue_a": maintenant(), "alerte": alerte}
        with verrou:
            recues.append(recue)
            numero = len(recues)
            FICHIER.parent.mkdir(parents=True, exist_ok=True)
            with open(FICHIER, "a", encoding="utf-8") as f:
                f.write(json.dumps(recue, ensure_ascii=False) + "\n")
        print(f"[webhook] {recue['recue_a'][11:19]} {alerte['severite']} · {alerte['statut']} · {alerte['titre']} (id={alerte['id']})", flush=True)
        self.repondre(202, {"recu": True, "numero": numero})


def bilan() -> None:
    par_severite = Counter(r["alerte"]["severite"] for r in recues)
    vus = Counter(f"{r['alerte']['id']} / {r['alerte']['statut']}" for r in recues)
    doublons = [(cle, n) for cle, n in vus.items() if n > 1]
    print(f"\n[webhook] bilan : {len(recues)} alerte(s) acceptée(s) sur {compteurs['posts']} POST")
    print(f"[webhook] par sévérité : {json.dumps(dict(par_severite), ensure_ascii=False)}")
    print(f"[webhook] refusées : {compteurs['invalides']} invalide(s), {compteurs['signatures_refusees']} signature(s) invalide(s) ; "
          f"{compteurs['echecs_simules']} panne(s) simulée(s)")
    if not doublons:
        print("[webhook] doublons : aucun")
    for cle, n in doublons:
        print(f"[webhook] doublon : {cle} reçu {n} fois")
    sys.stdout.flush()


try:
    serveur = ThreadingHTTPServer(("127.0.0.1", opts.port), Gestionnaire)
except OSError:
    print(f"[webhook] le port {opts.port} est déjà utilisé (--port pour en choisir un autre)", file=sys.stderr)
    sys.exit(1)

signal.signal(signal.SIGINT, signal.default_int_handler)
minuterie = threading.Timer(opts.duree, serveur.shutdown)
minuterie.daemon = True
minuterie.start()
details = (" · signature exigée" if opts.secret else "") + (f" · une requête sur {opts.echec_tous} échoue (503)" if opts.echec_tous > 0 else "")
print(f"[webhook] écoute sur http://127.0.0.1:{opts.port}/alertes pendant {opts.duree:g} s{details}", flush=True)
try:
    serveur.serve_forever(poll_interval=0.2)
except KeyboardInterrupt:
    pass
finally:
    serveur.server_close()
    bilan()
