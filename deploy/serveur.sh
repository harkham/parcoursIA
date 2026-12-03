#!/usr/bin/env bash
# Publie les cours depuis un clone du dépôt sur nipoji même : https://parcours.fabienjegu.fr/
# Lancé par Hive après chaque fusion dans main (réglage « Déploiement » du projet), avec sudo : il faut les droits de
# docker et de kubectl. Comme deploy/deploy.sh, construit l'image, la pousse dans le registre local (localhost:5000)
# et applique deploy/k8s.yaml ; c'est la commande de Hive qui met le clone à jour avant.
set -euo pipefail
cd "$(dirname "$0")/.."

TAG="$(date +%Y%m%d-%H%M%S)"

docker build -q -f deploy/Dockerfile -t "localhost:5000/parcours:$TAG" .
docker push -q "localhost:5000/parcours:$TAG"
sed "s/IMAGE_TAG/$TAG/" deploy/k8s.yaml | kubectl apply -f -
kubectl -n site rollout status deploy/parcours --timeout=180s

echo "Publié : https://parcours.fabienjegu.fr/ (version $TAG)"
