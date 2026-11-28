/**
 * Récepteur de webhook simulé (fourni) : la « messagerie d'astreinte » de Cordée.
 *
 * Depuis exercises/P2-vigie/ :
 *   ../../node_modules/.bin/tsx data/webhook.ts                           # écoute 15 min sur 127.0.0.1:8787
 *   ../../node_modules/.bin/tsx data/webhook.ts --secret dev-vigie --echec-tous 3 --duree 600
 *
 * Options :
 *   --port <n>        défaut 8787
 *   --duree <s>       arrêt automatique après ce nombre de secondes (défaut 900)
 *   --secret <s>      exige l'en-tête X-Vigie-Signature: sha256=<HMAC-SHA256 hexadécimal du corps brut, clé = secret>
 *   --echec-tous <n>  répond 503 (Retry-After: 2) à une requête POST sur n, pour tester tes rejeux (0 = jamais)
 *
 * Routes :
 *   POST /alertes  une alerte JSON (contrat ci-dessous) → 202, enregistrée dans out/webhook/recues.jsonl
 *   GET  /alertes  les alertes reçues depuis le démarrage
 *   GET  /sante    {"ok": true}
 *
 * Contrat minimal d'une alerte (champs supplémentaires acceptés) :
 *   id        texte non vide, stable pour un même incident (sert à la déduplication)
 *   statut    "ouvert" | "mis_a_jour" | "resolu"
 *   severite  "info" | "avertissement" | "critique"
 *   titre     texte non vide (200 caractères au plus)
 *   resume    texte
 *   debut     horodatage ISO 8601
 *
 * À l'arrêt, un bilan signale les doublons (même id et même statut reçus plusieurs fois).
 * Même comportement que data/webhook.py.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { parseArgs } from "node:util";

const { values: opts } = parseArgs({
  options: {
    port: { type: "string", default: "8787" },
    duree: { type: "string", default: "900" },
    secret: { type: "string" },
    "echec-tous": { type: "string", default: "0" },
  },
});

const PORT = Number(opts.port);
const DUREE_S = Number(opts.duree);
const ECHEC_TOUS = Number(opts["echec-tous"]);
const FICHIER = path.join("out", "webhook", "recues.jsonl");
const TAILLE_MAX = 100 * 1024;
const STATUTS = ["ouvert", "mis_a_jour", "resolu"];
const SEVERITES = ["info", "avertissement", "critique"];

interface Recue {
  recue_a: string;
  alerte: Record<string, unknown>;
}

const recues: Recue[] = [];
let postsRecus = 0;
let echecsSimules = 0;
let signaturesRefusees = 0;
let invalides = 0;

function verifier(alerte: unknown): string[] {
  if (typeof alerte !== "object" || alerte === null || Array.isArray(alerte)) return ["le corps doit être un objet JSON"];
  const a = alerte as Record<string, unknown>;
  const problemes: string[] = [];
  const texte = (champ: string, max: number) => {
    const v = a[champ];
    if (typeof v !== "string" || v.trim() === "") problemes.push(`« ${champ} » : texte non vide attendu`);
    else if (v.length > max) problemes.push(`« ${champ} » : ${max} caractères au plus`);
  };
  texte("id", 120);
  texte("titre", 200);
  if (typeof a.resume !== "string") problemes.push("« resume » : texte attendu");
  if (!STATUTS.includes(a.statut as string)) problemes.push(`« statut » : une valeur parmi ${STATUTS.join(", ")}`);
  if (!SEVERITES.includes(a.severite as string)) problemes.push(`« severite » : une valeur parmi ${SEVERITES.join(", ")}`);
  if (typeof a.debut !== "string" || Number.isNaN(Date.parse(a.debut))) problemes.push("« debut » : horodatage ISO 8601 attendu");
  return problemes;
}

function signatureValide(corps: Buffer, entete: string | undefined): boolean {
  if (!opts.secret) return true;
  if (!entete?.startsWith("sha256=")) return false;
  const attendue = crypto.createHmac("sha256", opts.secret).update(corps).digest("hex");
  const recue = entete.slice("sha256=".length);
  return recue.length === attendue.length && crypto.timingSafeEqual(Buffer.from(recue), Buffer.from(attendue));
}

function repondre(res: http.ServerResponse, statut: number, corps: unknown, entetes: Record<string, string> = {}) {
  res.writeHead(statut, { "content-type": "application/json; charset=utf-8", ...entetes });
  res.end(JSON.stringify(corps));
}

const serveur = http.createServer((req, res) => {
  const url = (req.url ?? "/").split("?")[0];
  if (req.method === "GET" && url === "/sante") return repondre(res, 200, { ok: true });
  if (req.method === "GET" && url === "/alertes") return repondre(res, 200, recues);
  if (url !== "/alertes") return repondre(res, 404, { erreur: "route inconnue : POST /alertes, GET /alertes, GET /sante" });
  if (req.method !== "POST") return repondre(res, 405, { erreur: "méthode non autorisée" });

  const morceaux: Buffer[] = [];
  let taille = 0;
  let tropGros = false;
  req.on("data", (morceau: Buffer) => {
    taille += morceau.length;
    if (taille > TAILLE_MAX) tropGros = true;
    else morceaux.push(morceau);
  });
  req.on("end", () => {
    postsRecus++;
    if (tropGros) return repondre(res, 413, { erreur: `corps trop volumineux (${TAILLE_MAX} octets au plus)` });
    if (ECHEC_TOUS > 0 && postsRecus % ECHEC_TOUS === 0) {
      echecsSimules++;
      console.log(`[webhook] ${new Date().toISOString().slice(11, 19)} 503 simulé (requête n° ${postsRecus})`);
      return repondre(res, 503, { erreur: "messagerie d'astreinte indisponible (panne simulée)" }, { "retry-after": "2" });
    }
    const corps = Buffer.concat(morceaux);
    if (!signatureValide(corps, req.headers["x-vigie-signature"] as string | undefined)) {
      signaturesRefusees++;
      return repondre(res, 401, { erreur: "signature X-Vigie-Signature absente ou invalide" });
    }
    let alerte: unknown;
    try {
      alerte = JSON.parse(corps.toString("utf8"));
    } catch {
      invalides++;
      return repondre(res, 400, { erreur: "corps JSON invalide" });
    }
    const problemes = verifier(alerte);
    if (problemes.length > 0) {
      invalides++;
      return repondre(res, 400, { erreur: "alerte invalide", problemes });
    }
    const a = alerte as Record<string, unknown>;
    const recue: Recue = { recue_a: new Date().toISOString(), alerte: a };
    recues.push(recue);
    fs.mkdirSync(path.dirname(FICHIER), { recursive: true });
    fs.appendFileSync(FICHIER, JSON.stringify(recue) + "\n");
    console.log(`[webhook] ${recue.recue_a.slice(11, 19)} ${a.severite} · ${a.statut} · ${a.titre} (id=${a.id})`);
    repondre(res, 202, { recu: true, numero: recues.length });
  });
});

function bilan(): void {
  const parSeverite: Record<string, number> = {};
  const vus = new Map<string, number>();
  for (const { alerte } of recues) {
    parSeverite[alerte.severite as string] = (parSeverite[alerte.severite as string] ?? 0) + 1;
    const cle = `${alerte.id} / ${alerte.statut}`;
    vus.set(cle, (vus.get(cle) ?? 0) + 1);
  }
  const doublons = [...vus].filter(([, n]) => n > 1);
  console.log(`\n[webhook] bilan : ${recues.length} alerte(s) acceptée(s) sur ${postsRecus} POST`);
  console.log(`[webhook] par sévérité : ${JSON.stringify(parSeverite)}`);
  console.log(`[webhook] refusées : ${invalides} invalide(s), ${signaturesRefusees} signature(s) invalide(s) ; ${echecsSimules} panne(s) simulée(s)`);
  if (doublons.length === 0) console.log("[webhook] doublons : aucun");
  else for (const [cle, n] of doublons) console.log(`[webhook] doublon : ${cle} reçu ${n} fois`);
}

function arreter(): void {
  bilan();
  serveur.close();
  process.exit(0);
}

serveur.on("error", (err: NodeJS.ErrnoException) => {
  console.error(err.code === "EADDRINUSE" ? `[webhook] le port ${PORT} est déjà utilisé (--port pour en choisir un autre)` : `[webhook] ${err.message}`);
  process.exit(1);
});
serveur.listen(PORT, "127.0.0.1", () => {
  console.log(
    `[webhook] écoute sur http://127.0.0.1:${PORT}/alertes pendant ${DUREE_S} s` +
      (opts.secret ? " · signature exigée" : "") +
      (ECHEC_TOUS > 0 ? ` · une requête sur ${ECHEC_TOUS} échoue (503)` : ""),
  );
});
setTimeout(arreter, DUREE_S * 1000);
process.on("SIGINT", arreter);
