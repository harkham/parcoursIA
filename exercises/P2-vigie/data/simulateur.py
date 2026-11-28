"""
Simulateur de production (fourni) : rejoue un scénario de logs dans logs/, en accéléré.

Depuis exercises/P2-vigie/ :
  ../../.venv/bin/python data/simulateur.py                       # nuit complète, ×120 (≈ 5 min)
  ../../.venv/bin/python data/simulateur.py --debut 22:50 --fin 23:50 --vitesse 60
  ../../.venv/bin/python data/simulateur.py --instantane          # tout d'un coup (tests, évaluation)

Options :
  --scenario <fichier>  défaut data/scenario/nuit-black-friday.tsv
  --sortie <dossier>    défaut logs (vidé au démarrage, sauf avec --conserver)
  --vitesse <facteur>   défaut 120 : une heure de logs en 30 secondes
  --debut HH:MM         ignore ce qui précède (heure des logs)
  --fin HH:MM           s'arrête à cette heure (exclue)
  --instantane          écrit tout sans attendre
  --conserver           ne vide pas le dossier de sortie (pour enchaîner deux rejeux)

Format du scénario : une ligne par événement, trois colonnes séparées par une tabulation :
horodatage ISO, fichier cible, ligne de log. « ROTATION » à la place du fichier signifie :
renommer le fichier (3e colonne) en <fichier>.1 et repartir d'un fichier vide, comme logrotate.

Le simulateur se termine seul à la fin du scénario (code 0), ou sur Ctrl+C (code 130).
Même comportement et mêmes fichiers produits que data/simulateur.ts.
"""
import argparse
import math
import os
import re
import signal
import sys
import time
from datetime import datetime, timedelta
from pathlib import Path
from typing import NoReturn

# Ctrl+C lève KeyboardInterrupt même si le processus a été lancé en arrière-plan.
signal.signal(signal.SIGINT, signal.default_int_handler)

parseur = argparse.ArgumentParser(description="Rejoue un scénario de logs dans un dossier, en accéléré.")
parseur.add_argument("--scenario", default="data/scenario/nuit-black-friday.tsv")
parseur.add_argument("--sortie", default="logs")
parseur.add_argument("--vitesse", default="120")
parseur.add_argument("--debut")
parseur.add_argument("--fin")
parseur.add_argument("--instantane", action="store_true")
parseur.add_argument("--conserver", action="store_true")
opts = parseur.parse_args()


def erreur(message: str) -> NoReturn:
    print(f"[simulateur] {message}", file=sys.stderr)
    sys.exit(1)


try:
    vitesse = float(opts.vitesse)
except ValueError:
    vitesse = float("nan")
if not math.isfinite(vitesse) or vitesse <= 0:
    erreur(f"--vitesse invalide : « {opts.vitesse} » (nombre > 0 attendu)")
if not Path(opts.scenario).exists():
    erreur(f"scénario introuvable : {opts.scenario} (lance le simulateur depuis exercises/P2-vigie/)")

# --- Lecture du scénario ---
# Un événement : (instant, fichier, ligne) ; ligne None = rotation.
tous: list[tuple[datetime, str, str | None]] = []
premier_iso = ""
for brut in Path(opts.scenario).read_text(encoding="utf-8").split("\n"):
    if not brut:
        continue
    iso, fichier, *reste = brut.split("\t")
    contenu = "\t".join(reste)
    if not premier_iso:
        premier_iso = iso
    try:
        t = datetime.fromisoformat(iso)
    except ValueError:
        erreur(f"horodatage illisible : « {iso} »")
    tous.append((t, contenu, None) if fichier == "ROTATION" else (t, fichier, contenu))
if not tous:
    erreur("scénario vide")


def heure_vers_instant(hhmm: str) -> datetime:
    """« 22:50 » → instant absolu : première occurrence de cette heure à partir du début du scénario."""
    if not re.fullmatch(r"\d{2}:\d{2}", hhmm):
        erreur(f"heure invalide : « {hhmm} » (format HH:MM attendu)")
    t = datetime.fromisoformat(f"{premier_iso[:10]}T{hhmm}:00{premier_iso[-6:]}")
    if t < tous[0][0]:
        t += timedelta(days=1)
    return t


debut = heure_vers_instant(opts.debut) if opts.debut else None
fin = heure_vers_instant(opts.fin) if opts.fin else None
evenements = [e for e in tous if (debut is None or e[0] >= debut) and (fin is None or e[0] < fin)]
if not evenements:
    erreur("aucun événement dans la fenêtre demandée")


def heure_log(t: datetime) -> str:
    """Heure locale du scénario (HH:MM:SS)."""
    return t.strftime("%H:%M:%S")


def duree(secondes: float) -> str:
    s = round(secondes)
    return f"{s // 60} min {s % 60} s" if s >= 60 else f"{s} s"


# --- Préparation du dossier de sortie ---
sortie = Path(opts.sortie)
sortie.mkdir(parents=True, exist_ok=True)
if not opts.conserver:
    for nom in {e[1] for e in tous}:
        for candidat in (nom, f"{nom}.1"):
            (sortie / candidat).unlink(missing_ok=True)

t0 = evenements[0][0]
t_dernier = evenements[-1][0]
nb_lignes = sum(1 for e in evenements if e[2] is not None)
mode = ", mode instantané" if opts.instantane else f", vitesse ×{opts.vitesse} → durée réelle ≈ {duree((t_dernier - t0).total_seconds() / vitesse)}"
print(
    f"[simulateur] {Path(opts.scenario).name} : {nb_lignes} lignes de {heure_log(t0)} à {heure_log(t_dernier)} (heure des logs)"
    f"{mode} ; sortie : {opts.sortie}/",
    file=sys.stderr,
)

# --- Rejeu ---
index = 0
lignes_ecrites = 0
rotations = 0


def ecrire_jusqua(limite: datetime | None) -> None:
    """Écrit tous les événements dont l'instant est <= limite (None = tout)."""
    global index, lignes_ecrites, rotations
    par_fichier: dict[str, list[str]] = {}

    def vider() -> None:
        for nom, lignes in par_fichier.items():
            with open(sortie / nom, "a", encoding="utf-8", newline="\n") as f:
                f.write("".join(lignes))
        par_fichier.clear()

    while index < len(evenements) and (limite is None or evenements[index][0] <= limite):
        t, fichier, ligne = evenements[index]
        index += 1
        if ligne is None:
            vider()  # tout ce qui précède la rotation va dans l'ancien fichier
            courant = sortie / fichier
            if courant.exists():
                os.replace(courant, sortie / f"{fichier}.1")
            courant.write_text("", encoding="utf-8")
            rotations += 1
            continue
        par_fichier.setdefault(fichier, []).append(ligne + "\n")
        lignes_ecrites += 1
    vider()


def bilan(prefixe: str) -> str:
    return f"[simulateur] {prefixe} · {lignes_ecrites} lignes écrites · {rotations} rotation(s)"


try:
    if opts.instantane:
        ecrire_jusqua(None)
    else:
        depart = time.monotonic()
        derniere_position = 0.0
        while index < len(evenements):
            ecoule = time.monotonic() - depart
            ecrire_jusqua(t0 + timedelta(seconds=ecoule * vitesse))
            if ecoule - derniere_position >= 5:
                derniere_position = ecoule
                print(bilan(f"{heure_log(t0 + timedelta(seconds=ecoule * vitesse))} (heure des logs)"), file=sys.stderr)
            if index < len(evenements):
                time.sleep(0.1)
    print(bilan("fin du scénario"), file=sys.stderr)
except KeyboardInterrupt:
    print(bilan("interrompu"), file=sys.stderr)
    sys.exit(130)
