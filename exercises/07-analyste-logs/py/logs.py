"""
Accès aux journaux de data/logs (fourni, rien à modifier).

Ces fonctions lisent les fichiers qu'on leur donne, SANS contrôle : elles attendent des chemins
absolus déjà validés. C'est à ton harness de vérifier qu'un chemin demandé par le modèle reste
dans RACINE (le bac à sable) AVANT de les appeler.

Elles lèvent une exception au message exploitable par le modèle (fichier introuvable, motif vide…).
"""
from pathlib import Path

RACINE = Path("data/logs").resolve()  # chemin absolu, liens symboliques résolus
LIMITE_PAR_DEFAUT = 100  # lignes renvoyées par read_file sans `limit`
LIMITE_MAX = 200  # plafond de `limit`
MAX_CORRESPONDANCES = 50  # lignes renvoyées par search au maximum


def _lignes(chemin: Path) -> list[str]:
    """Lignes d'un fichier (sans la ligne vide qui suit le dernier saut de ligne)."""
    if not chemin.is_file():
        raise FileNotFoundError(f"Fichier introuvable : {chemin.name}. Appelle list_files pour voir les journaux disponibles.")
    lignes = chemin.read_text(encoding="utf-8").split("\n")
    if lignes and lignes[-1] == "":
        lignes.pop()
    return lignes


def fichiers_logs() -> list[Path]:
    """Chemins absolus des fichiers de RACINE, triés par nom."""
    return sorted(p for p in RACINE.iterdir() if p.is_file())


def lister_logs() -> str:
    """Liste des journaux : nom, nombre de lignes, taille."""
    lignes = []
    for chemin in fichiers_logs():
        ko = f"{chemin.stat().st_size / 1024:.1f}".replace(".", ",")
        lignes.append(f"{chemin.name} : {len(_lignes(chemin))} lignes, {ko} Ko")
    return "\n".join(lignes) if lignes else "Aucun journal dans data/logs."


def lire_extrait(chemin: Path, offset: int | None = 1, limit: int | None = LIMITE_PAR_DEFAUT) -> str:
    """Lignes `offset` à `offset + limit - 1` d'un journal, numérotées (la première ligne porte le numéro 1)."""
    lignes = _lignes(chemin)
    debut = max(1, int(offset if offset is not None else 1))
    nombre = min(max(1, int(limit if limit is not None else LIMITE_PAR_DEFAUT)), LIMITE_MAX)
    if debut > len(lignes):
        return f"{chemin.name} ne compte que {len(lignes)} lignes : rien à partir de la ligne {debut}."
    fin = min(len(lignes), debut + nombre - 1)
    corps = [f"{debut + i}: {ligne}" for i, ligne in enumerate(lignes[debut - 1 : fin])]
    suite = [f"[… {len(lignes) - fin} lignes après celle-ci : rappelle read_file avec offset={fin + 1}]"] if fin < len(lignes) else []
    return "\n".join([f"{chemin.name}, lignes {debut} à {fin} sur {len(lignes)}", *corps, *suite])


def chercher(motif: str, chemins: list[Path]) -> str:
    """Lignes qui contiennent `motif` (texte littéral, insensible à la casse), au format fichier:ligne: texte."""
    aiguille = motif.lower()
    if not aiguille.strip():
        raise ValueError("Le motif de recherche est vide : donne un mot ou une expression à chercher.")
    trouvees = []
    for chemin in chemins:
        for i, ligne in enumerate(_lignes(chemin)):
            if aiguille in ligne.lower():
                trouvees.append(f"{chemin.name}:{i + 1}: {ligne}")
    noms = ", ".join(chemin.name for chemin in chemins)
    if not trouvees:
        return f"Aucune correspondance pour « {motif} » dans {noms}."
    affichees = trouvees[:MAX_CORRESPONDANCES]
    reste = len(trouvees) - len(affichees)
    suite = [f"[… {reste} autres correspondances non affichées : précise le motif ou cherche dans un seul fichier]"] if reste > 0 else []
    return "\n".join([f"{len(trouvees)} correspondance(s) pour « {motif} » :", *affichees, *suite])
