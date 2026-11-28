import { MODEL_PRICES, DEFAULT_MODEL, api, defineSpec, mockAssert, reply, t, type MockContext, type RecordedRequest } from "../../platform/cli/kit.ts";

// Données plantées : un manuel reconnaissable (marqueurs au début et à la fin) et trois questions.
const MANUEL =
  "# MARQUEUR-DEBUT-MANUEL Manuel de test\n\n" +
  Array.from({ length: 40 }, (_, i) => `§ ${i + 1}. Règle interne numéro ${i + 1} : les retours se font sous 30 jours.`).join("\n") +
  "\n\nMARQUEUR-FIN-MANUEL\n";
const QUESTIONS = [
  "Peut-on retourner une corde utilisée une fois ?",
  "Combien coûte la livraison de 12 kg en Belgique ?",
  "Le ressemelage des chaussons est-il possible ?",
];
const FICHIERS = { "data/manuel.md": MANUEL, "data/questions.txt": QUESTIONS.join("\n") + "\n" };
const REPONSE = (i: number) => `RÉPONSE-${i + 1} : voir le manuel.`;

// Usage simulé : le 1er appel écrit le manuel dans le cache, les suivants le lisent.
const USAGES = [
  { input_tokens: 25, cache_creation_input_tokens: 7400, cache_read_input_tokens: 0, output_tokens: 210 },
  { input_tokens: 31, cache_creation_input_tokens: 0, cache_read_input_tokens: 7400, output_tokens: 180 },
  { input_tokens: 28, cache_creation_input_tokens: 0, cache_read_input_tokens: 7400, output_tokens: 195 },
];
// $ par million, aux tarifs du modèle par défaut (Sonnet 5.5) ; écriture du cache = 1,25 × l'entrée
const PRIX = {
  entree: MODEL_PRICES[DEFAULT_MODEL].input,
  ecritureCache: MODEL_PRICES[DEFAULT_MODEL].input * 1.25,
  lectureCache: MODEL_PRICES[DEFAULT_MODEL].cacheRead,
  sortie: MODEL_PRICES[DEFAULT_MODEL].output,
};

const estComptage = (req: RecordedRequest) => req.method === "POST" && req.path === "/v1/messages/count_tokens";
const estMessage = (req: RecordedRequest) => req.method === "POST" && req.path === "/v1/messages";

/** Blocs du system (le system DOIT être une liste de blocs pour porter cache_control). */
function blocsSystem(req: RecordedRequest, ou: string): Array<Record<string, any>> {
  const system = req.body?.system;
  mockAssert(
    Array.isArray(system),
    `${ou} : system doit être une liste de blocs texte (reçu : ${typeof system})`,
    'Seul un bloc peut porter cache_control : system: [{ type: "text", text: …, cache_control: { type: "ephemeral" } }].',
  );
  return system;
}

/**
 * Réponse du faux serveur : count_tokens, puis une réponse texte par question, avec l'usage simulé.
 * Le compteur est remis à zéro à la première requête de chaque exécution (le spec est chargé une fois pour plusieurs).
 */
function fauxServeur(opts: { verifier?: (req: RecordedRequest, numero: number) => void; delayMs?: number } = {}) {
  let numero = 0;
  return (req: RecordedRequest, ctx: MockContext) => {
    if (ctx.count === 0) numero = 0;
    if (estComptage(req)) return reply.json({ input_tokens: 7412 });
    mockAssert(estMessage(req), `Requête inattendue : ${req.method} ${req.path}`);
    const i = numero++;
    mockAssert(i < QUESTIONS.length, `Appel n°${i + 1} à /v1/messages : un seul appel par question est attendu (${QUESTIONS.length} questions)`);
    opts.verifier?.(req, i);
    return reply.text(REPONSE(i), { usage: USAGES[i], delayMs: opts.delayMs });
  };
}

/** Dernières lignes du rapport : [tokens] puis [coût]. */
function lireRapport(stdout: string) {
  const lignes = stdout.trim().split("\n");
  const [avant, derniere] = lignes.slice(-2);
  const tokens = avant?.match(/^\[tokens\] entrée=(\d+) écrits_cache=(\d+) lus_cache=(\d+) sortie=(\d+)$/);
  t.ok(
    tokens,
    `L'avant-dernière ligne de stdout doit respecter le format « [tokens] entrée=<n> écrits_cache=<n> lus_cache=<n> sortie=<n> »\n   obtenu : ${JSON.stringify(avant)}`,
  );
  const cout = derniere?.match(/^\[coût\] réel=([\d.]+)\$ sans_cache=([\d.]+)\$ économie=(-?[\d.]+)%$/);
  t.ok(
    cout,
    `La dernière ligne de stdout doit respecter le format « [coût] réel=<x>$ sans_cache=<y>$ économie=<z>% »\n   obtenu : ${JSON.stringify(derniere)}`,
  );
  return { tokens: tokens.slice(1).map(Number), cout: cout.slice(1).map(Number) };
}

/** Vérifie le rapport par rapport aux usages simulés (facteur 0,5 pour la Batch API). */
function verifierRapport(stdout: string, usages: typeof USAGES, facteur: number) {
  const somme = (cle: keyof (typeof USAGES)[number]) => usages.reduce((s, u) => s + u[cle], 0);
  const [entree, ecrits, lus, sortie] = [somme("input_tokens"), somme("cache_creation_input_tokens"), somme("cache_read_input_tokens"), somme("output_tokens")];
  const { tokens, cout } = lireRapport(stdout);
  t.equal(tokens, [entree, ecrits, lus, sortie], "[tokens] doit additionner les quatre compteurs de usage sur TOUTES les réponses", "input_tokens, cache_creation_input_tokens, cache_read_input_tokens, output_tokens.");
  const reel = ((entree * PRIX.entree + ecrits * PRIX.ecritureCache + lus * PRIX.lectureCache + sortie * PRIX.sortie) / 1e6) * facteur;
  const sansCache = (((entree + ecrits + lus) * PRIX.entree + sortie * PRIX.sortie) / 1e6) * facteur;
  t.ok(
    Math.abs(cout[0] - reel) < 1e-6,
    `Coût réel incorrect : attendu ${reel.toFixed(6)}, obtenu ${cout[0]}`,
    `réel = (entrée × ${PRIX.entree} + écrits × ${PRIX.ecritureCache} + lus × ${PRIX.lectureCache} + sortie × ${PRIX.sortie}) / 1 000 000` + (facteur !== 1 ? ", puis × 0,5 pour la Batch API" : ""),
  );
  t.ok(
    Math.abs(cout[1] - sansCache) < 1e-6,
    `Coût sans cache incorrect : attendu ${sansCache.toFixed(6)}, obtenu ${cout[1]}`,
    "Sans cache, TOUS les tokens d'entrée (entrée + écrits + lus) auraient été facturés 4 $ par million : input_tokens seul ne compte que la partie non cachée.",
  );
  const economie = (1 - reel / sansCache) * 100;
  t.ok(Math.abs(cout[2] - economie) < 0.06, `Économie incorrecte : attendu ${economie.toFixed(1)} %, obtenu ${cout[2]} %`, "économie = (1 − réel / sans_cache) × 100");
}

// ───────────── Mode --batch : un faux lot de messages ─────────────
const ID_LOT = "msgbatch_08_test";
function objetLot(statut: "in_progress" | "ended", nb: number, ctx: MockContext) {
  return {
    id: ID_LOT,
    type: "message_batch",
    processing_status: statut,
    request_counts: { processing: statut === "ended" ? 0 : nb, succeeded: statut === "ended" ? nb : 0, errored: 0, canceled: 0, expired: 0 },
    created_at: "2026-11-28T08:00:00Z",
    expires_at: "2026-11-29T08:00:00Z",
    ended_at: statut === "ended" ? "2026-11-28T08:03:00Z" : null,
    archived_at: null,
    cancel_initiated_at: null,
    results_url: statut === "ended" ? `${ctx.baseUrl}/v1/messages/batches/${ID_LOT}/results` : null,
  };
}

export default defineSpec({
  tests: [
    {
      name: "count_tokens : un seul appel, avant la première question, avec le même modèle et le même system",
      // Les vraies données : data/manuel.md et les 10 questions de data/questions.txt.
      mock: (req) => {
        if (estComptage(req)) return reply.json({ input_tokens: 7412 });
        mockAssert(estMessage(req), `Requête inattendue : ${req.method} ${req.path}`);
        return reply.text("Réponse.");
      },
      check: ({ requests, stdout, exitCode }) => {
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        const comptages = requests.filter(estComptage);
        const messages = api.messageCalls(requests);
        t.equal(comptages.length, 1, "Un seul appel à count_tokens est attendu (POST /v1/messages/count_tokens)", "client.messages.countTokens / client.messages.count_tokens, une fois, avant la boucle.");
        t.equal(messages.length, 10, "Un appel à /v1/messages par question de data/questions.txt (10 questions) est attendu");
        t.ok(comptages[0].index < messages[0].index, "count_tokens doit partir AVANT la première question : on estime, puis on envoie");
        t.equal(comptages[0].body?.model, DEFAULT_MODEL, "count_tokens doit utiliser le modèle des appels : le comptage dépend du modèle");
        t.equal(
          api.system(comptages[0]),
          api.system(messages[0]),
          "count_tokens doit compter le même system (instructions et manuel) que les appels",
          "Passe la même constante SYSTEM aux deux.",
        );
        t.ok(api.system(messages[0]).includes("Manuel du service client et des opérations"), "Le system doit contenir le manuel de data/manuel.md");
        const estimation = stdout.split("\n").find((l) => l.startsWith("[estimation]"));
        t.ok(estimation, "Une ligne commençant par « [estimation] » doit être affichée sur stdout");
        t.ok(estimation.includes("7412"), `La ligne [estimation] doit reprendre input_tokens renvoyé par count_tokens (7412)\n   obtenu : ${JSON.stringify(estimation)}`);
      },
    },
    {
      name: "cache_control est posé sur le bloc qui contient le manuel, le dernier du system",
      files: FICHIERS,
      mock: fauxServeur({
        verifier: (req, i) => {
          const blocs = blocsSystem(req, `Appel n°${i + 1}`);
          const indice = blocs.findIndex((b) => typeof b.text === "string" && b.text.includes("MARQUEUR-DEBUT-MANUEL"));
          mockAssert(indice >= 0, "Aucun bloc du system ne contient le manuel (data/manuel.md)");
          const bloc = blocs[indice];
          mockAssert(bloc.text.includes("MARQUEUR-FIN-MANUEL"), "Le manuel doit être placé EN ENTIER dans un seul bloc du system");
          mockAssert(
            bloc.cache_control?.type === "ephemeral",
            `Le bloc qui contient le manuel doit porter cache_control: { type: "ephemeral" } (reçu : ${JSON.stringify(bloc.cache_control)})`,
            "Le point de cache se pose sur le dernier bloc du préfixe à réutiliser : tout ce qui le précède est mis en cache.",
          );
          mockAssert(
            indice === blocs.length - 1,
            `Le bloc du manuel doit être le DERNIER bloc du system (il est en position ${indice + 1} sur ${blocs.length})`,
            "Ce qui suit le point de cache n'est pas mis en cache : place le manuel en dernier.",
          );
          mockAssert(
            req.body.cache_control === undefined,
            "Pas de cache_control à la racine de la requête : il placerait le point de cache APRÈS la question, qui change à chaque appel",
            "Le cache automatique convient à une conversation qui s'allonge, pas à un préfixe commun suivi d'une question unique.",
          );
        },
      }),
      check: ({ exitCode, requests }) => {
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        t.equal(api.messageCalls(requests).length, QUESTIONS.length, "Un appel par question est attendu");
      },
    },
    {
      name: "préfixe stable : system identique octet pour octet, chaque question seule dans le message user, aucune dans le system",
      files: FICHIERS,
      mock: (() => {
        let premier = "";
        return fauxServeur({
          verifier: (req, i) => {
            const system = JSON.stringify(req.body.system);
            if (i === 0) premier = system;
            mockAssert(
              system === premier,
              `Appel n°${i + 1} : le system diffère de celui du 1er appel, le cache ne sera jamais lu`,
              "Construis le system une seule fois, sans date, sans identifiant, sans numéro de question.",
            );
            const texteSystem = api.system(req);
            for (const question of QUESTIONS) {
              mockAssert(
                !texteSystem.includes(question),
                `Appel n°${i + 1} : une question se trouve dans le system (« ${question} »)`,
                "La question va dans le message user : le system ne contient que ce qui est commun à toutes les questions.",
              );
            }
            const msgs = api.messages(req);
            mockAssert(
              msgs.length === 1 && msgs[0].role === "user" && api.text(msgs[0].content).trim() === QUESTIONS[i],
              `Appel n°${i + 1} : un seul message user est attendu, contenant la question n°${i + 1} telle quelle.\n   attendu : ${JSON.stringify(QUESTIONS[i])}\n   reçu    : ${JSON.stringify(msgs).slice(0, 200)}`,
              "Les questions sont indépendantes : pas d'historique, une question par appel, dans l'ordre du fichier.",
            );
            mockAssert(req.body.model === DEFAULT_MODEL, `Appel n°${i + 1} : le modèle doit être "${DEFAULT_MODEL}" (le cache est propre à chaque modèle)`);
          },
        });
      })(),
      check: ({ stdout, exitCode }) => {
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        const positions = QUESTIONS.map((_, i) => stdout.indexOf(REPONSE(i)));
        t.ok(positions.every((p) => p >= 0), "La réponse de chaque question doit être affichée sur stdout");
        t.ok(positions.every((p, i) => i === 0 || p > positions[i - 1]), "Les réponses doivent être affichées dans l'ordre des questions");
      },
    },
    {
      name: "rapport de coût exact : cache écrit au 1er appel, lu ensuite (tokens, coût réel, sans cache, économie)",
      files: FICHIERS,
      mock: fauxServeur(),
      check: ({ stdout, exitCode }) => {
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        verifierRapport(stdout, USAGES, 1);
      },
    },
    {
      name: "appels séquentiels : chaque question attend la réponse précédente (sinon aucune lecture de cache)",
      files: FICHIERS,
      mock: fauxServeur({ delayMs: 250 }),
      check: ({ requests, exitCode }) => {
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        const appels = api.messageCalls(requests);
        for (let i = 1; i < appels.length; i++) {
          t.ok(
            appels[i].at >= appels[i - 1].at + 200,
            `La question n°${i + 1} est partie ${appels[i].at - appels[i - 1].at} ms après la n°${i}, avant sa réponse (250 ms)`,
            "Une entrée de cache n'est lisible qu'après le début de la réponse qui l'écrit : envoie les questions une par une (pas de Promise.all / gather).",
          );
        }
      },
    },
    {
      name: "--batch : un lot avec un custom_id par question, résultats rangés par custom_id, échec signalé, coûts à 50 %",
      args: ["--batch"],
      env: { POLL_INTERVAL_MS: "20" },
      files: FICHIERS,
      timeoutMs: 30_000,
      mock: (() => {
        let questionsParId = new Map<string, number>();
        let sondages = 0;
        return (req, ctx) => {
          if (ctx.count === 0) {
            questionsParId = new Map();
            sondages = 0;
          }
          if (estComptage(req)) return reply.json({ input_tokens: 7412 });
          if (req.method === "POST" && req.path === "/v1/messages/batches") {
            const demandes: Array<Record<string, any>> = req.body?.requests ?? [];
            mockAssert(demandes.length === QUESTIONS.length, `Le lot doit contenir une requête par question (${QUESTIONS.length}), reçu ${demandes.length}`);
            const ids = demandes.map((d) => d.custom_id);
            mockAssert(new Set(ids).size === ids.length && ids.every((id) => typeof id === "string" && id), `Chaque requête du lot doit avoir un custom_id unique (reçu : ${JSON.stringify(ids)})`);
            const systemes = new Set(demandes.map((d) => JSON.stringify(d.params?.system)));
            mockAssert(systemes.size === 1, "Toutes les requêtes du lot doivent partager exactement le même system (le préfixe mis en cache)");
            const blocs = demandes[0].params?.system;
            mockAssert(
              Array.isArray(blocs) && blocs.at(-1)?.cache_control?.type === "ephemeral" && String(blocs.at(-1)?.text).includes("MARQUEUR-DEBUT-MANUEL"),
              "Dans le lot aussi, le dernier bloc du system contient le manuel et porte cache_control",
              "Réutilise les mêmes paramètres qu'en mode normal.",
            );
            questionsParId = new Map(
              demandes.map((d) => {
                const texte = api.text(d.params?.messages?.[0]?.content).trim();
                const i = QUESTIONS.indexOf(texte);
                mockAssert(i >= 0 && d.params?.messages?.length === 1, `Requête ${d.custom_id} : un seul message user, contenant une question du fichier (reçu : ${JSON.stringify(d.params?.messages).slice(0, 160)})`);
                return [d.custom_id, i] as [string, number];
              }),
            );
            return reply.json(objetLot("in_progress", QUESTIONS.length, ctx));
          }
          if (req.method === "GET" && req.path === `/v1/messages/batches/${ID_LOT}`) {
            sondages++;
            return reply.json(objetLot(sondages >= 2 ? "ended" : "in_progress", QUESTIONS.length, ctx));
          }
          if (req.method === "GET" && req.path === `/v1/messages/batches/${ID_LOT}/results`) {
            // Ordre inverse de la soumission : les résultats d'un lot arrivent dans n'importe quel ordre.
            // La dernière question échoue (errored) : elle n'a pas de message, donc pas d'usage.
            const lignes = [...questionsParId.entries()].reverse().map(([custom_id, i]) =>
              i === QUESTIONS.length - 1
                ? JSON.stringify({ custom_id, result: { type: "errored", error: { type: "error", error: { type: "api_error", message: "Erreur interne." } } } })
                : JSON.stringify({
                custom_id,
                result: {
                  type: "succeeded",
                  message: {
                    id: `msg_lot_${i}`,
                    type: "message",
                    role: "assistant",
                    model: DEFAULT_MODEL,
                    content: [{ type: "text", text: REPONSE(i) }],
                    stop_reason: "end_turn",
                    stop_sequence: null,
                    usage: USAGES[i],
                  },
                },
              }),
            );
            return reply.raw(lignes.join("\n") + "\n", "application/binary");
          }
          mockAssert(
            false,
            `Requête inattendue en mode --batch : ${req.method} ${req.path}`,
            "En mode --batch, les questions partent toutes dans le lot (POST /v1/messages/batches), aucune sur POST /v1/messages.",
          );
          return reply.text("");
        };
      })(),
      check: ({ requests, stdout, exitCode }) => {
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        t.equal(api.messageCalls(requests).length, 0, "En mode --batch, aucun appel à POST /v1/messages : tout passe par le lot");
        t.ok(
          requests.some((r) => r.method === "GET" && r.path === `/v1/messages/batches/${ID_LOT}`),
          "Le programme doit sonder l'état du lot (client.messages.batches.retrieve) jusqu'à processing_status = \"ended\"",
        );
        const positions = [stdout.indexOf(REPONSE(0)), stdout.indexOf(REPONSE(1)), stdout.indexOf("(pas de réponse : errored)")];
        t.ok(positions[0] >= 0 && positions[1] >= 0, "La réponse de chaque question réussie du lot doit être affichée sur stdout");
        t.ok(
          positions[2] >= 0,
          "Un résultat de lot qui n'est pas « succeeded » doit être signalé : « (pas de réponse : errored) »",
          "result.type vaut succeeded, errored, canceled ou expired : seul succeeded porte un message.",
        );
        t.ok(
          positions.every((p, i) => i === 0 || p > positions[i - 1]),
          "Les réponses doivent être affichées dans l'ordre des QUESTIONS, pas dans l'ordre d'arrivée des résultats",
          "Range les résultats par custom_id, puis parcours les questions dans l'ordre.",
        );
        verifierRapport(stdout, USAGES.slice(0, 2), 0.5);
      },
    },
  ],
});
