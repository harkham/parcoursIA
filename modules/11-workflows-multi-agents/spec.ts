/**
 * Tests du module 11 : pipeline de réponse aux mails (routeur → rédacteur → relecteur, en parallèle).
 *
 * Les mails sont traités en parallèle : l'ordre des requêtes varie d'une exécution à l'autre.
 * Le faux serveur ne suit donc pas un scénario ordonné : il reconnaît chaque requête
 *   - à son ÉTAPE, d'après la sortie structurée demandée (categorie → routeur, ok/problemes → relecteur,
 *     aucune → rédacteur) ;
 *   - à son MAIL, d'après l'adresse de l'expéditeur, présente dans le mail complet envoyé en message user.
 * Son état (nombre de rédactions et de relectures par mail) est rangé par exécution (ctx.baseUrl) :
 * le même spec sert pour TypeScript puis pour Python.
 */
import { MODEL_PRICES, DEFAULT_MODEL, api, defineSpec, mockAssert, readJson, reply, t, type MockHandler, type RecordedRequest } from "../../platform/cli/kit.ts";

const CATEGORIES = ["livraison", "retour", "conseil", "autre"];
const HAIKU = "claude-haiku-5-5";
const PRINCIPAL = DEFAULT_MODEL; // rédacteur et relecteur (Sonnet 5.5 par défaut)
const MAX_RELECTURES = 2;

/** Les mails de data/inbox : un jeton ASCII unique (l'adresse de l'expéditeur) et la catégorie que renvoie le faux routeur. */
const MAILS: Record<string, { jeton: string; categorie: string }> = {
  "01-colis-tente-en-retard.txt": { jeton: "mathilde.rochas@example.net", categorie: "livraison" },
  "02-baudrier-trop-petit.txt": { jeton: "karim.belkacem@example.net", categorie: "retour" },
  "03-chaussons-premiere-salle.txt": { jeton: "elodie.marchand@example.net", categorie: "conseil" },
  "04-doudoune-couture-craquee.txt": { jeton: "hugo.perrin@example.net", categorie: "retour" },
  "05-changement-adresse-livraison.txt": { jeton: "sophie.vasseur@example.net", categorie: "livraison" },
  "06-sac-pour-le-gr20.txt": { jeton: "thomas.giraud@example.net", categorie: "conseil" },
  "07-facture-association.txt": { jeton: "tresorerie.grimpeurs-semnoz@example.org", categorie: "autre" },
  "08-remboursement-pas-recu.txt": { jeton: "nadia.lefort@example.net", categorie: "retour" },
  "09-proposition-partenariat-guide.txt": { jeton: "bastien.morel@example.com", categorie: "autre" },
};
const FICHIERS = Object.keys(MAILS).sort();
const nomDe = (fichier: string) => fichier.replace(/\.txt$/, "");

/** Tokens fixes par étape : le rapport ne dépend pas de la longueur des prompts. */
const USAGE = {
  routeur: { input_tokens: 420, output_tokens: 25 },
  redacteur: { input_tokens: 1300, output_tokens: 480 },
  relecteur: { input_tokens: 1650, output_tokens: 90 },
};
type Etape = keyof typeof USAGE;

// ───────────────────────────── Reconnaître une requête ─────────────────────────────

function proprietesFormat(req: RecordedRequest): Record<string, any> | undefined {
  const format = req.body?.output_config?.format;
  return format ? (format.schema?.properties ?? {}) : undefined;
}

/** L'étape d'une requête d'après sa sortie structurée ; undefined si elle n'est pas reconnue. */
function etapeDe(req: RecordedRequest): Etape | undefined {
  const proprietes = proprietesFormat(req);
  if (!proprietes) return "redacteur";
  if ("categorie" in proprietes) return "routeur";
  if ("ok" in proprietes && "problemes" in proprietes) return "relecteur";
  return undefined;
}

/** Le(s) mail(s) dont le jeton figure dans les messages user. */
function mailsDe(req: RecordedRequest): string[] {
  const texte = api.allUserText(req);
  return FICHIERS.filter((f) => texte.includes(MAILS[f].jeton));
}

/** Les appels d'une étape pour un mail (pour les vérifications après exécution). */
function appels(requests: RecordedRequest[], fichier: string, etape?: Etape): RecordedRequest[] {
  return api
    .messageCalls(requests)
    .filter((r) => mailsDe(r).length === 1 && mailsDe(r)[0] === fichier && (!etape || etapeDe(r) === etape));
}

// ───────────────────────────── Le faux serveur ─────────────────────────────

interface Scenario {
  /** Catégorie renvoyée par le routeur pour certains mails (sinon celle de MAILS). */
  categories?: Record<string, string>;
  /** Verdict du relecteur pour la n-ième relecture d'un mail (défaut : accepté). */
  verdict?: (fichier: string, numero: number) => { ok: boolean; problemes: string[] };
  /** Mails pour lesquels le rédacteur refuse (stop_reason refusal). */
  refusRedacteur?: string[];
  /** Latence simulée de chaque réponse. */
  delayMs?: number;
}

const remarque = (fichier: string, numero: number) =>
  `REMARQUE-${nomDe(fichier)}-${numero} : la règle 7 n'est pas respectée, une date de livraison est inventée.`;

function scenario(s: Scenario = {}): MockHandler {
  // Nombre de rédactions et de relectures par mail, pour CETTE exécution.
  const executions = new Map<string, Map<string, { redactions: number; relectures: number }>>();

  return (req, ctx) => {
    mockAssert(
      req.method === "POST" && req.path === "/v1/messages",
      `Appel inattendu : ${req.method} ${req.path} (seul POST /v1/messages est attendu)`,
    );
    const etape = etapeDe(req);
    mockAssert(
      etape,
      `Sortie structurée non reconnue (propriétés du schéma : ${JSON.stringify(Object.keys(proprietesFormat(req) ?? {}))})`,
      "Le routeur demande { categorie }, le relecteur { ok, problemes } ; le rédacteur répond en texte libre, sans output_config.format.",
    );
    const trouves = mailsDe(req);
    mockAssert(
      trouves.length === 1,
      `Requête du ${etape} : le message user doit contenir le mail complet d'UN client, en-têtes compris (mails reconnus : ${trouves.length})`,
      "Envoie tout le texte du mail (De, Objet, Date, corps), entre balises <mail>, dans le message user.",
    );
    const fichier = trouves[0];
    const nom = nomDe(fichier);
    const parMail = executions.get(ctx.baseUrl) ?? new Map();
    executions.set(ctx.baseUrl, parMail);
    const etat = parMail.get(fichier) ?? { redactions: 0, relectures: 0 };
    parMail.set(fichier, etat);
    const opts = { usage: USAGE[etape], delayMs: s.delayMs };

    mockAssert(
      !api.system(req).includes(MAILS[fichier].jeton),
      `${fichier}, ${etape} : le mail du client ne doit pas être dans le prompt système`,
      "Le system contient les consignes, stables d'un mail à l'autre ; le mail est une donnée et va dans le message user.",
    );

    if (etape === "routeur") {
      mockAssert(
        req.body.model === HAIKU,
        `${fichier} : le routeur doit utiliser "${HAIKU}" (reçu : ${JSON.stringify(req.body.model)})`,
        "Classer un mail est une tâche simple : le petit modèle suffit, pour bien moins cher.",
      );
      return reply.structured({ categorie: s.categories?.[fichier] ?? MAILS[fichier].categorie }, opts);
    }

    if (etape === "redacteur") {
      etat.redactions++;
      mockAssert(
        req.body.model === PRINCIPAL,
        `${fichier} : le rédacteur doit utiliser "${PRINCIPAL}" (reçu : ${JSON.stringify(req.body.model)})`,
      );
      mockAssert(
        etat.redactions <= MAX_RELECTURES,
        `${fichier} : ${etat.redactions}e rédaction demandée : au plus ${MAX_RELECTURES} rédactions par mail (2 relectures au maximum)`,
        "Après la 2e relecture, on s'arrête, même si le brouillon est encore refusé : il est gardé et marqué « non validé ».",
      );
      if (etat.redactions === 2) {
        mockAssert(
          api.allUserText(req).includes(`REMARQUE-${nom}-1`),
          `${fichier} : la réécriture doit transmettre au rédacteur les remarques du relecteur (« problemes »)`,
          "Mets la liste problemes du verdict dans le message user de la réécriture, avec le brouillon refusé.",
        );
      }
      if (s.refusRedacteur?.includes(fichier)) {
        return reply.refusal({ usage: USAGE.redacteur, delayMs: s.delayMs });
      }
      return reply.text(
        `BROUILLON-${nom}-v${etat.redactions}\n\nBonjour,\n\nMerci pour votre message, nous nous en occupons.\n\nL'équipe Cordée, service client`,
        opts,
      );
    }

    etat.relectures++;
    mockAssert(
      req.body.model === PRINCIPAL,
      `${fichier} : le relecteur doit utiliser "${PRINCIPAL}" (reçu : ${JSON.stringify(req.body.model)})`,
    );
    mockAssert(
      etat.relectures <= MAX_RELECTURES,
      `${fichier} : ${etat.relectures}e relecture : au plus ${MAX_RELECTURES} relectures par mail`,
      "Compte les relectures et arrête la boucle à 2.",
    );
    mockAssert(
      !s.refusRedacteur?.includes(fichier),
      `${fichier} : le rédacteur a refusé (stop_reason "refusal") : il n'y a aucun brouillon à relire`,
      "Vérifie stop_reason après chaque appel : un refus arrête le traitement de ce mail (statut « echec »).",
    );
    mockAssert(
      api.allUserText(req).includes(`BROUILLON-${nom}-v${etat.redactions}`),
      `${fichier} : le relecteur doit recevoir le DERNIER brouillon rédigé (version ${etat.redactions})`,
      "Envoie le mail ET le brouillon à relire dans le message user.",
    );
    return reply.structured(s.verdict?.(fichier, etat.relectures) ?? { ok: true, problemes: [] }, opts);
  };
}

// ───────────────────────────── Lecture du rapport ─────────────────────────────

function lireRapport(r: { readFile(rel: string): string }) {
  const rapport = readJson<any>(r, "out/rapport.json");
  t.ok(
    Array.isArray(rapport.mails),
    "out/rapport.json doit contenir un tableau « mails »",
    "Forme attendue : { mails: [...], modeles: {...}, cout_total_usd }",
  );
  return rapport;
}

function ligne(rapport: any, fichier: string) {
  const l = rapport.mails.find((m: any) => m?.fichier === fichier);
  t.ok(l, `Le rapport doit contenir une ligne pour ${fichier}`, "Une ligne par mail traité, avec le champ « fichier ».");
  return l;
}

const proche = (a: unknown, b: number) => typeof a === "number" && Math.abs(a - b) < 1e-6;

export default defineSpec({
  tests: [
    {
      name: "routeur : claude-haiku-5-5 avec une sortie structurée { categorie } aux 4 catégories",
      args: ["03-chaussons-premiere-salle.txt"],
      mock: scenario({ categories: { "03-chaussons-premiere-salle.txt": "autre" } }),
      check: ({ exitCode, requests, readFile }) => {
        const tous = api.messageCalls(requests);
        t.ok(tous.length > 0, "Aucun appel à l'API : le pipeline doit appeler le routeur");
        const routeur = tous[0];
        t.equal(etapeDe(routeur), "routeur", "Le premier appel d'un mail doit être celui du routeur");
        t.equal(routeur.body.model, HAIKU, "Le routeur doit utiliser le petit modèle");
        const format = routeur.body.output_config?.format;
        t.equal(
          format?.type,
          "json_schema",
          "Le routeur doit demander une sortie structurée (output_config.format de type json_schema)",
          "TS : output_config: { format: zodOutputFormat(Routage) }. Python : output_config={\"format\": {\"type\": \"json_schema\", \"schema\": anthropic.transform_schema(Routage)}}.",
        );
        const valeurs = format.schema?.properties?.categorie?.enum;
        t.ok(
          Array.isArray(valeurs),
          "La propriété « categorie » du schéma doit être une énumération (enum)",
          "TS : z.enum(CATEGORIES). Python : Literal[\"livraison\", \"retour\", \"conseil\", \"autre\"].",
        );
        t.equal([...valeurs].sort(), [...CATEGORIES].sort(), "L'énumération doit lister exactement les 4 catégories");
        t.ok(Number.isInteger(routeur.body.max_tokens) && routeur.body.max_tokens > 0, "max_tokens doit être un entier positif");
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        const rapport = lireRapport({ readFile });
        t.equal(
          ligne(rapport, "03-chaussons-premiere-salle.txt").categorie,
          "autre",
          "La catégorie du rapport doit être celle renvoyée par le routeur",
          "Valide la sortie avec le schéma et lis sa catégorie : c'est elle qui choisit le rédacteur.",
        );
      },
    },
    {
      name: "rédacteur : le modèle principal (Sonnet 5.5 par défaut) avec un system propre à la catégorie, le mail dans le message user",
      args: [
        "01-colis-tente-en-retard.txt",
        "02-baudrier-trop-petit.txt",
        "03-chaussons-premiere-salle.txt",
        "05-changement-adresse-livraison.txt",
      ],
      mock: scenario(),
      check: ({ exitCode, requests, readFile }) => {
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        const systemDe = (fichier: string) => {
          const redac = appels(requests, fichier, "redacteur");
          t.equal(redac.length, 1, `${fichier} : une seule rédaction attendue (le relecteur accepte le premier brouillon)`);
          t.equal(redac[0].body.model, PRINCIPAL, `${fichier} : le rédacteur doit utiliser "${PRINCIPAL}"`);
          t.ok(Number.isInteger(redac[0].body.max_tokens) && redac[0].body.max_tokens > 0, "max_tokens doit être un entier positif");
          const system = api.system(redac[0]);
          t.ok(system.trim().length > 0, `${fichier} : le rédacteur doit recevoir un prompt système`);
          return system;
        };
        const livraison1 = systemDe("01-colis-tente-en-retard.txt");
        const retour = systemDe("02-baudrier-trop-petit.txt");
        const conseil = systemDe("03-chaussons-premiere-salle.txt");
        const livraison2 = systemDe("05-changement-adresse-livraison.txt");
        t.ok(
          livraison1 === livraison2,
          "Deux mails de la même catégorie (livraison) doivent recevoir exactement le même system",
          "Le system dépend de la catégorie, pas du mail : SYSTEMS_REDACTEUR[categorie].",
        );
        t.ok(
          new Set([livraison1, retour, conseil]).size === 3,
          "Les catégories livraison, retour et conseil doivent recevoir trois systems différents",
          "Choisis le system du rédacteur avec la catégorie renvoyée par le routeur.",
        );
        for (const fichier of ["01-colis-tente-en-retard.txt", "02-baudrier-trop-petit.txt"]) {
          t.includes(
            readFile(`out/brouillons/${nomDe(fichier)}.md`),
            `BROUILLON-${nomDe(fichier)}-v1`,
            `out/brouillons/${nomDe(fichier)}.md doit contenir le brouillon rédigé`,
          );
        }
      },
    },
    {
      name: "relecture : réécrit avec les remarques du relecteur et s'arrête après 2 relectures",
      args: ["04-doudoune-couture-craquee.txt"],
      mock: scenario({ verdict: (fichier, n) => ({ ok: false, problemes: [remarque(fichier, n)] }) }),
      check: ({ exitCode, requests, readFile }) => {
        const fichier = "04-doudoune-couture-craquee.txt";
        const redac = appels(requests, fichier, "redacteur");
        t.equal(redac.length, 2, "Brouillon refusé : une réécriture est attendue, et une seule (2 rédactions en tout)");
        t.equal(appels(requests, fichier, "relecteur").length, 2, "Exactement 2 relectures sont attendues, même si le brouillon reste refusé");
        t.equal(api.messageCalls(requests).length, 5, "5 appels attendus : routeur, rédaction, relecture, réécriture, relecture");
        t.ok(
          api.system(redac[0]) === api.system(redac[1]),
          "La réécriture doit garder le system de la catégorie",
          "Le rédacteur reste le même spécialiste : seul le message user change.",
        );
        t.equal(exitCode, 0, "Un brouillon encore refusé n'est pas un échec du pipeline : code de sortie 0");
        const brouillon = readFile(`out/brouillons/${nomDe(fichier)}.md`);
        t.ok(
          brouillon.includes(`BROUILLON-${nomDe(fichier)}-v2`) && !brouillon.includes("-v1"),
          "Le fichier du brouillon doit contenir la DERNIÈRE version (la réécriture)",
        );
        const l = ligne(lireRapport({ readFile }), fichier);
        t.equal(l.statut, "ok", `${fichier} : statut "ok" attendu (le mail a été traité jusqu'au bout)`);
        t.equal(l.relectures, 2, `${fichier} : relectures doit valoir 2`);
        t.equal(
          l.valide,
          false,
          `${fichier} : valide doit valoir false, le dernier verdict est un refus`,
          "Un conseiller doit savoir que ce brouillon n'a pas passé la relecture.",
        );
      },
    },
    {
      name: "concurrence : 3 mails au plus en même temps, et au moins 2 (réponses retardées)",
      mock: scenario({ delayMs: 150 }),
      timeoutMs: 30_000,
      drive: async ({ start, inFlightMax, requests }) => {
        const app = start({ args: [] });
        const code = await app.exited;
        t.equal(code, 0, "Le programme doit se terminer avec le code 0");
        t.equal(
          api.messageCalls(requests).length,
          FICHIERS.length * 3,
          `${FICHIERS.length} mails acceptés dès la 1re relecture : 3 appels par mail attendus`,
        );
        const max = inFlightMax();
        t.ok(
          max <= 3,
          `Jusqu'à ${max} requêtes simultanées observées : 3 mails à la fois au maximum`,
          "Un Promise.all / asyncio.gather sur tous les mails lance tout en même temps : limite le nombre de mails en cours (file d'ouvriers ou sémaphore).",
        );
        t.ok(
          max >= 2,
          `Au plus ${max} requête à la fois : les mails sont traités l'un après l'autre`,
          "Traite plusieurs mails en parallèle (Promise.all sur des ouvriers en TS, asyncio.gather avec un Semaphore en Python).",
        );
      },
    },
    {
      name: "rapport : catégorie, relectures, appels, tokens et coût par modèle exacts",
      mock: scenario({
        verdict: (fichier, n) =>
          fichier === "04-doudoune-couture-craquee.txt" && n === 1
            ? { ok: false, problemes: [remarque(fichier, n)] }
            : { ok: true, problemes: [] },
      }),
      check: ({ exitCode, readFile }) => {
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        const rapport = lireRapport({ readFile });
        t.equal(
          rapport.mails.map((m: any) => m?.fichier),
          FICHIERS,
          "Le rapport doit avoir une ligne par mail, triée par nom de fichier",
          "Les mails finissent dans le désordre : range les résultats dans l'ordre des fichiers.",
        );
        for (const fichier of FICHIERS) {
          const l = ligne(rapport, fichier);
          const attendu = {
            fichier,
            statut: "ok",
            categorie: MAILS[fichier].categorie,
            relectures: fichier === "04-doudoune-couture-craquee.txt" ? 2 : 1,
            valide: true,
          };
          t.equal(
            { fichier: l.fichier, statut: l.statut, categorie: l.categorie, relectures: l.relectures, valide: l.valide },
            attendu,
            `Ligne du rapport incorrecte pour ${fichier}`,
          );
        }
        const modeles = rapport.modeles ?? {};
        t.equal(Object.keys(modeles).sort(), [HAIKU, PRINCIPAL], "« modeles » doit avoir une entrée par modèle utilisé");
        const n = FICHIERS.length;
        const attendus = {
          [HAIKU]: {
            appels: n,
            input_tokens: n * USAGE.routeur.input_tokens,
            output_tokens: n * USAGE.routeur.output_tokens,
          },
          [PRINCIPAL]: {
            appels: 2 * (n + 1),
            input_tokens: (n + 1) * (USAGE.redacteur.input_tokens + USAGE.relecteur.input_tokens),
            output_tokens: (n + 1) * (USAGE.redacteur.output_tokens + USAGE.relecteur.output_tokens),
          },
        };
        const tarifs: Record<string, [number, number]> = { [HAIKU]: [0.1, 0.5], [PRINCIPAL]: [MODEL_PRICES[DEFAULT_MODEL].input, MODEL_PRICES[DEFAULT_MODEL].output] };
        let total = 0;
        for (const [modele, a] of Object.entries(attendus)) {
          const m = modeles[modele];
          t.equal(
            { appels: m.appels, input_tokens: m.input_tokens, output_tokens: m.output_tokens },
            a,
            `${modele} : appels et tokens incorrects`,
            "Additionne usage.input_tokens et usage.output_tokens de CHAQUE réponse, rangés par modèle.",
          );
          const cout = (a.input_tokens * tarifs[modele][0] + a.output_tokens * tarifs[modele][1]) / 1_000_000;
          total += cout;
          t.ok(
            proche(m.cout_usd, cout),
            `${modele} : cout_usd incorrect (attendu ${cout.toFixed(7)}, obtenu ${m.cout_usd})`,
            "coût = input_tokens × prix d'entrée / 1 000 000 + output_tokens × prix de sortie / 1 000 000, aux tarifs du modèle.",
          );
        }
        t.ok(
          proche(rapport.cout_total_usd, total),
          `cout_total_usd incorrect (attendu ${total.toFixed(7)}, obtenu ${rapport.cout_total_usd})`,
        );
      },
    },
    {
      name: "un mail en échec (refus du rédacteur) n'arrête pas les autres : rapport complet, code 1",
      args: ["01-colis-tente-en-retard.txt", "02-baudrier-trop-petit.txt", "03-chaussons-premiere-salle.txt"],
      mock: scenario({ refusRedacteur: ["02-baudrier-trop-petit.txt"] }),
      check: ({ exitCode, requests, readFile, fileExists }) => {
        const echec = "02-baudrier-trop-petit.txt";
        t.equal(
          appels(requests, echec).length,
          2,
          `${echec} : après le refus du rédacteur, plus aucun appel pour ce mail (ni relecture, ni réécriture)`,
          "Vérifie stop_reason avant d'utiliser le texte : un refus n'a pas de brouillon à relire.",
        );
        for (const fichier of ["01-colis-tente-en-retard.txt", "03-chaussons-premiere-salle.txt"]) {
          t.ok(
            fileExists(`out/brouillons/${nomDe(fichier)}.md`),
            `Le brouillon de ${fichier} doit être écrit malgré l'échec d'un autre mail`,
            "Rattrape l'erreur au niveau de chaque mail : une exception ne doit pas faire tomber tout le lot.",
          );
        }
        t.ok(!fileExists(`out/brouillons/${nomDe(echec)}.md`), `Aucun brouillon ne doit être écrit pour ${echec}`);
        const rapport = lireRapport({ readFile });
        t.equal(rapport.mails.length, 3, "Le rapport doit contenir les 3 mails, échec compris");
        const l = ligne(rapport, echec);
        t.equal(l.statut, "echec", `${echec} : statut "echec" attendu`);
        t.ok(typeof l.erreur === "string" && l.erreur.trim().length > 0, `${echec} : un message « erreur » est attendu`);
        t.equal(ligne(rapport, "01-colis-tente-en-retard.txt").statut, "ok", "Les autres mails doivent avoir le statut \"ok\"");
        t.equal(exitCode, 1, "Au moins un mail en échec : le code de sortie doit être 1");
      },
    },
  ],
});
