"""
Exemple 07 — un harness complet autour de la boucle d'agent :
conditions d'arrêt, plafond d'appels, budget de tokens, trace JSONL (outils ET appels à l'API),
délai par outil, outils en lecture exécutés en parallèle, troncature.

L'agent prépare le réassort du week-end : il croise stocks, ventes et météo en montagne.
L'outil météo est volontairement lent (2,5 s) : il dépasse le délai de 1,5 s et revient en is_error.
Lancer : pnpm example 07 harness --py
"""
import os
import json
import sys
import tempfile
import time
from concurrent.futures import Future, ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
from typing import Any, Callable, NoReturn

import anthropic
from anthropic.types import MessageParam, ToolParam, ToolResultBlockParam, ToolUseBlock
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")  # --modele opus|haiku pour changer

MAX_STEPS = 10  # appels à l'API au maximum
BUDGET_TOKENS = 200_000  # entrée + sortie cumulées, tous appels confondus
DELAI_OUTIL_S = 1.5  # au-delà, l'outil est abandonné et le modèle en est informé
MAX_RESULT_CHARS = 4_000
TRACE = Path(tempfile.gettempdir()) / "cordee-harness-trace.jsonl"
BROUILLON = Path(tempfile.gettempdir()) / "cordee-reassort-brouillon.json"

PRODUITS = {
    "BAT-TRAIL-CARB": {"nom": "Bâtons trail carbone", "categorie": "randonnée", "stock": 6, "ventes_7j": 21},
    "FRONT-400": {"nom": "Frontale 400 lumens", "categorie": "randonnée", "stock": 42, "ventes_7j": 18},
    "VESTE-3C": {"nom": "Veste imperméable 3 couches", "categorie": "randonnée", "stock": 4, "ventes_7j": 9},
    "SAC-38L": {"nom": "Sac à dos randonnée 38 L", "categorie": "randonnée", "stock": 15, "ventes_7j": 7},
    "CRAMP-10P": {"nom": "Crampons 10 pointes", "categorie": "alpinisme", "stock": 3, "ventes_7j": 11},
}


def lister_produits(entree: dict) -> str:
    time.sleep(0.2)  # simule une base de données
    lignes = [{"sku": sku, **p} for sku, p in PRODUITS.items() if p["categorie"] == entree["categorie"]]
    return json.dumps(lignes, ensure_ascii=False)


def meteo_weekend(entree: dict) -> str:
    time.sleep(2.5)  # service externe lent : le délai du harness va l'interrompre
    return f"{entree['massif']} : pluie samedi, neige au-dessus de 1 800 m dimanche."


def preparer_reassort(entree: dict) -> str:
    BROUILLON.write_text(json.dumps(entree["lignes"], ensure_ascii=False, indent=2), encoding="utf-8")
    return f"Brouillon enregistré ({len(entree['lignes'])} lignes)."


# Chaque outil : sa définition, s'il est sans effet de bord, et sa fonction.
OUTILS: dict[str, tuple[ToolParam, bool, Callable[[dict], str]]] = {
    "lister_produits": (
        {
            "name": "lister_produits",
            "description": "Liste les références d'une catégorie avec stock et ventes des 7 derniers jours. Appelle-le d'abord.",
            "strict": True,
            "input_schema": {
                "type": "object",
                "properties": {"categorie": {"type": "string", "enum": ["randonnée", "alpinisme"]}},
                "required": ["categorie"],
                "additionalProperties": False,
            },
        },
        True,
        lister_produits,
    ),
    "meteo_weekend": (
        {
            "name": "meteo_weekend",
            "description": "Prévision du week-end pour un massif (pluie, neige, températures). Utile pour anticiper la demande.",
            "strict": True,
            "input_schema": {
                "type": "object",
                "properties": {"massif": {"type": "string", "description": "Massif, par exemple Aravis ou Mont-Blanc."}},
                "required": ["massif"],
                "additionalProperties": False,
            },
        },
        True,
        meteo_weekend,
    ),
    "preparer_reassort": (
        {
            "name": "preparer_reassort",
            "description": "Enregistre un brouillon de commande fournisseur (relu ensuite par un acheteur). Appelle-le une fois, à la fin.",
            "strict": True,
            "input_schema": {
                "type": "object",
                "properties": {
                    "lignes": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {"sku": {"type": "string"}, "quantite": {"type": "integer"}},
                            "required": ["sku", "quantite"],
                            "additionalProperties": False,
                        },
                    }
                },
                "required": ["lignes"],
                "additionalProperties": False,
            },
        },
        False,  # écrit un fichier : exécuté seul, après les lectures
        preparer_reassort,
    ),
}
TOOLS = [definition for definition, _, _ in OUTILS.values()]  # ordre fixe : le préfixe de la requête ne bouge pas
POOL = ThreadPoolExecutor(max_workers=4)


def tracer(evenement: dict[str, Any]) -> None:
    """Une ligne JSON par événement : on peut relire, filtrer (jq) et rejouer une exécution."""
    with TRACE.open("a", encoding="utf-8") as f:
        f.write(json.dumps({"horodatage": datetime.now().isoformat(), **evenement}, ensure_ascii=False) + "\n")


def tronquer(texte: str) -> str:
    if len(texte) <= MAX_RESULT_CHARS:
        return texte
    return f"{texte[:MAX_RESULT_CHARS]}\n[… tronqué : {MAX_RESULT_CHARS} caractères sur {len(texte)}]"


def lancer(appel: ToolUseBlock) -> str:
    if appel.name not in OUTILS:
        raise ValueError(f"Outil inconnu : {appel.name}.")  # liste blanche
    return OUTILS[appel.name][2](appel.input)


def terminer(appel: ToolUseBlock, travail: "Future[str]", tour: int) -> ToolResultBlockParam:
    """Attend le résultat avec un délai. Le thread n'est PAS interrompu : on cesse seulement de l'attendre."""
    debut = time.perf_counter()
    resultat: ToolResultBlockParam
    try:
        texte = travail.result(timeout=DELAI_OUTIL_S)
        resultat = {"type": "tool_result", "tool_use_id": appel.id, "content": tronquer(texte)}
    except TimeoutError:
        message = f"Délai dépassé ({DELAI_OUTIL_S} s). Continue sans cette information ou réessaie plus tard."
        resultat = {"type": "tool_result", "tool_use_id": appel.id, "content": message, "is_error": True}
    except Exception as err:
        resultat = {"type": "tool_result", "tool_use_id": appel.id, "content": str(err), "is_error": True}
    duree_ms = round((time.perf_counter() - debut) * 1000)
    ok = not resultat.get("is_error", False)
    tracer({"type": "outil", "tour": tour, "outil": appel.name, "entree": appel.input, "ok": ok, "duree_ms": duree_ms})
    print(f"    {'✓' if ok else '✗'} {appel.name} {json.dumps(appel.input, ensure_ascii=False)} ({duree_ms} ms)")
    return resultat


def executer_tour(appels: list[ToolUseBlock], tour: int) -> list[ToolResultBlockParam]:
    """Lectures en parallèle, écritures une par une ; tous les résultats dans l'ordre des tool_use."""
    lecture_seule = lambda a: a.name in OUTILS and OUTILS[a.name][1]  # noqa: E731
    lectures = {a.id: POOL.submit(lancer, a) for a in appels if lecture_seule(a)}  # lancées toutes ensemble
    resultats = {a.id: terminer(a, lectures[a.id], tour) for a in appels if a.id in lectures}
    for a in appels:
        if a.id not in lectures:
            resultats[a.id] = terminer(a, POOL.submit(lancer, a), tour)
    return [resultats[a.id] for a in appels]


def arreter(code: int, message: str) -> NoReturn:
    """Termine proprement : un code de sortie par cause, et la trace pour comprendre."""
    print(f"\n{message}\nTrace : {TRACE}")
    POOL.shutdown(wait=False, cancel_futures=True)
    sys.exit(code)


client = anthropic.Anthropic()
TRACE.write_text("", encoding="utf-8")
messages: list[MessageParam] = [
    {"role": "user", "content": "Prépare le réassort randonnée pour ce week-end (clients des Aravis). Vérifie la météo avant de décider."},
]
tokens_cumules = 0

for tour in range(1, MAX_STEPS + 1):
    response = client.messages.create(
        model=MODEL,
        max_tokens=16000,
        system="Tu es l'acheteur de Cordée. Propose un réassort chiffré et prudent, en t'appuyant uniquement sur les outils.",
        tools=TOOLS,
        messages=messages,
    )
    tokens_cumules += response.usage.input_tokens + response.usage.output_tokens
    tracer({"type": "api", "tour": tour, "stop_reason": response.stop_reason, "usage": response.usage.model_dump(exclude_none=True), "request_id": response._request_id})
    print(f"Tour {tour} → {response.stop_reason} ({tokens_cumules} tokens cumulés)")

    if response.stop_reason == "end_turn":
        for block in response.content:
            if block.type == "text":
                print(f"\n{block.text}")
        arreter(0, f"Terminé en {tour} appel(s), {tokens_cumules} tokens.")
    elif response.stop_reason == "tool_use":
        if tour == MAX_STEPS:
            break
        if tokens_cumules > BUDGET_TOKENS:
            arreter(4, f"Budget de {BUDGET_TOKENS} tokens dépassé : arrêt avant d'exécuter de nouveaux outils.")
        messages.append({"role": "assistant", "content": response.content})
        appels = [b for b in response.content if b.type == "tool_use"]
        messages.append({"role": "user", "content": executer_tour(appels, tour)})
    elif response.stop_reason == "pause_turn":  # outils serveur seulement : on renvoie tel quel, le serveur reprend
        messages.append({"role": "assistant", "content": response.content})
    elif response.stop_reason in ("max_tokens", "model_context_window_exceeded"):
        arreter(2, "Réponse tronquée : aucun outil exécuté pour ce tour.")
    elif response.stop_reason == "refusal":
        raison = (response.stop_details and response.stop_details.explanation) or "sans explication"
        arreter(3, f"Refus : {raison}")
    else:
        arreter(1, f"stop_reason inattendu : {response.stop_reason}")

arreter(4, f"Plafond de {MAX_STEPS} appels atteint sans conclusion.")
