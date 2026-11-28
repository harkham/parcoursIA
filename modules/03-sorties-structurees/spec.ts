/**
 * Tests du module 03 : trieur de boîte mail en sortie structurée.
 *
 * Le programme traite les 15 mails de data/inbox/ (ordre alphabétique), une requête par mail.
 * Le faux serveur répond, pour le mail n°i, la fiche SIMULES[i] (ou un refus, une troncature,
 * une fiche invalide selon le test). On vérifie le schéma envoyé, l'ordre des requêtes,
 * le contenu exact de out/triage.json, la gestion des cas d'erreur et le récapitulatif.
 */
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_MODEL,
  api,
  defineSpec,
  mockAssert,
  readJson,
  reply,
  t,
  type MockResponse,
  type RecordedRequest,
} from "../../platform/cli/kit.ts";

const CATEGORIES = ["commande", "retour", "reclamation", "question_produit", "partenariat", "spam", "autre"];
const CHAMPS = ["categorie", "urgence", "langue", "resume", "actions"];
const NON_PRIS_EN_CHARGE = ["minimum", "maximum", "multipleOf", "minLength", "maxLength"];
const SORTIE = "out/triage.json";

// ───────────────────────────── Les mails (lus depuis les données de l'exercice) ─────────────────────────────

const DOSSIER = fileURLToPath(new URL("../../exercises/03-trieur-inbox/data/inbox/", import.meta.url));
const MAILS = fs
  .readdirSync(DOSSIER)
  .filter((f) => f.endsWith(".eml"))
  .sort()
  .map((fichier) => {
    const brut = fs.readFileSync(DOSSIER + fichier, "utf8");
    return {
      fichier,
      objet: /^Subject:\s*(.+)$/m.exec(brut)![1].trim(),
      adresse: /^From:.*<([^>]+)>/m.exec(brut)![1].trim(),
    };
  });

// ───────────────────────────── Les fiches simulées, une par mail, dans l'ordre ─────────────────────────────

type Fiche = { categorie: string; urgence: number; langue: string; resume: string; actions: string[] };
const fiche = (categorie: string, urgence: number, langue: string, resume: string, actions: string[]): Fiche => ({
  categorie,
  urgence,
  langue,
  resume,
  actions,
});

const SIMULES: Fiche[] = [
  fiche("spam", 1, "fr", "Faux mail de sécurité imitant Cordée qui demande des informations de paiement : hameçonnage.", []),
  fiche("reclamation", 3, "fr", "Un moniteur signale qu'un mousqueton HMS Verrou (MOU-103, CMD-1071) se dévisse seul, avant une sortie de groupe samedi.", [
    "Transmettre au responsable qualité",
    "Demander une photo et le numéro de lot",
    "Proposer le remplacement des 6 mousquetons avant samedi",
  ]),
  fiche("reclamation", 3, "fr", "Tente Refuge 2 places (CMD-1074) livrée avec un arceau cassé ; départ samedi, menace de litige bancaire.", [
    "Expédier une tente de remplacement en express",
    "Répondre au client ce matin avec une solution datée",
  ]),
  fiche("question_produit", 1, "fr", "Une cliente demande si le sac Étoile 0 °C et le matelas Nuit douce suffisent pour un bivouac en février.", [
    "Répondre avec les températures de confort du sac Étoile",
  ]),
  fiche("commande", 3, "fr", "Erreur d'adresse sur la commande CMD-1079, pas encore expédiée : livrer à Grenoble au lieu de Lyon.", [
    "Bloquer l'expédition de CMD-1079",
    "Corriger l'adresse de livraison",
  ]),
  fiche("commande", 2, "en", "Une cliente genevoise demande quand arrivera la commande CMD-1066, bloquée en douane, et les frais à prévoir.", [
    "Vérifier le suivi de CMD-1066",
    "Répondre en anglais sur les frais de douane",
  ]),
  fiche("retour", 1, "fr", "Une cliente veut échanger des chaussons Parmelan 39 contre une pointure 40 (CMD-1068).", ["Envoyer l'étiquette de retour"]),
  fiche("partenariat", 1, "fr", "Le club Grimpe Semnoz (120 licenciés) propose une remise pour ses membres contre de la visibilité.", [
    "Transmettre au responsable marketing",
  ]),
  fiche("spam", 1, "fr", "Démarchage non sollicité pour un service de référencement.", []),
  fiche("retour", 2, "fr", "Remboursement du sac Tournette 35 L (CMD-1052) toujours pas reçu, retour livré le 4 novembre.", [
    "Vérifier la réception du retour à l'entrepôt",
    "Déclencher le remboursement de CMD-1052",
  ]),
  fiche("question_produit", 1, "fr", "Un client au pied large (27 cm) demande quelle pointure choisir pour les chaussures Lapiaz.", [
    "Répondre avec le guide des tailles des Lapiaz",
  ]),
  fiche("autre", 1, "fr", "Candidature spontanée pour un poste de vendeuse à la boutique d'Annecy.", ["Transférer la candidature aux RH"]),
  fiche("commande", 2, "fr", "Un collège demande un devis pour 8 baudriers Salève et 8 casques Bergerie, livrables avant le 14 décembre.", [
    "Établir un devis au nom du collège",
  ]),
  fiche("partenariat", 1, "fr", "Une créatrice de vidéos de randonnée propose de tester du matériel contre des produits offerts.", [
    "Transmettre au responsable marketing",
  ]),
  fiche("question_produit", 2, "it", "Un client italien demande si la corde Fil d'Ariane 70 m est disponible à Chamonix pour samedi.", [
    "Vérifier le stock de COR-103 à Chamonix",
  ]),
];

if (SIMULES.length !== MAILS.length) {
  throw new Error(`spec 03 : ${MAILS.length} mails dans data/inbox mais ${SIMULES.length} fiches simulées`);
}

/** Le scénario du faux serveur : la fiche simulée du mail n°i, sauf exceptions propres au test. */
function scenario(exceptions: Record<number, () => MockResponse> = {}) {
  return (_req: RecordedRequest, ctx: { count: number }): MockResponse => {
    const i = ctx.count;
    mockAssert(i < MAILS.length, `Requête n°${i + 1} inattendue : il n'y a que ${MAILS.length} mails`, "Une seule requête par mail, sans nouvel essai.");
    return exceptions[i]?.() ?? reply.structured(SIMULES[i]);
  };
}

const attendue = (i: number) => ({ fichier: MAILS[i].fichier, ...SIMULES[i] });

// ───────────────────────────── Lecture des schémas (Zod et Pydantic ne les écrivent pas pareil) ─────────────────────────────

type Json = any;

/** Suit un $ref local (#/$defs/...) : Pydantic en produit pour une Enum ou un modèle imbriqué. */
function resoudre(schema: Json, racine: Json): Json {
  if (schema && typeof schema.$ref === "string" && schema.$ref.startsWith("#/")) {
    return schema.$ref
      .slice(2)
      .split("/")
      .reduce((acc: Json, cle: string) => acc?.[cle], racine);
  }
  return schema;
}

/** Le schéma et ses variantes (anyOf / allOf), $ref résolus. */
function variantes(schema: Json, racine: Json): Json[] {
  const s = resoudre(schema, racine);
  if (!s || typeof s !== "object") return [];
  return [s, ...[...(s.anyOf ?? []), ...(s.allOf ?? [])].flatMap((x: Json) => variantes(x, racine))];
}

/** Valeurs littérales autorisées : enum, ou anyOf de const (z.union de z.literal). Triées, pour ignorer l'ordre. */
function litteraux(schema: Json, racine: Json): unknown[] {
  const valeurs = variantes(schema, racine).flatMap((v) => [...(Array.isArray(v.enum) ? v.enum : []), ...("const" in v ? [v.const] : [])]);
  return [...new Set(valeurs)].sort((a, b) => String(a).localeCompare(String(b)));
}
const typesDe = (schema: Json, racine: Json): string[] =>
  variantes(schema, racine).flatMap((v) => (Array.isArray(v.type) ? v.type : v.type ? [v.type] : []));

/** Chemins de tous les mots-clés non pris en charge présents dans le schéma. */
function motsClesInterdits(noeud: Json, chemin = "schema"): string[] {
  if (!noeud || typeof noeud !== "object") return [];
  if (Array.isArray(noeud)) return noeud.flatMap((x, i) => motsClesInterdits(x, `${chemin}[${i}]`));
  return Object.entries(noeud).flatMap(([cle, valeur]) => [
    ...(NON_PRIS_EN_CHARGE.includes(cle) && typeof valeur === "number" ? [`${chemin}.${cle}`] : []),
    ...(cle === "properties" && valeur && typeof valeur === "object"
      ? Object.entries(valeur as object).flatMap(([nom, sous]) => motsClesInterdits(sous, `${chemin}.properties.${nom}`))
      : motsClesInterdits(valeur, `${chemin}.${cle}`)),
  ]);
}

/** Vérifie le schéma de sortie d'une requête (dans un handler : l'échec remonte au test). */
function verifierSchema(req: RecordedRequest, ou: string) {
  mockAssert(
    req.body.model === DEFAULT_MODEL,
    `${ou} : le modèle doit être "${DEFAULT_MODEL}" (reçu : ${JSON.stringify(req.body.model)})`,
    "Utilise la constante MODEL fournie : les tests tournent sans CLAUDE_MODEL, donc avec le modèle par défaut.",
  );
  const format = req.body.output_config?.format;
  mockAssert(
    format?.type === "json_schema" && format.schema && typeof format.schema === "object",
    `${ou} : output_config.format doit être { type: "json_schema", schema } (reçu : ${JSON.stringify(req.body.output_config ?? null).slice(0, 200)})`,
    "TS : output_config: { format: zodOutputFormat(Triage) }. Python : output_config={\"format\": {\"type\": \"json_schema\", \"schema\": anthropic.transform_schema(Triage)}}.",
  );
  const racine = format.schema;
  const schema = resoudre(racine, racine);
  mockAssert(schema.type === "object", `${ou} : le schéma racine doit être de type "object"`);
  mockAssert(
    schema.additionalProperties === false,
    `${ou} : le schéma racine doit avoir additionalProperties: false`,
    "C'est obligatoire pour les sorties structurées. Zod et Pydantic l'ajoutent via zodOutputFormat / transform_schema.",
  );
  const proprietes = Object.keys(schema.properties ?? {}).sort();
  mockAssert(
    JSON.stringify(proprietes) === JSON.stringify([...CHAMPS].sort()),
    `${ou} : le schéma doit décrire exactement les champs ${CHAMPS.join(", ")} (reçu : ${proprietes.join(", ") || "aucun"})`,
    "`fichier` n'en fait pas partie : c'est le programme qui l'ajoute, il le connaît déjà.",
  );
  const requis = Array.isArray(schema.required) ? schema.required : [];
  const manquants = CHAMPS.filter((c) => !requis.includes(c));
  mockAssert(manquants.length === 0, `${ou} : champs absents de required : ${manquants.join(", ")}`, "Tous les champs de la fiche sont obligatoires.");

  const p = schema.properties;
  const categories = litteraux(p.categorie, racine);
  mockAssert(
    JSON.stringify(categories) === JSON.stringify([...CATEGORIES].sort((a, b) => a.localeCompare(b))),
    `${ou} : categorie doit être un enum des 7 catégories (reçu : ${JSON.stringify(resoudre(p.categorie, racine))})`,
    "z.enum(CATEGORIES) en TS, le type Categorie (Literal) en Python.",
  );
  mockAssert(
    typesDe(p.urgence, racine).includes("integer") || JSON.stringify(litteraux(p.urgence, racine)) === "[1,2,3]",
    `${ou} : urgence doit être un entier (type "integer", ou les seules valeurs 1, 2 et 3) (reçu : ${JSON.stringify(resoudre(p.urgence, racine))})`,
    "z.number().int() en TS, int en Python.",
  );
  for (const champ of ["langue", "resume"]) {
    mockAssert(typesDe(p[champ], racine).includes("string"), `${ou} : ${champ} doit être de type "string"`);
  }
  const actions = resoudre(p.actions, racine);
  mockAssert(
    typesDe(actions, racine).includes("array") && typesDe(actions?.items, racine).includes("string"),
    `${ou} : actions doit être un tableau de chaînes (type "array", items de type "string")`,
  );
  const interdits = motsClesInterdits(racine);
  mockAssert(
    interdits.length === 0,
    `${ou} : le schéma contient des contraintes non prises en charge par l'API (erreur 400) : ${interdits.join(", ")}`,
    "Les SDK retirent minimum, maximum, minLength… et les vérifient côté client. Ne les écris pas dans un schéma brut.",
  );
}

// ───────────────────────────── Lecture du résultat ─────────────────────────────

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

function lireTriage(r: { readFile(rel: string): string }): Json[] {
  const contenu = readJson(r, SORTIE);
  t.ok(Array.isArray(contenu), `${SORTIE} doit contenir un tableau JSON (une entrée par mail)`);
  t.equal(contenu.length, MAILS.length, `${SORTIE} doit contenir une entrée par mail`);
  return contenu;
}

function verifierEntreeOk(entree: Json, i: number) {
  t.equal(
    canonique(entree),
    canonique(attendue(i)),
    `Entrée n°${i + 1} de ${SORTIE} (${MAILS[i].fichier}) : elle doit reprendre exactement la fiche renvoyée par Claude, plus le champ fichier`,
    "{ fichier: mail.fichier, ...fiche } : aucun champ en plus, aucun en moins, valeurs telles quelles.",
  );
}

function verifierEntreeErreur(entree: Json, i: number, code: string, pourquoi: string) {
  t.equal(entree?.fichier, MAILS[i].fichier, `Entrée n°${i + 1} : fichier doit valoir "${MAILS[i].fichier}"`);
  t.equal(entree?.erreur, code, `Entrée n°${i + 1} (${MAILS[i].fichier}) : ${pourquoi}, erreur doit valoir "${code}"`);
  t.ok(
    !("categorie" in entree),
    `Entrée n°${i + 1} (${MAILS[i].fichier}) : une entrée en erreur ne doit pas contenir de categorie`,
    "Une entrée en erreur contient fichier, erreur et detail, rien d'autre : personne ne doit la prendre pour un tri réussi.",
  );
}

// ───────────────────────────── Les tests ─────────────────────────────

export default defineSpec({
  tests: [
    {
      name: "envoie le schéma de la fiche (enum, required, additionalProperties) dans chaque requête",
      mock: (req, ctx) => {
        verifierSchema(req, `Requête n°${ctx.count + 1}`);
        mockAssert(
          Number.isInteger(req.body.max_tokens) && req.body.max_tokens > 0,
          `Requête n°${ctx.count + 1} : max_tokens doit être un entier positif`,
        );
        return scenario()(req, ctx);
      },
      check: ({ exitCode, requests }) => {
        t.equal(api.messageCalls(requests).length, MAILS.length, `Il faut exactement une requête par mail (${MAILS.length} mails)`);
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
      },
    },
    {
      name: "un mail par requête, dans l'ordre alphabétique, sans historique",
      mock: (req, ctx) => {
        const i = ctx.count;
        const ou = `Requête n°${i + 1}`;
        const msgs = api.messages(req);
        mockAssert(
          msgs.length === 1 && msgs[0].role === "user",
          `${ou} : il faut exactement un message, de rôle user (reçu : ${msgs.length} message(s) : ${msgs.map((m) => m.role).join(", ")})`,
          "Chaque mail est une conversation neuve : ne réutilise pas le tableau messages d'un mail à l'autre.",
        );
        const texte = api.text(msgs[0].content);
        const mail = MAILS[i];
        mockAssert(
          !!mail && texte.includes(mail.objet) && texte.includes(mail.adresse),
          `${ou} : le message doit contenir le mail ${mail?.fichier} (objet « ${mail?.objet} » et adresse de l'expéditeur)`,
          "Les mails sont traités par ordre alphabétique de nom de fichier. formaterMail(mail) / formater_mail(mail) met en forme un mail complet.",
        );
        const autres = MAILS.filter((m, j) => j !== i && texte.includes(m.objet)).map((m) => m.fichier);
        mockAssert(autres.length === 0, `${ou} : le message ne doit contenir qu'un seul mail (trouvé aussi : ${autres.join(", ")})`);
        return scenario()(req, ctx);
      },
      check: ({ requests }) => {
        t.equal(api.messageCalls(requests).length, MAILS.length, `Il faut exactement une requête par mail (${MAILS.length} mails)`);
      },
    },
    {
      name: "out/triage.json reprend exactement les fiches renvoyées, avec le nom de chaque fichier",
      mock: scenario(),
      check: (r) => {
        t.equal(r.exitCode, 0, "Le programme doit se terminer avec le code 0");
        const entrees = lireTriage(r);
        entrees.forEach((e, i) => verifierEntreeOk(e, i));
      },
    },
    {
      name: "un refus ou une réponse tronquée marque l'entrée en erreur sans arrêter le lot",
      mock: scenario({
        3: () => reply.refusal({ explanation: "Contenu refusé par les classifieurs de sécurité." }),
        7: () => reply.maxTokens('{"categorie": "partenariat", "urgence": 1, "langue": "fr", "resume": "Le club Grimpe Se'),
      }),
      check: (r) => {
        t.equal(api.messageCalls(r.requests).length, MAILS.length, "Le lot doit continuer après un refus ou une troncature, sans nouvel essai : une requête par mail");
        t.equal(r.exitCode, 0, "Un lot mené jusqu'au bout se termine avec le code 0, même avec des entrées en erreur");
        const entrees = lireTriage(r);
        verifierEntreeErreur(entrees[3], 3, "refus", 'stop_reason "refusal"');
        verifierEntreeErreur(entrees[7], 7, "tronquee", 'stop_reason "max_tokens" (JSON coupé)');
        entrees.forEach((e, i) => {
          if (i !== 3 && i !== 7) verifierEntreeOk(e, i);
        });
      },
    },
    {
      name: "valide côté client : urgence hors de 1 à 3, résumé vide ou urgence 3 sans action donnent une entrée invalide",
      mock: scenario({
        2: () => reply.structured({ ...SIMULES[2], actions: [] }),
        5: () => reply.structured({ ...SIMULES[5], urgence: 5 }),
        10: () => reply.structured({ ...SIMULES[10], resume: "" }),
      }),
      check: (r) => {
        t.equal(r.exitCode, 0, "Un lot mené jusqu'au bout se termine avec le code 0, même avec des entrées en erreur");
        const entrees = lireTriage(r);
        verifierEntreeErreur(entrees[5], 5, "invalide", "urgence 5 (l'API ne garantit pas minimum/maximum : c'est à toi de valider)");
        verifierEntreeErreur(entrees[10], 10, "invalide", "resume vide");
        verifierEntreeErreur(entrees[2], 2, "invalide", "urgence 3 sans aucune action (règle métier)");
        entrees.forEach((e, i) => {
          if (![2, 5, 10].includes(i)) verifierEntreeOk(e, i);
        });
      },
    },
    {
      name: "affiche le récapitulatif : comptes par catégorie, urgences 3 et erreurs",
      mock: scenario({ 11: () => reply.refusal() }),
      check: ({ stdout }) => {
        // Mail n°11 (catégorie « autre ») refusé : « autre » doit tomber à 0 et l'erreur être listée.
        const comptes: Record<string, number> = Object.fromEntries(CATEGORIES.map((c) => [c, 0]));
        SIMULES.forEach((f, i) => {
          if (i !== 11) comptes[f.categorie]++;
        });
        for (const c of CATEGORIES) {
          const m = new RegExp(`^\\s*${c} : (\\d+)\\s*$`, "m").exec(stdout);
          t.ok(m, `Le récapitulatif doit contenir une ligne « ${c} : <nombre> »`, "Utilise afficherRecapitulatif / afficher_recapitulatif, fourni dans le module inbox.");
          t.equal(Number(m[1]), comptes[c], `Nombre de mails dans la catégorie ${c}`, "Les entrées en erreur ne comptent dans aucune catégorie.");
        }
        const urgents = [...stdout.matchAll(/^\s*!\s+(\S+\.eml)/gm)].map((m) => m[1]).sort();
        const attendus = MAILS.filter((_, i) => SIMULES[i].urgence === 3).map((m) => m.fichier).sort();
        t.equal(urgents, attendus, "Les lignes « ! <fichier> » doivent lister exactement les mails d'urgence 3");
        const erreurs = [...stdout.matchAll(/^\s*x\s+(\S+\.eml)/gm)].map((m) => m[1]);
        t.equal(erreurs, [MAILS[11].fichier], "Les lignes « x <fichier> » doivent lister exactement les mails en erreur");
      },
    },
    {
      name: "erreur de l'API : arrêt du lot, message propre, code 1 et aucun fichier écrit",
      mock: scenario({ 2: () => reply.error(400, "invalid_request_error", "messages.0.content: texte invalide (erreur simulée)") }),
      check: ({ exitCode, stderr, requests, fileExists }) => {
        t.equal(exitCode, 1, "Une erreur de l'API doit arrêter le programme avec le code 1");
        t.equal(api.messageCalls(requests).length, 3, "Le lot doit s'arrêter à la première erreur de l'API (3e mail)");
        t.ok(!fileExists(SORTIE), `${SORTIE} ne doit pas être écrit quand le lot est interrompu`);
        t.ok(
          !/Traceback|\n\s+at\s/.test(stderr),
          "Le message d'erreur doit être propre, sans trace de pile",
          "Attrape Anthropic.APIError / anthropic.APIError et affiche un message clair sur stderr.",
        );
      },
    },
  ],
});
