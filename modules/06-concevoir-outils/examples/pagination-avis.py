"""
Exemple 06 — un outil paginé par curseur, et l'observation de son usage.
Claude doit lire tous les avis d'un baudrier (13 avis, 5 par page) pour en dégager les défauts récurrents.
Chaque page annonce ce qui reste ; à la fin, le programme affiche combien d'appels et de caractères chaque outil a coûté.
Lancer : pnpm example 06 pagination-avis --py
"""
import os
import json
from collections import defaultdict

import anthropic
from anthropic.types import MessageParam, ToolParam, ToolResultBlockParam, ToolUseBlock
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")  # --modele opus|haiku pour changer

AVIS = [
    {"date": "2026-11-21", "note": 5, "texte": "Très confortable en grande voie, les porte-matériels sont bien placés."},
    {"date": "2026-11-09", "note": 3, "texte": "Bon baudrier mais la boucle de réglage des cuisses glisse un peu à l'usage."},
    {"date": "2026-10-30", "note": 4, "texte": "Léger et agréable. Taille un peu petit, prendre la taille au-dessus."},
    {"date": "2026-10-12", "note": 2, "texte": "Boucle des cuisses qui se desserre pendant la séance, je dois la resserrer souvent."},
    {"date": "2026-09-28", "note": 5, "texte": "Parfait pour la salle et la falaise, rien à redire."},
    {"date": "2026-09-15", "note": 4, "texte": "Bonne finition. Taille petit : j'ai dû l'échanger contre un L."},
    {"date": "2026-08-30", "note": 3, "texte": "Ceinture confortable, mais les tours de cuisse glissent quand on grimpe longtemps."},
    {"date": "2026-08-02", "note": 5, "texte": "Mon troisième Ascension, toujours aussi fiable."},
    {"date": "2026-07-19", "note": 4, "texte": "Rapport qualité-prix excellent. Le pontet s'use vite si on moulinette beaucoup."},
    {"date": "2026-06-25", "note": 2, "texte": "Taille vraiment petit et réglage des cuisses qui glisse. Retourné."},
    {"date": "2026-06-03", "note": 5, "texte": "Livré vite, très bon baudrier pour débuter."},
    {"date": "2026-05-14", "note": 4, "texte": "Bien, mais prévoir une taille au-dessus de d'habitude."},
    {"date": "2026-04-28", "note": 4, "texte": "Confortable, porte-matériels un peu rigides au début."},
]
PAGE = 5

TOOLS: list[ToolParam] = [
    {
        "name": "list_reviews",
        "description": (
            "Liste les avis clients d'un produit Cordée, du plus récent au plus ancien, 5 par page : date, note sur 5 et texte. "
            "Utilise cet outil pour analyser ce que les clients disent d'un produit. Ne l'utilise pas pour la note moyenne seule : elle est donnée dès la première page. "
            "Quand il reste des avis, la réponse contient next_cursor : rappelle l'outil avec le même sku et ce cursor pour la page suivante."
        ),
        "strict": True,
        "input_schema": {
            "type": "object",
            "properties": {
                "sku": {"type": "string", "description": "Référence du produit, par exemple BAU-ASC-M."},
                "cursor": {"type": "string", "description": "Valeur next_cursor de l'appel précédent. Omets-le pour la première page."},
            },
            "required": ["sku"],
            "additionalProperties": False,
        },
    },
]


def list_reviews(entree: dict) -> dict:
    if entree["sku"] != "BAU-ASC-M":
        raise LookupError(f"Aucun avis pour {entree['sku']}. Seul BAU-ASC-M a des avis dans cet exemple.")
    cursor = entree.get("cursor")
    try:
        debut = int(cursor.removeprefix("p")) if cursor else 0
    except ValueError:
        raise ValueError("Curseur invalide : relance list_reviews sans cursor.") from None
    page = AVIS[debut : debut + PAGE]
    restants = len(AVIS) - debut - len(page)
    resultat = {
        "total": len(AVIS),
        "average_rating": round(sum(a["note"] for a in AVIS) / len(AVIS), 1),
        "reviews": page,
        "next_cursor": f"p{debut + len(page)}" if restants > 0 else None,
    }
    if restants > 0:
        resultat["remaining"] = restants
        resultat["note"] = f"Il reste {restants} avis : rappelle list_reviews avec cursor=next_cursor."
    return resultat


# Observation de l'usage des outils : appels, erreurs, taille des résultats.
stats = defaultdict(lambda: {"appels": 0, "erreurs": 0, "caracteres": 0})


def executer_outil(appel: ToolUseBlock) -> ToolResultBlockParam:
    s = stats[appel.name]
    s["appels"] += 1
    print(f"  [outil] {appel.name} {json.dumps(appel.input, ensure_ascii=False)}")
    try:
        if appel.name != "list_reviews":
            raise ValueError(f"Outil inconnu : {appel.name}.")
        content = json.dumps(list_reviews(appel.input), ensure_ascii=False)
        s["caracteres"] += len(content)
        return {"type": "tool_result", "tool_use_id": appel.id, "content": content}
    except Exception as err:
        s["erreurs"] += 1
        return {"type": "tool_result", "tool_use_id": appel.id, "content": str(err), "is_error": True}


MAX_TOURS = 8
client = anthropic.Anthropic()
messages: list[MessageParam] = [
    {"role": "user", "content": "Lis tous les avis du baudrier BAU-ASC-M et donne-moi, en 4 lignes, les défauts qui reviennent le plus."},
]

for tour in range(1, MAX_TOURS + 1):
    response = client.messages.create(model=MODEL, max_tokens=16000, tools=TOOLS, messages=messages)
    if response.stop_reason != "tool_use":
        print()
        for block in response.content:
            if block.type == "text":
                print(block.text)
        break
    if tour == MAX_TOURS:
        print(f"Plafond de {MAX_TOURS} tours atteint.")
        break
    messages.append({"role": "assistant", "content": response.content})
    appels = [b for b in response.content if b.type == "tool_use"]
    messages.append({"role": "user", "content": [executer_outil(a) for a in appels]})

print("\nUsage des outils :")
for nom, s in stats.items():
    print(f"  {nom} : {s['appels']} appel(s), {s['erreurs']} erreur(s), {s['caracteres']} caractères renvoyés")
