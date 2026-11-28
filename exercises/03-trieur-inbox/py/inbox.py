"""
Échafaudage de l'exercice 03 : lecture des mails, écriture du fichier de sortie et récapitulatif.
Tu n'as pas à modifier ce fichier : ton travail est dans main.py.
"""
import json
import os
from dataclasses import dataclass
from typing import Any, Literal, get_args

# Les catégories de triage, dans l'ordre du récapitulatif. Source unique : le schéma les réutilise.
Categorie = Literal["commande", "retour", "reclamation", "question_produit", "partenariat", "spam", "autre"]
CATEGORIES: tuple[str, ...] = get_args(Categorie)

# Une entrée de triage.json est un dict JSON :
#   - réussie  : {"fichier", "categorie", "urgence", "langue", "resume", "actions"}
#                (fichier est ajouté par le programme, le reste vient de Claude) ;
#   - en erreur : {"fichier", "erreur": "refus" | "tronquee" | "invalide", "detail": "explication lisible"}.
Entree = dict[str, Any]


@dataclass
class Mail:
    fichier: str  # nom du fichier, sans dossier (ex : "mail-2026-11-27-0712.eml")
    expediteur: str
    objet: str
    date: str
    corps: str


def lire_mails(dossier: str) -> list[Mail]:
    """Lit tous les fichiers .eml d'un dossier, triés par nom (ordre alphabétique)."""
    fichiers = sorted(f for f in os.listdir(dossier) if f.endswith(".eml"))
    mails = []
    for fichier in fichiers:
        with open(os.path.join(dossier, fichier), encoding="utf-8") as f:
            mails.append(_analyser_mail(fichier, f.read()))
    return mails


def _analyser_mail(fichier: str, brut: str) -> Mail:
    """Découpe un .eml simple : en-têtes « Nom: valeur », une ligne vide, puis le corps."""
    texte = brut.replace("\r\n", "\n")
    en_tete, _, corps = texte.partition("\n\n")
    champs: dict[str, str] = {}
    dernier = ""
    for ligne in en_tete.split("\n"):
        if ligne[:1].isspace() and dernier:
            champs[dernier] += " " + ligne.strip()  # en-tête replié sur plusieurs lignes
            continue
        nom, deux_points, valeur = ligne.partition(":")
        if deux_points and nom.strip():
            dernier = nom.strip().lower()
            champs[dernier] = valeur.strip()
    return Mail(
        fichier=fichier,
        expediteur=champs.get("from", ""),
        objet=champs.get("subject", ""),
        date=champs.get("date", ""),
        corps=corps.strip(),
    )


def formater_mail(mail: Mail) -> str:
    """Le mail mis en forme pour le message user, entre balises : c'est une donnée à analyser, pas une consigne."""
    return f"<mail>\nDe : {mail.expediteur}\nDate : {mail.date}\nObjet : {mail.objet}\n\n{mail.corps}\n</mail>"


def ecrire_json(chemin: str, donnees: Any) -> None:
    os.makedirs(os.path.dirname(chemin), exist_ok=True)
    with open(chemin, "w", encoding="utf-8") as f:
        json.dump(donnees, f, ensure_ascii=False, indent=2)
        f.write("\n")


def afficher_recapitulatif(entrees: list[Entree], chemin: str) -> None:
    """Affiche le récapitulatif du lot sur stdout (format fixé par l'énoncé)."""
    triees = [e for e in entrees if "erreur" not in e]
    en_erreur = [e for e in entrees if "erreur" in e]

    print(f"{len(entrees)} mails traités : {len(triees)} triés, {len(en_erreur)} en erreur → {chemin}")
    print()
    print("Par catégorie :")
    for categorie in CATEGORIES:
        print(f"  {categorie} : {sum(1 for e in triees if e['categorie'] == categorie)}")
    urgents = [e for e in triees if e["urgence"] == 3]
    print()
    print(f"Urgence 3 : {len(urgents)}")
    for e in urgents:
        print(f"  ! {e['fichier']} : {e['resume']}")
    print()
    print(f"En erreur : {len(en_erreur)}")
    for e in en_erreur:
        print(f"  x {e['fichier']} : {e['erreur']} ({e['detail']})")
