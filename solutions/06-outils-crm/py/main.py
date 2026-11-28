"""
Solution de référence — Exercice 06 (Boîte à outils CRM).
Essaie vraiment avant de lire ! pnpm verify 06 --py --solution pour la tester.
"""
import os
import json
import sys
import traceback
from datetime import datetime, timezone

import anthropic
from anthropic.types import MessageParam, ToolParam, ToolResultBlockParam, ToolUseBlock

from crm import (
    ErreurOutil,
    clients,
    commandes,
    decoder_curseur,
    demander_confirmation,
    encoder_curseur,
    gestes_existants,
    interactions,
    journaliser_geste,
    normaliser,
)

MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-5-5")
MAX_TOURS = 10

PAGE_DEFAUT = 5  # clients par page de recherche
PAGE_MAX = 10
COMMANDES_AFFICHEES = 10  # commandes les plus récentes dans l'historique
MONTANT_MIN = 5  # €
SEUIL_CONFIRMATION = 20  # € : au-delà, le conseiller confirme
PLAFOND = 50  # € : au-delà, refus

CODES_MOTIF = {
    "retard_livraison": "RET",
    "produit_defectueux": "DEF",
    "erreur_preparation": "PRE",
    "geste_fidelite": "FID",
}

SYSTEM = """Tu assistes les conseillers du service client de Cordée, boutique en ligne de matériel d'escalade et de randonnée basée à Annecy. Tu as accès au CRM : recherche de clients, historique d'achats, création de gestes commerciaux (bons d'achat).
- Retrouve toujours le client avec search_customers avant d'agir. S'il y a plusieurs homonymes, demande au conseiller de préciser (ville, e-mail) au lieu de choisir.
- Avant tout geste, consulte l'historique : la commande concernée doit appartenir au client, et aucun geste ne doit déjà exister pour ce motif.
- Barème indicatif : retard de livraison 10 à 15 €, erreur de préparation 10 à 20 €, produit défectueux 15 à 30 €, geste de fidélité 10 à 30 €. Jamais plus de 50 €.
- Réponds au conseiller en français, en quelques phrases : ce que tu as vérifié, ce que tu as fait (avec le code du bon), ce qui reste à faire."""

# Les définitions : un nom verbe_objet, une description qui dit quoi, quand, quand ne pas, et les limites ;
# chaque propriété décrite avec son format et un exemple ; enums pour les valeurs fermées ; strict partout.
# Les bornes (5 à 50 €, 1 à 10 résultats) sont écrites dans les descriptions et vérifiées dans le code :
# minimum / maximum ne sont pas acceptés par le mode strict.
TOOLS: list[ToolParam] = [
    {
        "name": "search_customers",
        "description": (
            "Recherche des clients dans le CRM de Cordée par nom, e-mail ou ville, sans tenir compte des majuscules ni des accents. "
            "Renvoie pour chaque client son identifiant (CLI-0001…), son nom, son e-mail, sa ville et son nombre de commandes, 5 par page par défaut. "
            "Utilise cet outil dès que le conseiller désigne un client autrement que par son identifiant, et pour départager des homonymes. "
            "Ne l'utilise pas pour parcourir tout le fichier client : si la recherche renvoie beaucoup de résultats, affine-la (nom de famille, ville, e-mail). "
            "Quand il reste des résultats, la réponse contient next_cursor : rappelle l'outil avec la même query et ce cursor pour obtenir la page suivante."
        ),
        "strict": True,
        "input_schema": {
            "type": "object",
            "properties": {
                "query": {
                    "type": "string",
                    "description": "Texte cherché dans le nom, l'e-mail ou la ville, au moins 2 caractères. Exemples : « Moreau », « lea.moreau@ », « Grenoble ».",
                },
                "cursor": {
                    "type": "string",
                    "description": "Valeur next_cursor renvoyée par l'appel précédent, pour obtenir la page suivante de la même recherche. Omets-le pour une nouvelle recherche.",
                },
                "limit": {"type": "integer", "description": "Nombre de clients par page, de 1 à 10. Par défaut : 5."},
            },
            "required": ["query"],
            "additionalProperties": False,
        },
    },
    {
        "name": "get_purchase_history",
        "description": (
            "Renvoie l'historique d'achats d'un client : nombre de commandes, total dépensé, ses 10 commandes les plus récentes "
            "(numéro, date, statut, montant) et les gestes commerciaux déjà accordés. "
            "Utilise cet outil avant tout geste commercial, pour vérifier que la commande concernée appartient au client et qu'aucun geste n'a déjà été fait pour le même motif. "
            "Le format concise (par défaut) suffit presque toujours ; demande detailed seulement si tu as besoin des articles commandés ou des échanges passés avec le service client. "
            "Ne l'utilise pas pour retrouver un client : il faut son identifiant, donné par search_customers."
        ),
        "strict": True,
        "input_schema": {
            "type": "object",
            "properties": {
                "customer_id": {
                    "type": "string",
                    "description": "Identifiant du client, de la forme CLI-0042, tel que renvoyé par search_customers.",
                },
                "format": {
                    "type": "string",
                    "enum": ["concise", "detailed"],
                    "description": (
                        "concise (par défaut) : une ligne par commande et par geste. "
                        "detailed : ajoute les articles de chaque commande et l'historique des échanges avec le service client."
                    ),
                },
            },
            "required": ["customer_id"],
            "additionalProperties": False,
        },
    },
    {
        "name": "create_voucher",
        "description": (
            "Crée un bon d'achat (geste commercial) pour un client, rattaché à l'une de ses commandes, et l'inscrit au journal des gestes. "
            "C'est une action réelle qui coûte de l'argent à Cordée : utilise-la seulement quand le conseiller demande ou accepte un geste, après avoir vérifié l'historique avec get_purchase_history. "
            "Montant entier de 5 à 50 € : au-delà de 20 €, le conseiller doit confirmer à l'écran ; au-delà de 50 €, le geste est refusé. "
            "Un seul geste par commande et par motif : rappeler l'outil avec la même commande et le même motif renvoie le bon existant sans en créer un second."
        ),
        "strict": True,
        "input_schema": {
            "type": "object",
            "properties": {
                "customer_id": {"type": "string", "description": "Identifiant du client, de la forme CLI-0042."},
                "order_id": {
                    "type": "string",
                    "description": "Commande concernée par le geste, de la forme CMD-1042. Elle doit appartenir au client.",
                },
                "amount_eur": {"type": "integer", "description": "Montant du bon en euros : nombre entier de 5 à 50."},
                "reason": {
                    "type": "string",
                    "enum": ["retard_livraison", "produit_defectueux", "erreur_preparation", "geste_fidelite"],
                    "description": "Motif du geste : retard_livraison, produit_defectueux, erreur_preparation (article manquant ou erroné) ou geste_fidelite.",
                },
                "comment": {
                    "type": "string",
                    "description": "Justification courte pour le journal, en une phrase. Exemple : « Corde livrée avec 5 jours de retard ».",
                },
            },
            "required": ["customer_id", "order_id", "amount_eur", "reason", "comment"],
            "additionalProperties": False,
        },
    },
]


def trouver_client(customer_id: str) -> dict:
    identifiant = customer_id.strip().upper()
    for c in clients:
        if c["customer_id"] == identifiant:
            return c
    raise ErreurOutil(
        f"Aucun client {customer_id}. Les identifiants ont la forme CLI-0042 : retrouve le bon avec search_customers (nom, e-mail ou ville)."
    )


def search_customers(entree: dict) -> dict:
    q = normaliser(entree["query"])
    if len(q) < 2:
        raise ErreurOutil("La recherche doit contenir au moins 2 caractères : donne un nom, une partie d'e-mail ou une ville.")
    offset = 0
    if entree.get("cursor") is not None:
        position = decoder_curseur(entree["cursor"])
        if position is None or position["query"] != q:
            raise ErreurOutil(
                f"Curseur invalide pour la recherche « {entree['query']} ». Relance search_customers sans cursor pour repartir de la première page."
            )
        offset = position["offset"]
    limite = entree.get("limit")
    taille = PAGE_DEFAUT if limite is None else min(max(int(limite), 1), PAGE_MAX)

    trouves = sorted(
        (c for c in clients if any(q in normaliser(c[champ]) for champ in ("name", "email", "city"))),
        key=lambda c: c["customer_id"],
    )
    page = trouves[offset : offset + taille]
    restants = len(trouves) - (offset + len(page))

    # Seulement les champs utiles pour choisir le bon client : ni téléphone, ni adresse, ni historique.
    resultat = {
        "total_matches": len(trouves),
        "customers": [
            {
                "customer_id": c["customer_id"],
                "name": c["name"],
                "email": c["email"],
                "city": c["city"],
                "orders_count": sum(1 for o in commandes if o["customer_id"] == c["customer_id"]),
            }
            for c in page
        ],
        "next_cursor": encoder_curseur(entree["query"], offset + len(page)) if restants > 0 else None,
    }
    if restants > 0:
        resultat["remaining"] = restants
        resultat["note"] = (
            f"Il reste {restants} résultat(s) après cette page : rappelle search_customers avec la même query et cursor=next_cursor, ou affine la recherche."
        )
    elif not trouves:
        resultat["note"] = (
            "Aucun client ne correspond. Essaie le nom de famille seul, une partie de l'e-mail ou la ville ; "
            "sinon, demande au conseiller de vérifier l'orthographe."
        )
    return resultat


def get_purchase_history(entree: dict) -> dict:
    client = trouver_client(entree["customer_id"])
    detaille = entree.get("format") == "detailed"
    toutes = sorted((o for o in commandes if o["customer_id"] == client["customer_id"]), key=lambda o: o["date"], reverse=True)
    affichees = toutes[:COMMANDES_AFFICHEES]

    def ligne_commande(o: dict) -> dict:
        ligne = {"order_id": o["order_id"], "date": o["date"], "status": o["status"], "total_eur": o["total_eur"]}
        if detaille:
            ligne["items"] = [{"name": i["name"], "quantity": i["quantity"], "unit_price_eur": i["unit_price_eur"]} for i in o["items"]]
        return ligne

    resultat = {
        "customer_id": client["customer_id"],
        "name": client["name"],
        "orders_count": len(toutes),
        "total_spent_eur": round(sum(o["total_eur"] for o in toutes if o["status"] not in ("cancelled", "returned")), 2),
        "orders": [ligne_commande(o) for o in affichees],
        "vouchers": [
            {"code": g["code"], "order_id": g["order_id"], "amount_eur": g["amount_eur"], "reason": g["reason"]}
            for g in gestes_existants()
            if g["customer_id"] == client["customer_id"]
        ],
    }
    if detaille:
        resultat["interactions"] = [
            {"date": i["date"], "channel": i["channel"], "order_id": i["order_id"], "summary": i["summary"]}
            for i in sorted((i for i in interactions if i["customer_id"] == client["customer_id"]), key=lambda i: i["date"], reverse=True)
        ]
    # Troncature ANNONCÉE : sans cette note, Claude conclurait que le client n'a que 10 commandes.
    omises = len(toutes) - len(affichees)
    if omises > 0:
        resultat["omitted_orders"] = omises
        resultat["note"] = (
            f"Seules les {COMMANDES_AFFICHEES} commandes les plus récentes sont listées : {omises} commande(s) antérieure(s) au "
            f"{affichees[-1]['date']} sont omises (elles restent comptées dans orders_count et total_spent_eur)."
        )
    return resultat


def create_voucher(entree: dict) -> dict:
    # 1. Les entités existent et sont cohérentes.
    client = trouver_client(entree["customer_id"])
    order_id = entree["order_id"].strip().upper()
    commande = next((o for o in commandes if o["order_id"] == order_id), None)
    if commande is None or commande["customer_id"] != client["customer_id"]:
        raise ErreurOutil(
            f"La commande {entree['order_id']} n'appartient pas au client {client['customer_id']}. "
            "Vérifie ses commandes avec get_purchase_history avant de créer un geste."
        )

    # 2. Idempotence : la clé métier (commande + motif) est calculée par le code, pas confiée au modèle.
    cle = f"{commande['order_id']}:{entree['reason']}"
    existant = next((g for g in gestes_existants() if g["idempotency_key"] == cle), None)
    if existant is not None:
        return {
            "status": "already_exists",
            "code": existant["code"],
            "customer_id": existant["customer_id"],
            "order_id": existant["order_id"],
            "amount_eur": existant["amount_eur"],
            "reason": existant["reason"],
            "note": "Un geste existe déjà pour cette commande et ce motif : aucun nouveau bon n'a été créé.",
        }

    # 3. Les règles d'argent sont dans le code, pas seulement dans le prompt.
    montant = entree["amount_eur"]
    if not isinstance(montant, int) or isinstance(montant, bool) or montant < MONTANT_MIN:
        raise ErreurOutil(f"Montant invalide ({montant} €) : un geste est un nombre entier d'euros, de {MONTANT_MIN} à {PLAFOND} €.")
    if montant > PLAFOND:
        raise ErreurOutil(
            f"Plafond dépassé : un geste est limité à {PLAFOND} € (demandé : {montant} €). Propose {PLAFOND} € au maximum, "
            "ou indique au conseiller de transmettre la demande au responsable du service client."
        )

    # 4. Au-delà du seuil, un humain décide.
    confirme = False
    if montant > SEUIL_CONFIRMATION:
        confirme = demander_confirmation(
            f"Confirmer le bon de {montant} € pour {client['name']} ({commande['order_id']}, {entree['reason']}) ?"
        )
        if not confirme:
            raise ErreurOutil(
                f"Le conseiller a refusé le bon de {montant} €. Ne le recrée pas : demande-lui quel geste il souhaite (montant plus bas, ou aucun)."
            )

    # 5. Écriture, puis journal : qui, quoi, pourquoi, confirmé ou non.
    code = f"BON-{commande['order_id'][4:]}-{CODES_MOTIF[entree['reason']]}"
    journaliser_geste({
        "code": code,
        "customer_id": client["customer_id"],
        "order_id": commande["order_id"],
        "amount_eur": montant,
        "reason": entree["reason"],
        "comment": entree["comment"],
        "idempotency_key": cle,
        "confirmed_by_human": confirme,
        "created_at": datetime.now(timezone.utc).isoformat(),
    })
    return {"status": "created", "code": code, "customer_id": client["customer_id"], "order_id": commande["order_id"],
            "amount_eur": montant, "reason": entree["reason"]}


# ───────────── À partir d'ici : l'exécution des outils et la boucle (fournies, vues au module 05) ─────────────

OUTILS = {
    "search_customers": search_customers,
    "get_purchase_history": get_purchase_history,
    "create_voucher": create_voucher,
}


def executer_outil(appel: ToolUseBlock) -> ToolResultBlockParam:
    """Exécute un appel d'outil et construit le tool_result : erreur prévue → message pour Claude ; bug → trace pour toi."""
    print(f"[outil] {appel.name} {json.dumps(appel.input, ensure_ascii=False)}", file=sys.stderr)
    try:
        if appel.name not in OUTILS:
            raise ErreurOutil(f"Outil inconnu : {appel.name}. Outils disponibles : {', '.join(OUTILS)}.")
        resultat = OUTILS[appel.name](appel.input)
        return {"type": "tool_result", "tool_use_id": appel.id, "content": json.dumps(resultat, ensure_ascii=False)}
    except ErreurOutil as err:
        return {"type": "tool_result", "tool_use_id": appel.id, "content": str(err), "is_error": True}
    except Exception:
        traceback.print_exc()  # un bug : la trace est pour toi, pas pour le modèle
        return {
            "type": "tool_result",
            "tool_use_id": appel.id,
            "content": f"Erreur interne de l'outil {appel.name}. Ne réessaie pas : indique au conseiller qu'un problème technique empêche l'action.",
            "is_error": True,
        }


demande = " ".join(sys.argv[1:]).strip()
if not demande:
    print('Usage : pnpm ex 06 --py -- "La cliente Léa Moreau de Lyon attend sa corde depuis une semaine, fais-lui un geste."', file=sys.stderr)
    sys.exit(1)

client = anthropic.Anthropic()
messages: list[MessageParam] = [{"role": "user", "content": demande}]

tour = 0
while True:
    tour += 1
    response = client.messages.create(model=MODEL, max_tokens=16000, system=SYSTEM, tools=TOOLS, messages=messages)

    if response.stop_reason == "max_tokens":
        print("Réponse tronquée (max_tokens atteint) : aucune action n'a été exécutée pour ce tour.", file=sys.stderr)
        sys.exit(2)
    if response.stop_reason == "refusal":
        raison = (response.stop_details and response.stop_details.explanation) or "aucune explication fournie"
        print(f"Claude a refusé de répondre ({raison}).", file=sys.stderr)
        sys.exit(3)
    if response.stop_reason != "tool_use":
        for block in response.content:
            if block.type == "text":
                print(block.text)
        sys.exit(0)
    if tour == MAX_TOURS:
        print(f"Plafond de {MAX_TOURS} tours atteint sans réponse finale.", file=sys.stderr)
        sys.exit(4)

    messages.append({"role": "assistant", "content": response.content})
    # Les appels sont exécutés un par un, dans l'ordre : deux confirmations ne doivent pas s'entremêler.
    resultats = [executer_outil(b) for b in response.content if b.type == "tool_use"]
    messages.append({"role": "user", "content": resultats})
