/**
 * Tests du module 12 : serveur MCP stdio du catalogue Cordée.
 *
 * Pas d'appel à l'API Claude ici : chaque test lance le serveur (mode `drive`), lui parle en
 * JSON-RPC sur stdin, ligne par ligne, et lit ses réponses sur stdout, comme le ferait Claude Code.
 * On teste le PROTOCOLE (ce qui passe sur le fil), pas les détails d'un SDK : les SDK TypeScript
 * et Python ne produisent pas exactement les mêmes champs, et les deux doivent passer.
 */
import { defineSpec, t, type DriveContext } from "../../platform/cli/kit.ts";
import { clientMcp, pause, type MessageJsonRpc } from "./mcp-test-client.ts";

const OUTILS = ["rechercher_produits", "fiche_produit", "verifier_stock"];
const SKU_INCONNU = "XYZ-999";

type Json = any;

// ───────────────────────────── Lecture des résultats ─────────────────────────────

function texte(resultat: Json): string {
  return (resultat.content as Json[])
    .filter((b) => b?.type === "text")
    .map((b) => b.text)
    .join("");
}

/** Un résultat réussi : isError absent ou false, un bloc text qui contient un objet JSON. */
function jsonReussi(resultat: Json, appel: string): Json {
  t.ok(
    resultat.isError !== true,
    `${appel} ne devrait pas échouer (isError: true).\n   message : ${texte(resultat).slice(0, 300)}`,
  );
  const blocs = (resultat.content as Json[]).filter((b) => b?.type === "text");
  t.equal(
    blocs.length,
    1,
    `${appel} doit renvoyer exactement un bloc text`,
    "Renvoie UN objet JSON. En Python, une liste renvoyée par l'outil devient un bloc par élément : enveloppe-la dans un dict.",
  );
  let data: Json;
  try {
    data = JSON.parse(blocs[0].text);
  } catch {
    data = undefined;
  }
  t.ok(
    data && typeof data === "object" && !Array.isArray(data),
    `Le bloc text renvoyé par ${appel} doit contenir un objet JSON.\n   reçu : ${String(blocs[0].text).slice(0, 300)}`,
    "TS : { type: \"text\", text: JSON.stringify(objet) }. Python : renvoie un dict, le SDK le sérialise.",
  );
  return data;
}

/** Comparaison profonde indépendante de l'ordre des clés. */
function canonique(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonique);
  if (v && typeof v === "object") {
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, canonique((v as Record<string, unknown>)[k])]),
    );
  }
  return v;
}

// ───────────────────────────── Lecture des schémas (TS et Python les écrivent différemment) ─────────────────────────────

/** Suit un $ref local (#/$defs/...), fréquent en Python avec une Enum. */
function resoudre(schema: Json, racine: Json): Json {
  if (schema && typeof schema.$ref === "string" && schema.$ref.startsWith("#/")) {
    return schema.$ref
      .slice(2)
      .split("/")
      .reduce((acc: Json, cle: string) => acc?.[cle], racine);
  }
  return schema;
}

/** Le schéma lui-même et ses variantes (anyOf / oneOf / allOf), $ref résolus. Python écrit `X | None` en anyOf avec null. */
function variantes(schema: Json, racine: Json): Json[] {
  const s = resoudre(schema, racine);
  if (!s || typeof s !== "object") return [];
  const sous = [...(s.anyOf ?? []), ...(s.oneOf ?? []), ...(s.allOf ?? [])];
  return [s, ...sous.flatMap((x: Json) => variantes(x, racine))];
}

function enumDe(schema: Json, racine: Json): string[] | undefined {
  return variantes(schema, racine).find((v) => Array.isArray(v.enum))?.enum;
}

function typesDe(schema: Json, racine: Json): string[] {
  return variantes(schema, racine).flatMap((v) => (Array.isArray(v.type) ? v.type : v.type ? [v.type] : []));
}

const memeEnsemble = (a: readonly string[] = [], b: readonly string[]) =>
  JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

// ───────────────────────────── Données de référence (copie de data/ dans le dossier du test) ─────────────────────────────

interface Produit {
  sku: string;
  nom: string;
  categorie: string;
  prix: number;
  description: string;
  caracteristiques: Record<string, unknown>;
}

function donnees(ctx: DriveContext) {
  const produits = JSON.parse(ctx.readFile("data/catalogue.json")).produits as Produit[];
  const stock = JSON.parse(ctx.readFile("data/stocks.json")) as {
    magasins: Record<string, string>;
    stocks: Record<string, Record<string, number>>;
  };
  const produit = (sku: string) => produits.find((p) => p.sku === sku)!;
  return { produits, stock, produit };
}

/** Lance le serveur et fait la poignée de main. */
async function demarrer(ctx: DriveContext) {
  const app = ctx.start();
  const client = clientMcp(app);
  await client.initialiser();
  return { app, client };
}

// ───────────────────────────── Les tests ─────────────────────────────

export default defineSpec({
  tests: [
    {
      name: "cycle de vie : initialize annonce la capacité tools, et le serveur s'arrête quand stdin se ferme",
      drive: async (ctx) => {
        const app = ctx.start();
        const client = clientMcp(app);
        const res = await client.initialiser();
        t.ok(
          typeof res?.protocolVersion === "string" && res.protocolVersion.length > 0,
          `La réponse à initialize doit contenir protocolVersion.\n   reçu : ${JSON.stringify(res).slice(0, 300)}`,
        );
        t.ok(
          res.capabilities?.tools && typeof res.capabilities.tools === "object",
          `La réponse à initialize doit annoncer la capacité tools.\n   capabilities reçues : ${JSON.stringify(res.capabilities)}`,
          "Le SDK l'ajoute dès qu'un outil est déclaré (registerTool / @mcp.tool()) avant la connexion du transport.",
        );
        t.ok(
          typeof res.serverInfo?.name === "string" && res.serverInfo.name.length > 0,
          "La réponse à initialize doit contenir serverInfo.name (le nom donné au serveur).",
        );

        // Fin de session en stdio : le client ferme stdin, le serveur doit se terminer.
        app.endInput();
        const fin = await Promise.race([app.exited.then(() => "fini"), pause(5000).then(() => "délai")]);
        t.equal(
          fin,
          "fini",
          "Le serveur doit se terminer quand le client ferme stdin (fin de session stdio)",
          "Ne garde rien qui maintienne le processus en vie (setInterval, boucle infinie…) : le SDK rend la main à la fin de stdin.",
        );
      },
    },
    {
      name: "tools/list expose les 3 outils, chacun avec une description et ses paramètres requis",
      drive: async (ctx) => {
        const { client } = await demarrer(ctx);
        const outils = await client.listerOutils();
        const noms = outils.map((o) => o.name);
        for (const nom of OUTILS) {
          t.ok(noms.includes(nom), `L'outil « ${nom} » doit apparaître dans tools/list.\n   outils reçus : ${JSON.stringify(noms)}`);
        }
        const attendus: Record<string, { requis: string[]; optionnels: string[] }> = {
          rechercher_produits: { requis: ["requete"], optionnels: ["categorie", "prix_max", "limite"] },
          fiche_produit: { requis: ["sku"], optionnels: [] },
          verifier_stock: { requis: ["sku"], optionnels: ["magasin"] },
        };
        for (const [nom, { requis, optionnels }] of Object.entries(attendus)) {
          const outil = outils.find((o) => o.name === nom);
          t.ok(
            typeof outil.description === "string" && outil.description.trim().length >= 20,
            `${nom} doit avoir une vraie description (20 caractères au moins) : c'est tout ce que Claude saura de l'outil.`,
          );
          const schema = outil.inputSchema ?? {};
          t.equal(schema.type, "object", `${nom} : inputSchema.type doit valoir "object"`);
          const props = schema.properties ?? {};
          const required: string[] = schema.required ?? [];
          for (const p of [...requis, ...optionnels]) {
            t.ok(p in props, `${nom} : le paramètre « ${p} » doit figurer dans inputSchema.properties.\n   reçus : ${JSON.stringify(Object.keys(props))}`);
          }
          for (const p of requis) {
            t.ok(
              required.includes(p),
              `${nom} : « ${p} » doit être requis (inputSchema.required).\n   required reçu : ${JSON.stringify(required)}`,
              "Sans lui l'outil ne peut rien faire : ne le rends pas optionnel.",
            );
            t.ok(typesDe(props[p], schema).includes("string"), `${nom} : « ${p} » doit être de type string.`);
          }
          for (const p of optionnels) {
            t.ok(
              !required.includes(p),
              `${nom} : « ${p} » doit être optionnel (absent de inputSchema.required).\n   required reçu : ${JSON.stringify(required)}`,
              "TS : .optional() ou .default(…). Python : une valeur par défaut (= None, = 5).",
            );
          }
        }
      },
    },
    {
      name: "schémas précis : catégorie et magasin en enum, limite bornée, valeurs hors schéma refusées (isError)",
      drive: async (ctx) => {
        const { produits, stock } = donnees(ctx);
        const { client } = await demarrer(ctx);
        const outils = await client.listerOutils();
        const recherche = outils.find((o) => o.name === "rechercher_produits")?.inputSchema ?? {};
        const stockSchema = outils.find((o) => o.name === "verifier_stock")?.inputSchema ?? {};

        const categories = [...new Set(produits.map((p) => p.categorie))];
        const enumCategorie = enumDe(recherche.properties?.categorie, recherche);
        t.ok(
          memeEnsemble(enumCategorie, categories),
          `rechercher_produits : « categorie » doit être une enum des ${categories.length} catégories du catalogue.\n   attendu : ${JSON.stringify(categories)}\n   obtenu  : ${JSON.stringify(enumCategorie)}`,
          "TS : z.enum(CATEGORIES). Python : le type Categorie (Literal) fourni par catalogue.py.",
        );
        const magasins = Object.keys(stock.magasins);
        const enumMagasin = enumDe(stockSchema.properties?.magasin, stockSchema);
        t.ok(
          memeEnsemble(enumMagasin, magasins),
          `verifier_stock : « magasin » doit être une enum.\n   attendu : ${JSON.stringify(magasins)}\n   obtenu  : ${JSON.stringify(enumMagasin)}`,
          "Une enum évite que Claude invente « Lyon » ou « Annecy centre ». TS : z.enum(MAGASINS). Python : le type Magasin.",
        );
        const limite = variantes(recherche.properties?.limite, recherche);
        t.ok(typesDe(recherche.properties?.limite, recherche).includes("integer"), "rechercher_produits : « limite » doit être un entier (integer).");
        const borne = limite.some(
          (v) => (typeof v.maximum === "number" && v.maximum <= 20) || (typeof v.exclusiveMaximum === "number" && v.exclusiveMaximum <= 21),
        );
        t.ok(borne, "rechercher_produits : « limite » doit être bornée à 20 au plus dans le schéma (maximum).", "TS : .max(20). Python : Field(le=20).");

        // Le SDK valide les arguments AVANT d'appeler ton code, et répond par une erreur d'outil.
        const horsEnum = await client.appeler("verifier_stock", { sku: "COR-101", magasin: "lyon" });
        t.equal(horsEnum.isError, true, "verifier_stock avec magasin « lyon » doit être refusé par un résultat isError: true");
        const tropGrand = await client.appeler("rechercher_produits", { requete: "corde", limite: 500 });
        t.equal(tropGrand.isError, true, "rechercher_produits avec limite 500 doit être refusé par un résultat isError: true");
      },
    },
    {
      name: "rechercher_produits renvoie les produits du catalogue qui correspondent, filtres compris",
      drive: async (ctx) => {
        const { produits, produit } = donnees(ctx);
        const cordes = produits.filter((p) => p.categorie === "cordes"); // toutes contiennent « corde » dans leur nom
        const { client } = await demarrer(ctx);

        const appel1 = 'rechercher_produits({ requete: "corde", categorie: "cordes", limite: 3 })';
        const r1 = jsonReussi(await client.appeler("rechercher_produits", { requete: "corde", categorie: "cordes", limite: 3 }), appel1);
        t.equal(r1.total, cordes.length, `${appel1} : total doit compter TOUTES les correspondances (avant la limite)`);
        t.ok(Array.isArray(r1.produits), `${appel1} : le résultat doit contenir un tableau « produits ».`);
        t.equal(r1.produits.length, 3, `${appel1} : la limite doit être respectée`);
        for (const p of r1.produits) {
          const ref = produit(p.sku);
          t.ok(ref && ref.categorie === "cordes", `${appel1} : produit inattendu ${JSON.stringify(p)}`);
          t.equal([p.nom, p.prix], [ref.nom, ref.prix], `${appel1} : nom et prix de ${p.sku} doivent venir du catalogue`);
        }

        const appel2 = 'rechercher_produits({ requete: "corde", categorie: "cordes", prix_max: 180 })';
        const r2 = jsonReussi(await client.appeler("rechercher_produits", { requete: "corde", categorie: "cordes", prix_max: 180 }), appel2);
        const attendus = cordes.filter((p) => p.prix <= 180).map((p) => p.sku);
        t.ok(
          memeEnsemble(r2.produits.map((p: Json) => p.sku), attendus),
          `${appel2} : le filtre de prix doit être appliqué.\n   attendu : ${JSON.stringify(attendus)}\n   obtenu  : ${JSON.stringify(r2.produits.map((p: Json) => p.sku))}`,
          "Transmets prix_max à la fonction de recherche fournie.",
        );

        const appel3 = 'rechercher_produits({ requete: "parapente" })';
        const r3 = jsonReussi(await client.appeler("rechercher_produits", { requete: "parapente" }), appel3);
        t.equal([r3.total, r3.produits], [0, []], `${appel3} : aucun résultat n'est pas une erreur, juste une liste vide`);
      },
    },
    {
      name: "fiche_produit renvoie la fiche complète du SKU demandé, tirée du catalogue",
      drive: async (ctx) => {
        const ref = donnees(ctx).produit("COR-103");
        const { client } = await demarrer(ctx);
        const appel = 'fiche_produit({ sku: "COR-103" })';
        const fiche = jsonReussi(await client.appeler("fiche_produit", { sku: "COR-103" }), appel);
        for (const champ of ["sku", "nom", "categorie", "prix", "description"] as const) {
          t.equal(fiche[champ], ref[champ], `${appel} : le champ « ${champ} » doit venir du catalogue`);
        }
        t.equal(
          canonique(fiche.caracteristiques),
          canonique(ref.caracteristiques),
          `${appel} : les caractéristiques techniques doivent être complètes`,
        );
      },
    },
    {
      name: "verifier_stock donne le stock de chaque lieu, ou d'un seul magasin si demandé",
      drive: async (ctx) => {
        const { stock } = donnees(ctx);
        const { client } = await demarrer(ctx);

        const appel1 = 'verifier_stock({ sku: "COR-103" })';
        const tous = jsonReussi(await client.appeler("verifier_stock", { sku: "COR-103" }), appel1);
        const attendu = stock.stocks["COR-103"];
        t.equal(canonique(tous.stocks), canonique(attendu), `${appel1} : « stocks » doit donner la quantité de chaque lieu`);
        t.equal(tous.total, Object.values(attendu).reduce((a, b) => a + b, 0), `${appel1} : « total » doit être la somme des lieux`);

        const appel2 = 'verifier_stock({ sku: "COR-103", magasin: "chamonix" })';
        const un = jsonReussi(await client.appeler("verifier_stock", { sku: "COR-103", magasin: "chamonix" }), appel2);
        t.equal(canonique(un.stocks), { chamonix: attendu.chamonix }, `${appel2} : seul le magasin demandé doit figurer dans « stocks »`);
        t.equal(un.total, attendu.chamonix, `${appel2} : « total » ne compte que ce magasin`);

        const appel3 = 'verifier_stock({ sku: "CHS-103" })';
        const rupture = jsonReussi(await client.appeler("verifier_stock", { sku: "CHS-103" }), appel3);
        t.equal(rupture.total, 0, `${appel3} : un produit en rupture partout a un total de 0 (ce n'est pas une erreur)`);
      },
    },
    {
      name: "un SKU inconnu donne un résultat isError: true avec un message utile, et le serveur continue de répondre",
      drive: async (ctx) => {
        const { client } = await demarrer(ctx);
        for (const outil of ["fiche_produit", "verifier_stock"]) {
          const appel = `${outil}({ sku: "${SKU_INCONNU}" })`;
          const res = await client.appeler(outil, { sku: SKU_INCONNU });
          t.equal(
            res.isError,
            true,
            `${appel} doit renvoyer un résultat avec isError: true`,
            "Ne renvoie pas un « succès » qui contient un message d'erreur : le client et le modèle doivent savoir que l'appel a échoué.",
          );
          const message = texte(res);
          t.ok(
            message.includes(SKU_INCONNU) && message.includes("rechercher_produits"),
            `${appel} : le message d'erreur doit citer le SKU demandé et suggérer rechercher_produits.\n   reçu : ${JSON.stringify(message.slice(0, 300))}`,
            "Traite le cas « produit introuvable » toi-même. En Python, lève ToolError(message) : une autre exception " +
              "est traitée comme un plantage et le client ne reçoit que « Error executing tool … ».",
          );
        }
        const apres = await client.appeler("fiche_produit", { sku: "COR-101" });
        jsonReussi(apres, 'fiche_produit({ sku: "COR-101" }) après une erreur');
      },
    },
    {
      name: "stdout ne transporte que du JSON-RPC : les logs, dont celui du démarrage, vont sur stderr",
      drive: async (ctx) => {
        const { produits } = donnees(ctx);
        const { app, client } = await demarrer(ctx);
        // Une session complète : chaque outil est appelé, avec succès puis en erreur.
        await client.listerOutils();
        await client.appeler("rechercher_produits", { requete: "baudrier" });
        await client.appeler("fiche_produit", { sku: "BAU-101" });
        await client.appeler("verifier_stock", { sku: "BAU-101", magasin: "annecy" });
        await client.appeler("fiche_produit", { sku: SKU_INCONNU });
        await client.appeler("verifier_stock", { sku: SKU_INCONNU });
        await pause(200);

        const lignes = app.stdout().split("\n").filter((l) => l.trim() !== "");
        for (const ligne of lignes) {
          let message: unknown;
          try {
            message = JSON.parse(ligne);
          } catch {
            message = undefined;
          }
          t.ok(
            message && typeof message === "object" && (message as MessageJsonRpc).jsonrpc === "2.0",
            `stdout contient une ligne qui n'est pas un message JSON-RPC :\n   ${JSON.stringify(ligne.slice(0, 200))}`,
            "En stdio, stdout est réservé au protocole : le client lit chaque ligne comme un message. " +
              "Logs : console.error(...) en TS, print(..., file=sys.stderr) ou logging en Python.",
          );
        }
        // Une même ligne de stderr doit contenir le nombre de produits et le mot « produits »
        // (les logs du SDK, eux aussi sur stderr, ne doivent pas suffire à faire passer le test).
        const nombre = new RegExp(`\\b${produits.length}\\b`);
        const logDemarrage = app
          .stderr()
          .split("\n")
          .some((ligne) => nombre.test(ligne) && /produits/i.test(ligne));
        t.ok(
          logDemarrage,
          `Au démarrage, le serveur doit écrire sur stderr une ligne avec le nombre de produits chargés (${produits.length}) et le mot « produits ».\n   stderr reçu : ${JSON.stringify(app.stderr().slice(0, 300))}`,
          `Par exemple : « [catalogue-cordee] ${produits.length} produits chargés ».`,
        );
      },
    },
  ],
});
