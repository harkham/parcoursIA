/**
 * Tests du module 13 : agent client MCP.
 *
 * Deux serveurs en jeu : le faux serveur API (scénario du test) et le VRAI serveur MCP fourni
 * (exercises/13-agent-mcp/{ts,py}/serveur.*), lancé par l'agent lui-même.
 *
 * Pour vérifier que l'agent transmet ce que dit le serveur MCP sans le recoder, le spec interroge
 * lui-même le serveur fourni (une fois par langage) et compare. Les SDK TS et Python du serveur
 * n'écrivent pas exactement le même JSON : la référence est choisie d'après l'en-tête
 * x-stainless-lang de la requête (js ou python).
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import {DEFAULT_MODEL, 
  api,
  assertEchoedAssistant,
  block,
  defineSpec,
  mockAssert,
  reply,
  t,
  type RecordedRequest,
} from "../../platform/cli/kit.ts";
import { clientMcp, lancerServeurMcp, pause } from "../12-mcp-serveur/mcp-test-client.ts";

type Json = any;

const MAX_TOURS = 6;
const OUTILS_MCP = ["fiche_produit", "rechercher_produits", "verifier_stock"];
const URI_RESSOURCE = "cordee://conditions-vente";
const PROMPT = "conseil_client";
const QUESTION_PROMPT = "Je débute en salle, quel baudrier me conseillez-vous ?";
const ARRET_PROPRE = "arrêt propre";
const ORPHELIN = "orphelin";

/** Appels d'outils dont on compare le résultat à celui du serveur de référence. */
const APPELS = {
  fiche: { name: "fiche_produit", input: { sku: "COR-103" } },
  recherche: { name: "rechercher_produits", input: { requete: "corde", categorie: "cordes", limite: 3 } },
  stock: { name: "verifier_stock", input: { sku: "COR-103", magasin: "chamonix" } },
} as const;
type CleAppel = keyof typeof APPELS;

// ───────────────────────────── Référence : ce que répond vraiment le serveur fourni ─────────────────────────────

type Lang = "ts" | "py";
interface Reference {
  lang: Lang;
  outils: Json[];
  ressource: string;
  prompt: string;
  resultats: Record<CleAppel, string>;
}

const DOSSIER_EXERCICE = fileURLToPath(new URL("../../exercises/13-agent-mcp/", import.meta.url));
const cache = new Map<Lang, Promise<Reference>>();

/** Sérialisation indépendante de l'ordre des clés, pour comparer des schémas. */
function canonique(v: unknown): string {
  const trier = (x: unknown): unknown =>
    Array.isArray(x)
      ? x.map(trier)
      : x && typeof x === "object"
        ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, trier((x as Record<string, unknown>)[k])]))
        : x;
  return JSON.stringify(trier(v));
}

const texteDe = (contenu: Json[]) =>
  contenu
    .filter((b) => b?.type === "text")
    .map((b) => b.text)
    .join("\n");

async function calculerReference(lang: Lang): Promise<Reference> {
  const fichier = path.join(DOSSIER_EXERCICE, lang, lang === "ts" ? "serveur.ts" : "serveur.py");
  const serveur = lancerServeurMcp(fichier, DOSSIER_EXERCICE);
  try {
    const client = clientMcp(serveur);
    await client.initialiser();
    const outils = await client.listerOutils();
    const ressource = (await client.lireRessource(URI_RESSOURCE)).contents.map((c: Json) => c.text ?? "").join("\n");
    const prompt = texteDe((await client.obtenirPrompt(PROMPT, { question: QUESTION_PROMPT })).messages.map((m: Json) => m.content));
    const resultats = {} as Record<CleAppel, string>;
    for (const cle of Object.keys(APPELS) as CleAppel[]) {
      resultats[cle] = texteDe((await client.appeler(APPELS[cle].name, APPELS[cle].input)).content);
    }
    return { lang, outils, ressource, prompt, resultats };
  } catch (err) {
    throw new Error(
      `[erreur du spec] le serveur MCP de référence (${lang}) n'a pas répondu : ${err instanceof Error ? err.message : err}\n${serveur.stderr()}`,
    );
  } finally {
    serveur.endInput();
    await Promise.race([serveur.exited, pause(3000)]);
    serveur.kill();
  }
}

/** La référence du langage de l'agent (d'après l'en-tête du SDK Anthropic), ou les deux si inconnu. */
async function references(req: RecordedRequest): Promise<Reference[]> {
  const entete = req.headers["x-stainless-lang"];
  const langs: Lang[] = entete === "js" ? ["ts"] : entete === "python" ? ["py"] : ["ts", "py"];
  return Promise.all(
    langs.map((lang) => {
      if (!cache.has(lang)) cache.set(lang, calculerReference(lang));
      return cache.get(lang)!;
    }),
  );
}

// ───────────────────────────── Invariants et lecture des requêtes ─────────────────────────────

const CHAMPS_MCP = ["inputSchema", "annotations", "title", "execution", "outputSchema", "_meta"];

/** Invariants de CHAQUE requête : modèle, outils du serveur MCP au format Claude, pas de choix d'outil forcé. */
function verifierRequete(req: RecordedRequest, appel: string) {
  mockAssert(
    req.body.model === DEFAULT_MODEL,
    `${appel} : le modèle doit être "${DEFAULT_MODEL}" (reçu : ${JSON.stringify(req.body.model)})`,
  );
  mockAssert(Number.isInteger(req.body.max_tokens) && req.body.max_tokens > 0, `${appel} : max_tokens doit être un entier positif`);
  const outils = api.tools(req);
  const noms = outils.map((o) => o.name).sort();
  mockAssert(
    JSON.stringify(noms) === JSON.stringify(OUTILS_MCP),
    `${appel} : tools doit contenir les outils du serveur MCP (${OUTILS_MCP.join(", ")}), reçu : ${JSON.stringify(noms)}`,
    "Récupère-les avec tools/list (client.listTools() / mcp.list_tools()) et renvoie-les à CHAQUE appel.",
  );
  for (const outil of outils) {
    const enTrop = CHAMPS_MCP.filter((champ) => champ in outil);
    mockAssert(
      enTrop.length === 0 && outil.input_schema && typeof outil.input_schema === "object",
      `${appel} : l'outil ${outil.name} n'est pas au format de l'API Claude (champs MCP en trop : ${JSON.stringify(enTrop)}, input_schema ${outil.input_schema ? "présent" : "absent"})`,
      "Convertis chaque outil MCP : { name, description, input_schema: outil.inputSchema }. L'API refuse les champs qu'elle ne connaît pas.",
    );
  }
  const choix = req.body.tool_choice;
  mockAssert(choix === undefined || choix?.type === "auto", `${appel} : tool_choice doit être absent ou "auto"`);
}

/** Retrouve le tool_result qui répond à un tool_use donné, dans le dernier message user. */
function resultatPour(req: RecordedRequest, toolUseId: string) {
  const resultat = api.toolResults(req).find((r) => r.tool_use_id === toolUseId);
  mockAssert(
    resultat,
    `Aucun tool_result avec tool_use_id = "${toolUseId}" dans le dernier message user`,
    "Chaque tool_result reprend l'id du bloc tool_use auquel il répond (champ tool_use_id).",
  );
  return resultat;
}

/** Le tool_result transmet le contenu MCP tel quel : même texte que le serveur, sans réécriture. */
async function verifierContenuMcp(req: RecordedRequest, toolUseId: string, cle: CleAppel) {
  const resultat = resultatPour(req, toolUseId);
  const quoi = `${APPELS[cle].name}(${JSON.stringify(APPELS[cle].input)})`;
  mockAssert(resultat.is_error !== true, `Le tool_result de ${quoi} ne doit pas être marqué is_error : le serveur a répondu sans erreur`);
  const recu = api.toolResultText(resultat);
  const refs = await references(req);
  mockAssert(
    refs.some((ref) => ref.resultats[cle] === recu),
    `Le tool_result de ${quoi} doit contenir le texte renvoyé par le serveur MCP, tel quel.\n   attendu : ${JSON.stringify(refs[0].resultats[cle].slice(0, 160))}…\n   reçu    : ${JSON.stringify(recu.slice(0, 160))}…`,
    "Pour chaque bloc { type: \"text\" } de result.content, crée un bloc text Claude avec le même texte. " +
      "Pas de JSON.stringify(result.content), pas de structuredContent, pas d'appel direct au catalogue.",
  );
}

/** Le serveur fourni écrit à l'arrêt s'il a été fermé proprement ou abandonné (orphelin). */
function verifierFermeture(stderr: string, cas: string) {
  t.ok(
    !stderr.includes(ORPHELIN),
    `${cas} : le serveur MCP est devenu orphelin, l'agent a quitté sans fermer la connexion`,
    "Ferme le client avant de sortir : await client.close() dans un finally (process.exit() saute les finally !), " +
      "ou sors du bloc async with Client(...) par return.",
  );
  t.ok(
    stderr.includes(ARRET_PROPRE),
    `${cas} : le serveur MCP doit s'arrêter proprement (ligne « ${ARRET_PROPRE} » attendue sur stderr)`,
    "Le serveur hérite du stderr de l'agent : ne le redirige pas, et ferme la connexion avant de quitter.",
  );
}

// Blocs des réponses simulées, créés une fois avec des ids explicites pour les comparer à ce que l'agent renvoie.
const allerRetour = {
  reflexion: block.thinking(),
  texte: block.text("Je consulte la fiche de la corde COR-103."),
  appel: block.toolUse(APPELS.fiche.name, { ...APPELS.fiche.input }, "toolu_13_fiche"),
};

export default defineSpec({
  tests: [
    {
      name: "les outils envoyés à Claude sont ceux du serveur MCP : mêmes noms, descriptions et schémas",
      args: ["Livrez-vous", "en", "Belgique", "?"],
      mock: [
        async (req) => {
          verifierRequete(req, "1er appel");
          const refs = await references(req);
          const conforme = (ref: Reference) =>
            ref.outils.every((attendu) => {
              const envoye = api.tool(req, attendu.name);
              return (
                envoye &&
                envoye.description === attendu.description &&
                canonique(envoye.input_schema?.properties) === canonique(attendu.inputSchema.properties) &&
                canonique(envoye.input_schema?.required ?? []) === canonique(attendu.inputSchema.required ?? [])
              );
            });
          mockAssert(
            refs.some(conforme),
            "Chaque outil envoyé à Claude doit reprendre la description et le schéma (properties, required) annoncés par le serveur MCP, sans modification",
            "description: outil.description, input_schema: outil.inputSchema (TS) / outil.input_schema (Python). Ne réécris pas les schémas à la main.",
          );
          return reply.text("Nous livrons en France métropolitaine ; pour la Belgique, contactez le service client.");
        },
      ],
      check: ({ stdout, stderr, exitCode }) => {
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        t.includes(stdout, "pour la Belgique, contactez le service client.", "La réponse finale de Claude doit être affichée sur stdout");
        verifierFermeture(stderr, "Fin normale");
      },
    },
    {
      name: "la ressource du serveur va dans le prompt système, et son prompt conseil_client donne le premier message",
      args: QUESTION_PROMPT.split(" "),
      mock: [
        async (req) => {
          verifierRequete(req, "1er appel");
          const refs = await references(req);
          mockAssert(
            refs.some((ref) => api.system(req).includes(ref.ressource.trim())),
            `Le prompt système doit contenir le texte complet de la ressource ${URI_RESSOURCE}`,
            "Lis-la avec resources/read (client.readResource({ uri }) / mcp.read_resource(uri)) et ajoute son texte au system.",
          );
          const msgs = api.messages(req);
          mockAssert(
            msgs.length === 1 && msgs[0].role === "user",
            `Le 1er appel doit contenir un seul message, de rôle user (reçu : ${msgs.length} message(s))`,
          );
          const texte = api.text(msgs[0].content);
          mockAssert(
            refs.some((ref) => texte === ref.prompt),
            `Le premier message doit être celui produit par le prompt « ${PROMPT} » du serveur, appelé avec la question.\n   reçu : ${JSON.stringify(texte.slice(0, 200))}`,
            "client.getPrompt({ name: \"conseil_client\", arguments: { question } }) / mcp.get_prompt(\"conseil_client\", {\"question\": question}), " +
              "puis convertis chaque message (role + texte) en message Claude. Ne pose pas la question brute.",
          );
          return reply.text("Pour débuter en salle, le baudrier Salève (BAU-101, 59,90 €) est un excellent choix.");
        },
      ],
      check: ({ stdout, exitCode }) => {
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        t.includes(stdout, "le baudrier Salève (BAU-101, 59,90 €)", "La réponse finale de Claude doit être affichée sur stdout");
      },
    },
    {
      name: "aller-retour : le tool_use part vers le serveur MCP, son contenu revient tel quel, l'assistant est renvoyé à l'identique",
      args: ["Que", "vaut", "la", "corde", "COR-103", "pour", "la", "grande", "voie", "?"],
      mock: (() => {
        let systeme = "";
        let premier = "";
        return [
          (req: RecordedRequest) => {
            verifierRequete(req, "1er appel");
            systeme = api.system(req);
            premier = JSON.stringify(api.messages(req)[0]);
            const { reflexion, texte, appel } = allerRetour;
            return reply.message({ content: [reflexion, texte, appel], stop_reason: "tool_use" });
          },
          async (req: RecordedRequest) => {
            verifierRequete(req, "2e appel");
            const msgs = api.messages(req);
            mockAssert(msgs.length === 3, `Le 2e appel doit contenir 3 messages (prompt, assistant, résultats), reçu : ${msgs.length}`);
            mockAssert(JSON.stringify(msgs[0]) === premier, "Le premier message ne doit pas changer entre deux appels : l'historique s'allonge");
            mockAssert(api.system(req) === systeme, "Le prompt système doit être identique à chaque appel");
            const { reflexion, texte, appel } = allerRetour;
            assertEchoedAssistant(msgs[1], [reflexion, texte, appel], "2e appel, message n°2");
            mockAssert(msgs[2].role === "user", "Les résultats d'outils partent dans un message de rôle user");
            await verifierContenuMcp(req, appel.id, "fiche");
            return reply.text("La Fil d'Ariane (COR-103, 229 €) est fine et légère : idéale en grande voie.");
          },
        ];
      })(),
      check: ({ stdout, stderr, exitCode, requests }) => {
        t.equal(api.messageCalls(requests).length, 2, "2 appels à l'API sont attendus (tool_use, puis réponse)");
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        t.includes(stdout, "idéale en grande voie.", "La réponse finale doit être affichée sur stdout");
        t.ok(
          !stdout.includes("Je consulte la fiche"),
          "stdout ne doit contenir que la réponse finale : le texte d'un tour intermédiaire ne s'affiche pas",
        );
        t.ok(
          stderr.includes("[outil] fiche_produit") && stderr.includes("COR-103"),
          "Chaque appel d'outil doit être signalé sur stderr : « [outil] <nom> <entrée JSON> »",
          "Appelle afficherAppel / afficher_appel pour chaque bloc tool_use.",
        );
      },
    },
    {
      name: "deux tool_use dans une réponse : deux tool_result dans un seul message user, chacun avec le contenu du serveur",
      args: ["Avez-vous", "des", "cordes", "à", "Chamonix", "?"],
      mock: [
        (req) => {
          verifierRequete(req, "1er appel");
          return reply.toolUse([
            { name: APPELS.recherche.name, input: { ...APPELS.recherche.input }, id: "toolu_13_recherche" },
            { name: APPELS.stock.name, input: { ...APPELS.stock.input }, id: "toolu_13_stock" },
          ]);
        },
        async (req) => {
          verifierRequete(req, "2e appel");
          const msgs = api.messages(req);
          mockAssert(
            msgs.length === 3,
            `Les deux tool_result doivent partir dans UN SEUL message user : 3 messages attendus, ${msgs.length} reçus`,
            "Exécute tous les tool_use de la réponse, puis ajoute un seul message user avec tous les résultats.",
          );
          const types = api.blocks(msgs[2].content).map((b) => b.type);
          mockAssert(
            JSON.stringify(types) === JSON.stringify(["tool_result", "tool_result"]),
            `Le message user doit contenir exactement 2 tool_result (reçu : ${JSON.stringify(types)})`,
          );
          await verifierContenuMcp(req, "toolu_13_recherche", "recherche");
          await verifierContenuMcp(req, "toolu_13_stock", "stock");
          return reply.text("Oui : la Fil d'Ariane (COR-103) est disponible à Chamonix, 3 en stock.");
        },
      ],
      check: ({ stdout, exitCode }) => {
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        t.includes(stdout, "3 en stock.", "La réponse finale doit être affichée sur stdout");
      },
    },
    {
      name: "erreur côté serveur MCP (SKU inconnu) : tool_result avec is_error: true et le message du serveur",
      args: ["Où", "trouver", "le", "produit", "XYZ-999", "?"],
      mock: [
        () => reply.toolUse([{ name: "fiche_produit", input: { sku: "XYZ-999" }, id: "toolu_13_inconnu" }]),
        (req) => {
          const resultat = resultatPour(req, "toolu_13_inconnu");
          mockAssert(
            resultat.is_error === true,
            `Le serveur MCP a répondu isError: true : le tool_result doit porter is_error: true (reçu : ${JSON.stringify(resultat.is_error)})`,
            "Recopie l'indicateur d'erreur : is_error: resultat.isError === true (TS) / bool(resultat.is_error) (Python).",
          );
          const texte = api.toolResultText(resultat);
          mockAssert(
            texte.includes("XYZ-999") && texte.includes("rechercher_produits"),
            `Le tool_result doit transmettre le message d'erreur du serveur (qui cite le SKU et suggère rechercher_produits).\n   reçu : ${JSON.stringify(texte.slice(0, 200))}`,
          );
          return reply.text("Je ne trouve pas de produit XYZ-999 : pouvez-vous vérifier la référence ?");
        },
      ],
      check: ({ stdout, exitCode }) => {
        t.equal(exitCode, 0, "Après une erreur d'outil, l'agent continue et se termine normalement (code 0)");
        t.includes(stdout, "pouvez-vous vérifier la référence ?", "La réponse finale doit être affichée sur stdout");
      },
    },
    {
      name: `plafond : ${MAX_TOURS} appels au plus, code 4, et la connexion MCP est fermée proprement (serveur non orphelin)`,
      args: ["Comparez", "toutes", "vos", "cordes", "s'il", "vous", "plaît"],
      mock: (req, ctx) => {
        mockAssert(
          ctx.count < MAX_TOURS,
          `Requête n°${ctx.count + 1} : le plafond de ${MAX_TOURS} appels à l'API n'est pas respecté`,
          `Si la réponse n°${MAX_TOURS} demande encore des outils, arrête-toi (code 4).`,
        );
        verifierRequete(req, `appel n°${ctx.count + 1}`);
        return reply.toolUse([{ name: "verifier_stock", input: { sku: "COR-101" }, id: `toolu_13_plafond_${ctx.count}` }]);
      },
      check: ({ stderr, exitCode, requests }) => {
        t.equal(api.messageCalls(requests).length, MAX_TOURS, `Exactement ${MAX_TOURS} appels à l'API sont attendus`);
        t.equal(
          exitCode,
          4,
          "Plafond atteint : le code de sortie doit être 4",
          "Python : un sys.exit() dans le bloc async with Client(...) ressort enveloppé dans un ExceptionGroup (code 1) : renvoie le code par return.",
        );
        t.match(stderr, /plafond/i, "Un message contenant le mot « plafond » doit être affiché sur la sortie d'erreur");
        verifierFermeture(stderr, "Sortie au plafond");
      },
    },
    {
      name: "refus (stop_reason refusal) : code 3, aucun autre appel, connexion MCP fermée proprement",
      args: ["Quel", "matériel", "pour", "débuter", "?"],
      mock: [() => reply.refusal({ category: null, explanation: "Demande refusée par les classifieurs de sécurité." })],
      check: ({ stderr, exitCode, requests }) => {
        t.equal(api.messageCalls(requests).length, 1, "Après un refus, aucun autre appel ne doit partir");
        t.equal(
          exitCode,
          3,
          "Refus : le code de sortie doit être 3",
          "Teste response.stop_reason === \"refusal\". Python : renvoie le code par return, pas de sys.exit() dans le bloc async with.",
        );
        verifierFermeture(stderr, "Sortie sur refus");
      },
    },
    {
      name: "sans question : message d'usage, code 1, aucun appel à l'API",
      args: [],
      check: ({ stderr, stdout, exitCode, requests }) => {
        t.equal(requests.length, 0, "Aucune requête ne doit partir vers l'API sans question");
        t.equal(exitCode, 1, "Sans question, le code de sortie doit être 1");
        t.match(stderr + stdout, /usage/i, "Un message d'usage doit être affiché");
      },
    },
  ],
});
