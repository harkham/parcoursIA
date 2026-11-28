import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

const webRoot = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(webRoot, "../..");
const progressDir = path.join(repoRoot, ".progress");

/** Expose la progression (.progress/*.json, écrite par pnpm verify / pnpm review) à l'interface. */
function progressApi(): Plugin {
  return {
    name: "training-progress-api",
    configureServer(server) {
      server.middlewares.use("/api/progress", (_req, res) => {
        const all: Record<string, unknown> = {};
        if (fs.existsSync(progressDir)) {
          for (const file of fs.readdirSync(progressDir).filter((f) => f.endsWith(".json"))) {
            try {
              all[file.replace(/\.json$/, "")] = JSON.parse(fs.readFileSync(path.join(progressDir, file), "utf8"));
            } catch {
              /* fichier en cours d'écriture : ignoré jusqu'au prochain rafraîchissement */
            }
          }
        }
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(all));
      });
    },
  };
}

export default defineConfig({
  root: webRoot,
  plugins: [react(), progressApi()],
  server: { open: true, fs: { allow: [repoRoot] } },
});
