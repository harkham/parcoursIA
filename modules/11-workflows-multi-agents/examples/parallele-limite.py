"""
Exemple 11 — parallélisation bornée : résumer huit avis clients, trois à la fois au plus.
Un asyncio.Semaphore borne le nombre d'appels en cours ; gather(..., return_exceptions=True) isole les échecs :
un avis qui échoue n'empêche pas les autres d'aboutir. Le programme affiche la concurrence observée,
la durée totale et le coût, pour comparer avec un traitement séquentiel (LIMITE = 1).
Lancer : pnpm example 11 parallele-limite --py
"""
import asyncio
import time

import anthropic
from anthropic.types import TextBlock

client = anthropic.AsyncAnthropic()  # le SDK rejoue déjà les 429 et 5xx (2 fois, avec attente)
LIMITE = 3

AVIS = [
    "Corde 9,8 mm achetée pour la falaise : souple, se love bien, gaine encore nickel après 20 sorties. Un peu lourde.",
    "Chaussons trop petits, j'ai dû les renvoyer. Échange rapide, rien à redire au service.",
    "Tente Refuge 3 places : montée en dix minutes, mais la condensation est terrible au petit matin.",
    "Frontale très puissante, l'autonomie annoncée est largement surestimée par temps froid.",
    "Baudrier confortable même pendant les longues séances de travail en moulinette. Je recommande.",
    "Livraison en 48 h, colis bien protégé. La doudoune taille grand, prenez une taille en dessous.",
    "Bâtons télescopiques : le système de serrage a lâché à la deuxième rando. Décevant pour le prix.",
    "Sac 40 L parfait pour le GR, dos ventilé appréciable en été. Les poches latérales sont trop petites.",
]

etat = {"en_cours": 0, "max_observe": 0, "entree": 0, "sortie": 0}


async def resumer(avis: str, limite: asyncio.Semaphore) -> str:
    async with limite:  # au plus LIMITE tâches passent ce point en même temps
        etat["en_cours"] += 1
        etat["max_observe"] = max(etat["max_observe"], etat["en_cours"])
        try:
            response = await client.messages.create(
                model="claude-haiku-5-5",
                max_tokens=2000,
                output_config={"effort": "low"},
                system="Résume l'avis client fourni entre balises <avis> en une phrase de moins de 15 mots, en français.",
                messages=[{"role": "user", "content": f"<avis>\n{avis}\n</avis>"}],
            )
        finally:
            etat["en_cours"] -= 1
    etat["entree"] += response.usage.input_tokens
    etat["sortie"] += response.usage.output_tokens
    if response.stop_reason != "end_turn":
        raise RuntimeError(f"stop_reason {response.stop_reason}")
    return " ".join(b.text for b in response.content if isinstance(b, TextBlock))


async def main() -> None:
    debut = time.monotonic()
    limite = asyncio.Semaphore(LIMITE)
    # Toutes les tâches sont créées d'un coup, mais le sémaphore n'en laisse passer que LIMITE à la fois.
    resultats = await asyncio.gather(*(resumer(a, limite) for a in AVIS), return_exceptions=True)

    for i, r in enumerate(resultats, start=1):
        print(f"✘ avis {i} : {r!r}" if isinstance(r, BaseException) else f"✔ avis {i} : {r}")
    cout = (etat["entree"] * 0.10 + etat["sortie"] * 0.50) / 1_000_000
    print(f"\nConcurrence maximale observée : {etat['max_observe']} (limite {LIMITE})")
    print(f"Durée : {time.monotonic() - debut:.1f} s, coût : {cout:.6f} $ (Haiku)")


asyncio.run(main())
