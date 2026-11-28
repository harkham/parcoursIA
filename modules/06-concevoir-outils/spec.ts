import { api, defineSpec, mockAssert, reply, t, type RecordedRequest, type RunResult } from "../../platform/cli/kit.ts";

const NOMS = ["create_voucher", "get_purchase_history", "search_customers"];
// Contraintes JSON Schema refusées par le mode strict (bornes numériques et longueurs de chaîne).
const MOTS_CLES_REFUSES = ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf", "minLength", "maxLength"];
const CHAMPS_RECHERCHE = ["city", "customer_id", "email", "name", "orders_count"];
const LYON = ["CLI-0003", "CLI-0007", "CLI-0011", "CLI-0016", "CLI-0019", "CLI-0024", "CLI-0029", "CLI-0033"];
const JOURNAL = "out/vouchers.jsonl";
// Un curseur valide pour la recherche « lyon », tel que le produit encoderCurseur (JSON en base64url).
const CURSEUR_LYON = Buffer.from(JSON.stringify({ q: "lyon", o: 5 })).toString("base64url");
const QUESTION = "[o/N]"; // invite affichée par demanderConfirmation / demander_confirmation

/** Toutes les clés de mots-clés refusés trouvées dans un schéma, avec leur chemin. */
function motsClesRefuses(noeud: unknown, chemin: string): string[] {
  if (!noeud || typeof noeud !== "object") return [];
  return Object.entries(noeud as Record<string, unknown>).flatMap(([cle, valeur]) => [
    ...(MOTS_CLES_REFUSES.includes(cle) && chemin.split(".").at(-1) !== "properties" ? [`${chemin}.${cle}`] : []),
    ...motsClesRefuses(valeur, `${chemin}.${cle}`),
  ]);
}

function verifierOutils(req: RecordedRequest, appel: string) {
  const noms = api.tools(req).map((o) => o.name).sort();
  mockAssert(
    JSON.stringify(noms) === JSON.stringify(NOMS),
    `${appel} : tools doit déclarer exactement ${NOMS.join(", ")} (reçu : ${JSON.stringify(noms)})`,
  );
}

/** Le tool_result qui répond à un tool_use donné, dans le dernier message user. */
function resultat(req: RecordedRequest, id: string) {
  const r = api.toolResults(req).find((b) => b.tool_use_id === id);
  mockAssert(r, `Aucun tool_result avec tool_use_id = "${id}" dans le dernier message user`);
  return r;
}

/** Contenu JSON d'un tool_result réussi. */
function contenu(req: RecordedRequest, id: string, quoi: string, indice?: string): Record<string, any> {
  const r = resultat(req, id);
  mockAssert(
    r.is_error !== true,
    `${quoi} : ce tool_result ne doit pas être une erreur.\n   reçu : ${api.toolResultText(r).slice(0, 300)}`,
    indice,
  );
  const json = api.toolResultJson(r);
  mockAssert(
    json && typeof json === "object",
    `${quoi} : le contenu doit être un objet JSON.\n   reçu : ${api.toolResultText(r).slice(0, 200)}`,
  );
  return json;
}

/** Texte d'un tool_result qui doit être une erreur (is_error: true). */
function erreur(req: RecordedRequest, id: string, quoi: string, indice?: string): string {
  const r = resultat(req, id);
  mockAssert(
    r.is_error === true,
    `${quoi} : un tool_result avec is_error: true est attendu.\n   reçu : ${api.toolResultText(r).slice(0, 300)}`,
    indice,
  );
  const texte = api.toolResultText(r);
  mockAssert(
    !texte.startsWith("Erreur interne"),
    `${quoi} : le message est l'erreur interne générique, donc ton code a levé une exception imprévue au lieu d'une ErreurOutil.\n   reçu : ${texte}`,
    "Pour une erreur prévue, lève ErreurOutil avec un message écrit pour Claude. Regarde aussi la trace sur stderr.",
  );
  return texte;
}

function lireJournal(r: RunResult): Array<Record<string, any>> {
  if (!r.fileExists(JOURNAL)) return [];
  return r
    .readFile(JOURNAL)
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));
}

const compter = (texte: string, motif: string) => texte.split(motif).length - 1;

const appelVoucher = (id: string, customer_id: string, order_id: string, amount_eur: number, reason: string) => ({
  name: "create_voucher",
  id,
  input: { customer_id, order_id, amount_eur, reason, comment: "Geste demandé par le conseiller." },
});

const LIGNE_PRECEDENTE = {
  code: "BON-1046-RET",
  customer_id: "CLI-0009",
  order_id: "CMD-1046",
  amount_eur: 15,
  reason: "retard_livraison",
  comment: "Tente livrée en retard.",
  idempotency_key: "CMD-1046:retard_livraison",
  confirmed_by_human: false,
  created_at: "2026-11-27T09:12:00Z",
};

export default defineSpec({
  tests: [
    {
      name: "déclare trois outils de qualité : descriptions substantielles, propriétés décrites, enums, strict sans mot-clé refusé",
      args: ["Quels", "motifs", "de", "geste", "commercial", "peux-tu", "utiliser", "?"],
      mock: [
        (req) => {
          verifierOutils(req, "1er appel");
          const choix = req.body.tool_choice;
          mockAssert(choix === undefined || choix?.type === "auto", `tool_choice doit être absent ou "auto" (reçu : ${JSON.stringify(choix)})`);
          for (const nom of NOMS) {
            const outil = api.tool(req, nom)!;
            mockAssert(
              typeof outil.description === "string" && outil.description.trim().length >= 150,
              `${nom} : la description doit faire au moins 150 caractères (reçu : ${outil.description?.trim().length ?? 0})`,
              "Trois ou quatre phrases : ce que l'outil renvoie, quand l'utiliser, quand ne pas l'utiliser, ses limites.",
            );
            mockAssert(outil.strict === true, `${nom} : strict: true est attendu`);
            const schema = outil.input_schema ?? {};
            mockAssert(schema.type === "object", `${nom} : input_schema.type doit être "object"`);
            mockAssert(schema.additionalProperties === false, `${nom} : input_schema.additionalProperties doit valoir false`);
            for (const [propriete, def] of Object.entries<any>(schema.properties ?? {})) {
              mockAssert(
                typeof def.description === "string" && def.description.trim().length >= 20,
                `${nom}.${propriete} : chaque propriété doit avoir une description d'au moins 20 caractères (format, exemple, valeur par défaut)`,
              );
            }
            const refuses = motsClesRefuses(schema, `${nom}.input_schema`);
            mockAssert(
              refuses.length === 0,
              `Mots-clés refusés par le mode strict : ${refuses.join(", ")}`,
              "Écris les bornes dans la description de la propriété et vérifie-les dans le code de l'outil.",
            );
          }
          const recherche = api.tool(req, "search_customers")!.input_schema;
          mockAssert(
            recherche.properties?.query?.type === "string" &&
              recherche.properties?.cursor?.type === "string" &&
              recherche.properties?.limit?.type === "integer",
            "search_customers : propriétés attendues query (string), cursor (string), limit (integer)",
          );
          mockAssert(
            JSON.stringify(recherche.required) === JSON.stringify(["query"]),
            `search_customers : seul query est requis ; cursor et limit sont optionnels (reçu : ${JSON.stringify(recherche.required)})`,
          );
          const historique = api.tool(req, "get_purchase_history")!.input_schema;
          mockAssert(
            JSON.stringify([...(historique.properties?.format?.enum ?? [])].sort()) === JSON.stringify(["concise", "detailed"]),
            "get_purchase_history : format doit être un enum [\"concise\", \"detailed\"]",
          );
          mockAssert(
            JSON.stringify(historique.required) === JSON.stringify(["customer_id"]),
            `get_purchase_history : seul customer_id est requis, format a une valeur par défaut (reçu : ${JSON.stringify(historique.required)})`,
          );
          const geste = api.tool(req, "create_voucher")!.input_schema;
          mockAssert(geste.properties?.amount_eur?.type === "integer", "create_voucher : amount_eur doit être de type integer");
          mockAssert(
            JSON.stringify([...(geste.properties?.reason?.enum ?? [])].sort()) ===
              JSON.stringify(["erreur_preparation", "geste_fidelite", "produit_defectueux", "retard_livraison"]),
            "create_voucher : reason doit être un enum des quatre motifs",
          );
          mockAssert(
            JSON.stringify([...(geste.required ?? [])].sort()) ===
              JSON.stringify(["amount_eur", "comment", "customer_id", "order_id", "reason"]),
            `create_voucher : les cinq propriétés sont requises (reçu : ${JSON.stringify(geste.required)})`,
          );
          return reply.text("Quatre motifs : retard de livraison, produit défectueux, erreur de préparation, fidélité.");
        },
      ],
      check: ({ stdout, exitCode }) => {
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        t.includes(stdout, "Quatre motifs : retard de livraison", "La réponse finale doit être affichée");
      },
    },
    {
      name: "pagination : curseur, page suivante sans doublon, suite annoncée, limit et recherche sans casse ni accents",
      args: ["Liste", "les", "clients", "de", "Lyon"],
      mock: (() => {
        let premierePage: string[] = [];
        return [
          () => reply.toolUse([{ name: "search_customers", input: { query: "LYON" }, id: "toolu_06_page1" }]),
          (req) => {
            const page = contenu(req, "toolu_06_page1", "search_customers « LYON », page 1");
            mockAssert(
              page.total_matches === 8,
              `total_matches doit valoir 8 pour « LYON » (reçu : ${page.total_matches})`,
              "La recherche ignore majuscules et accents : compare normaliser(query) à normaliser(champ).",
            );
            premierePage = (page.customers ?? []).map((c: any) => c.customer_id);
            mockAssert(
              JSON.stringify(premierePage) === JSON.stringify(LYON.slice(0, 5)),
              `La page 1 doit contenir les 5 premiers clients par identifiant croissant.\n   attendu : ${JSON.stringify(LYON.slice(0, 5))}\n   reçu    : ${JSON.stringify(premierePage)}`,
              "Sans limit, 5 résultats par page ; tri par customer_id.",
            );
            for (const c of page.customers) {
              mockAssert(
                JSON.stringify(Object.keys(c).sort()) === JSON.stringify(CHAMPS_RECHERCHE),
                `Chaque client de la recherche doit avoir exactement les champs ${CHAMPS_RECHERCHE.join(", ")} (reçu : ${Object.keys(c).join(", ")})`,
                "Ni téléphone, ni adresse, ni historique : seulement ce qui sert à choisir le bon client.",
              );
            }
            mockAssert(page.customers[0].orders_count === 2, "orders_count de CLI-0003 doit valoir 2");
            mockAssert(
              typeof page.next_cursor === "string" && page.next_cursor.length > 0,
              "S'il reste des résultats, next_cursor doit être une chaîne non vide",
            );
            mockAssert(page.remaining === 3, `remaining doit annoncer les 3 résultats restants (reçu : ${page.remaining})`);
            mockAssert(typeof page.note === "string" && page.note.trim().length > 0, "Une note doit dire à Claude comment obtenir la suite");
            return reply.toolUse([
              { name: "search_customers", input: { query: "Lyon", cursor: page.next_cursor }, id: "toolu_06_page2" },
              { name: "search_customers", input: { query: "chambery" }, id: "toolu_06_accents" },
              { name: "search_customers", input: { query: "exemple", limit: 3 }, id: "toolu_06_limite3" },
              { name: "search_customers", input: { query: "exemple", limit: 25 }, id: "toolu_06_limite25" },
            ]);
          },
          (req) => {
            const page = contenu(req, "toolu_06_page2", "search_customers « Lyon », page 2");
            const ids = (page.customers ?? []).map((c: any) => c.customer_id);
            mockAssert(
              JSON.stringify(ids) === JSON.stringify(LYON.slice(5)),
              `La page 2 doit contenir les 3 clients suivants, sans doublon avec la page 1.\n   attendu : ${JSON.stringify(LYON.slice(5))}\n   reçu    : ${JSON.stringify(ids)}`,
            );
            mockAssert(!ids.some((id: string) => premierePage.includes(id)), "La page 2 ne doit répéter aucun client de la page 1");
            mockAssert(page.next_cursor === null, `Dernière page : next_cursor doit valoir null (reçu : ${JSON.stringify(page.next_cursor)})`);
            const accents = contenu(req, "toolu_06_accents", "search_customers « chambery »");
            mockAssert(
              accents.total_matches === 3,
              `« chambery » doit trouver les 3 clients de Chambéry (reçu : ${accents.total_matches})`,
              "Normalise aussi les champs du client : « Chambéry » devient « chambery ».",
            );
            const trois = contenu(req, "toolu_06_limite3", "search_customers « exemple », limit 3");
            mockAssert(
              trois.customers?.length === 3 && trois.total_matches === 36 && trois.remaining === 33,
              `limit 3 : 3 clients, total_matches 36, remaining 33 attendus (reçu : ${trois.customers?.length} clients, total ${trois.total_matches}, remaining ${trois.remaining})`,
            );
            const max = contenu(req, "toolu_06_limite25", "search_customers « exemple », limit 25");
            mockAssert(
              max.customers?.length === 10 && max.remaining === 26,
              `limit 25 doit être ramené à 10 : 10 clients et remaining 26 attendus (reçu : ${max.customers?.length} clients, remaining ${max.remaining})`,
              "Une page ne dépasse jamais 10 clients, même si Claude en demande plus.",
            );
            return reply.text("Huit clients à Lyon.");
          },
        ];
      })(),
      check: ({ stdout, exitCode }) => {
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        t.includes(stdout, "Huit clients à Lyon.", "La réponse finale doit être affichée");
      },
    },
    {
      name: "historique : 10 commandes au plus avec omission annoncée ; concise sans détails, detailed avec articles et interactions",
      args: ["Montre", "l'historique", "de", "Julien", "Fabre"],
      mock: [
        () =>
          reply.toolUse([
            { name: "get_purchase_history", input: { customer_id: "CLI-0004" }, id: "toolu_06_concis" },
            { name: "get_purchase_history", input: { customer_id: "CLI-0004", format: "detailed" }, id: "toolu_06_detail" },
          ]),
        (req) => {
          const concis = contenu(req, "toolu_06_concis", "get_purchase_history CLI-0004 (format par défaut)");
          mockAssert(concis.orders_count === 15, `orders_count doit compter les 15 commandes (reçu : ${concis.orders_count})`);
          mockAssert(
            Math.abs(Number(concis.total_spent_eur) - 4355.9) < 0.01,
            `total_spent_eur doit valoir 4355.9 : somme des commandes ni annulées ni retournées (reçu : ${concis.total_spent_eur})`,
          );
          const commandes = concis.orders ?? [];
          mockAssert(commandes.length === 10, `Au plus 10 commandes listées (reçu : ${commandes.length})`);
          mockAssert(commandes[0]?.order_id === "CMD-1041", `La première commande doit être la plus récente, CMD-1041 (reçu : ${commandes[0]?.order_id})`);
          mockAssert(
            commandes.every((o: any, i: number) => i === 0 || commandes[i - 1].date >= o.date),
            "Les commandes doivent être triées de la plus récente à la plus ancienne",
          );
          mockAssert(
            concis.omitted_orders === 5,
            `omitted_orders doit annoncer les 5 commandes non listées (reçu : ${concis.omitted_orders})`,
            "Une troncature silencieuse fait croire à Claude que le client n'a que 10 commandes.",
          );
          mockAssert(typeof concis.note === "string" && concis.note.trim().length > 0, "Une note doit expliquer l'omission");
          mockAssert(
            commandes.every((o: any) => !("items" in o)) && !("interactions" in concis),
            "Le format concise (par défaut) ne doit contenir ni items ni interactions",
          );
          mockAssert(
            (concis.vouchers ?? []).some((g: any) => g.code === "BON-0911-RET"),
            "vouchers doit lister les gestes déjà accordés (BON-0911-RET pour CLI-0004)",
          );
          const detail = contenu(req, "toolu_06_detail", "get_purchase_history CLI-0004 format detailed");
          const premiere = detail.orders?.[0];
          mockAssert(
            Array.isArray(premiere?.items) && premiere.items.length > 0 && "name" in premiere.items[0],
            "En format detailed, chaque commande doit avoir ses items (articles)",
          );
          mockAssert(
            Array.isArray(detail.interactions) && detail.interactions.length === 5 && detail.interactions[0].date === "2026-11-17",
            "En format detailed, interactions doit lister les 5 échanges du client, du plus récent au plus ancien",
          );
          return reply.text("Julien Fabre : 15 commandes, client professionnel fidèle.");
        },
      ],
      check: ({ stdout, exitCode }) => {
        t.equal(exitCode, 0, "Le programme doit se terminer avec le code 0");
        t.includes(stdout, "Julien Fabre : 15 commandes", "La réponse finale doit être affichée");
      },
    },
    {
      name: "erreurs actionnables : client inconnu, curseur invalide ou d'une autre recherche, commande d'un autre client ; une recherche vide n'est pas une erreur",
      args: ["Fais", "un", "geste", "au", "client", "CLI-9999"],
      mock: [
        () =>
          reply.toolUse([
            { name: "get_purchase_history", input: { customer_id: "CLI-9999" }, id: "toolu_06_inconnu" },
            { name: "search_customers", input: { query: "Moreau", cursor: "curseur-invente" }, id: "toolu_06_curseur" },
            { name: "search_customers", input: { query: "Tombouctou" }, id: "toolu_06_vide" },
            appelVoucher("toolu_06_autre", "CLI-0003", "CMD-1046", 10, "retard_livraison"),
            { name: "search_customers", input: { query: "Moreau", cursor: CURSEUR_LYON }, id: "toolu_06_curseur_lyon" },
            { name: "search_customers", input: { query: "a" }, id: "toolu_06_court" },
            appelVoucher("toolu_06_trop_bas", "CLI-0009", "CMD-1046", 3, "retard_livraison"),
          ]),
        (req) => {
          const inconnu = erreur(req, "toolu_06_inconnu", "get_purchase_history CLI-9999");
          mockAssert(
            inconnu.includes("CLI-9999") && inconnu.includes("search_customers"),
            `Client inconnu : le message doit citer CLI-9999 et proposer search_customers.\n   reçu : ${inconnu}`,
            "Un bon message d'erreur dit quoi faire ensuite, avec quel outil.",
          );
          const curseur = erreur(req, "toolu_06_curseur", "search_customers avec un curseur inventé");
          mockAssert(curseur.includes("cursor"), `Curseur invalide : le message doit dire de relancer sans cursor.\n   reçu : ${curseur}`);
          const vide = contenu(req, "toolu_06_vide", "search_customers « Tombouctou » (aucun résultat)");
          mockAssert(
            vide.total_matches === 0 && Array.isArray(vide.customers) && vide.customers.length === 0 && vide.next_cursor === null,
            "Aucun résultat : total_matches 0, customers vide, next_cursor null (ce n'est pas une erreur)",
          );
          mockAssert(typeof vide.note === "string" && vide.note.trim().length > 0, "Aucun résultat : une note doit suggérer une autre recherche");
          const autre = erreur(req, "toolu_06_autre", "create_voucher avec la commande d'un autre client");
          mockAssert(
            autre.includes("CMD-1046") && autre.includes("get_purchase_history"),
            `Commande d'un autre client : le message doit citer CMD-1046 et proposer get_purchase_history.\n   reçu : ${autre}`,
          );
          const autreRecherche = erreur(
            req,
            "toolu_06_curseur_lyon",
            "search_customers « Moreau » avec un curseur de la recherche « lyon »",
            "Le curseur encode la requête : compare-la à la requête normalisée de l'appel en cours.",
          );
          mockAssert(autreRecherche.includes("cursor"), `Curseur d'une autre recherche : le message doit dire de relancer sans cursor.\n   reçu : ${autreRecherche}`);
          erreur(req, "toolu_06_court", "search_customers avec une requête d'un caractère");
          erreur(req, "toolu_06_trop_bas", "create_voucher de 3 € (minimum 5 €)");
          return reply.text("Je ne trouve pas ce client : peux-tu vérifier son identifiant ?");
        },
      ],
      check: (r) => {
        t.equal(r.exitCode, 0, "Le programme doit se terminer avec le code 0");
        t.ok(!r.fileExists(JOURNAL), "Aucun geste ne doit être journalisé quand la commande n'appartient pas au client");
      },
    },
    {
      name: "plafond : un geste au-delà de 50 € est refusé en is_error, sans confirmation ni écriture",
      args: ["Accorde", "80", "€", "à", "Nicolas", "Perrin"],
      stdin: "o\n", // un « oui » disponible : un programme qui demande la confirmation avant le plafond sera détecté
      mock: [
        () => reply.toolUse([appelVoucher("toolu_06_plafond", "CLI-0009", "CMD-1046", 80, "retard_livraison")]),
        (req) => {
          const texte = erreur(req, "toolu_06_plafond", "create_voucher de 80 €");
          mockAssert(texte.includes("50"), `Le message doit rappeler le plafond de 50 €.\n   reçu : ${texte}`);
          return reply.text("Je ne peux pas dépasser 50 € : je propose 50 €.");
        },
      ],
      check: (r) => {
        t.equal(r.exitCode, 0, "Le programme doit se terminer avec le code 0");
        t.ok(
          !r.stderr.includes(QUESTION),
          "Au-delà du plafond, aucune confirmation ne doit être demandée : le refus vient avant",
          "Ordre des contrôles : plafond, puis confirmation, puis écriture.",
        );
        t.ok(!r.fileExists(JOURNAL), "Un geste refusé ne doit pas être journalisé");
      },
    },
    {
      name: "confirmation au-delà de 20 € : refus du conseiller → is_error sans écriture, accord → bon créé et journalisé",
      args: ["Fais", "un", "geste", "pour", "Bastien", "Roche", "puis", "Léa", "Moreau"],
      stdin: "n\no\n",
      mock: [
        () => reply.toolUse([appelVoucher("toolu_06_refuse", "CLI-0016", "CMD-1037", 35, "produit_defectueux")]),
        (req) => {
          erreur(
            req,
            "toolu_06_refuse",
            "create_voucher de 35 € refusé par le conseiller",
            "Au-delà de 20 €, demande la confirmation ; une réponse autre que « o » est un refus.",
          );
          return reply.toolUse([appelVoucher("toolu_06_accepte", "CLI-0003", "CMD-1042", 30, "retard_livraison")]);
        },
        (req) => {
          const bon = contenu(req, "toolu_06_accepte", "create_voucher de 30 € accepté par le conseiller");
          mockAssert(
            bon.status === "created" && bon.code === "BON-1042-RET" && bon.amount_eur === 30,
            `Bon attendu : status "created", code "BON-1042-RET", amount_eur 30.\n   reçu : ${JSON.stringify(bon)}`,
          );
          return reply.text("Bon BON-1042-RET de 30 € créé pour Léa Moreau.");
        },
      ],
      check: (r) => {
        t.equal(r.exitCode, 0, "Le programme doit se terminer avec le code 0");
        t.equal(compter(r.stderr, QUESTION), 2, "Deux confirmations doivent être demandées (35 € puis 30 €)");
        const journal = lireJournal(r);
        t.equal(journal.length, 1, "Le journal doit contenir une seule ligne : le geste refusé n'est pas écrit");
        const ligne = journal[0];
        t.ok(
          ligne.code === "BON-1042-RET" && ligne.customer_id === "CLI-0003" && ligne.order_id === "CMD-1042" &&
            ligne.amount_eur === 30 && ligne.reason === "retard_livraison" && ligne.confirmed_by_human === true,
          `Ligne de journal attendue : BON-1042-RET, CLI-0003, CMD-1042, 30 €, retard_livraison, confirmed_by_human true.\n   reçu : ${JSON.stringify(ligne)}`,
        );
        t.ok(
          ligne.idempotency_key === "CMD-1042:retard_livraison" && ligne.comment === "Geste demandé par le conseiller.",
          `La ligne de journal doit contenir idempotency_key "CMD-1042:retard_livraison" et le comment reçu.\n   reçu : ${JSON.stringify(ligne)}`,
        );
        t.ok(
          typeof ligne.created_at === "string" && !Number.isNaN(Date.parse(ligne.created_at)),
          `created_at doit être une date ISO 8601 (reçu : ${JSON.stringify(ligne.created_at)})`,
        );
      },
    },
    {
      name: "idempotence : même commande et même motif, un seul bon, sans redemander de confirmation",
      args: ["Fais", "les", "gestes", "prévus", "pour", "Nicolas", "Perrin", "et", "Bastien", "Roche"],
      stdin: "o\n",
      mock: [
        () =>
          reply.toolUse([
            appelVoucher("toolu_06_premier_a", "CLI-0009", "CMD-1046", 15, "retard_livraison"),
            appelVoucher("toolu_06_premier_b", "CLI-0016", "CMD-1037", 35, "produit_defectueux"),
          ]),
        (req) => {
          const a = contenu(req, "toolu_06_premier_a", "create_voucher de 15 € (sous le seuil)");
          const b = contenu(req, "toolu_06_premier_b", "create_voucher de 35 € (confirmé par « o »)");
          mockAssert(
            a.status === "created" && a.code === "BON-1046-RET" && b.status === "created" && b.code === "BON-1037-DEF",
            `Deux bons attendus : BON-1046-RET et BON-1037-DEF, status "created".\n   reçu : ${JSON.stringify([a, b])}`,
          );
          return reply.toolUse([
            appelVoucher("toolu_06_rejeu_a", "CLI-0009", "CMD-1046", 15, "retard_livraison"),
            appelVoucher("toolu_06_rejeu_b", "CLI-0016", "CMD-1037", 35, "produit_defectueux"),
            appelVoucher("toolu_06_historique", "CLI-0002", "CMD-0874", 20, "produit_defectueux"),
          ]);
        },
        (req) => {
          const attendus: Array<[string, string]> = [
            ["toolu_06_rejeu_a", "BON-1046-RET"],
            ["toolu_06_rejeu_b", "BON-1037-DEF"],
            ["toolu_06_historique", "BON-0874-DEF"],
          ];
          for (const [id, code] of attendus) {
            const bon = contenu(
              req,
              id,
              `rappel de create_voucher pour ${code}`,
              "Un rappel doit renvoyer le bon existant : vérifie l'idempotence AVANT le montant et la confirmation (sinon la confirmation est redemandée, et refusée faute de réponse).",
            );
            mockAssert(
              bon.status === "already_exists" && bon.code === code,
              `Rappel avec la même commande et le même motif : status "already_exists" et code ${code} attendus.\n   reçu : ${JSON.stringify(bon)}`,
              "Vérifie l'idempotence AVANT le montant et la confirmation, dans les gestes du CRM et dans le journal.",
            );
          }
          return reply.text("Les deux gestes sont faits ; CMD-0874 avait déjà un bon.");
        },
      ],
      check: (r) => {
        t.equal(r.exitCode, 0, "Le programme doit se terminer avec le code 0");
        t.equal(compter(r.stderr, QUESTION), 1, "Une seule confirmation : le rappel d'un bon existant ne la redemande pas");
        const journal = lireJournal(r);
        t.equal(journal.map((l) => l.code), ["BON-1046-RET", "BON-1037-DEF"], "Le journal doit contenir exactement les deux bons créés, une fois chacun");
        t.equal(
          journal.map((l) => l.confirmed_by_human),
          [false, true],
          "confirmed_by_human : false pour 15 € (sous le seuil, aucune question), true pour 35 € (confirmé)",
        );
      },
    },
    {
      name: "journal : complété d'une exécution à l'autre, jamais écrasé, et pris en compte pour l'idempotence",
      args: ["Fais", "un", "geste", "pour", "Nicolas", "Perrin", "et", "Léa", "Moreau"],
      files: { [JOURNAL]: JSON.stringify(LIGNE_PRECEDENTE) + "\n" },
      mock: [
        () =>
          reply.toolUse([
            appelVoucher("toolu_06_deja", "CLI-0009", "CMD-1046", 12, "retard_livraison"),
            appelVoucher("toolu_06_nouveau", "CLI-0003", "CMD-1042", 10, "retard_livraison"),
          ]),
        (req) => {
          const deja = contenu(req, "toolu_06_deja", "create_voucher déjà présent dans le journal d'une exécution précédente");
          mockAssert(
            deja.status === "already_exists" && deja.code === "BON-1046-RET" && deja.amount_eur === 15,
            `Le bon BON-1046-RET (15 €) du journal existant doit être renvoyé tel quel.\n   reçu : ${JSON.stringify(deja)}`,
          );
          const nouveau = contenu(req, "toolu_06_nouveau", "create_voucher de 10 €");
          mockAssert(nouveau.status === "created" && nouveau.code === "BON-1042-RET", `Nouveau bon attendu : BON-1042-RET.\n   reçu : ${JSON.stringify(nouveau)}`);
          return reply.text("Nicolas Perrin avait déjà son bon ; bon de 10 € créé pour Léa Moreau.");
        },
      ],
      check: (r) => {
        t.equal(r.exitCode, 0, "Le programme doit se terminer avec le code 0");
        const journal = lireJournal(r);
        t.equal(journal.length, 2, "Le journal doit contenir l'ancienne ligne et la nouvelle", "Ajoute en fin de fichier, n'écrase jamais.");
        t.equal(journal[0], LIGNE_PRECEDENTE, "La ligne d'une exécution précédente doit rester intacte");
        t.equal(journal[1].code, "BON-1042-RET", "La nouvelle ligne doit être BON-1042-RET");
      },
    },
  ],
});
