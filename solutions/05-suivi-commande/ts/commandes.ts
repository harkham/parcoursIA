/**
 * Accès aux données de Cordée : commandes et expéditions (fourni, rien à modifier).
 *
 * Les fichiers sont lus dans le dossier courant (data/orders.json, data/shipments.json) :
 * `pnpm ex 05` et les tests lancent le programme depuis le dossier de l'exercice.
 */
import fs from "node:fs";

export interface Article {
  sku: string;
  name: string;
  quantity: number;
  unit_price_eur: number;
}

export interface Commande {
  order_id: string;
  placed_at: string;
  customer: string;
  status: "pending_payment" | "preparing" | "shipped" | "partially_shipped" | "delivered" | "cancelled";
  items: Article[];
  shipping_eur: number;
  total_eur: number;
  delivery: { method: string; city: string };
  /** Un numéro par colis : vide tant que rien n'est parti, deux si la commande part en deux colis. */
  tracking_numbers: string[];
  note: string | null;
}

export interface Evenement {
  at: string;
  location: string;
  description: string;
}

export interface Expedition {
  tracking_number: string;
  order_id: string;
  carrier: string;
  status: "in_transit" | "out_for_delivery" | "delivered" | "delayed" | "available_for_pickup" | "exception";
  shipped_at: string;
  estimated_delivery: string | null;
  delivered_at: string | null;
  note: string | null;
  events: Evenement[];
}

const commandes: Commande[] = JSON.parse(fs.readFileSync("data/orders.json", "utf8"));
const expeditions: Expedition[] = JSON.parse(fs.readFileSync("data/shipments.json", "utf8"));

/** Renvoie la commande (ex : "CMD-1042", casse et espaces tolérés), ou undefined si elle n'existe pas. */
export function trouverCommande(orderId: string): Commande | undefined {
  const id = orderId.trim().toUpperCase();
  return commandes.find((c) => c.order_id === id);
}

/** Renvoie l'expédition (ex : "CA-48219077", casse et espaces tolérés), ou undefined si elle n'existe pas. */
export function trouverExpedition(trackingNumber: string): Expedition | undefined {
  const numero = trackingNumber.trim().toUpperCase();
  return expeditions.find((e) => e.tracking_number === numero);
}
