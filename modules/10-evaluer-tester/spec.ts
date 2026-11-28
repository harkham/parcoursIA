import fs from "node:fs";
import { MODEL_PRICES, DEFAULT_MODEL, api, defineSpec, mockAssert, readJson, reply, t, type MockHandler, type RecordedRequest } from "../../platform/cli/kit.ts";

const CATEGORIES = ["commande", "retour", "reclamation", "question_produit", "partenariat", "spam", "autre"];
const JUGE = "claude-opus-5-5";
const GRILLE = `Grille de notation du résumé (score de 1 à 5) :
5 : une phrase, fidèle et complète : la demande du client, les références utiles (numéro de commande, produit) et ce qu'il attend.
4 : fidèle et utile, mais il manque un détail secondaire (une référence, une date).
3 : l'idée générale est juste, mais une information importante manque ou le résumé reste vague.
2 : en partie faux, ou trompeur sur la demande du client.
1 : faux, hors sujet, vide, ou simple copie du mail.
Ne récompense pas la longueur : un résumé de plusieurs phrases ne dépasse pas 3.`;

interface MailTest {
  id: string;
  objet: string;
  categorie: string;
}

// Le jeu de données de l'exercice : les valeurs attendues sont recalculées ici, indépendamment du programme.
const DATASET: MailTest[] = fs
  .readFileSync(new URL("../../exercises/10-banc-d-essai/data/dataset.jsonl", import.meta.url), "utf8")
  .split("\n")
  .filter((l) => l.trim())
  .map((l) => JSON.parse(l));

/** Erreurs de classement simulées : le faux serveur renvoie ces catégories, et l'étiquette attendue pour les autres mails. */
const CONFUSIONS: Record<string, string> = {
  M03: "partenariat",
  M06: "commande",
  M10: "retour",
  M11: "commande",
  M15: "commande",
  M19: "autre",
  M24: "commande",
  M27: "partenariat",
};
const NOTES = [5, 4, 5, 2, 4, 5, 3, 5, 4, 1];
const noteDuJuge = (id: string) => NOTES[Number(id.replace(/\D/g, "")) % NOTES.length];
const resumeSimule = (id: string) => `Résumé simulé du mail ${id}.`;

const normaliser = (s: string) => s.replace(/\s+/g, " ").trim();

/** Tout le texte d'une requête : system et messages. */
function texteRequete(req: RecordedRequest): string {
  return [api.system(req), ...api.messages(req).map((m) => api.text(m.content))].join("\n");
}

interface OptionsBanc {
  dataset?: MailTest[];
  modele?: string;
  predictions?: Record<string, string>;
  pannes?: string[]; // ids dont le tri renvoie une erreur 500 (sans rejeu)
  usageTri?: Record<string, number>;
  usageJuge?: Record<string, number>;
}

/** Vérifie une requête du juge et renvoie l'id du mail jugé. */
function verifierJuge(req: RecordedRequest, dataset: MailTest[]): string {
  mockAssert(
    req.body.model === JUGE,
    `Le juge doit utiliser le modèle ${JUGE} (reçu : ${JSON.stringify(req.body.model)})`,
    "Le juge n'est jamais le modèle évalué lui-même : un modèle tend à préférer ses propres réponses.",
  );
  const format = req.body.output_config?.format;
  const schema = format?.schema ?? {};
  mockAssert(
    format?.type === "json_schema",
    "Le juge doit répondre en sortie structurée (output_config.format de type json_schema)",
    "Une note en texte libre se parse mal ; un schéma rend la lecture du score déterministe.",
  );
  mockAssert(
    schema.properties?.score?.type === "integer" && schema.properties?.justification?.type === "string",
    `Le schéma du juge doit avoir score (integer) et justification (string).\n   reçu : ${JSON.stringify(schema.properties ?? {}).slice(0, 200)}`,
  );
  mockAssert(
    Array.isArray(schema.required) && schema.required.includes("score") && schema.required.includes("justification"),
    "score et justification doivent être requis dans le schéma du juge",
  );
  const texte = texteRequete(req);
  mockAssert(
    normaliser(texte).includes(normaliser(GRILLE)),
    "La requête du juge doit contenir la grille de notation GRILLE, en entier (dans le system ou le message)",
    "Sans grille, le juge note « au feeling » : ses notes ne sont ni reproductibles ni comparables.",
  );
  const id = texte.match(/Résumé simulé du mail (\S+)\./)?.[1];
  mockAssert(id, "La requête du juge doit contenir le résumé à noter, tel que le trieur l'a renvoyé");
  const mail = dataset.find((m) => m.id === id);
  mockAssert(
    mail && texte.includes(mail.objet),
    `La requête du juge doit contenir le mail ${id} (son objet et son corps) : on ne peut pas juger un résumé sans l'original`,
    "Utilise formaterMail / formater_mail(mail) dans le message du juge.",
  );
  return id;
}

/** Le faux serveur du banc : réponses déterministes du trieur (selon l'id du mail) et du juge. */
function mockBanc(opts: OptionsBanc = {}): MockHandler {
  const dataset = opts.dataset ?? DATASET;
  return (req) => {
    mockAssert(req.path === "/v1/messages", `Appel attendu sur /v1/messages, reçu ${req.path}`);
    const proprietes = Object.keys(req.body.output_config?.format?.schema?.properties ?? {});
    if (proprietes.includes("categorie")) {
      // Le trieur (fourni).
      mockAssert(
        req.body.model === (opts.modele ?? DEFAULT_MODEL),
        `Le trieur doit utiliser le modèle évalué, ${opts.modele ?? DEFAULT_MODEL} (reçu : ${JSON.stringify(req.body.model)})`,
        "Passe le modèle lu par lireArguments / lire_arguments à trier().",
      );
      const id = texteRequete(req).match(/<mail id="([^"]+)">/)?.[1];
      mockAssert(id, "Requête du trieur sans <mail id=\"…\"> : utilise trier() tel qu'il est fourni");
      if (opts.pannes?.includes(id)) return reply.error(500, "api_error", "Erreur interne simulée", { retry: false });
      const attendue = dataset.find((m) => m.id === id)?.categorie ?? "autre";
      const categorie = (opts.predictions ?? CONFUSIONS)[id] ?? attendue;
      return reply.structured({ categorie, resume: resumeSimule(id) }, { usage: opts.usageTri });
    }
    const id = verifierJuge(req, dataset);
    return reply.structured(
      { justification: `Justification simulée pour ${id}.`, score: noteDuJuge(id) },
      { usage: opts.usageJuge },
    );
  };
}

/** Métriques attendues, recalculées ici à partir des paires (attendue, prédite). */
function metriquesAttendues(paires: Array<[string, string]>) {
  const matrice: Record<string, Record<string, number>> = {};
  for (const a of CATEGORIES) matrice[a] = Object.fromEntries(CATEGORIES.map((p) => [p, 0]));
  for (const [a, p] of paires) matrice[a][p]++;
  const parCategorie: Record<string, { precision: number | null; rappel: number | null; support: number }> = {};
  for (const c of CATEGORIES) {
    const vp = matrice[c][c];
    const predits = CATEGORIES.reduce((s, a) => s + matrice[a][c], 0);
    const support = CATEGORIES.reduce((s, p) => s + matrice[c][p], 0);
    parCategorie[c] = { precision: predits ? vp / predits : null, rappel: support ? vp / support : null, support };
  }
  const exactitude = paires.filter(([a, p]) => a === p).length / paires.length;
  return { exactitude, parCategorie, matrice };
}

const pairesDataset = (exclus: string[] = []) =>
  DATASET.filter((m) => !exclus.includes(m.id)).map((m) => [m.categorie, CONFUSIONS[m.id] ?? m.categorie] as [string, string]);

function proche(obtenu: unknown, attendu: number | null, quoi: string, indice?: string) {
  if (attendu === null) {
    t.equal(obtenu, null, `${quoi} doit valoir null (non défini)`, indice);
    return;
  }
  t.ok(
    typeof obtenu === "number" && Math.abs(obtenu - attendu) < 0.005,
    `${quoi} : attendu ${attendu.toFixed(4)}, obtenu ${JSON.stringify(obtenu)}`,
    indice,
  );
}

/** Compare les métriques de out/eval.json aux valeurs attendues (au centième). */
function verifierMetriques(evalJson: any, paires: Array<[string, string]>) {
  const attendu = metriquesAttendues(paires);
  proche(evalJson.exactitude, attendu.exactitude, "exactitude", "exactitude = mails bien classés / mails évalués.");
  for (const c of CATEGORIES) {
    const m = evalJson.par_categorie?.[c];
    t.ok(m, `par_categorie.${c} est absent : les 7 catégories doivent figurer, même sans exemple`);
    const a = attendu.parCategorie[c];
    t.equal(m.support, a.support, `par_categorie.${c}.support (mails attendus dans cette catégorie)`);
    proche(m.precision, a.precision, `par_categorie.${c}.precision`, "précision = bien classés dans c / prédits c (null si jamais prédite).");
    proche(m.rappel, a.rappel, `par_categorie.${c}.rappel`, "rappel = bien classés dans c / attendus c (null si aucun attendu).");
  }
  t.equal(
    evalJson.matrice_confusion,
    attendu.matrice,
    "matrice_confusion[attendue][predite] doit compter les mails, avec les 7 catégories en lignes et en colonnes",
    "Initialise toutes les cases à 0, puis incrémente matrice[attendue][predite] pour chaque mail évalué.",
  );
}

const sansAccents = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");

const PETIT_JEU = [
  { id: "T01", de: "a@example.com", objet: "Où est mon colis CMD-3001 ?", corps: "Toujours rien reçu.", categorie: "commande", difficulte: "facile" },
  { id: "T02", de: "b@example.com", objet: "Retour d'un sac à dos", corps: "Je voudrais le renvoyer.", categorie: "retour", difficulte: "facile" },
  { id: "T03", de: "c@example.com", objet: "Gagnez un vélo électrique", corps: "Cliquez ici.", categorie: "spam", difficulte: "facile" },
];

export default defineSpec({
  tests: [
    {
      name: "métriques exactes au centième : exactitude, précision et rappel par catégorie, matrice de confusion",
      mock: mockBanc(),
      check: ({ exitCode, readFile, requests }) => {
        t.equal(exitCode, 0, "Sans --seuil, le programme doit se terminer avec le code 0");
        const evalJson = JSON.parse(readFile("out/eval.json"));
        t.equal(evalJson.n_exemples, DATASET.length, "n_exemples : nombre de lignes du jeu de données");
        t.equal(evalJson.n_evalues, DATASET.length, "n_evalues : tous les mails ont été triés");
        verifierMetriques(evalJson, pairesDataset());
        const tris = api.messageCalls(requests).filter((r) => r.body.output_config?.format?.schema?.properties?.categorie);
        t.equal(tris.length, DATASET.length, "Un appel au trieur par mail du jeu de données est attendu");
      },
    },
    {
      name: "LLM-juge : sortie structurée, grille dans le prompt, mail et résumé fournis ; score moyen et distribution exacts",
      mock: mockBanc(),
      check: ({ readFile, requests }) => {
        const juges = api.messageCalls(requests).filter((r) => r.body.model === JUGE);
        t.equal(juges.length, DATASET.length, `Un appel au juge par mail trié est attendu (${DATASET.length})`);
        const evalJson = JSON.parse(readFile("out/eval.json"));
        t.equal(evalJson.juge, JUGE, `eval.json : juge doit valoir "${JUGE}"`);
        const notes = DATASET.map((m) => noteDuJuge(m.id));
        proche(evalJson.resumes?.score_moyen, notes.reduce((a, b) => a + b, 0) / notes.length, "resumes.score_moyen");
        const distribution = Object.fromEntries([1, 2, 3, 4, 5].map((n) => [String(n), notes.filter((x) => x === n).length]));
        t.equal(evalJson.resumes?.distribution, distribution, "resumes.distribution : nombre de résumés par note, de \"1\" à \"5\"");
        const m04 = evalJson.exemples?.find((e: any) => e.id === "M04");
        t.ok(
          m04?.score_resume === noteDuJuge("M04") && m04?.justification === "Justification simulée pour M04.",
          `exemples : M04 doit porter la note (${noteDuJuge("M04")}) et la justification renvoyées par le juge (reçu : ${JSON.stringify(m04)})`,
        );
      },
    },
    {
      name: "exactitude sous le seuil (--seuil 0.75) : rapports écrits quand même, code de sortie 5",
      args: ["--seuil", "0.75"],
      mock: mockBanc(),
      check: ({ exitCode, readFile, fileExists }) => {
        t.equal(
          exitCode,
          5,
          "Exactitude 71,4 % < seuil 75 % : le code de sortie doit être 5, pour bloquer la CI",
          "Un code distinct de 1 : la CI distingue « le trieur a régressé » de « le banc a planté ».",
        );
        t.ok(fileExists("out/eval.md"), "out/eval.md doit être écrit même sous le seuil : c'est lui qu'on lit pour comprendre");
        const evalJson = JSON.parse(readFile("out/eval.json"));
        t.equal(evalJson.seuil, 0.75, "eval.json : seuil doit reprendre la valeur de --seuil");
        t.equal(evalJson.reussi, false, "eval.json : reussi doit valoir false sous le seuil");
      },
    },
    {
      name: "exactitude au-dessus du seuil (--seuil 0.7) : code de sortie 0",
      args: ["--seuil", "0.7"],
      mock: mockBanc(),
      check: ({ exitCode, readFile }) => {
        t.equal(exitCode, 0, "Exactitude 71,4 % ≥ seuil 70 % : le code de sortie doit être 0");
        const evalJson = JSON.parse(readFile("out/eval.json"));
        t.equal(evalJson.reussi, true, "eval.json : reussi doit valoir true au-dessus du seuil");
      },
    },
    {
      name: "out/eval.json et out/eval.md conformes au contrat (petit jeu : catégorie jamais prédite, catégorie absente)",
      files: { "data/dataset.jsonl": PETIT_JEU.map((m) => JSON.stringify(m)).join("\n") + "\n" },
      mock: mockBanc({ dataset: PETIT_JEU, predictions: { T01: "commande", T02: "commande", T03: "autre" } }),
      check: (r) => {
        t.equal(r.exitCode, 0, "Le programme doit se terminer avec le code 0");
        const evalJson = readJson(r, "out/eval.json");
        for (const cle of ["modele", "juge", "n_exemples", "n_evalues", "exactitude", "par_categorie", "matrice_confusion", "resumes", "cout", "seuil", "reussi", "erreurs", "exemples"]) {
          t.ok(cle in evalJson, `eval.json : la clé « ${cle} » est absente`);
        }
        t.equal(evalJson.modele, DEFAULT_MODEL, `eval.json : modele vaut le modèle évalué (${DEFAULT_MODEL} par défaut)`);
        t.equal([evalJson.seuil, evalJson.reussi], [null, null], "Sans --seuil, seuil et reussi valent null");
        t.equal(evalJson.erreurs, [], "erreurs doit être une liste vide quand tout a fonctionné");
        t.equal(
          Object.keys(evalJson.par_categorie ?? {}).sort(),
          [...CATEGORIES].sort(),
          "par_categorie doit contenir les 7 catégories, même celles sans exemple",
        );
        verifierMetriques(evalJson, [["commande", "commande"], ["retour", "commande"], ["spam", "autre"]]);
        t.ok(
          Array.isArray(evalJson.exemples) && evalJson.exemples.length === 3,
          "exemples : un élément par mail évalué, dans l'ordre du jeu de données",
        );
        t.equal(
          evalJson.exemples.map((e: any) => [e.id, e.attendue, e.predite, e.resume]),
          [["T01", "commande", "commande", resumeSimule("T01")], ["T02", "retour", "commande", resumeSimule("T02")], ["T03", "spam", "autre", resumeSimule("T03")]],
          "exemples : id, attendue, predite et resume de chaque mail",
        );
        const { classifieur, juge, total } = evalJson.cout ?? {};
        t.ok(
          [classifieur, juge, total].every((x) => typeof x === "number" && x > 0) && Math.abs(total - classifieur - juge) < 1e-9,
          `cout : classifieur, juge et total (= classifieur + juge) en dollars, positifs (reçu : ${JSON.stringify(evalJson.cout)})`,
        );
        const md = sansAccents(r.readFile("out/eval.md"));
        t.match(md, /Exactitude/, "out/eval.md doit afficher l'exactitude", "Écris le rendu de rapportMarkdown / rapport_markdown(resultat).");
        for (const c of CATEGORIES) t.ok(md.includes(`| ${c} |`), `out/eval.md : une ligne de tableau pour la catégorie ${c} est attendue`);
        t.ok(md.includes("T02") && md.includes("T03"), "out/eval.md doit lister les mails mal classés (T02, T03)");
      },
    },
    {
      name: "une erreur de l'API sur un mail est comptée à part, pas comme une mauvaise réponse",
      mock: mockBanc({ pannes: ["M15"] }),
      check: ({ exitCode, readFile, requests }) => {
        t.equal(exitCode, 0, "Une panne sur un mail ne doit pas arrêter le banc (code 0)", "Rattrape Anthropic.APIError / anthropic.APIError autour de trier().");
        const evalJson = JSON.parse(readFile("out/eval.json"));
        const erreur = (evalJson.erreurs ?? []).find((e: any) => e.id === "M15");
        t.ok(
          erreur && erreur.etape === "tri" && typeof erreur.raison === "string",
          `erreurs doit contenir { id: "M15", etape: "tri", raison } (reçu : ${JSON.stringify(evalJson.erreurs)})`,
        );
        t.equal(evalJson.n_evalues, DATASET.length - 1, "n_evalues : le mail en panne n'est pas évalué");
        t.ok(!(evalJson.exemples ?? []).some((e: any) => e.id === "M15"), "exemples ne doit pas contenir le mail en panne");
        verifierMetriques(evalJson, pairesDataset(["M15"]));
        const juges = api.messageCalls(requests).filter((r) => r.body.model === JUGE);
        t.equal(juges.length, DATASET.length - 1, "Pas d'appel au juge pour un mail dont le tri a échoué");
      },
    },
    {
      name: "--modele claude-haiku-5-5 : le trieur change de modèle, pas le juge ; coût de l'évaluation aux bons tarifs",
      args: ["--modele", "claude-haiku-5-5"],
      mock: mockBanc({
        modele: "claude-haiku-5-5",
        usageTri: { input_tokens: 1200, output_tokens: 150 },
        usageJuge: { input_tokens: 900, output_tokens: 120 },
      }),
      check: ({ exitCode, readFile }) => {
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        const evalJson = JSON.parse(readFile("out/eval.json"));
        t.equal([evalJson.modele, evalJson.juge], ["claude-haiku-5-5", JUGE], "eval.json : modele et juge");
        const n = DATASET.length;
        const classifieur = (n * (1200 * 0.1 + 150 * 0.5)) / 1_000_000;
        const juge = (n * (900 * MODEL_PRICES[JUGE].input + 120 * MODEL_PRICES[JUGE].output)) / 1_000_000;
        const cout = evalJson.cout ?? {};
        const indice = "Additionne coutAppel / cout_appel(modèle, response.usage) pour chaque appel : Haiku 0,10 $ / 0,50 $, Sonnet 2 $ / 10 $ par million de tokens.";
        t.ok(Math.abs(cout.classifieur - classifieur) < 1e-9, `cout.classifieur : attendu ${classifieur.toFixed(6)} $, obtenu ${cout.classifieur}`, indice);
        t.ok(Math.abs(cout.juge - juge) < 1e-9, `cout.juge : attendu ${juge.toFixed(6)} $, obtenu ${cout.juge}`, indice);
        t.ok(Math.abs(cout.total - classifieur - juge) < 1e-9, `cout.total : attendu ${(classifieur + juge).toFixed(6)} $, obtenu ${cout.total}`);
      },
    },
  ],
});
