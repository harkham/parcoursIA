/**
 * Données de Cordée et affichage du brouillon (fourni, rien à modifier).
 *
 * Les fichiers sont lus dans le dossier courant (data/...) : `pnpm ex 02` et les tests
 * lancent le programme depuis le dossier de l'exercice.
 */
import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs";
import path from "node:path";

export interface CommandeRecente {
  commande: string;
  date: string;
  articles: string[];
  statut: string;
}

export interface Client {
  id: string;
  civilite: string;
  prenom: string;
  nom: string;
  email: string;
  langue: string;
  client_depuis: string;
  nombre_commandes: number;
  commandes_recentes: CommandeRecente[];
  /** Réservées à l'équipe : le client ne doit jamais les lire. */
  notes_internes: string[];
}

export interface Exemple {
  nom: string;
  mail: string;
  reponse: string;
  pourquoi: string;
}

export interface Mail {
  /** Le fichier complet : en-tête (De, Client, Reçu le, Objet) et corps. */
  texte: string;
  /** L'identifiant de l'en-tête « Client : », ou null s'il vaut « aucun » ou s'il manque. */
  clientId: string | null;
}

/** La charte éditoriale (data/charte.md), telle quelle. */
export function lireCharte(): string {
  return fs.readFileSync("data/charte.md", "utf8").trim();
}

/** Découpe un fichier d'exemple en sections « === TITRE === ». */
function sections(brut: string): Record<string, string> {
  const morceaux = brut.split(/^=== (.+?) ===$/m); // ["", "MAIL", "…", "RÉPONSE", "…", "POURQUOI", "…"]
  const resultat: Record<string, string> = {};
  for (let i = 1; i < morceaux.length; i += 2) resultat[morceaux[i]] = morceaux[i + 1].trim();
  return resultat;
}

/** Les exemples de bonnes réponses (data/exemples/*.txt), triés par nom de fichier. */
export function chargerExemples(): Exemple[] {
  const dossier = "data/exemples";
  return fs
    .readdirSync(dossier)
    .filter((f) => f.endsWith(".txt"))
    .sort()
    .map((f) => {
      const s = sections(fs.readFileSync(path.join(dossier, f), "utf8"));
      return { nom: f, mail: s["MAIL"], reponse: s["RÉPONSE"], pourquoi: s["POURQUOI"] };
    });
}

/** Lit un mail de data/mails/ et repère l'identifiant client de l'en-tête. */
export function lireMail(chemin: string): Mail {
  const texte = fs.readFileSync(chemin, "utf8").trim();
  const id = texte.match(/^Client\s*:\s*(\S+)/m)?.[1];
  return { texte, clientId: id && id.toLowerCase() !== "aucun" ? id : null };
}

/** La fiche du client (data/clients.json), ou null si l'identifiant est absent ou inconnu. */
export function trouverClient(id: string | null): Client | null {
  if (!id) return null;
  const clients = JSON.parse(fs.readFileSync("data/clients.json", "utf8")) as Client[];
  return clients.find((c) => c.id === id) ?? null;
}

/** Affiche le brouillon selon stop_reason (module 01) et fixe le code de sortie. */
export function afficherBrouillon(response: Anthropic.Message): void {
  const texte = response.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
  if (response.stop_reason === "max_tokens") {
    if (texte) console.log(texte);
    console.log("[tronqué]");
    console.error("Brouillon tronqué : la limite max_tokens a été atteinte.");
    process.exit(2);
  }
  if (response.stop_reason === "refusal") {
    const categorie = response.stop_details?.category ?? "non précisée";
    console.error(`Claude a refusé de rédiger ce brouillon (catégorie : ${categorie}) : à traiter manuellement.`);
    process.exit(3);
  }
  if (response.stop_reason !== "end_turn") {
    console.error(`Fin de réponse inattendue (stop_reason : ${response.stop_reason}).`);
    process.exit(1);
  }
  console.log(texte);
}

/** Affiche proprement une erreur de l'API (module 01) et quitte avec le code 1. Toute autre erreur remonte. */
export function signalerErreurApi(err: unknown): never {
  if (err instanceof Anthropic.APIConnectionError) {
    console.error(`Impossible de joindre l'API Claude (${err.message}).`);
    process.exit(1);
  }
  if (err instanceof Anthropic.APIError) {
    console.error(`Erreur de l'API Claude : ${err.status} ${err.type ?? ""} — ${err.apiMessage ?? err.message}`);
    console.error(`Identifiant de requête : ${err.requestID ?? "inconnu"}`);
    process.exit(1);
  }
  throw err;
}
