"""
Exemple 08 — la Batch API : classer des avis clients en lot, à moitié prix.
Une tâche simple et vérifiable : Haiku 5.5 avec un effort bas suffit (la qualité se mesure, module 10).
Les résultats arrivent dans n'importe quel ordre : on les range par custom_id.
La plupart des lots finissent en moins d'une heure ; l'exemple sonde toutes les 30 secondes.
Lancer : pnpm example 08 lot --py
"""
import sys
import time

import anthropic

AVIS = {
    "avis-0412": "Corde reçue en 48 h, souple et légère, rien à redire. Je recommande Cordée.",
    "avis-0413": "Le baudrier taille petit et l'échange a pris trois semaines. Déçu.",
    "avis-0414": "Frontale correcte, sans plus. L'autonomie annoncée est un peu optimiste.",
    "avis-0415": "Conseil au téléphone excellent pour choisir mes premiers chaussons, merci !",
    "avis-0416": "Colis arrivé ouvert, il manquait une dégaine. Le SAV a renvoyé la pièce, mais quelle attente.",
}

client = anthropic.Anthropic()
lot = client.messages.batches.create(
    requests=[
        {
            "custom_id": custom_id,  # c'est lui qui relie chaque résultat à sa requête
            "params": {
                "model": "claude-haiku-5-5",
                "max_tokens": 1024,  # la réflexion compte dans max_tokens, même sur une réponse d'un mot
                "output_config": {"effort": "low"},
                "messages": [
                    {"role": "user", "content": f"Classe cet avis client : positif, négatif ou neutre. Réponds par un seul mot.\n\n{texte}"}
                ],
            },
        }
        for custom_id, texte in AVIS.items()
    ]
)
if not getattr(lot, "processing_status", None):
    print("Réponse inattendue : ce n'est pas un lot. Le faux serveur (--mock) ne simule pas la Batch API.")
    sys.exit(0)
print(f"Lot {lot.id} créé ({lot.request_counts.processing} requêtes).")

while lot.processing_status != "ended":
    time.sleep(30)
    lot = client.messages.batches.retrieve(lot.id)
    print(f"  {lot.processing_status} : {lot.request_counts.succeeded} réussies, {lot.request_counts.processing} en cours")

classes: dict[str, str] = {}
for ligne in client.messages.batches.results(lot.id):
    if ligne.result.type == "succeeded":
        texte = next((b.text for b in ligne.result.message.content if b.type == "text"), "")
        classes[ligne.custom_id] = texte.strip()
    else:
        classes[ligne.custom_id] = f"({ligne.result.type})"  # errored, canceled, expired : à renvoyer dans un autre lot

# L'ordre d'affichage est le nôtre, pas celui d'arrivée des résultats.
for custom_id, texte in AVIS.items():
    print(f"{custom_id} → {classes.get(custom_id, '(absent)')} : {texte}")
