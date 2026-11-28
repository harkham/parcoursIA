"""
Exemple 01 — une requête complète, et tout ce que la réponse raconte.
System séparé des données, effort explicite, puis lecture de stop_reason, des blocs, de usage et du request-id.
Lancer : pnpm example 01 requete-complete --py
"""
import os
import anthropic
MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")  # --modele opus|haiku pour changer

SYSTEM = """Tu aides les conseillers du service client de Cordée, boutique en ligne de matériel d'escalade et de randonnée basée à Annecy. Ils lisent ton résumé avant le ticket : il doit leur dire en dix secondes de quoi il s'agit et quoi faire.
Réponds en français, sur exactement trois lignes :
Problème : ce qui ne va pas, en une phrase factuelle
Client : qui écrit, son état d'esprit, ce qu'il demande
Action suggérée : la prochaine action concrète pour le conseiller"""

TICKET = """Ticket : SAV-24121
Objet : Pointure trop petite

Bonjour, les chaussures de randonnée Sentier en 41 reçues samedi (commande CMD-1192) sont trop petites : mes orteils touchent l'avant en descente. Elles sont comme neuves, avec la boîte. Puis-je les échanger contre du 42 ? Le retour est-il à mes frais ?
Hélène Garnier"""

client = anthropic.Anthropic(timeout=60.0)  # 60 s par essai, 2 rejeux automatiques par défaut

response = client.messages.create(
    model=MODEL,
    max_tokens=16000,  # plafond, réflexion comprise
    system=SYSTEM,  # les instructions : identiques pour tous les tickets
    output_config={"effort": "low"},  # un résumé n'a pas besoin d'une longue réflexion
    messages=[{"role": "user", "content": TICKET}],  # les données : changent à chaque appel
)

# 1. Pourquoi la génération s'est-elle arrêtée ? C'est la première chose à lire.
print("stop_reason   :", response.stop_reason)
if response.stop_reason == "refusal":
    print("catégorie     :", (response.stop_details and response.stop_details.category) or "non précisée")

# 2. Le contenu : une liste de blocs typés. On n'affiche que le texte.
print("blocs reçus   :", ", ".join(b.type for b in response.content))
texte = "\n".join(b.text for b in response.content if b.type == "text")
print(f"\n{texte or '(aucun texte)'}\n")

# 3. La consommation : la réflexion fait partie des tokens de sortie.
usage = response.usage
print("tokens        :", usage.input_tokens, "en entrée,", usage.output_tokens, "en sortie")
print("dont réflexion:", usage.output_tokens_details.thinking_tokens if usage.output_tokens_details else "non communiqué")
print(f"coût estimé   : {(usage.input_tokens * 4 + usage.output_tokens * 20) / 1_000_000:.6f} $")

# 4. L'identifiant de requête : à journaliser, c'est ce que le support te demandera.
print("request-id    :", response._request_id)
