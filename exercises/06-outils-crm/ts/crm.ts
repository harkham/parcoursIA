/**
 * Accès au CRM de Cordée (fourni, rien à modifier).
 *
 * - Données lues dans le dossier courant : data/customers.json, orders.json, interactions.json, vouchers.json.
 * - Journal des gestes commerciaux créés par le programme : out/vouchers.jsonl (une ligne JSON par geste, en ajout).
 * - Confirmation par le conseiller : une ligne lue sur l'entrée standard (« o » ou « oui » pour accepter).
 */
import fs from "node:fs";
import readline from "node:readline";

export type Motif = "retard_livraison" | "produit_defectueux" | "erreur_preparation" | "geste_fidelite";

export interface Client {
  customer_id: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  postal_code: string;
  segment: "particulier" | "club" | "professionnel";
  customer_since: string;
  newsletter: boolean;
}

export interface Article {
  sku: string;
  name: string;
  quantity: number;
  unit_price_eur: number;
}

export interface Commande {
  order_id: string;
  customer_id: string;
  date: string;
  status: "pending_payment" | "preparing" | "shipped" | "partially_shipped" | "delivered" | "cancelled" | "returned";
  items: Article[];
  shipping_eur: number;
  total_eur: number;
}

export interface Interaction {
  customer_id: string;
  date: string;
  channel: "mail" | "téléphone" | "chat";
  order_id: string | null;
  summary: string;
}

export interface Geste {
  code: string;
  customer_id: string;
  order_id: string;
  amount_eur: number;
  reason: Motif;
  comment: string;
  idempotency_key: string;
  confirmed_by_human: boolean;
  created_at: string;
}

/**
 * Erreur PRÉVUE d'un outil : son message est écrit pour Claude et lui est renvoyé tel quel (is_error: true).
 * Toute autre exception est traitée comme un bug (voir executerOutil dans main.ts).
 */
export class ErreurOutil extends Error {}

const lireJson = <T>(chemin: string): T => JSON.parse(fs.readFileSync(chemin, "utf8"));

export const clients: Client[] = lireJson("data/customers.json");
export const commandes: Commande[] = lireJson("data/orders.json");
export const interactions: Interaction[] = lireJson("data/interactions.json");
const gestesDuCrm: Geste[] = lireJson("data/vouchers.json");

/** Minuscules, sans accents ni espaces autour : « Lefèvre » → « lefevre ». */
export function normaliser(texte: string): string {
  return texte.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

/** Curseur opaque pour la pagination : encode la recherche (normalisée) et la position de la page suivante. */
export function encoderCurseur(query: string, offset: number): string {
  return Buffer.from(JSON.stringify({ q: normaliser(query), o: offset })).toString("base64url");
}

/** Décode un curseur produit par encoderCurseur ; renvoie null s'il est invalide. */
export function decoderCurseur(cursor: string): { query: string; offset: number } | null {
  try {
    const { q, o } = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (typeof q === "string" && Number.isInteger(o) && o >= 0) return { query: q, offset: o };
  } catch {
    /* curseur illisible */
  }
  return null;
}

const JOURNAL = "out/vouchers.jsonl";

/** Tous les gestes déjà accordés : ceux du CRM (data/vouchers.json) puis ceux du journal de ce programme. */
export function gestesExistants(): Geste[] {
  const journal = fs.existsSync(JOURNAL)
    ? fs
        .readFileSync(JOURNAL, "utf8")
        .split("\n")
        .filter((ligne) => ligne.trim())
        .map((ligne) => JSON.parse(ligne) as Geste)
    : [];
  return [...gestesDuCrm, ...journal];
}

/** Ajoute un geste à la fin du journal (le fichier et le dossier out/ sont créés au besoin). */
export function journaliserGeste(geste: Geste): void {
  fs.mkdirSync("out", { recursive: true });
  fs.appendFileSync(JOURNAL, JSON.stringify(geste) + "\n");
}

let lignes: AsyncIterator<string> | undefined;

/** Pose une question au conseiller sur la sortie d'erreur et lit sa réponse (une ligne de l'entrée standard). */
export async function demanderConfirmation(question: string): Promise<boolean> {
  process.stderr.write(`${question} [o/N] `);
  lignes ??= readline.createInterface({ input: process.stdin })[Symbol.asyncIterator]();
  const { value, done } = await lignes.next();
  const reponse = done ? "" : String(value).trim().toLowerCase();
  // Au clavier, le terminal affiche déjà la réponse ; venue d'un tube (tests), on la recopie pour la trace.
  if (!process.stdin.isTTY) process.stderr.write(`${reponse || "(pas de réponse)"}\n`);
  return reponse === "o" || reponse === "oui";
}
