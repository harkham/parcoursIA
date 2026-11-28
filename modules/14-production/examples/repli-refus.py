"""
Exemple 14 — refus et repli côté serveur (fallbacks, bêta).
Le même appel que d'habitude, mais sur client.beta.messages avec le repli "default" : si les classifieurs
de sécurité refusent, l'API rejoue la requête sur le modèle de repli recommandé, dans le même appel.
Le programme affiche les bascules, le modèle qui a servi, le coût de chaque tentative,
et traite le cas où toute la chaîne refuse.
Lancer : pnpm example 14 repli-refus --py
"""
import os
import anthropic
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")  # --modele opus|haiku pour changer

client = anthropic.Anthropic()

response = client.beta.messages.create(
    model=MODEL,
    max_tokens=16000,
    betas=["server-side-fallback-2026-07-01"],
    fallbacks="default",  # repli choisi par Anthropic selon la catégorie du refus ; sans effet sur un modèle sans repli
    messages=[
        {
            "role": "user",
            "content": (
                "Un client signale qu'une boucle de baudrier glisse sous charge. Quels contrôles visuels notre atelier "
                "peut-il faire avant de renvoyer le baudrier au fabricant ? Réponds en cinq points."
            ),
        }
    ],
)

# Une bascule = un bloc fallback, à l'endroit où un modèle a passé la main.
for block in response.content:
    if block.type == "fallback":
        print(f"↪ {block.from_.model} a refusé, {block.to.model} a pris le relais")

if response.stop_reason == "refusal":
    # Toute la chaîne a refusé : on n'insiste pas, un humain prend le relais.
    categorie = (response.stop_details and response.stop_details.category) or "non précisée"
    print(f"Refus de toute la chaîne (catégorie : {categorie}) : transmis à un humain.")
else:
    for block in response.content:
        if block.type == "text":
            print(block.text)
    # Le signal fiable « un modèle de repli a servi » : une entrée fallback_message dans usage.iterations.
    repli = any(i.type == "fallback_message" for i in response.usage.iterations or [])
    print(f"\nServi par {response.model}{' (modèle de repli)' if repli else ''}")

# usage.iterations détaille chaque tentative (le modèle qui a refusé, puis celui qui a servi).
for i in response.usage.iterations or []:
    print(f"  tentative {i.type} : {i.input_tokens} tokens d'entrée, {i.output_tokens} de sortie")
print(f"request-id : {response._request_id} (à donner au support en cas de problème)")
