/**
 * Tests du module 04 : conseiller vendeur en chat (stdin), réponses streamées, historique.
 *
 * Mode piloté : chaque test lance le programme, lui écrit des lignes sur stdin et attend
 * la fin de chaque réponse, signalée par la ligne « [tokens] … » (ou par « [refus] » / « [erreur] »
 * sur stderr). Le faux serveur découpe automatiquement ses réponses en événements SSE quand
 * la requête porte stream: true.
 */
import fs from "node:fs";
import {
  DEFAULT_MODEL,
  MODEL_PRICES,
  api,
  assertEchoedAssistant,
  block,
  defineSpec,
  mockAssert,
  reply,
  t,
  type ProgramHandle,
  type RecordedRequest,
} from "../../platform/cli/kit.ts";

const CATALOGUE = JSON.parse(
  fs.readFileSync(new URL("../../exercises/04-conseiller-chat/data/catalogue.json", import.meta.url), "utf8"),
) as { produits: Array<{ sku: string }> };
const SKUS = CATALOGUE.produits.map((p) => p.sku);

// ───────────────────────────── Attentes en mode piloté ─────────────────────────────

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Attend qu'une condition devienne vraie. Échoue vite si le programme s'arrête ou signale une erreur inattendue. */
async function attendre(
  app: ProgramHandle,
  condition: () => boolean,
  quoi: string,
  indice: string,
  opts: { erreursAttendues?: boolean; echecSi?: () => boolean; delaiMs?: number } = {},
) {
  let termine = false;
  void app.exited.then(() => (termine = true));
  const debut = Date.now();
  for (;;) {
    if (condition()) return;
    if ((!opts.erreursAttendues && /\[(erreur|refus)\]/.test(app.stderr())) || opts.echecSi?.()) {
      t.fail(`Le programme a signalé une erreur en attendant ${quoi}.`, "Regarde la sortie d'erreur ci-dessous : la requête a peut-être été refusée par le faux serveur.");
    }
    if (termine) {
      await pause(50); // laisse arriver les dernières sorties
      if (condition()) return;
      t.fail(`Le programme s'est arrêté avant ${quoi}.`, "Regarde la sortie d'erreur ci-dessous : exception, TODO restant, boucle de lecture qui se termine trop tôt ?");
    }
    if (Date.now() - debut > (opts.delaiMs ?? 8000)) t.fail(`Délai dépassé en attendant ${quoi}.`, indice);
    await pause(25);
  }
}

const LIGNE_TOKENS = /^\[tokens\] entrée=(\d+) sortie=(\d+) coût=([\d.]+)\$ cumul=([\d.]+)\$\s*$/gm;
const lignesTokens = (app: ProgramHandle) => [...app.stdout().matchAll(/^\[tokens\].*$/gm)];

/** Attend la n-ième ligne [tokens] (stdout est cumulé depuis le lancement). */
function attendreReponse(app: ProgramHandle, n: number) {
  return attendre(
    app,
    () => lignesTokens(app).length >= n,
    `la fin de la réponse n°${n} (ligne « [tokens] … » n°${n})`,
    "Après chaque réponse, affiche sur sa propre ligne : [tokens] entrée=… sortie=… coût=…$ cumul=…$",
  );
}

/** Pose une question et attend la fin de la réponse. */
async function demander(app: ProgramHandle, question: string, n: number) {
  app.writeLine(question);
  await attendreReponse(app, n);
}

async function reinitialiser(app: ProgramHandle) {
  const avant = (app.stdout().match(/nouvelle conversation/gi) ?? []).length;
  app.writeLine("/reset");
  await attendre(
    app,
    () => (app.stdout().match(/nouvelle conversation/gi) ?? []).length > avant,
    "la confirmation de /reset",
    "Après /reset, affiche une ligne qui contient « nouvelle conversation ».",
  );
}

/** Invariants de chaque requête du chat. */
function verifierRequete(req: RecordedRequest, ou: string) {
  mockAssert(
    req.body.model === DEFAULT_MODEL,
    `${ou} : le modèle doit être "${DEFAULT_MODEL}" (reçu : ${JSON.stringify(req.body.model)})`,
    "Utilise la constante MODEL fournie : les tests tournent sans CLAUDE_MODEL, donc avec le modèle par défaut.",
  );
  mockAssert(
    req.body.stream === true,
    `${ou} : la requête doit être streamée (stream: true)`,
    "TS : client.messages.stream({...}). Python : with client.messages.stream(...) as stream.",
  );
  mockAssert(Number.isInteger(req.body.max_tokens) && req.body.max_tokens > 0, `${ou} : max_tokens doit être un entier positif`);
}

// ───────────────────────────── Réponses simulées ─────────────────────────────

const R1 =
  "Pour débuter en salle, je vous conseille le Baudrier Salève (BAU-101, 59,90 €) : confortable et très simple à régler.\n\n" +
  "Côté chaussons, les Granit débutant (CHS-101, 79,00 €) pardonnent les pieds encore maladroits. " +
  "Et n'oubliez pas : l'assurage s'apprend avec un encadrant, en salle ou en club.";
const R2 = "En 70 m, la Fil d'Ariane 9,2 mm (COR-103, 229,00 €) est légère et traitée gaine et âme : idéale pour la grande voie.";

// Blocs créés une fois (ids et signatures stables) : ils servent à la réponse simulée ET à la vérification.
const HIST = {
  a1: [block.thinking(), block.text("Pour la salle, un baudrier confortable comme le Salève (BAU-101) suffit largement.")],
  a2: [block.thinking(), block.text("Pour des voies de 30 m en falaise, prenez une corde de 60 m : l'Arête 9,8 mm (COR-101, 169,00 €).")],
};
const PANNE = {
  a1: [block.thinking(), block.text("Le casque Plume (CAS-102, 99,00 €) est le plus léger de notre gamme.")],
};
const QUESTIONS = ["Je débute en salle, quel baudrier ?", "Et pour la falaise, quelle corde ?", "Et un casque, c'est utile ?"];

/** Flux SSE coupé par une erreur après quelques mots, comme lors d'une surcharge en pleine génération. */
function fluxCoupe(texte: string): string {
  const ev = (type: string, data: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
  return (
    ev("message_start", {
      message: {
        id: "msg_mock_coupe",
        type: "message",
        role: "assistant",
        model: DEFAULT_MODEL,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 1800, output_tokens: 1 },
      },
    }) +
    ev("content_block_start", { index: 0, content_block: { type: "thinking", thinking: "", signature: "" } }) +
    ev("content_block_delta", { index: 0, delta: { type: "signature_delta", signature: "mock-signature-coupe" } }) +
    ev("content_block_stop", { index: 0 }) +
    ev("content_block_start", { index: 1, content_block: { type: "text", text: "" } }) +
    ev("content_block_delta", { index: 1, delta: { type: "text_delta", text: texte } }) +
    ev("error", { error: { type: "overloaded_error", message: "Overloaded" } })
  );
}

// État partagé entre les handlers d'un même test (remis à zéro par le premier handler :
// le module de spec est chargé une seule fois pour les runs TS et Python).
let messagesPrecedents: string[] = [];

// ───────────────────────────── Les tests ─────────────────────────────

export default defineSpec({
  tests: [
    {
      name: "envoie la question en streaming (stream: true), avec le catalogue dans le system",
      mock: [
        (req) => {
          verifierRequete(req, "1re requête");
          const system = api.system(req);
          const absents = SKUS.filter((sku) => !system.includes(sku));
          mockAssert(
            absents.length === 0,
            `Le system doit contenir tout le catalogue (${SKUS.length} produits). SKU absents : ${absents.slice(0, 5).join(", ")}${absents.length > 5 ? "…" : ""}`,
            "SYSTEM = consignes + catalogueEnTexte(chargerCatalogue(\"data/catalogue.json\")) entre balises <catalogue>.",
          );
          const msgs = api.messages(req);
          mockAssert(
            msgs.length === 1 && msgs[0].role === "user" && api.text(msgs[0].content).trim() === QUESTIONS[0],
            `La 1re requête doit contenir un seul message user : la ligne saisie.\n   reçu : ${JSON.stringify(msgs).slice(0, 200)}`,
          );
          return reply.text(R1);
        },
      ],
      drive: async ({ start, requests }) => {
        const app = start();
        await demander(app, QUESTIONS[0], 1);
        t.equal(api.messageCalls(requests).length, 1, "Une question = une requête");
      },
    },
    {
      name: "affiche le texte streamé en entier, puis la ligne de consommation avec le coût et le cumul",
      mock: [
        () => reply.text(R1, { usage: { input_tokens: 2400, output_tokens: 180 } }),
        () => reply.text(R2, { usage: { input_tokens: 2650, output_tokens: 90 } }),
      ],
      drive: async ({ start }) => {
        const app = start();
        await demander(app, "Je débute en salle, que me conseillez-vous ?", 1);
        await demander(app, "Et une corde de 70 m ?", 2);
        const sortie = app.stdout();
        t.includes(sortie, R1, "La 1re réponse doit être affichée en entier", "Écris chaque morceau reçu (événement text / text_stream), sans en sauter.");
        t.includes(sortie, R2, "La 2e réponse doit être affichée en entier");
        t.ok(sortie.indexOf(R1) < lignesTokens(app)[0].index!, "La ligne [tokens] doit venir APRÈS le texte de la réponse");
        const lignes = [...sortie.matchAll(LIGNE_TOKENS)];
        t.equal(lignes.length, 2, "Il faut une ligne « [tokens] entrée=<n> sortie=<n> coût=<x>$ cumul=<x>$ » par réponse, au format exact", "Utilise afficherConsommation(message.usage), fourni.");
        const [l1, l2] = lignes;
        t.equal([Number(l1[1]), Number(l1[2])], [2400, 180], "1re ligne : entrée et sortie doivent reprendre usage.input_tokens et usage.output_tokens", "Prends l'usage du message final (finalMessage / get_final_message).");
        t.equal([Number(l2[1]), Number(l2[2])], [2650, 90], "2e ligne : entrée et sortie doivent reprendre l'usage du 2e message");
        // Tarifs du modèle par défaut (les tests tournent sans CLAUDE_MODEL). Sonnet 5.5 : 0.006600, 0.006200, cumul 0.012800.
        const prix = MODEL_PRICES[DEFAULT_MODEL];
        const cout1 = (2400 * prix.input + 180 * prix.output) / 1_000_000;
        const cout2 = (2650 * prix.input + 90 * prix.output) / 1_000_000;
        t.ok(
          Math.abs(Number(l1[3]) - cout1) < 1e-6 && Math.abs(Number(l2[3]) - cout2) < 1e-6,
          `Coût par tour incorrect pour ${DEFAULT_MODEL} (attendu ${cout1.toFixed(6)} puis ${cout2.toFixed(6)}, obtenu ${l1[3]} puis ${l2[3]})`,
          `coût = input_tokens × ${prix.input} / 1 000 000 + output_tokens × ${prix.output} / 1 000 000 (tarifs de ${DEFAULT_MODEL}, via la table fournie)`,
        );
        t.ok(
          Math.abs(Number(l2[4]) - (cout1 + cout2)) < 1e-6,
          `Le cumul doit additionner les coûts des tours (attendu ${(cout1 + cout2).toFixed(6)}, obtenu ${l2[4]})`,
        );
      },
    },
    {
      name: "l'historique grossit : chaque requête reprend la précédente, avec la réponse complète de l'assistant (thinking compris)",
      mock: [
        (req) => {
          verifierRequete(req, "1re requête");
          messagesPrecedents = [];
          const msgs = api.messages(req);
          mockAssert(msgs.length === 1, `1re requête : un seul message attendu (reçu : ${msgs.length})`);
          messagesPrecedents = msgs.map((m) => JSON.stringify(m));
          return reply.message({ content: HIST.a1, stop_reason: "end_turn" });
        },
        (req) => {
          verifierRequete(req, "2e requête");
          const msgs = api.messages(req);
          mockAssert(
            msgs.length === 3,
            `2e requête : 3 messages attendus (question 1, réponse 1, question 2), reçu ${msgs.length} (${msgs.map((m) => m.role).join(", ")})`,
            "L'API est sans état : renvoie tout l'historique à chaque tour, en ajoutant la réponse de l'assistant puis la nouvelle question.",
          );
          mockAssert(
            JSON.stringify(msgs.slice(0, 1).map((m) => JSON.stringify(m))) === JSON.stringify(messagesPrecedents),
            "2e requête : le début de l'historique doit être identique à la requête précédente",
            "On ajoute à la fin, on ne réécrit jamais un message déjà envoyé.",
          );
          assertEchoedAssistant(msgs[1], HIST.a1, "2e requête");
          mockAssert(msgs[2].role === "user" && api.text(msgs[2].content).trim() === QUESTIONS[1], "2e requête : le dernier message doit être la nouvelle question (role user)");
          messagesPrecedents = msgs.map((m) => JSON.stringify(m));
          return reply.message({ content: HIST.a2, stop_reason: "end_turn" });
        },
        (req) => {
          verifierRequete(req, "3e requête");
          const msgs = api.messages(req);
          mockAssert(msgs.length === 5, `3e requête : 5 messages attendus, reçu ${msgs.length} (${msgs.map((m) => m.role).join(", ")})`);
          mockAssert(
            JSON.stringify(msgs.slice(0, 3).map((m) => JSON.stringify(m))) === JSON.stringify(messagesPrecedents),
            "3e requête : les messages de la 2e requête doivent former le début de la 3e, à l'identique",
            "On ajoute à la fin, on ne réécrit jamais un message déjà envoyé.",
          );
          assertEchoedAssistant(msgs[3], HIST.a2, "3e requête");
          mockAssert(msgs[4].role === "user" && api.text(msgs[4].content).trim() === QUESTIONS[2], "3e requête : le dernier message doit être la nouvelle question (role user)");
          return reply.text("Oui, indispensable en falaise : le casque Bergerie (CAS-101, 49,00 €) est un bon début.");
        },
      ],
      drive: async ({ start }) => {
        const app = start();
        for (let i = 0; i < 3; i++) await demander(app, QUESTIONS[i], i + 1);
      },
    },
    {
      name: "le system est identique d'un tour à l'autre, même après /reset",
      mock: (_req, ctx) => reply.text(`Réponse simulée n°${ctx.count + 1}.`),
      drive: async ({ start, requests }) => {
        const app = start();
        await demander(app, QUESTIONS[0], 1);
        await demander(app, QUESTIONS[1], 2);
        await reinitialiser(app);
        await demander(app, QUESTIONS[2], 3);
        const systems = api.messageCalls(requests).map((r) => JSON.stringify(r.body.system ?? null));
        t.equal(systems.length, 3, "3 questions = 3 requêtes (/reset n'appelle pas l'API)");
        t.ok(api.system(api.messageCalls(requests)[0]).trim().length > 0, "Le system prompt ne doit pas être vide");
        t.ok(
          systems.every((s) => s === systems[0]),
          "Le system doit être strictement identique à chaque requête",
          "Construis SYSTEM une seule fois au démarrage, sans date, compteur ni historique dedans.",
        );
      },
    },
    {
      name: "après /reset, la requête suivante ne contient plus que la nouvelle question",
      mock: (_req, ctx) => reply.text(`Réponse simulée n°${ctx.count + 1}.`),
      drive: async ({ start, requests }) => {
        const app = start();
        await demander(app, QUESTIONS[0], 1);
        await demander(app, QUESTIONS[1], 2);
        await reinitialiser(app);
        await demander(app, "Bonjour, je cherche une tente pour deux.", 3);
        const appels = api.messageCalls(requests);
        t.equal(appels.length, 3, "/reset ne doit pas appeler l'API");
        const msgs = api.messages(appels[2]);
        t.equal(
          msgs.map((m) => m.role),
          ["user"],
          "Après /reset, la requête suivante ne doit contenir qu'un seul message user",
          "/reset = historique vide : la conversation repart de zéro.",
        );
        t.equal(api.text(msgs[0].content).trim(), "Bonjour, je cherche une tente pour deux.", "Ce message doit être la nouvelle question");
      },
    },
    {
      name: "/quit termine le programme avec le code 0, et une ligne vide n'appelle pas l'API",
      mock: (_req, ctx) => reply.text(`Réponse simulée n°${ctx.count + 1}.`),
      drive: async ({ start, requests }) => {
        const app = start();
        await demander(app, QUESTIONS[0], 1);
        app.writeLine("");
        app.writeLine("/quit"); // sans fermer stdin : c'est bien /quit qui doit arrêter le programme
        const code = await Promise.race([app.exited, pause(6000).then(() => "délai" as const)]);
        t.ok(code !== "délai", "Le programme doit s'arrêter après /quit, sans attendre la fin de l'entrée standard");
        t.equal(code, 0, "Après /quit, le code de sortie doit être 0");
        t.equal(api.messageCalls(requests).length, 1, "Ni la ligne vide ni /quit ne doivent appeler l'API");
      },
    },
    {
      name: "un refus ou une erreur en plein flux est signalé, n'arrête pas le chat et ne reste pas dans l'historique",
      mock: [
        () => reply.message({ content: PANNE.a1, stop_reason: "end_turn" }),
        () => reply.refusal({ explanation: "Demande refusée par les classifieurs de sécurité." }),
        () => reply.raw(fluxCoupe("Je regarde le catalogue pour vous, un inst"), "text/event-stream"),
        (req) => {
          verifierRequete(req, "4e requête");
          const msgs = api.messages(req);
          mockAssert(
            msgs.length === 3,
            `4e requête : l'historique doit contenir 3 messages (question 1, réponse 1, question 4), reçu ${msgs.length} (${msgs.map((m) => m.role).join(", ")})`,
            "Après un refus ou une erreur, retire la question de l'historique : n'y laisse ni question sans réponse, ni réponse vide ou incomplète.",
          );
          assertEchoedAssistant(msgs[1], PANNE.a1, "4e requête");
          mockAssert(api.text(msgs[2].content).trim() === "Merci, et des dégaines ?", "4e requête : le dernier message doit être la 4e question");
          return reply.text("Le lot de 6 dégaines Éclair (MOU-102, 84,00 €) est parfait pour commencer.");
        },
      ],
      drive: async ({ start }) => {
        const app = start();
        await demander(app, "Quel casque est le plus léger ?", 1);

        app.writeLine("Question qui sera refusée");
        await attendre(app, () => app.stderr().includes("[refus]"), "le message [refus]", "Sur stop_reason \"refusal\", écris sur stderr une ligne qui commence par [refus].", {
          erreursAttendues: true,
        });

        app.writeLine("Question dont le flux sera coupé");
        await attendre(app, () => app.stderr().includes("[erreur]"), "le message [erreur]", "Une erreur de l'API, même en plein flux, s'attrape (Anthropic.APIError / anthropic.APIError) : écris sur stderr une ligne qui commence par [erreur].", {
          erreursAttendues: true,
        });
        t.includes(app.stdout(), "Je regarde le catalogue pour vous, un inst", "Le début de réponse reçu avant l'erreur doit avoir été affiché au fil de l'eau");

        const signalements = () => (app.stderr().match(/\[(erreur|refus)\]/g) ?? []).length;
        const avant = signalements();
        app.writeLine("Merci, et des dégaines ?");
        await attendre(app, () => lignesTokens(app).length >= 2, "la réponse à la 4e question", "Le chat doit continuer après un refus ou une erreur.", {
          erreursAttendues: true,
          echecSi: () => signalements() > avant, // la 4e requête a été refusée par le faux serveur
        });
        t.equal(lignesTokens(app).length, 2, "Seules les réponses complètes ont une ligne [tokens] (pas le refus, pas le flux coupé)");
      },
    },
  ],
});
