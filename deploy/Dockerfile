# Image des cours du Parcours IA : construit la plateforme (Vite) puis la sert avec nginx.
# Contexte de build : la racine du dépôt (deploy/deploy.sh n'envoie que les fichiers utiles ; deploy/serveur.sh part du clone).
FROM node:24-alpine AS build
WORKDIR /src
# pnpm 10 : les versions suivantes arrêtent l'installation tant que le script d'esbuild n'est pas autorisé.
RUN npm install -g pnpm@10
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY tsconfig.json ./
COPY platform platform
COPY modules modules
# Le contenu des cours (modules/*/cours.md, exercice.md, module.json) est intégré au moment de la construction.
RUN pnpm exec vite build --config platform/web/vite.config.ts

FROM nginxinc/nginx-unprivileged:stable-alpine
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/platform/web/dist /usr/share/nginx/html
