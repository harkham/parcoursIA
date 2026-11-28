import { DEFAULT_MODEL, MODEL_PRICES, api, block, defineSpec, mockAssert, reply, t } from "../../platform/cli/kit.ts";

const QUESTION = "Quelle est la meilleure saison pour gravir le mont Blanc ?";
const REPONSE = "La meilleure période va de mi-juin à mi-septembre, quand les conditions sont les plus stables.";

export default defineSpec({
  tests: [
    {
      name: "envoie la question au bon modèle, comme unique message user",
      args: QUESTION.split(" "),
      mock: [
        (req) => {
          mockAssert(req.path === "/v1/messages", `Appel attendu sur /v1/messages, reçu ${req.path}`);
          mockAssert(
            req.body.model in MODEL_PRICES,
            `Le modèle doit être un modèle 5.5 : ${Object.keys(MODEL_PRICES).join(", ")} (reçu : ${JSON.stringify(req.body.model)})`,
            `Utilise la constante MODEL fournie (${DEFAULT_MODEL} par défaut).`,
          );
          mockAssert(
            Number.isInteger(req.body.max_tokens) && req.body.max_tokens > 0,
            "max_tokens doit être un entier positif",
          );
          const msgs = api.messages(req);
          mockAssert(msgs.length === 1 && msgs[0].role === "user", "Il faut envoyer exactement un message, de rôle user");
          mockAssert(
            api.text(msgs[0].content).trim() === QUESTION,
            `Le message doit contenir la question complète (tous les arguments joints par des espaces).\n   attendu : ${JSON.stringify(QUESTION)}\n   reçu    : ${JSON.stringify(api.text(msgs[0].content))}`,
          );
          return reply.text(REPONSE);
        },
      ],
      check: ({ stdout, exitCode }) => {
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        t.includes(stdout, REPONSE, "La réponse de Claude doit être affichée");
      },
    },
    {
      name: "affiche les tokens et le coût au bon format",
      args: ["Combien", "pèse", "une", "corde", "de", "60", "m", "?"],
      mock: [() => reply.text("Environ 3,6 kg.", { usage: { input_tokens: 1250, output_tokens: 840 } })],
      check: ({ stdout, requests }) => {
        const lines = stdout.trim().split("\n");
        const last = lines[lines.length - 1];
        const m = last.match(/^\[tokens\] entrée=(\d+) sortie=(\d+) coût=([\d.]+)\$$/);
        t.ok(
          m,
          `La dernière ligne doit respecter le format exact « [tokens] entrée=<n> sortie=<n> coût=<x>$ »\n   obtenu : ${JSON.stringify(last)}`,
        );
        t.equal(Number(m[1]), 1250, "entrée= doit reprendre usage.input_tokens");
        t.equal(Number(m[2]), 840, "sortie= doit reprendre usage.output_tokens");
        const model = String(requests[0]?.body?.model);
        const prix = MODEL_PRICES[model] ?? MODEL_PRICES[DEFAULT_MODEL];
        const expected = (1250 * prix.input + 840 * prix.output) / 1_000_000; // Sonnet 5.5 : 0.0109
        t.ok(
          Math.abs(Number(m[3]) - expected) < 1e-6,
          `Coût incorrect pour ${model} : attendu ${expected.toFixed(6)}, obtenu ${m[3]}`,
          `coût = input_tokens × ${prix.input} / 1 000 000 + output_tokens × ${prix.output} / 1 000 000 (tarifs de ${model})`,
        );
      },
    },
    {
      name: "affiche tous les blocs text et ignore les blocs thinking",
      args: ["Explique", "le", "nœud", "de", "huit"],
      mock: [
        () =>
          reply.message({
            content: [
              block.thinking("RAISONNEMENT-INTERNE-NE-PAS-AFFICHER"),
              block.text("Le nœud de huit sert à s'encorder."),
              block.text("On le contrôle toujours avant de grimper."),
            ],
            stop_reason: "end_turn",
          }),
      ],
      check: ({ stdout }) => {
        t.includes(stdout, "Le nœud de huit sert à s'encorder.", "Le premier bloc text doit être affiché");
        t.includes(
          stdout,
          "On le contrôle toujours avant de grimper.",
          "Le second bloc text doit aussi être affiché",
          "Parcours TOUS les blocs de response.content, pas seulement le premier.",
        );
        t.ok(
          !stdout.includes("RAISONNEMENT-INTERNE"),
          "Le contenu des blocs thinking ne doit pas être affiché",
          "Filtre les blocs avec block.type === \"text\".",
        );
      },
    },
    {
      name: "sans question : message d'usage, code de sortie ≠ 0, aucun appel API",
      args: [],
      // Pas de mock : toute requête vers l'API fera échouer le test.
      check: ({ exitCode, stdout, stderr, requests }) => {
        t.equal(requests.length, 0, "Aucune requête ne doit partir vers l'API sans question");
        t.ok(exitCode !== 0, `Le code de sortie doit être différent de 0 (obtenu : ${exitCode})`);
        t.match(stderr + stdout, /usage/i, "Un message d'usage doit être affiché");
      },
    },
  ],
});
