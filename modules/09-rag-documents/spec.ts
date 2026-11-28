import { DEFAULT_MODEL, api, block, defineSpec, mockAssert, reply, t, type RecordedRequest } from "../../platform/cli/kit.ts";

const TOP_K = 3;
const TITRE_KM = "Notes de frais et frais kilométriques › Frais kilométriques";

type Bloc = Record<string, any>;

/** Les blocs de l'unique message user. */
function contenuUser(req: RecordedRequest, appel = "L'appel"): Bloc[] {
  const msgs = api.messages(req);
  mockAssert(
    msgs.length === 1 && msgs[0].role === "user",
    `${appel} doit contenir un seul message, de rôle user (reçu : ${msgs.map((m) => m.role).join(", ") || "aucun"})`,
  );
  return api.blocks(msgs[0].content);
}

/** Les blocs document envoyés (dans l'unique message user). */
function documents(req: RecordedRequest): Bloc[] {
  return contenuUser(req).filter((b) => b.type === "document");
}

/**
 * Invariants de CHAQUE requête : modèle, documents texte titrés avec citations, question en dernier,
 * pas de sortie structurée (incompatible avec les citations).
 */
function verifierRequete(req: RecordedRequest, question: string) {
  mockAssert(
    req.body.model === DEFAULT_MODEL,
    `Le modèle doit être "${DEFAULT_MODEL}" (reçu : ${JSON.stringify(req.body.model)})`,
  );
  mockAssert(Number.isInteger(req.body.max_tokens) && req.body.max_tokens > 0, "max_tokens doit être un entier positif");
  mockAssert(
    req.body.output_config?.format === undefined,
    "La requête ne doit pas contenir output_config.format : les sorties structurées sont incompatibles avec les citations (erreur 400)",
    "Les citations arrivent dans les blocs text de la réponse : pas besoin de JSON pour les récupérer.",
  );
  const blocs = contenuUser(req);
  const docs = blocs.filter((b) => b.type === "document");
  mockAssert(
    docs.length >= 1 && docs.length <= TOP_K,
    `Entre 1 et ${TOP_K} blocs document sont attendus dans le message user (reçu : ${docs.length})`,
    `Envoie un bloc { type: "document", … } par morceau retenu, ${TOP_K} au maximum.`,
  );
  const dernier = blocs[blocs.length - 1];
  mockAssert(
    dernier?.type === "text" && String(dernier.text).trim() === question,
    `Le dernier bloc du message user doit être la question, en texte.\n   attendu : ${JSON.stringify(question)}\n   reçu    : ${JSON.stringify(dernier).slice(0, 200)}`,
    "Les documents d'abord, la question en dernier : c'est l'ordre recommandé pour les longs contextes.",
  );
  mockAssert(
    blocs.slice(0, -1).every((b) => b.type === "document"),
    `Avant la question, le message ne doit contenir que les blocs document (reçu : ${JSON.stringify(blocs.map((b) => b.type))})`,
  );
  docs.forEach((doc, i) => {
    const ou = `Document n°${i + 1}`;
    mockAssert(
      doc.source?.type === "text" && doc.source?.media_type === "text/plain",
      `${ou} : la source doit être { type: "text", media_type: "text/plain", data } (reçu : ${JSON.stringify(doc.source).slice(0, 120)})`,
    );
    mockAssert(
      typeof doc.source.data === "string" && doc.source.data.trim().length > 0,
      `${ou} : source.data doit contenir le texte du morceau`,
    );
    mockAssert(
      typeof doc.title === "string" && doc.title.includes(" › "),
      `${ou} : un titre de la forme « Document › Section » est attendu (morceau.titre), reçu : ${JSON.stringify(doc.title)}`,
      "Le titre est repris dans chaque citation (document_title) : c'est lui qui s'affiche dans les sources.",
    );
    mockAssert(
      doc.citations?.enabled === true,
      `${ou} : les citations doivent être activées (citations: { enabled: true }), reçu : ${JSON.stringify(doc.citations)}`,
      "Les citations s'activent document par document : sur tous, ou sur aucun.",
    );
  });
}

/** Une citation char_location calculée sur le texte réellement envoyé (comme le ferait l'API). */
function citer(req: RecordedRequest, index: number, extrait: string, attenduTitre: string) {
  const doc = documents(req)[index];
  mockAssert(
    doc?.title === attenduTitre,
    `Document n°${index + 1} : « ${attenduTitre} » attendu à cette position (reçu : ${JSON.stringify(doc?.title)})`,
    "Les documents partent dans l'ordre du classement BM25, du meilleur score au moins bon.",
  );
  const debut = String(doc.source.data).indexOf(extrait);
  mockAssert(
    debut >= 0,
    `Document n°${index + 1} : source.data doit contenir le texte complet de la section « ${attenduTitre} »`,
    "Envoie morceau.texte tel quel dans source.data.",
  );
  return {
    type: "char_location",
    cited_text: extrait,
    document_index: index,
    document_title: doc.title,
    start_char_index: debut,
    end_char_index: debut + extrait.length,
  };
}

// Classement attendu pour « Le client peut-il retourner une corde coupée ? » (k1 = 1,2, b = 0,75).
const CLASSEMENT_CORDE = [
  { titre: "Politique de retour des clients › Articles exclus du retour", score: 11.6711 },
  { titre: "Politique de retour des clients › Délai de retour", score: 5.5971 },
  { titre: "Politique de retour des clients › Remboursement et échange", score: 5.5238 },
  { titre: "Politique de retour des clients › État des articles", score: 4.851 },
  { titre: "Politique de retour des clients › Gestes commerciaux", score: 4.7507 },
];

const EXTRAIT_TARIF =
  "Les trajets professionnels effectués avec votre véhicule personnel sont remboursés selon le barème interne : 0,42 € par kilomètre pour une voiture, 0,18 € par kilomètre pour un deux-roues motorisé et 0,25 € par kilomètre pour un vélo, électrique ou non.";
const EXTRAIT_DOMICILE = "Le trajet entre le domicile et le lieu de travail habituel n'est jamais remboursé à ce titre.";
const EXTRAIT_RECOURS =
  "La voiture personnelle n'est utilisée qu'en dernier recours ; ses frais suivent la politique des notes de frais.";
const TITRE_TRANSPORT = "Déplacements professionnels › Choisir son moyen de transport";
const MORCEAUX_REPONSE = [
  "Avec ta voiture personnelle, tu es remboursé ",
  "0,42 € par kilomètre",
  ", hors trajet entre ton domicile et ton lieu de travail habituel",
  ". Garde-la pour les cas où ni le train ni un véhicule de service ne conviennent",
  " : c'est la règle des déplacements",
  ".",
];

export default defineSpec({
  tests: [
    {
      name: "frais kilométriques : au plus 3 morceaux envoyés, dont la section Frais kilométriques, puis la question",
      args: "Quels sont les frais kilométriques pour ma voiture ?".split(" "),
      mock: [
        (req) => {
          verifierRequete(req, "Quels sont les frais kilométriques pour ma voiture ?");
          const docs = documents(req);
          const km = docs.find((d) => d.title === TITRE_KM);
          mockAssert(
            km,
            `La section « ${TITRE_KM} » doit faire partie des documents envoyés (reçus : ${JSON.stringify(docs.map((d) => d.title))})`,
            "Vérifie ton score BM25 : cette section contient « frais », « kilométriques » et « voiture ».",
          );
          mockAssert(
            String(km.source.data).includes("0,42 € par kilomètre"),
            "Le bloc document de la section Frais kilométriques doit contenir le texte de la section (morceau.texte)",
          );
          mockAssert(
            docs.length === TOP_K,
            `Six morceaux dépassent le seuil pour cette question : exactement ${TOP_K} doivent partir (reçu : ${docs.length})`,
            "Après le seuil, garde seulement les TOP_K meilleurs.",
          );
          return reply.text("Avec ta voiture personnelle, c'est 0,42 € par kilomètre.");
        },
      ],
      check: ({ stdout, exitCode, requests }) => {
        t.equal(api.messageCalls(requests).length, 1, "Un seul appel à l'API est attendu");
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        t.includes(stdout, "Avec ta voiture personnelle, c'est 0,42 € par kilomètre.", "La réponse de Claude doit être affichée");
      },
    },
    {
      name: "chaque document a un titre « Document › Section », un texte brut et les citations activées, sans sortie structurée",
      args: "Puis-je emprunter une tente pour le week-end ?".split(" "),
      mock: [
        (req) => {
          verifierRequete(req, "Puis-je emprunter une tente pour le week-end ?");
          const docs = documents(req);
          mockAssert(
            docs[0]?.title === "Matériel prêté aux salariés › Matériel outdoor en test",
            `Le premier document doit être « Matériel prêté aux salariés › Matériel outdoor en test » (reçu : ${JSON.stringify(docs[0]?.title)})`,
            "Le titre d'un morceau est morceau.titre : « titre du document › titre de la section ».",
          );
          mockAssert(
            String(docs[0].source.data).startsWith("Les salariés peuvent emprunter du matériel du stock de démonstration"),
            "source.data doit être le texte de la section, sans son titre (morceau.texte)",
          );
          return reply.text("Oui, tu peux emprunter une tente du stock de démonstration pour un week-end.");
        },
      ],
      check: ({ stdout, exitCode }) => {
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        t.includes(stdout, "Oui, tu peux emprunter une tente", "La réponse de Claude doit être affichée");
      },
    },
    {
      name: "BM25 exact (k1 = 1,2, b = 0,75) : scores au centième dans la trace, documents envoyés dans l'ordre du classement",
      args: "Le client peut-il retourner une corde coupée ?".split(" "),
      mock: [
        (req) => {
          verifierRequete(req, "Le client peut-il retourner une corde coupée ?");
          const titres = documents(req).map((d) => d.title);
          const attendus = CLASSEMENT_CORDE.slice(0, TOP_K).map((c) => c.titre);
          mockAssert(
            JSON.stringify(titres) === JSON.stringify(attendus),
            `Les documents doivent partir dans l'ordre du classement BM25.\n   attendu : ${JSON.stringify(attendus)}\n   reçu    : ${JSON.stringify(titres)}`,
            "Trie les résultats par score décroissant avant d'appliquer le seuil et TOP_K.",
          );
          return reply.text("Non : une corde coupée à la longueur est un article personnalisé, jamais repris.");
        },
      ],
      check: ({ stderr, exitCode }) => {
        const lignes = [...stderr.matchAll(/^\[recherche\] (\d+\.\d{2})  (.+)$/gm)].map((m) => ({
          score: Number(m[1]),
          titre: m[2].trim(),
        }));
        t.ok(
          lignes.length >= CLASSEMENT_CORDE.length,
          `La trace de recherche doit afficher les 5 meilleurs morceaux sur stderr (lignes trouvées : ${lignes.length})`,
          "Appelle afficherResultats / afficher_resultats (fourni) avec les résultats triés.",
        );
        CLASSEMENT_CORDE.forEach((attendu, i) => {
          const obtenu = lignes[i];
          t.ok(
            obtenu.titre === attendu.titre && Math.abs(obtenu.score - attendu.score) < 0.006,
            `Résultat n°${i + 1} : attendu « ${attendu.score.toFixed(2)}  ${attendu.titre} », obtenu « ${obtenu.score.toFixed(2)}  ${obtenu.titre} »`,
            "Vérifie la formule : idf = ln(1 + (N − df + 0,5) / (df + 0,5)), termes distincts de la question, " +
              "tf × (k1 + 1) / (tf + k1 × (1 − b + b × |d| / avgdl)), avgdl = longueur moyenne des morceaux en termes.",
          );
        });
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
      },
    },
    {
      name: "affiche la réponse recollée, puis une section Sources tirée des citations (titre et extrait, sans doublon)",
      args: "Combien est remboursé un trajet en voiture personnelle ?".split(" "),
      mock: [
        (req) => {
          verifierRequete(req, "Combien est remboursé un trajet en voiture personnelle ?");
          const tarif = citer(req, 0, EXTRAIT_TARIF, TITRE_KM);
          const domicile = citer(req, 0, EXTRAIT_DOMICILE, TITRE_KM);
          const recours = citer(req, 1, EXTRAIT_RECOURS, TITRE_TRANSPORT);
          const [debut, prix, horsDomicile, recoursTexte, regle, fin] = MORCEAUX_REPONSE;
          return reply.message({
            content: [
              block.thinking(),
              block.text(debut),
              block.text(prix, [tarif]),
              block.text(horsDomicile, [domicile]),
              block.text(recoursTexte, [recours]),
              block.text(regle, [recours]), // la même citation sur deux blocs : une seule source à afficher
              block.text(fin),
            ],
            stop_reason: "end_turn",
          });
        },
      ],
      check: ({ stdout, exitCode }) => {
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        const reponse = MORCEAUX_REPONSE.join("");
        t.includes(
          stdout,
          reponse,
          "La réponse doit être le texte de tous les blocs text, recollés sans séparateur",
          "Avec les citations, une phrase arrive en plusieurs blocs : join(\"\"), pas un console.log / print par bloc.",
        );
        const debutSources = stdout.indexOf("Sources");
        t.ok(
          debutSources > stdout.indexOf(reponse),
          "Une section « Sources : » doit suivre la réponse",
        );
        const lignesSources = stdout.slice(debutSources).split("\n");
        const positions = [
          { titre: TITRE_KM, extrait: EXTRAIT_TARIF },
          { titre: TITRE_KM, extrait: EXTRAIT_DOMICILE },
          { titre: TITRE_TRANSPORT, extrait: EXTRAIT_RECOURS },
        ].map(({ titre, extrait }) => {
          const n = lignesSources.findIndex((l) => l.includes(titre) && l.includes(extrait));
          t.ok(
            n >= 0,
            `La section Sources doit contenir une ligne avec le titre « ${titre} » et l'extrait cité « ${extrait.slice(0, 60)}… »`,
            "Pour chaque citation : citation.document_title et citation.cited_text, sur la même ligne.",
          );
          return n;
        });
        t.ok(
          positions[0] < positions[1] && positions[1] < positions[2],
          "Les sources doivent apparaître dans l'ordre des citations de la réponse",
        );
        t.equal(
          stdout.split(EXTRAIT_RECOURS).length - 1,
          1,
          "Une citation présente sur deux blocs text ne doit apparaître qu'une fois dans les sources",
          "Dédoublonne par (document_index, cited_text).",
        );
      },
    },
    {
      name: "question hors sujet (meilleur score sous le seuil) : aucun appel à l'API, message clair, code 0",
      args: "Qui va gagner le championnat de France de foot ?".split(" "),
      // Pas de mock : toute requête vers l'API fera échouer le test.
      check: ({ stdout, exitCode, requests }) => {
        t.equal(
          requests.length,
          0,
          "Aucune requête ne doit partir : le meilleur morceau obtient 3,13, sous le seuil SCORE_MIN (4)",
          "Un score > 0 ne suffit pas : un mot isolé (« France ») suffit à donner un petit score à un morceau hors sujet.",
        );
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        t.match(stdout, /aucun document/i, "Un message clair (« … aucun document … ») doit être affiché sur stdout");
      },
    },
    {
      name: "seuil : un seul morceau pertinent, un seul document envoyé (pas de remplissage jusqu'à 3)",
      args: "Combien de jours pour un mariage ?".split(" "),
      mock: [
        (req) => {
          verifierRequete(req, "Combien de jours pour un mariage ?");
          const titres = documents(req).map((d) => d.title);
          mockAssert(
            titres.length === 1 && titres[0] === "Congés payés et absences › Événements familiaux",
            `Seul « Congés payés et absences › Événements familiaux » dépasse le seuil (6,68 ; le suivant : 1,58).\n   reçu : ${JSON.stringify(titres)}`,
            "Applique le seuil SCORE_MIN avant TOP_K : des morceaux hors sujet ne font que distraire le modèle.",
          );
          return reply.text("Pour ton mariage, tu as droit à 4 jours d'absence rémunérés.");
        },
      ],
      check: ({ stdout, exitCode }) => {
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        t.includes(stdout, "4 jours d'absence rémunérés", "La réponse de Claude doit être affichée");
      },
    },
    {
      name: "refus (stop_reason refusal) : message sur stderr, code 3, pas de section Sources",
      args: "Comment déclarer un accident du travail ?".split(" "),
      mock: [() => reply.refusal({ category: null, explanation: "Demande refusée par les classifieurs de sécurité." })],
      check: ({ stdout, stderr, exitCode, requests }) => {
        t.equal(api.messageCalls(requests).length, 1, "Un seul appel à l'API est attendu");
        t.equal(exitCode, 3, "Refus : le code de sortie doit être 3", 'Teste response.stop_reason === "refusal".');
        const messages = stderr.split("\n").filter((l) => l.trim() && !l.startsWith("[recherche]"));
        t.ok(messages.length > 0, "Un message expliquant le refus doit être affiché sur la sortie d'erreur");
        t.ok(!stdout.includes("Sources"), "Après un refus, aucune section Sources ne doit être affichée");
      },
    },
  ],
});
