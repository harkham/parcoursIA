/**
 * Accès au catalogue Cordée (fourni : tu n'as pas à le modifier).
 *
 * Ce module ne sait rien de MCP : il charge les données de data/ et répond à des questions
 * simples (recherche, fiche, stock). Le serveur MCP (main.ts) l'expose sous forme d'outils.
 */
import fs from "node:fs";
import path from "node:path";

/** Catégories du catalogue (valeurs possibles du champ `categorie`). */
export const CATEGORIES = [
  "cordes",
  "baudriers",
  "chaussons",
  "casques",
  "mousquetons",
  "assurage",
  "sacs",
  "chaussures",
  "vetements",
  "bivouac",
] as const;
export type Categorie = (typeof CATEGORIES)[number];

/** Lieux de stock : les deux boutiques et l'entrepôt qui sert les commandes web. */
export const MAGASINS = ["annecy", "chamonix", "entrepot"] as const;
export type Magasin = (typeof MAGASINS)[number];

export interface Produit {
  sku: string;
  nom: string;
  categorie: Categorie;
  /** Prix en euros TTC. */
  prix: number;
  description: string;
  caracteristiques: Record<string, string | number | boolean>;
}

/** Version courte d'un produit, pour les listes de résultats. */
export interface ResumeProduit {
  sku: string;
  nom: string;
  categorie: Categorie;
  prix: number;
}

export interface ResultatRecherche {
  /** Nombre total de produits correspondants (avant application de la limite). */
  total: number;
  produits: ResumeProduit[];
}

export interface StockProduit {
  sku: string;
  nom: string;
  /** Quantité par lieu de stock (un seul lieu si un magasin a été demandé). */
  stocks: Partial<Record<Magasin, number>>;
  /** Somme des quantités de `stocks`. */
  total: number;
  /** Date de la dernière mise à jour des stocks (ISO 8601). */
  mis_a_jour: string;
}

export interface Catalogue {
  produits: Produit[];
  stocks: Record<string, Record<Magasin, number>>;
  misAJour: string;
}

/** Charge data/catalogue.json et data/stocks.json (chemins relatifs au dossier courant). */
export function chargerCatalogue(dossier = "data"): Catalogue {
  const lire = (fichier: string) => JSON.parse(fs.readFileSync(path.join(dossier, fichier), "utf8"));
  const { produits } = lire("catalogue.json") as { produits: Produit[] };
  const { stocks, mis_a_jour } = lire("stocks.json") as {
    stocks: Record<string, Record<Magasin, number>>;
    mis_a_jour: string;
  };
  for (const p of produits) {
    if (!CATEGORIES.includes(p.categorie)) throw new Error(`Catégorie inconnue pour ${p.sku} : ${p.categorie}`);
  }
  return { produits, stocks, misAJour: mis_a_jour };
}

/** Minuscules, sans accents : « Bâche » et « bache » doivent se retrouver. */
function normaliser(texte: string): string {
  return texte
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

function normaliserSku(sku: string): string {
  return sku.trim().toUpperCase();
}

/**
 * Recherche par mots-clés : un produit correspond si TOUS les mots de la requête apparaissent
 * dans son nom, sa description ou sa catégorie. Les produits dont le nom contient le plus de
 * mots de la requête passent en premier. Une requête vide correspond à tout (utile avec `categorie`).
 */
export function rechercher(
  catalogue: Catalogue,
  criteres: { requete: string; categorie?: Categorie; prixMax?: number; limite?: number },
): ResultatRecherche {
  const mots = normaliser(criteres.requete).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const limite = Math.min(Math.max(Math.trunc(criteres.limite ?? 5), 1), 20);

  const trouves = catalogue.produits
    .filter((p) => criteres.categorie === undefined || p.categorie === criteres.categorie)
    .filter((p) => criteres.prixMax === undefined || p.prix <= criteres.prixMax)
    .map((p) => {
      const nom = normaliser(p.nom);
      const texte = `${nom} ${normaliser(p.description)} ${p.categorie}`;
      return { p, correspond: mots.every((m) => texte.includes(m)), score: mots.filter((m) => nom.includes(m)).length };
    })
    .filter((r) => r.correspond)
    .sort((a, b) => b.score - a.score); // tri stable : à score égal, l'ordre du catalogue est conservé

  return {
    total: trouves.length,
    produits: trouves.slice(0, limite).map(({ p }) => ({ sku: p.sku, nom: p.nom, categorie: p.categorie, prix: p.prix })),
  };
}

/** Fiche complète d'un produit, ou undefined si le SKU n'existe pas. */
export function trouverProduit(catalogue: Catalogue, sku: string): Produit | undefined {
  const cherche = normaliserSku(sku);
  return catalogue.produits.find((p) => p.sku === cherche);
}

/** Stock d'un produit (tous les lieux, ou un seul), ou undefined si le SKU n'existe pas. */
export function stockDuProduit(catalogue: Catalogue, sku: string, magasin?: Magasin): StockProduit | undefined {
  const produit = trouverProduit(catalogue, sku);
  if (!produit) return undefined;
  const parLieu = catalogue.stocks[produit.sku] ?? { annecy: 0, chamonix: 0, entrepot: 0 };
  const stocks: Partial<Record<Magasin, number>> = magasin ? { [magasin]: parLieu[magasin] ?? 0 } : { ...parLieu };
  const total = Object.values(stocks).reduce((somme, n) => somme + (n ?? 0), 0);
  return { sku: produit.sku, nom: produit.nom, stocks, total, mis_a_jour: catalogue.misAJour };
}
