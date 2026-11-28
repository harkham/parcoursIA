"""
Exemple 13 — un serveur MCP distant : transport HTTP streamable et authentification par jeton.

Lance serveur-boutiques en mode HTTP (port libre, jeton aléatoire), puis :
  1. une requête sans jeton → 401 ;
  2. une session MCP avec le jeton (en-tête Authorization), outils listés et appelés ;
  3. la fermeture de la session, puis l'arrêt du serveur.

Lancer : pnpm example 13 client-http --py
"""
import asyncio
import json
import os
import secrets
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

import httpx2  # client HTTP déjà installé avec le SDK mcp
from mcp import Client
from mcp.client.streamable_http import streamable_http_client

SERVEUR = Path(__file__).resolve().with_name("serveur-boutiques.py")


def port_libre() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def attendre_port(port: int, delai: float = 15.0) -> None:
    fin = time.monotonic() + delai
    while time.monotonic() < fin:
        with socket.socket() as s:
            if s.connect_ex(("127.0.0.1", port)) == 0:
                return
        time.sleep(0.1)
    raise TimeoutError(f"le serveur n'écoute pas sur le port {port}")


async def utiliser(url: str, jeton: str) -> None:
    # 1. Sans jeton : le serveur refuse avant même de lire le message MCP.
    requete = urllib.request.Request(
        url,
        data=json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/list"}).encode(),
        headers={"Content-Type": "application/json", "Accept": "application/json, text/event-stream"},
    )
    try:
        urllib.request.urlopen(requete)
    except urllib.error.HTTPError as err:
        print(f"1. Sans jeton : HTTP {err.code} {err.read().decode()}")

    # 2. Avec le jeton : un client HTTP configuré, que le transport utilise pour CHAQUE requête de la session.
    #    Délais repris du SDK : 30 s, et 300 s en lecture (un flux de réponse peut rester ouvert longtemps).
    http = httpx2.AsyncClient(headers={"Authorization": f"Bearer {jeton}"}, timeout=httpx2.Timeout(30.0, read=300.0))
    # mode="legacy" : on force la poignée de main initialize pour voir la session HTTP décrite dans le cours
    # (Mcp-Session-Id, puis DELETE à la fin). En mode "auto", le client et le serveur Python 2.x parlent la
    # révision 2026-07-28 : pas de session, chaque POST porte sa version (en-tête MCP-Protocol-Version).
    async with http, Client(streamable_http_client(url, http_client=http), mode="legacy") as mcp:
        print(f"2. Session ouverte (protocole {mcp.protocol_version})")
        outils = (await mcp.list_tools()).tools
        print("   Outils :", ", ".join(o.name for o in outils))
        resultat = await mcp.call_tool("horaires_magasin", {"magasin": "chamonix"})
        print("   Résultat :", [b.model_dump(exclude_none=True) for b in resultat.content])
    # 3. À la sortie du bloc, le transport termine la session (DELETE) et ferme les connexions.
    print("3. Session terminée.")


def main() -> None:
    jeton = secrets.token_hex(24)  # en vrai : un secret stocké hors du code (variable d'environnement, coffre)
    port = port_libre()
    # Environnement minimal pour le serveur : ce dont il a besoin, rien de plus (pas notre clé API).
    env = {"PATH": os.environ.get("PATH", ""), "MCP_HTTP_PORT": str(port), "MCP_JETON": jeton, "PYTHONDONTWRITEBYTECODE": "1"}
    serveur = subprocess.Popen([sys.executable, str(SERVEUR)], env=env)
    try:
        attendre_port(port)
        asyncio.run(utiliser(f"http://127.0.0.1:{port}/mcp", jeton))
    finally:
        serveur.terminate()  # quoi qu'il arrive, on n'abandonne pas le serveur
        serveur.wait(timeout=10)


main()
