import { DEFAULT_MODEL, api, block, defineSpec, mockAssert, reply, t } from "../../platform/cli/kit.ts";

// Un ticket écrit pour les tests (injecté dans data/tickets/), avec des phrases faciles à repérer.
const CHEMIN = "data/tickets/test-semelle.txt";
const TICKET = `Ticket : SAV-99001
Reçu le : vendredi 27 novembre 2026, 14 h 03
Canal : mail
De : Pauline Girard <pauline.girard@exemple.example>
Commande : CMD-1199
Objet : Semelle décollée

Bonjour,

La semelle de ma chaussure droite (chaussures de randonnée Sentier, pointure 39) se décolle à l'avant après seulement deux sorties. Je voudrais un échange, si possible avant les vacances de Noël.

Pauline Girard
`;
const AVEC_TICKET = { files: { [CHEMIN]: TICKET }, args: [CHEMIN] };

const RESUME = [
  "Problème : semelle avant de la chaussure droite (Sentier, pointure 39, CMD-1199) décollée après deux sorties.",
  "Client : Pauline Girard, calme ; demande un échange avant Noël.",
  "Action suggérée : proposer un échange sous garantie et envoyer l'étiquette de retour.",
].join("\n");

/** Une trace de pile Node (lignes « at … ») ou Python (« Traceback ») n'a rien à faire dans un message pour un humain. */
function sansTraceDePile(stderr: string) {
  t.ok(
    !/Traceback \(most recent call last\)/.test(stderr) && !/^\s+at\s.+/m.test(stderr),
    "Le message d'erreur doit être propre : pas de trace de pile sur stderr",
    "Rattrape l'exception autour de l'appel (try/catch en TS, try/except en Python) et affiche un message lisible.",
  );
}

/** Le message d'erreur doit permettre d'agir : statut HTTP, message de l'API, identifiant de requête. */
function messageErreurExploitable(stderr: string, statut: number, messageApi: string, requestId: string) {
  t.includes(stderr, String(statut), `Le message d'erreur doit indiquer le statut HTTP (${statut})`, "TS : err.status. Python : err.status_code.");
  t.includes(stderr, messageApi, "Le message d'erreur doit reprendre le message renvoyé par l'API", "TS : err.apiMessage. Python : err.api_message.");
  t.includes(
    stderr,
    requestId,
    "Le message d'erreur doit citer l'identifiant de requête (en-tête request-id) : c'est ce que le support d'Anthropic te demandera",
    "TS : err.requestID. Python : err.request_id.",
  );
}

export default defineSpec({
  tests: [
    {
      name: "envoie le ticket complet dans un unique message user, avec un prompt système séparé",
      ...AVEC_TICKET,
      mock: [
        (req) => {
          mockAssert(
            req.body.model === DEFAULT_MODEL,
            `Le modèle doit être "${DEFAULT_MODEL}" (reçu : ${JSON.stringify(req.body.model)})`,
          );
          const system = api.system(req);
          mockAssert(
            system.trim().length >= 40,
            `Un prompt système est attendu : le rôle de Claude et le format du résumé (reçu : ${JSON.stringify(system).slice(0, 120)})`,
            "Paramètre system de messages.create : ce sont TES instructions, séparées des données.",
          );
          mockAssert(
            !system.includes("SAV-99001") && !system.includes("La semelle de ma chaussure droite"),
            "Le ticket ne doit pas se trouver dans le prompt système : le system contient les instructions, le message user contient les données",
            "Le system est le même pour tous les tickets ; seul le message user change.",
          );
          const msgs = api.messages(req);
          mockAssert(
            msgs.length === 1 && msgs[0].role === "user",
            `Il faut envoyer exactement un message, de rôle user (reçu : ${msgs.map((m) => m.role).join(", ") || "aucun"})`,
          );
          mockAssert(
            api.text(msgs[0].content).includes(TICKET.trim()),
            "Le message user doit contenir le texte complet du ticket, tel qu'il est dans le fichier",
            "Lis le fichier passé en argument et envoie tout son contenu.",
          );
          return reply.message({
            content: [block.thinking("NOTE-INTERNE : la cliente demande un échange."), block.text(RESUME)],
            stop_reason: "end_turn",
          });
        },
      ],
      check: ({ stdout, exitCode, requests }) => {
        t.equal(api.messageCalls(requests).length, 1, "Un seul appel à l'API est attendu");
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        t.includes(stdout, RESUME, "Le résumé renvoyé par Claude doit être affiché sur stdout");
        t.ok(
          !stdout.includes("NOTE-INTERNE"),
          "Le contenu des blocs thinking ne doit pas être affiché",
          "N'affiche que les blocs dont le type est \"text\".",
        );
      },
    },
    {
      name: "règle l'effort à low, laisse de la place à la réflexion et n'envoie aucun paramètre retiré",
      ...AVEC_TICKET,
      mock: [
        (req) => {
          const effort = req.body.output_config?.effort;
          mockAssert(
            effort === "low",
            `output_config.effort doit valoir "low" (reçu : ${JSON.stringify(effort)})`,
            "Sans réglage explicite, Opus 5.5 travaille en \"medium\". Un résumé de trois lignes n'a pas besoin de plus que \"low\".",
          );
          mockAssert(
            Number.isInteger(req.body.max_tokens) && req.body.max_tokens >= 1024,
            `max_tokens doit valoir au moins 1 024 (reçu : ${JSON.stringify(req.body.max_tokens)})`,
            "La réflexion compte dans max_tokens : un plafond taillé pour trois lignes de texte coupe la réponse avant qu'elle commence.",
          );
          const retires = ["temperature", "top_p", "top_k"].filter((p) => p in req.body);
          mockAssert(
            retires.length === 0,
            `Paramètre(s) retiré(s) envoyé(s) : ${retires.join(", ")}. Sur Opus 5.5, l'API répond 400`,
            "Supprime-les : la forme de la réponse se règle par le prompt (et par les sorties structurées, module 03).",
          );
          const thinking = req.body.thinking;
          mockAssert(
            thinking === undefined || (thinking?.type === "adaptive" && thinking?.budget_tokens === undefined),
            `thinking doit être absent ou { type: "adaptive" } (reçu : ${JSON.stringify(thinking)})`,
            "Sur Opus 5.5, la réflexion est toujours active : budget_tokens et { type: \"disabled\" } renvoient une 400. C'est l'effort qui règle la profondeur.",
          );
          const dernier = api.lastMessage(req);
          mockAssert(
            dernier?.role === "user",
            `Le dernier message doit être de rôle user (reçu : ${dernier?.role}). Un message assistant final est un prefill : 400 sur Opus 5.5`,
            "Demande le format dans le prompt système au lieu de pré-remplir le début de la réponse.",
          );
          return reply.text(RESUME);
        },
      ],
      check: ({ stdout, exitCode }) => {
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        t.includes(stdout, RESUME, "Le résumé doit être affiché sur stdout");
      },
    },
    {
      name: "réponse tronquée (max_tokens) : texte partiel puis [tronqué] sur stdout, code 2",
      ...AVEC_TICKET,
      mock: [
        () =>
          reply.maxTokens(
            "Problème : semelle avant de la chaussure droite décollée après deux sorties.\nClient : Pauline Girard, calme ; demande",
          ),
      ],
      check: ({ stdout, stderr, exitCode, requests }) => {
        t.equal(api.messageCalls(requests).length, 1, "Une troncature ne se rejoue pas automatiquement : un seul appel attendu");
        t.equal(exitCode, 2, "Réponse tronquée : le code de sortie doit être 2", 'Teste response.stop_reason === "max_tokens".');
        const partiel = stdout.indexOf("Client : Pauline Girard, calme ; demande");
        const marqueur = stdout.indexOf("[tronqué]");
        t.ok(partiel >= 0, "Le texte partiel doit être affiché sur stdout : il peut déjà servir au conseiller");
        t.ok(
          marqueur > partiel,
          "Une ligne [tronqué] doit suivre le texte partiel sur stdout, pour que personne ne le prenne pour un résumé complet",
        );
        t.ok(stderr.trim().length > 0, "Un message expliquant la troncature doit être affiché sur stderr");
      },
    },
    {
      name: "réflexion qui épuise max_tokens sans produire de texte : [tronqué] seul, code 2",
      ...AVEC_TICKET,
      mock: [() => reply.message({ content: [block.thinking()], stop_reason: "max_tokens" })],
      check: ({ stdout, stderr, exitCode }) => {
        t.equal(
          exitCode,
          2,
          `Réponse tronquée sans bloc text : le code de sortie doit être 2 (obtenu : ${exitCode})`,
          "La réponse ne contient qu'un bloc thinking : ne suppose pas qu'il existe un bloc text (pas de content[0].text, pas de find(...)! ).",
        );
        t.includes(stdout, "[tronqué]", "La ligne [tronqué] doit être affichée sur stdout, même sans texte partiel");
        sansTraceDePile(stderr);
      },
    },
    {
      name: "refus (stop_reason refusal) : catégorie sur stderr, rien sur stdout, code 3",
      ...AVEC_TICKET,
      mock: [
        () =>
          reply.refusal({
            category: "cyber",
            explanation: "Cette demande a été refusée par les classifieurs de sécurité.",
          }),
      ],
      check: ({ stdout, stderr, exitCode, requests }) => {
        t.equal(api.messageCalls(requests).length, 1, "Un refus ne se rejoue pas avec la même demande : un seul appel attendu");
        t.equal(exitCode, 3, "Refus : le code de sortie doit être 3", 'Teste response.stop_reason === "refusal".');
        t.includes(
          stderr,
          "cyber",
          "Le message de refus doit citer la catégorie (stop_details.category)",
          "TS : response.stop_details?.category. Python : response.stop_details.category.",
        );
        t.equal(stdout.trim(), "", "Rien ne doit être affiché sur stdout en cas de refus : ce n'est pas un résumé");
      },
    },
    {
      name: "erreur 400 : un seul essai, statut, message de l'API et request-id sur stderr, sans trace de pile, code 1",
      ...AVEC_TICKET,
      mock: [() => reply.error(400, "invalid_request_error", "prompt is too long: 1048712 tokens > 1000000 maximum")],
      check: ({ stderr, exitCode, requests }) => {
        t.equal(
          api.messageCalls(requests).length,
          1,
          "Une erreur 400 ne doit pas être rejouée : la même requête échouerait de la même façon",
          "Le SDK ne rejoue que les erreurs passagères (408, 409, 429, 5xx) : n'ajoute pas ta propre boucle.",
        );
        t.equal(exitCode, 1, "Erreur de l'API : le code de sortie doit être 1");
        sansTraceDePile(stderr);
        messageErreurExploitable(stderr, 400, "prompt is too long", "req_mock_0001");
      },
    },
    {
      name: "surcharge passagère (529, 529, puis succès) : les rejeux du SDK suffisent, 3 requêtes",
      ...AVEC_TICKET,
      mock: [
        () => reply.error(529, "overloaded_error", "Overloaded"),
        () => reply.error(529, "overloaded_error", "Overloaded"),
        () => reply.text(RESUME),
      ],
      check: ({ stdout, exitCode, requests }) => {
        t.equal(
          api.messageCalls(requests).length,
          3,
          "3 requêtes sont attendues : l'essai initial et les 2 rejeux automatiques du SDK",
          "Garde le réglage par défaut du SDK (maxRetries / max_retries = 2) : ne le mets pas à 0.",
        );
        t.equal(exitCode, 0, "Après deux 529, le troisième essai réussit : le code de sortie doit être 0");
        t.includes(stdout, RESUME, "Le résumé obtenu au troisième essai doit être affiché");
      },
    },
    {
      name: "surcharge persistante (529 à chaque essai) : abandon propre après les rejeux du SDK, code 1",
      ...AVEC_TICKET,
      mock: [
        () => reply.error(529, "overloaded_error", "Overloaded"),
        () => reply.error(529, "overloaded_error", "Overloaded"),
        () => reply.error(529, "overloaded_error", "Overloaded"),
      ],
      check: ({ stderr, exitCode, requests }) => {
        t.equal(
          api.messageCalls(requests).length,
          3,
          "3 requêtes sont attendues (l'essai initial et les 2 rejeux du SDK), pas plus",
          "Une boucle de rejeu maison par-dessus celle du SDK multiplie les essais (3 × 3 = 9) et la charge sur une API déjà saturée.",
        );
        t.equal(exitCode, 1, "Après les rejeux, l'erreur doit être signalée avec le code 1");
        sansTraceDePile(stderr);
        messageErreurExploitable(stderr, 529, "Overloaded", "req_mock_0003");
      },
    },
  ],
});
