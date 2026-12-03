#!/usr/bin/env bash
# Publie les cours sur nipoji : https://parcours.fabienjegu.fr/ (privé, login du lobby).
# Envoie les fichiers utiles, construit l'image sur le serveur, la pousse dans le registre local (localhost:5000)
# et applique deploy/k8s.yaml. Usage, depuis le Mac : deploy/deploy.sh   (depuis n'importe quel dossier)
set -euo pipefail
cd "$(dirname "$0")/.."

HOST=nipoji
TAG="$(date +%Y%m%d-%H%M%S)"

# COPYFILE_DISABLE : sans lui, le tar de macOS ajoute des fichiers « ._* » à côté de chaque fichier.
COPYFILE_DISABLE=1 tar czf - --exclude=node_modules --exclude=__pycache__ --exclude=.DS_Store \
  package.json pnpm-lock.yaml tsconfig.json platform modules deploy \
  | ssh "$HOST" 'rm -rf ~/parcours-build && mkdir ~/parcours-build && tar xzf - -C ~/parcours-build'

ssh "$HOST" "set -e; export KUBECONFIG=~/.kube/config; cd ~/parcours-build
  docker build -q -f deploy/Dockerfile -t localhost:5000/parcours:$TAG .
  docker push -q localhost:5000/parcours:$TAG
  sed 's/IMAGE_TAG/$TAG/' deploy/k8s.yaml | kubectl apply -f -
  kubectl -n site rollout status deploy/parcours --timeout=180s"

echo "Publié : https://parcours.fabienjegu.fr/ (version $TAG)"
