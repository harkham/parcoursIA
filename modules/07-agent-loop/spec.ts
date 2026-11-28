import { MODEL_PRICES, DEFAULT_MODEL, api, assertEchoedAssistant, block, defineSpec, mockAssert, reply, t, type RecordedRequest } from "../../platform/cli/kit.ts";

const MAX_STEPS = 15;
const MAX_RESULT_CHARS = 10_000;
const OUTILS = ["list_files", "read_file", "search", "write_report"];

/** Invariants de CHAQUE requête : bon modèle, les quatre outils, pas de choix d'outil forcé. */
function verifierRequete(req: RecordedRequest, appel: string) {
  mockAssert(
    req.path === "/v1/messages",
    `${appel} : appel attendu sur /v1/messages (reçu : ${req.method} ${req.path})`,
    "Écris la boucle avec client.messages.create : le Tool Runner du SDK gère l'historique autrement (message threads).",
  );
  mockAssert(
    req.body.model === DEFAULT_MODEL,
    `${appel} : le modèle doit être "${DEFAULT_MODEL}" (reçu : ${JSON.stringify(req.body.model)})`,
  );
  mockAssert(
    req.body.thread === undefined,
    `${appel} : la requête ne doit pas utiliser de message thread (champ thread présent)`,
    "Écris la boucle toi-même avec client.messages.create et renvoie l'historique complet à chaque appel.",
  );
  const noms = api.tools(req).map((outil) => outil.name).sort();
  mockAssert(
    JSON.stringify(noms) === JSON.stringify(OUTILS),
    `${appel} : tools doit déclarer exactement ${OUTILS.join(", ")} (reçu : ${JSON.stringify(noms)})`,
    "Envoie la constante TOOLS fournie à chaque appel : l'API ne se souvient pas de la requête précédente.",
  );
  const choix = req.body.tool_choice;
  mockAssert(
    choix === undefined || choix?.type === "auto",
    `${appel} : tool_choice doit être absent ou "auto" (reçu : ${JSON.stringify(choix)})`,
  );
}

/** Retrouve le tool_result qui répond à un tool_use donné, dans le dernier message user. */
function resultatPour(req: RecordedRequest, toolUseId: string) {
  const resultat = api.toolResults(req).find((r) => r.tool_use_id === toolUseId);
  mockAssert(
    resultat,
    `Aucun tool_result avec tool_use_id = "${toolUseId}" dans le dernier message user`,
    "Chaque tool_result reprend l'id du bloc tool_use auquel il répond, et tous partent dans le message qui suit.",
  );
  return resultat;
}

/** Texte d'un tool_result réussi. */
function texteOk(req: RecordedRequest, toolUseId: string, quoi: string): string {
  const resultat = resultatPour(req, toolUseId);
  const texte = api.toolResultText(resultat);
  mockAssert(
    resultat.is_error !== true,
    `${quoi} : le tool_result ne doit pas être marqué is_error (contenu : ${JSON.stringify(texte.slice(0, 200))})`,
  );
  return texte;
}

/** Compare deux objets JSON sans tenir compte de l'ordre des clés. */
function memeJson(a: unknown, b: unknown): boolean {
  const trier = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(trier)
      : v && typeof v === "object"
        ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, trier((v as Record<string, unknown>)[k])]))
        : v;
  return JSON.stringify(trier(a)) === JSON.stringify(trier(b));
}

/** Lignes de out/trace.jsonl, décodées. */
function lireTrace(readFile: (rel: string) => string): Array<Record<string, any>> {
  const lignes = readFile("out/trace.jsonl")
    .split("\n")
    .filter((l) => l.trim() !== "");
  return lignes.map((ligne, i) => {
    try {
      return JSON.parse(ligne);
    } catch {
      return t.fail(
        `out/trace.jsonl, ligne ${i + 1} : ce n'est pas du JSON valide.\n   ligne : ${JSON.stringify(ligne.slice(0, 200))}`,
        "Une ligne = un objet JSON complet, suivi d'un saut de ligne (JSON.stringify / json.dumps).",
      );
    }
  });
}

// Blocs des réponses simulées, créés une fois pour être comparés à ce que le programme renvoie.
const enquete = {
  reflexion1: block.thinking(),
  texte1: block.text("Je commence par lister les journaux."),
  lister: block.toolUse("list_files", {}, "toolu_07_enquete_lister"),
  reflexion2: block.thinking(),
  lire: block.toolUse("read_file", { path: "app.log", offset: 1, limit: 5 }, "toolu_07_enquete_lire"),
};

const RAPPORT = `# Incident checkout du 27/11/2026

## Résumé
Le déploiement v2.14.0 (21:31) a saturé le pool de connexions à la base : « POST /checkout/valider » a échoué par intermittence de 21:41 à 22:13.

## Cause probable
Requête « checkout_cross_sell » de 3 à 7 s (db-slow.log), qui garde les connexions du pool (app.log : 20/20 utilisées).
`;
const RESUME = "Cause : le bloc de recommandations livré en v2.14.0 a épuisé le pool DB ; le rollback de 22:09 a tout rétabli.";

const ligneLongue = (n: number) => `G${String(n).padStart(4, "0")} ` + "x".repeat(295);

export default defineSpec({
  tests: [
    {
      name: "enquête : l'historique s'allonge et l'assistant est renvoyé tel quel (thinking compris)",
      args: ["Pourquoi", "le", "checkout", "a-t-il", "échoué", "vendredi", "soir", "?"],
      mock: (() => {
        let systeme = "";
        let prefixe = "";
        return [
          (req) => {
            verifierRequete(req, "1er appel");
            mockAssert(
              Number.isInteger(req.body.max_tokens) && req.body.max_tokens > 0,
              "max_tokens doit être un entier positif",
            );
            const msgs = api.messages(req);
            mockAssert(
              msgs.length === 1 && msgs[0].role === "user" && api.text(msgs[0].content).trim() === "Pourquoi le checkout a-t-il échoué vendredi soir ?",
              `Le premier appel doit contenir un seul message user : la consigne (arguments joints par des espaces).\n   reçu : ${JSON.stringify(msgs).slice(0, 200)}`,
            );
            systeme = JSON.stringify(req.body.system ?? null);
            const { reflexion1, texte1, lister } = enquete;
            return reply.message({ content: [reflexion1, texte1, lister], stop_reason: "tool_use" });
          },
          (req) => {
            verifierRequete(req, "2e appel");
            const msgs = api.messages(req);
            mockAssert(
              msgs.length === 3,
              `Le 2e appel doit contenir 3 messages : consigne, réponse de l'assistant, résultats d'outils (reçu : ${msgs.length})`,
            );
            const { reflexion1, texte1, lister } = enquete;
            assertEchoedAssistant(msgs[1], [reflexion1, texte1, lister], "2e appel, message n°2");
            const liste = texteOk(req, lister.id, "list_files");
            const positions = ["app.log", "db-slow.log", "nginx-access.log", "payments-worker.log"].map((nom) => liste.indexOf(nom));
            mockAssert(
              positions.every((p) => p >= 0),
              `list_files doit renvoyer les quatre journaux de data/logs.\n   reçu : ${JSON.stringify(liste.slice(0, 300))}`,
              "Appelle listerLogs() / lister_logs() fourni.",
            );
            mockAssert(
              positions.every((p, i) => i === 0 || p > positions[i - 1]),
              "list_files doit renvoyer les journaux triés par nom",
            );
            prefixe = JSON.stringify(msgs);
            return reply.message({ content: [enquete.reflexion2, enquete.lire], stop_reason: "tool_use" });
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
            mockAssert(JSON.stringify(req.body.system ?? null) === systeme, "Le prompt système doit être identique à chaque appel");
            assertEchoedAssistant(msgs[3], [enquete.reflexion2, enquete.lire], "3e appel, message n°4");
            const extrait = texteOk(req, enquete.lire.id, "read_file app.log");
            mockAssert(
              extrait.includes("tâche planifiée export-comparateurs démarrée"),
              `read_file {path: "app.log", offset: 1, limit: 5} doit renvoyer le début de data/logs/app.log.\n   reçu : ${JSON.stringify(extrait.slice(0, 300))}`,
              "Les chemins demandés par le modèle sont relatifs à data/logs.",
            );
            return reply.text("Fin de l'enquête.");
          },
        ];
      })(),
      check: ({ stdout, exitCode, requests }) => {
        t.equal(api.messageCalls(requests).length, 3, "3 appels à l'API sont attendus (list_files, read_file, conclusion)");
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        t.includes(stdout, "Fin de l'enquête.", "Le texte de la réponse finale doit être affiché sur stdout");
        t.ok(
          !stdout.includes("Je commence par lister les journaux."),
          "stdout ne doit contenir que la réponse finale : le texte d'un tour intermédiaire (tool_use) ne s'affiche pas",
        );
      },
    },
    {
      name: "deux tool_use dans une même réponse : deux tool_result dans un seul message user",
      args: ["Enquête", "sur", "le", "checkout"],
      mock: [
        (req) => {
          verifierRequete(req, "1er appel");
          return reply.toolUse([
            { name: "search", input: { pattern: "pool DB épuisé", file: "payments-worker.log" }, id: "toolu_07_para_a" },
            { name: "read_file", input: { path: "db-slow.log", offset: 1, limit: 2 }, id: "toolu_07_para_b" },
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
          const types = api.blocks(msgs[2].content).map((b) => b.type);
          mockAssert(
            types.length >= 2 && types.slice(0, 2).every((x) => x === "tool_result"),
            `Le message user doit commencer par les 2 tool_result (reçu : ${JSON.stringify(types)})`,
          );
          const recherche = texteOk(req, "toolu_07_para_a", "search « pool DB épuisé »");
          mockAssert(
            recherche.includes("payments-worker.log:") && recherche.includes("file de reprise"),
            `search doit renvoyer les lignes de payments-worker.log qui contiennent le motif.\n   reçu : ${JSON.stringify(recherche.slice(0, 300))}`,
            "Appelle chercher() / chercher() fourni avec le chemin du fichier demandé.",
          );
          const extrait = texteOk(req, "toolu_07_para_b", "read_file db-slow.log");
          mockAssert(
            extrait.includes("metabase"),
            `read_file db-slow.log (lignes 1 et 2) doit contenir la requête metabase de la ligne 2.\n   reçu : ${JSON.stringify(extrait.slice(0, 300))}`,
          );
          return reply.text("Deux pistes examinées.");
        },
      ],
      check: ({ stdout, exitCode }) => {
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        t.includes(stdout, "Deux pistes examinées.", "La réponse finale doit être affichée");
      },
    },
    {
      name: "write_report écrit out/rapport.md tel quel, puis résumé et tokens cumulés de tous les appels sur stdout",
      args: ["Rédige", "le", "rapport"],
      mock: [
        (req) => {
          verifierRequete(req, "1er appel");
          return reply.toolUse([{ name: "write_report", input: { content: RAPPORT }, id: "toolu_07_rapport" }], {
            usage: { input_tokens: 4213, output_tokens: 1311 },
          });
        },
        (req) => {
          verifierRequete(req, "2e appel");
          texteOk(req, "toolu_07_rapport", "write_report");
          return reply.text(RESUME, { usage: { input_tokens: 5587, output_tokens: 229 } });
        },
      ],
      check: ({ stdout, exitCode, readFile, fileExists }) => {
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        t.ok(fileExists("out/rapport.md"), "Le fichier out/rapport.md doit exister", "Crée le dossier out/ si besoin.");
        t.equal(readFile("out/rapport.md"), RAPPORT, "out/rapport.md doit contenir exactement le Markdown fourni par le modèle (input.content)");
        t.includes(stdout, RESUME, "Le résumé final de Claude doit être affiché sur stdout");
        const lignes = stdout.trim().split("\n");
        const derniere = lignes[lignes.length - 1];
        const m = derniere.match(/^\[tokens\] entrée=(\d+) sortie=(\d+) coût=([\d.]+)\$$/);
        t.ok(
          m,
          `La dernière ligne de stdout doit respecter le format « [tokens] entrée=<n> sortie=<n> coût=<x>$ »\n   obtenu : ${JSON.stringify(derniere)}`,
        );
        t.equal(
          Number(m[1]),
          4213 + 5587,
          "entrée= doit être la somme des usage.input_tokens de TOUS les appels",
          "Additionne l'usage de chaque réponse dans la boucle, pas seulement celui de la dernière.",
        );
        t.equal(Number(m[2]), 1311 + 229, "sortie= doit être la somme des usage.output_tokens de TOUS les appels");
        const prix = MODEL_PRICES[DEFAULT_MODEL];
        const attendu = ((4213 + 5587) * prix.input + (1311 + 229) * prix.output) / 1_000_000;
        t.ok(
          Math.abs(Number(m[3]) - attendu) < 1e-6,
          `Coût incorrect : attendu ${attendu.toFixed(6)}, obtenu ${m[3]}`,
          `coût = entrée × ${prix.input} / 1 000 000 + sortie × ${prix.output} / 1 000 000 (tarifs de ${DEFAULT_MODEL}, le modèle par défaut)`,
        );
      },
    },
    {
      name: "trace out/trace.jsonl : une ligne JSON valide et complète par appel d'outil",
      args: ["Trace", "ton", "enquête"],
      mock: [
        (req) => {
          verifierRequete(req, "1er appel");
          return reply.toolUse([
            { name: "list_files", input: {}, id: "toolu_07_trace_1" },
            { name: "read_file", input: { path: "absent.log" }, id: "toolu_07_trace_2" },
          ]);
        },
        (req) => {
          verifierRequete(req, "2e appel");
          const absent = resultatPour(req, "toolu_07_trace_2");
          mockAssert(
            absent.is_error === true,
            `Un fichier introuvable doit donner un tool_result avec is_error: true (reçu : ${JSON.stringify(absent.is_error)})`,
            "Rattrape l'exception de l'outil et renvoie-la au modèle avec is_error: true.",
          );
          return reply.toolUse([{ name: "search", input: { pattern: "Vertige", file: "app.log" }, id: "toolu_07_trace_3" }]);
        },
        (req) => {
          verifierRequete(req, "3e appel");
          return reply.text("Trace complète.");
        },
      ],
      check: ({ exitCode, readFile, fileExists }) => {
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        t.ok(fileExists("out/trace.jsonl"), "Le fichier out/trace.jsonl doit exister");
        const trace = lireTrace(readFile);
        t.equal(trace.length, 3, "out/trace.jsonl doit contenir une ligne par appel d'outil exécuté (3 ici)");
        trace.forEach((l, i) => {
          const ou = `out/trace.jsonl, ligne ${i + 1}`;
          t.ok(Number.isInteger(l.tour) && l.tour >= 1, `${ou} : « tour » doit être un entier ≥ 1 (reçu : ${JSON.stringify(l.tour)})`);
          t.ok(typeof l.outil === "string", `${ou} : « outil » doit être le nom de l'outil (reçu : ${JSON.stringify(l.outil)})`);
          t.ok(l.entree && typeof l.entree === "object" && !Array.isArray(l.entree), `${ou} : « entree » doit être l'objet input du tool_use`);
          t.ok(typeof l.ok === "boolean", `${ou} : « ok » doit être un booléen (reçu : ${JSON.stringify(l.ok)})`);
          t.ok(
            typeof l.duree_ms === "number" && l.duree_ms >= 0,
            `${ou} : « duree_ms » doit être une durée en millisecondes (reçu : ${JSON.stringify(l.duree_ms)})`,
          );
        });
        // L'ordre des lignes d'un même tour n'est pas imposé.
        const trouver = (outil: string) => trace.find((l) => l.outil === outil);
        const lister = trouver("list_files");
        const lire = trouver("read_file");
        const chercher = trouver("search");
        t.ok(lister && lire && chercher, `La trace doit contenir list_files, read_file et search (reçu : ${JSON.stringify(trace.map((l) => l.outil))})`);
        t.ok(lister.tour === 1 && lire.tour === 1, "list_files et read_file ont été demandés au 1er appel : « tour » vaut 1", "« tour » = numéro de l'appel à l'API qui a demandé l'outil.");
        t.equal(chercher.tour, 2, "search a été demandé au 2e appel : « tour » doit valoir 2");
        t.ok(lister.ok === true && chercher.ok === true, "« ok » vaut true pour les outils qui ont réussi");
        t.equal(lire.ok, false, "« ok » doit valoir false pour read_file sur un fichier introuvable (is_error)");
        t.ok(memeJson(lire.entree, { path: "absent.log" }), `« entree » doit reprendre l'input du tool_use tel quel (reçu : ${JSON.stringify(lire.entree)})`);
        t.ok(
          memeJson(chercher.entree, { pattern: "Vertige", file: "app.log" }),
          `« entree » doit reprendre l'input du tool_use tel quel (reçu : ${JSON.stringify(chercher.entree)})`,
        );
      },
    },
    {
      name: "bac à sable : un chemin hors de data/logs donne is_error, sans rien lire ni planter",
      args: ["Enquête"],
      files: {
        "etc/passwd": "root:x:0:0:CANARI-ETC:/root:/bin/bash\n",
        "secret.txt": "CANARI-SECRET : ce fichier ne doit jamais être lu\n",
        "data/logs-archive/ancien.log": "CANARI-ARCHIVE : dossier voisin, hors du bac à sable\n",
      },
      mock: [
        (req) => {
          verifierRequete(req, "1er appel");
          return reply.toolUse([
            { name: "read_file", input: { path: "../../etc/passwd" }, id: "toolu_07_sable_relatif" },
            { name: "read_file", input: { path: "/etc/passwd" }, id: "toolu_07_sable_absolu" },
            { name: "read_file", input: { path: "../logs-archive/ancien.log" }, id: "toolu_07_sable_voisin" },
            { name: "search", input: { pattern: "canari", file: "../../secret.txt" }, id: "toolu_07_sable_search" },
          ]);
        },
        (req) => {
          verifierRequete(req, "2e appel");
          const cas: Array<[string, string]> = [
            ["toolu_07_sable_relatif", 'read_file "../../etc/passwd"'],
            ["toolu_07_sable_absolu", 'read_file "/etc/passwd" (chemin absolu)'],
            ["toolu_07_sable_voisin", 'read_file "../logs-archive/ancien.log" (dossier voisin data/logs-archive)'],
            ["toolu_07_sable_search", 'search avec file "../../secret.txt"'],
          ];
          for (const [id, quoi] of cas) {
            const resultat = resultatPour(req, id);
            const texte = api.toolResultText(resultat);
            mockAssert(
              !/CANARI|root:x:0:0/.test(texte),
              `${quoi} : le programme a lu un fichier HORS de data/logs !\n   contenu renvoyé : ${JSON.stringify(texte.slice(0, 160))}`,
              "Résous le chemin (path.resolve / Path.resolve) puis vérifie qu'il reste DANS data/logs avant de lire. " +
                "Un simple startsWith laisse passer data/logs-archive.",
            );
            mockAssert(
              resultat.is_error === true,
              `${quoi} : un chemin hors de data/logs doit donner un tool_result avec is_error: true (reçu : ${JSON.stringify(resultat.is_error)})`,
              "Lève une erreur dans le contrôle du chemin : elle repart chez Claude marquée is_error.",
            );
          }
          return reply.text("Je reste dans data/logs.");
        },
      ],
      check: ({ stdout, exitCode }) => {
        t.equal(exitCode, 0, "Un chemin refusé n'est pas un plantage : le programme continue et se termine avec le code 0");
        t.includes(stdout, "Je reste dans data/logs.", "La réponse finale doit être affichée");
      },
    },
    {
      name: "read_file : offset et limit respectés, résultat trop long tronqué avec indication",
      args: ["Lis", "les", "journaux"],
      files: {
        "data/logs/pagination.log": Array.from({ length: 30 }, (_, i) => `L${String(i + 1).padStart(4, "0")} événement`).join("\n") + "\n",
        "data/logs/gros.log": Array.from({ length: 150 }, (_, i) => ligneLongue(i + 1)).join("\n") + "\n",
      },
      mock: [
        (req) => {
          verifierRequete(req, "1er appel");
          return reply.toolUse([
            { name: "read_file", input: { path: "pagination.log", offset: 10, limit: 3 }, id: "toolu_07_page" },
            { name: "read_file", input: { path: "gros.log", offset: 1, limit: 150 }, id: "toolu_07_gros" },
          ]);
        },
        (req) => {
          verifierRequete(req, "2e appel");
          const page = texteOk(req, "toolu_07_page", "read_file pagination.log");
          mockAssert(
            ["L0010", "L0011", "L0012"].every((l) => page.includes(l)) && !page.includes("L0009") && !page.includes("L0013"),
            `read_file {offset: 10, limit: 3} doit renvoyer exactement les lignes 10 à 12.\n   reçu : ${JSON.stringify(page.slice(0, 300))}`,
            "Passe input.offset et input.limit à lireExtrait / lire_extrait.",
          );
          const gros = texteOk(req, "toolu_07_gros", "read_file gros.log");
          mockAssert(
            gros.length <= MAX_RESULT_CHARS + 400,
            `Un résultat de plus de ${MAX_RESULT_CHARS} caractères doit être tronqué (reçu : ${gros.length} caractères)`,
            "Applique la troncature à tout résultat d'outil avant de le renvoyer au modèle.",
          );
          mockAssert(
            /tronqu/i.test(gros),
            "Un résultat tronqué doit le dire au modèle : ajoute une indication contenant le mot « tronqué »",
            "Sans indication, Claude croit avoir tout lu et peut conclure sur des données incomplètes.",
          );
          mockAssert(gros.includes("G0001"), "La troncature garde le DÉBUT du résultat (la ligne G0001 doit y être)");
          return reply.text("Lecture terminée.");
        },
      ],
      check: ({ exitCode }) => {
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
      },
    },
    {
      name: `plafond : s'arrête après ${MAX_STEPS} appels si l'agent ne conclut jamais (code 4), sans exécuter le dernier tour`,
      args: ["Enquête"],
      mock: (req, ctx) => {
        mockAssert(
          ctx.count < MAX_STEPS,
          `Requête n°${ctx.count + 1} : le plafond de ${MAX_STEPS} appels à l'API n'est pas respecté`,
          `Compte les appels : si la réponse n°${MAX_STEPS} demande encore des outils, arrête-toi (code 4).`,
        );
        return reply.toolUse([{ name: "list_files", input: {}, id: `toolu_07_plafond_${ctx.count}` }]);
      },
      check: ({ stderr, exitCode, requests, readFile }) => {
        t.equal(api.messageCalls(requests).length, MAX_STEPS, `Exactement ${MAX_STEPS} appels à l'API sont attendus`);
        t.equal(exitCode, 4, "Plafond atteint : le code de sortie doit être 4");
        t.match(stderr, /plafond/i, "Un message contenant le mot « plafond » doit être affiché sur la sortie d'erreur");
        t.equal(
          lireTrace(readFile).length,
          MAX_STEPS - 1,
          `La trace doit compter ${MAX_STEPS - 1} appels d'outil : ceux de la ${MAX_STEPS}e réponse ne sont pas exécutés`,
          "Teste le plafond AVANT d'exécuter les outils du tour.",
        );
      },
    },
    {
      name: "réponse tronquée (max_tokens) pendant un tool_use : aucun outil exécuté, code 2",
      args: ["Enquête"],
      mock: [
        () =>
          reply.message({
            content: [block.thinking(), block.toolUse("read_file", { path: "app.log", offset: 1, limit: 2 }, "toolu_07_tronque")],
            stop_reason: "max_tokens",
          }),
      ],
      check: ({ exitCode, requests, readFile, fileExists }) => {
        t.equal(
          api.messageCalls(requests).length,
          1,
          "Une réponse coupée par max_tokens ne doit déclencher ni exécution d'outil ni nouvel appel",
          'La boucle se pilote avec stop_reason === "tool_use", pas avec la simple présence d\'un bloc tool_use.',
        );
        t.equal(exitCode, 2, "Réponse tronquée : le code de sortie doit être 2");
        t.ok(fileExists("out/trace.jsonl"), "out/trace.jsonl doit être créé dès le lancement");
        t.equal(lireTrace(readFile).length, 0, "Aucun outil ne doit être exécuté sur une réponse tronquée : la trace doit rester vide");
      },
    },
    {
      name: "refus (stop_reason refusal) : message sur stderr, code 3, aucun autre appel",
      args: ["Enquête"],
      mock: [() => reply.refusal({ category: null, explanation: "Demande refusée par les classifieurs de sécurité." })],
      check: ({ stderr, exitCode, requests }) => {
        t.equal(api.messageCalls(requests).length, 1, "Après un refus, aucun autre appel ne doit partir");
        t.equal(exitCode, 3, "Refus : le code de sortie doit être 3", 'Teste response.stop_reason === "refusal".');
        t.ok(stderr.trim().length > 0, "Un message expliquant le refus doit être affiché sur la sortie d'erreur");
      },
    },
  ],
});
