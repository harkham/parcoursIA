/**
 * La plomberie HTTP du service (fournie, rien à modifier) : routes, lecture du JSON, réponses, journal JSONL.
 *
 *   GET  /health → 200 { "status": "ok" }
 *   POST /avis   → appelle traiterAvis(corps) et renvoie sa réponse
 *   le reste     → 404 { "erreur": { "code": "introuvable", ... } }
 *
 * Une exception imprévue dans traiterAvis donne une 500 { "erreur": { "code": "erreur_interne", ... } },
 * sans détail technique pour le client (la trace part sur stderr).
 */
import fs from "node:fs";
import http from "node:http";

export interface Reponse {
  statut: number;
  corps: unknown;
}

/** Erreur renvoyée au client : toujours cette forme, quel que soit le code HTTP. */
export function erreur(statut: number, code: string, message: string): Reponse {
  return { statut, corps: { erreur: { code, message } } };
}

/** Ajoute une ligne JSON à out/logs.jsonl (un objet par ligne). */
export function ecrireLog(ligne: Record<string, unknown>) {
  fs.mkdirSync("out", { recursive: true });
  fs.appendFileSync("out/logs.jsonl", JSON.stringify(ligne) + "\n");
}

const TAILLE_MAX_CORPS = 64 * 1024; // un avis tient largement en 64 Ko

function lireCorps(req: http.IncomingMessage): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const morceaux: Buffer[] = [];
    let taille = 0;
    req.on("data", (m: Buffer) => {
      taille += m.length;
      if (taille <= TAILLE_MAX_CORPS) morceaux.push(m);
    });
    req.on("end", () => resolve(taille > TAILLE_MAX_CORPS ? null : Buffer.concat(morceaux).toString("utf8")));
    req.on("error", reject);
  });
}

function envoyer(res: http.ServerResponse, { statut, corps }: Reponse) {
  res.writeHead(statut, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(corps));
}

/**
 * Démarre le serveur sur `port`.
 * `traiterAvis` reçoit le corps de POST /avis déjà décodé (undefined si ce n'est pas du JSON valide)
 * et renvoie la réponse à envoyer.
 */
export function demarrerServeur(port: number, traiterAvis: (corps: unknown) => Promise<Reponse>) {
  const serveur = http.createServer(async (req, res) => {
    const chemin = new URL(req.url ?? "/", "http://localhost").pathname;
    try {
      if (req.method === "GET" && chemin === "/health") return envoyer(res, { statut: 200, corps: { status: "ok" } });
      if (req.method === "POST" && chemin === "/avis") {
        const brut = await lireCorps(req);
        if (brut === null) return envoyer(res, erreur(413, "corps_trop_grand", "Le corps de la requête dépasse 64 Ko."));
        let corps: unknown;
        try {
          corps = JSON.parse(brut);
        } catch {
          corps = undefined;
        }
        return envoyer(res, await traiterAvis(corps));
      }
      envoyer(res, erreur(404, "introuvable", `Aucune route ${req.method} ${chemin}.`));
    } catch (err) {
      console.error("[moderation] erreur interne :", err);
      envoyer(res, erreur(500, "erreur_interne", "Erreur interne du service."));
    }
  });
  serveur.listen(port, () => console.log(`Service de modération à l'écoute sur http://127.0.0.1:${port}`));
  return serveur;
}
