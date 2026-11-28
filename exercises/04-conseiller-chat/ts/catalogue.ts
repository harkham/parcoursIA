/**
 * Échafaudage de l'exercice 04 : chargement du catalogue et mise en texte pour le system prompt.
 * Tu n'as pas à modifier ce fichier : ton travail est dans main.ts.
 */
import fs from "node:fs";

export interface Produit {
  sku: string;
  nom: string;
  categorie: string;
  prix: number;
  description: string;
  caracteristiques: Record<string, string | number | boolean>;
  disponibilite: string;
}

export function chargerCatalogue(chemin: string): Produit[] {
  return JSON.parse(fs.readFileSync(chemin, "utf8")).produits;
}

/** Une ligne par produit, lisible par Claude : SKU, nom, catégorie, prix, disponibilité, description, caractéristiques. */
export function catalogueEnTexte(produits: Produit[]): string {
  return produits
    .map((p) => {
      const prix = `${p.prix.toFixed(2).replace(".", ",")} €`;
      const caracteristiques = Object.entries(p.caracteristiques)
        .map(([cle, valeur]) => `${cle}: ${typeof valeur === "string" ? valeur : JSON.stringify(valeur)}`)
        .join(", ");
      return `- ${p.sku} | ${p.nom} | ${p.categorie} | ${prix} | ${p.disponibilite} | ${p.description} | ${caracteristiques}`;
    })
    .join("\n");
}
