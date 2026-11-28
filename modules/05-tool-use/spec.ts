import { DEFAULT_MODEL, api, block, defineSpec, mockAssert, reply, t, type RecordedRequest } from "../../platform/cli/kit.ts";

const MAX_TOURS = 6;
const OUTILS = { get_order: "order_id", get_shipment: "tracking_number" } as const;

/** Invariants de CHAQUE requête : bon modèle, les deux outils déclarés, pas de choix d'outil forcé. */
function verifierRequete(req: RecordedRequest, appel: string) {
  mockAssert(
    req.body.model === DEFAULT_MODEL,
    `${appel} : le modèle doit être "${DEFAULT_MODEL}" (reçu : ${JSON.stringify(req.body.model)})`,
  );
  const noms = api.tools(req).map((outil) => outil.name).sort();
  mockAssert(
    JSON.stringify(noms) === JSON.stringify(["get_order", "get_shipment"]),
    `${appel} : tools doit déclarer exactement get_order et get_shipment (reçu : ${JSON.stringify(noms)})`,
    "Les outils sont envoyés à CHAQUE appel : l'API est sans état, elle ne se souvient pas de la requête précédente.",
  );
  const choix = req.body.tool_choice;
  mockAssert(
    choix === undefined || choix?.type === "auto",
    `${appel} : tool_choice doit être absent ou "auto" (reçu : ${JSON.stringify(choix)})`,
    "Sur Opus 5.5, tool_choice any / tool renvoie une erreur 400 : guide Claude par la description et le prompt.",
  );
}

/** Le message assistant renvoyé doit être la réponse précédente, bloc pour bloc (thinking compris). */
function verifierAssistantComplet(message: { role: string; content: unknown } | undefined, attendu: any[], ou: string) {
  mockAssert(message?.role === "assistant", `${ou} : un message assistant est attendu (reçu : ${message?.role})`);
  const blocs = api.blocks(message.content);
  const types = blocs.map((b) => b.type);
  mockAssert(
    JSON.stringify(types) === JSON.stringify(attendu.map((b) => b.type)),
    `${ou} : le message assistant doit reprendre TOUS les blocs de la réponse, dans l'ordre.\n   attendu : ${JSON.stringify(attendu.map((b) => b.type))}\n   reçu    : ${JSON.stringify(types)}`,
    "Renvoie response.content tel quel, sans filtrer : les blocs thinking (et leur signature) font partie de la conversation.",
  );
  attendu.forEach((b, i) => {
    if (b.type === "thinking") {
      mockAssert(blocs[i].signature === b.signature, `${ou} : la signature du bloc thinking a été modifiée ou perdue`);
    }
    if (b.type === "tool_use") {
      mockAssert(
        blocs[i].id === b.id && blocs[i].name === b.name && JSON.stringify(blocs[i].input) === JSON.stringify(b.input),
        `${ou} : le bloc tool_use renvoyé ne correspond pas à celui reçu (id, name, input)`,
      );
    }
  });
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

/** Contenu d'un tool_result réussi, décodé comme JSON (l'enregistrement tiré de data/). */
function contenuJson(resultat: Record<string, any>, quoi: string) {
  mockAssert(
    resultat.is_error !== true,
    `Le tool_result de ${quoi} ne doit pas être marqué is_error : l'enregistrement existe dans data/`,
  );
  const json = api.toolResultJson(resultat);
  mockAssert(
    json && typeof json === "object",
    `Le contenu du tool_result de ${quoi} doit être l'enregistrement sérialisé en JSON.\n   reçu : ${api.toolResultText(resultat).slice(0, 200)}`,
    "TS : JSON.stringify(commande). Python : json.dumps(commande, ensure_ascii=False).",
  );
  return json;
}

// Blocs des réponses simulées, créés une fois pour pouvoir les comparer à ce que le programme renvoie.
const allerRetour = {
  reflexion: block.thinking(),
  texte: block.text("Je consulte la commande CMD-1042."),
  appel: block.toolUse("get_order", { order_id: "CMD-1042" }, "toolu_05_aller_retour"),
};
const enchaine = {
  commande: block.toolUse("get_order", { order_id: "CMD-1046" }, "toolu_05_chaine_commande"),
  reflexion2: block.thinking(),
  colis: block.toolUse("get_shipment", { tracking_number: "TSF-7704512" }, "toolu_05_chaine_colis"),
};

export default defineSpec({
  tests: [
    {
      name: "déclare get_order et get_shipment avec des schémas stricts et complets",
      args: ["Livrez-vous", "en", "Belgique", "?"],
      mock: [
        (req) => {
          verifierRequete(req, "1er appel");
          mockAssert(
            Number.isInteger(req.body.max_tokens) && req.body.max_tokens > 0,
            "max_tokens doit être un entier positif",
          );
          const msgs = api.messages(req);
          mockAssert(
            msgs.length === 1 && msgs[0].role === "user" && api.text(msgs[0].content).trim() === "Livrez-vous en Belgique ?",
            `Le premier appel doit contenir un seul message user : la question complète.\n   reçu : ${JSON.stringify(msgs).slice(0, 200)}`,
          );
          for (const [nom, param] of Object.entries(OUTILS)) {
            const outil = api.tool(req, nom)!;
            mockAssert(
              typeof outil.description === "string" && outil.description.trim().length >= 30,
              `${nom} : une description d'au moins une phrase est attendue (ce que fait l'outil et quand l'utiliser)`,
              "Claude choisit ses outils d'après leur description : c'est le texte le plus important de la définition.",
            );
            const schema = outil.input_schema ?? {};
            mockAssert(schema.type === "object", `${nom} : input_schema.type doit être "object"`);
            mockAssert(
              schema.properties?.[param]?.type === "string",
              `${nom} : input_schema.properties doit déclarer "${param}" de type "string"`,
            );
            mockAssert(
              Array.isArray(schema.required) && schema.required.includes(param),
              `${nom} : "${param}" doit figurer dans input_schema.required`,
              "Sans required, Claude peut appeler l'outil sans l'argument.",
            );
            mockAssert(
              outil.strict === true,
              `${nom} : strict: true est attendu`,
              "strict: true garantit que les arguments respectent le schéma.",
            );
            mockAssert(
              schema.additionalProperties === false,
              `${nom} : input_schema.additionalProperties doit valoir false`,
              "C'est obligatoire avec strict: true.",
            );
          }
          return reply.text("Oui, nous livrons en Belgique en 4 à 6 jours ouvrés.");
        },
      ],
      check: ({ stdout, exitCode, requests }) => {
        t.equal(api.messageCalls(requests).length, 1, "Sans demande d'outil, un seul appel à l'API suffit");
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        t.includes(stdout, "Oui, nous livrons en Belgique en 4 à 6 jours ouvrés.", "La réponse de Claude doit être affichée");
      },
    },
    {
      name: "aller-retour : renvoie l'assistant complet (thinking compris) puis le tool_result lié par tool_use_id",
      args: ["Où", "en", "est", "ma", "commande", "CMD-1042", "?"],
      mock: [
        (req) => {
          verifierRequete(req, "1er appel");
          const { reflexion, texte, appel } = allerRetour;
          return reply.message({ content: [reflexion, texte, appel], stop_reason: "tool_use" });
        },
        (req) => {
          verifierRequete(req, "2e appel");
          const msgs = api.messages(req);
          mockAssert(
            msgs.length === 3,
            `Le 2e appel doit contenir 3 messages : question, réponse de l'assistant, résultats d'outils (reçu : ${msgs.length})`,
          );
          mockAssert(msgs[0].role === "user", "Le premier message doit rester la question du client");
          const { reflexion, texte, appel } = allerRetour;
          verifierAssistantComplet(msgs[1], [reflexion, texte, appel], "2e appel, message n°2");
          mockAssert(msgs[2].role === "user", "Les résultats d'outils partent dans un message de rôle user");
          const commande = contenuJson(resultatPour(req, appel.id), "get_order CMD-1042");
          mockAssert(
            commande.order_id === "CMD-1042" && commande.status === "shipped",
            `Le tool_result doit contenir la commande CMD-1042 de data/orders.json (statut "shipped").\n   reçu : ${JSON.stringify(commande).slice(0, 200)}`,
          );
          mockAssert(
            Array.isArray(commande.tracking_numbers) && commande.tracking_numbers.includes("CA-48219077"),
            "Le tool_result doit contenir l'enregistrement complet, numéros de suivi compris (tracking_numbers)",
          );
          return reply.text("Votre commande CMD-1042 est en route, livraison prévue lundi 30 novembre.");
        },
      ],
      check: ({ stdout, stderr, exitCode }) => {
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        t.includes(
          stdout,
          "Votre commande CMD-1042 est en route, livraison prévue lundi 30 novembre.",
          "La réponse finale de Claude doit être affichée sur stdout",
        );
        t.ok(
          !stdout.includes("Je consulte la commande CMD-1042."),
          "stdout ne doit contenir que la réponse finale : le texte d'un tour intermédiaire (tool_use) ne s'affiche pas",
          "N'affiche les blocs text qu'une fois la boucle terminée, sur la dernière réponse.",
        );
        t.ok(
          stderr.includes("get_order") && stderr.includes("CMD-1042"),
          "Chaque appel d'outil doit être signalé sur la sortie d'erreur (nom de l'outil et entrée)",
          "Appelle afficherAppel / afficher_appel pour chaque bloc tool_use.",
        );
      },
    },
    {
      name: "deux tool_use dans une même réponse : deux tool_result dans un seul message user",
      args: ["Où", "en", "sont", "mes", "commandes", "CMD-1042", "et", "CMD-1045", "?"],
      mock: [
        (req) => {
          verifierRequete(req, "1er appel");
          return reply.toolUse([
            { name: "get_order", input: { order_id: "CMD-1042" }, id: "toolu_05_parallele_a" },
            { name: "get_order", input: { order_id: "CMD-1045" }, id: "toolu_05_parallele_b" },
          ]);
        },
        (req) => {
          verifierRequete(req, "2e appel");
          const msgs = api.messages(req);
          mockAssert(
            msgs.length === 3,
            `Les deux tool_result doivent partir dans UN SEUL message user : 3 messages attendus, ${msgs.length} reçus (rôles : ${msgs.map((m) => m.role).join(", ")})`,
            "Exécute tous les tool_use de la réponse, rassemble les résultats dans une liste, puis ajoute un seul message user.",
          );
          const blocs = api.blocks(msgs[2].content);
          const types = blocs.map((b) => b.type);
          mockAssert(
            types.filter((x) => x === "tool_result").length === 2,
            `Le message user doit contenir 2 tool_result (reçu : ${JSON.stringify(types)})`,
          );
          mockAssert(
            types.slice(0, 2).every((x) => x === "tool_result"),
            `Les tool_result doivent venir en premier dans le message user (reçu : ${JSON.stringify(types)})`,
            "Un texte éventuel se place APRÈS tous les tool_result, sinon l'API répond 400.",
          );
          const a = contenuJson(resultatPour(req, "toolu_05_parallele_a"), "get_order CMD-1042");
          const b = contenuJson(resultatPour(req, "toolu_05_parallele_b"), "get_order CMD-1045");
          mockAssert(
            a.order_id === "CMD-1042" && b.order_id === "CMD-1045" && b.status === "cancelled",
            "Chaque tool_result doit contenir la commande demandée par SON tool_use (CMD-1042 et CMD-1045, annulée)",
            "Associe chaque résultat à l'id du bloc tool_use qui l'a demandé.",
          );
          return reply.text("CMD-1042 est en route ; CMD-1045 a été annulée et remboursée.");
        },
      ],
      check: ({ stdout, exitCode }) => {
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        t.includes(stdout, "CMD-1042 est en route ; CMD-1045 a été annulée et remboursée.", "La réponse finale doit être affichée");
      },
    },
    {
      name: "enchaîne get_order puis get_shipment : l'historique s'allonge sans être réécrit",
      args: ["Ma", "tente", "(commande", "CMD-1046)", "devait", "arriver", "le", "25", "novembre", "!"],
      mock: (() => {
        let prefixe = "";
        let systeme = "";
        return [
          (req) => {
            verifierRequete(req, "1er appel");
            systeme = JSON.stringify(req.body.system ?? null);
            return reply.toolUse([{ name: "get_order", input: enchaine.commande.input, id: enchaine.commande.id }]);
          },
          (req) => {
            verifierRequete(req, "2e appel");
            const commande = contenuJson(resultatPour(req, enchaine.commande.id), "get_order CMD-1046");
            mockAssert(
              commande.tracking_numbers?.includes("TSF-7704512"),
              "Le tool_result de get_order CMD-1046 doit contenir le numéro de suivi TSF-7704512",
            );
            prefixe = JSON.stringify(api.messages(req));
            return reply.message({ content: [enchaine.reflexion2, enchaine.colis], stop_reason: "tool_use" });
          },
          (req) => {
            verifierRequete(req, "3e appel");
            const msgs = api.messages(req);
            mockAssert(
              msgs.length === 5,
              `Le 3e appel doit contenir 5 messages (user, assistant, user, assistant, user), reçu : ${msgs.length}`,
              "À chaque tour, ajoute le message assistant puis le message de résultats à la suite de l'historique.",
            );
            mockAssert(
              JSON.stringify(msgs.slice(0, 3)) === prefixe,
              "Les 3 premiers messages doivent être identiques à ceux du 2e appel : l'historique ne se réécrit pas",
              "Ajoute à la fin de la liste messages, sans recréer ni modifier les messages déjà envoyés.",
            );
            mockAssert(
              JSON.stringify(req.body.system ?? null) === systeme,
              "Le prompt système doit être identique à chaque appel",
            );
            verifierAssistantComplet(msgs[3], [enchaine.reflexion2, enchaine.colis], "3e appel, message n°4");
            const colis = contenuJson(resultatPour(req, enchaine.colis.id), "get_shipment TSF-7704512");
            mockAssert(
              colis.tracking_number === "TSF-7704512" && colis.status === "delayed",
              `Le tool_result de get_shipment doit contenir l'expédition TSF-7704512 de data/shipments.json (statut "delayed").\n   reçu : ${JSON.stringify(colis).slice(0, 200)}`,
            );
            return reply.text("Votre tente a pris du retard à Chambéry ; livraison reportée au mardi 1er décembre.");
          },
        ];
      })(),
      check: ({ stdout, exitCode, requests }) => {
        t.equal(api.messageCalls(requests).length, 3, "3 appels à l'API sont attendus (get_order, get_shipment, réponse)");
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        t.includes(
          stdout,
          "Votre tente a pris du retard à Chambéry ; livraison reportée au mardi 1er décembre.",
          "La réponse finale doit être affichée",
        );
      },
    },
    {
      name: "commande inconnue : tool_result avec is_error: true et un message exploitable",
      args: ["Bonjour,", "où", "en", "est", "la", "commande", "CMD-9999", "?"],
      mock: [
        () => reply.toolUse([{ name: "get_order", input: { order_id: "CMD-9999" }, id: "toolu_05_inconnue" }]),
        (req) => {
          const resultat = resultatPour(req, "toolu_05_inconnue");
          mockAssert(
            resultat.is_error === true,
            `Une commande introuvable doit donner un tool_result avec is_error: true (reçu : ${JSON.stringify(resultat.is_error)})`,
            "Ne lève pas d'exception non rattrapée et ne renvoie pas un résultat « normal » : signale l'échec à Claude.",
          );
          mockAssert(
            api.toolResultText(resultat).includes("CMD-9999"),
            `Le message d'erreur doit citer le numéro demandé pour que Claude puisse l'expliquer au client.\n   reçu : ${JSON.stringify(api.toolResultText(resultat))}`,
          );
          return reply.text("Je ne trouve pas de commande CMD-9999 : pouvez-vous vérifier le numéro ?");
        },
      ],
      check: ({ stdout, exitCode }) => {
        t.equal(exitCode, 0, "Après une erreur d'outil, le programme continue et se termine normalement (code 0)");
        t.includes(
          stdout,
          "Je ne trouve pas de commande CMD-9999 : pouvez-vous vérifier le numéro ?",
          "La réponse finale doit être affichée",
        );
      },
    },
    {
      name: `plafond : s'arrête après ${MAX_TOURS} appels si Claude demande des outils sans fin (code 4)`,
      args: ["Où", "en", "est", "ma", "commande", "CMD-1042", "?"],
      mock: (req, ctx) => {
        mockAssert(
          ctx.count < MAX_TOURS,
          `Requête n°${ctx.count + 1} : le plafond de ${MAX_TOURS} appels à l'API n'est pas respecté`,
          "Compte les appels : si la réponse n°" + MAX_TOURS + " demande encore des outils, arrête-toi (code 4).",
        );
        return reply.toolUse([{ name: "get_order", input: { order_id: "CMD-1042" }, id: `toolu_05_plafond_${ctx.count}` }]);
      },
      check: ({ stderr, exitCode, requests }) => {
        t.equal(api.messageCalls(requests).length, MAX_TOURS, `Exactement ${MAX_TOURS} appels à l'API sont attendus`);
        t.equal(exitCode, 4, "Plafond atteint : le code de sortie doit être 4");
        t.match(stderr, /plafond/i, "Un message contenant le mot « plafond » doit être affiché sur la sortie d'erreur");
      },
    },
    {
      name: "refus (stop_reason refusal) : message sur stderr, code 3, aucun autre appel",
      args: ["Où", "en", "est", "ma", "commande", "CMD-1042", "?"],
      mock: [() => reply.refusal({ category: null, explanation: "Demande refusée par les classifieurs de sécurité." })],
      check: ({ stderr, exitCode, requests }) => {
        t.equal(api.messageCalls(requests).length, 1, "Après un refus, aucun autre appel ne doit partir");
        t.equal(exitCode, 3, "Refus : le code de sortie doit être 3", "Teste response.stop_reason === \"refusal\".");
        t.ok(stderr.trim().length > 0, "Un message expliquant le refus doit être affiché sur la sortie d'erreur");
      },
    },
    {
      name: "réponse tronquée pendant un appel d'outil : l'outil n'est pas exécuté (code 2)",
      args: ["Où", "en", "est", "ma", "commande", "CMD-1042", "?"],
      mock: [
        () =>
          reply.message({
            content: [block.thinking(), block.toolUse("get_order", { order_id: "CMD-10" }, "toolu_05_tronque")],
            stop_reason: "max_tokens",
          }),
      ],
      check: ({ stderr, exitCode, requests }) => {
        t.equal(
          api.messageCalls(requests).length,
          1,
          "Une réponse coupée par max_tokens ne doit pas déclencher d'exécution d'outil ni de nouvel appel",
          "La boucle se pilote avec stop_reason === \"tool_use\", pas avec la simple présence d'un bloc tool_use.",
        );
        t.equal(exitCode, 2, "Réponse tronquée : le code de sortie doit être 2");
        t.ok(
          !stderr.includes("[outil]"),
          "L'outil get_order ne doit pas être exécuté (aucune ligne [outil] attendue) : son entrée est incomplète",
        );
      },
    },
  ],
});
