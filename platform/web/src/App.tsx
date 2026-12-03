import { useCallback, useEffect, useMemo, useState } from "react";
import {
  MODULES,
  STATUS_LABEL,
  statusOf,
  type Lang,
  type ModuleContent,
  type ModuleProgress,
  type ReviewRecord,
  type Status,
  type VerifyRecord,
} from "./content";
import { Markdown } from "./Markdown";
import { Qcm } from "./Qcm";

type Tab = "cours" | "exercice" | "suivi";

function readLang(): Lang {
  try {
    return localStorage.getItem("lang") === "py" ? "py" : "ts";
  } catch {
    return "ts";
  }
}

function parseHash(): { id?: string; tab: Tab } {
  const [id, tab] = window.location.hash.replace(/^#\/?/, "").split("/");
  return { id: id || undefined, tab: (["cours", "exercice", "suivi"].includes(tab) ? tab : "cours") as Tab };
}

function useProgress() {
  const [progress, setProgress] = useState<Record<string, ModuleProgress>>({});
  const refresh = useCallback(() => {
    fetch("/api/progress")
      .then((r) => r.json())
      .then(setProgress)
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 4000);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);
  return progress;
}

export function App() {
  const [route, setRoute] = useState(parseHash);
  const [lang, setLangState] = useState<Lang>(readLang);
  const progress = useProgress();

  useEffect(() => {
    const onHash = () => {
      setRoute(parseHash());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const setLang = (l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem("lang", l);
    } catch {
      /* stockage indisponible : le choix vaut pour la session */
    }
  };

  const current = MODULES.find((m) => m.id === route.id);
  const nextUp = MODULES.find((m) => statusOf(progress[m.id]) !== "validated") ?? MODULES[0];

  return (
    <div className="shell">
      <aside className="sidebar">
        <a className="brand" href="#/">
          <svg viewBox="0 0 32 32" aria-hidden="true">
            <path d="M3 28 L12.5 9 L18 18.5 L22 12 L29 28 Z" />
          </svg>
          <span>
            Parcours IA
            <small>avec l'API Claude</small>
          </span>
        </a>
        <Topo modules={MODULES} progress={progress} currentId={current?.id} />
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="lang-switch" role="group" aria-label="Langage des exemples de code">
            <button type="button" aria-pressed={lang === "ts"} onClick={() => setLang("ts")}>
              TypeScript
            </button>
            <button type="button" aria-pressed={lang === "py"} onClick={() => setLang("py")}>
              Python
            </button>
          </div>
        </header>
        {current ? (
          <ModulePage key={current.id} mod={current} tab={route.tab} lang={lang} progress={progress[current.id]} />
        ) : (
          <Home progress={progress} nextUp={nextUp} lang={lang} />
        )}
      </main>
    </div>
  );
}

function Topo({
  modules,
  progress,
  currentId,
}: {
  modules: ModuleContent[];
  progress: Record<string, ModuleProgress>;
  currentId?: string;
}) {
  const parcours = modules.filter((m) => m.kind === "module");
  const projets = modules.filter((m) => m.kind === "projet");
  const item = (m: ModuleContent) => {
    const status = statusOf(progress[m.id]);
    return (
      <li key={m.id} className={`stop stop-${status}${m.id === currentId ? " is-current" : ""}`}>
        <a href={`#/${m.id}/cours`} aria-current={m.id === currentId ? "page" : undefined}>
          <span className="stop-marker" aria-hidden="true" />
          <span className="stop-id">{m.id}</span>
          <span className="stop-title">{m.title.split(" : ")[0]}</span>
          <span className="sr-only">— {STATUS_LABEL[status]}</span>
        </a>
      </li>
    );
  };
  return (
    <nav aria-label="Parcours">
      <ol className="topo">{parcours.map(item)}</ol>
      {projets.length > 0 && (
        <>
          <p className="topo-section">Projets finaux</p>
          <ol className="topo topo-projets">{projets.map(item)}</ol>
        </>
      )}
    </nav>
  );
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;

function Home({ progress, nextUp, lang }: { progress: Record<string, ModuleProgress>; nextUp?: ModuleContent; lang: Lang }) {
  const counts = useMemo(() => {
    const c: Record<Status, number> = { todo: 0, started: 0, tested: 0, validated: 0 };
    MODULES.forEach((m) => c[statusOf(progress[m.id])]++);
    return c;
  }, [progress]);
  const done = counts.validated;
  return (
    <div className="home">
      <section className="hero">
        <h1>Construis tes propres services IA, de la première requête à la production.</h1>
        <p className="lede">
          {plural(MODULES.filter((m) => m.kind === "module").length, "module")}
          {MODULES.some((m) => m.kind === "projet") &&
            ` et ${plural(MODULES.filter((m) => m.kind === "projet").length, "projet final", "projets finaux")}`}
          . Chaque module : un cours, des exemples à lancer, puis un service à construire pour Cordée, la boutique
          d'escalade qui sert de terrain de jeu. Tes exercices sont vérifiés par des tests automatiques et relus par un
          correcteur IA.
        </p>
        <div className="progress-line" aria-label={`${done} modules validés sur ${MODULES.length}`}>
          <div className="progress-fill" style={{ width: `${(done / Math.max(1, MODULES.length)) * 100}%` }} />
        </div>
        <p className="progress-caption">
          {done} validé{done > 1 ? "s" : ""} sur {MODULES.length}
          {counts.tested + counts.started > 0 && ` · ${counts.tested + counts.started} en cours`}
        </p>
        {nextUp && (
          <a className="cta" href={`#/${nextUp.id}/cours`}>
            {done === 0 && counts.started === 0 ? "Commencer par le module 00" : `Reprendre au module ${nextUp.id}`}
          </a>
        )}
      </section>

      <section className="howto">
        <h2>Le rythme de chaque module</h2>
        <ol className="steps">
          <li>
            <strong>Lire le cours</strong> et lancer les exemples : <code>pnpm example {"<module>"} {"<nom>"}{lang === "py" ? " --py" : ""}</code>
          </li>
          <li>
            <strong>Coder l'exercice</strong> dans <code>exercises/</code> et l'essayer pour de vrai :{" "}
            <code>pnpm ex {"<module>"}{lang === "py" ? " --py" : ""}</code>
          </li>
          <li>
            <strong>Faire passer les tests</strong>, gratuits, contre un faux serveur API :{" "}
            <code>pnpm verify {"<module>"}{lang === "py" ? " --py" : ""}</code>
          </li>
          <li>
            <strong>Demander une relecture</strong> au correcteur IA (≈ 0,03 $) :{" "}
            <code>pnpm review {"<module>"}{lang === "py" ? " --py" : ""}</code>
          </li>
        </ol>
      </section>

      <section className="catalog">
        <h2>La voie</h2>
        <ol className="catalog-list">
          {MODULES.map((m) => (
            <li key={m.id} className={`catalog-item status-${statusOf(progress[m.id])}`}>
              <a href={`#/${m.id}/cours`}>
                <span className="catalog-id">{m.id}</span>
                <span className="catalog-body">
                  <span className="catalog-title">{m.title}</span>
                  <span className="catalog-summary">{m.summary}</span>
                  <span className="catalog-exo">
                    {m.kind === "projet" ? "Projet" : "Exercice"} : {m.exercise.title} · {m.duration}
                  </span>
                </span>
              </a>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

function ModulePage({ mod, tab, lang, progress }: { mod: ModuleContent; tab: Tab; lang: Lang; progress?: ModuleProgress }) {
  const status = statusOf(progress);
  const index = MODULES.findIndex((m) => m.id === mod.id);
  const prev = MODULES[index - 1];
  const next = MODULES[index + 1];
  const flag = lang === "py" ? " --py" : "";
  const file = `exercises/${mod.exercise.dir}/${lang === "py" ? "py/main.py" : "ts/main.ts"}`;

  return (
    <article className="module">
      <header className="module-head">
        <p className="module-kicker">
          <span className="module-id">{mod.kind === "projet" ? "Projet" : "Module"} {mod.id}</span>
          <span className={`badge badge-${status}`}>{STATUS_LABEL[status]}</span>
          <span className="module-duration">{mod.duration}</span>
        </p>
        <h1>{mod.title}</h1>
        <p className="lede">{mod.summary}</p>
        <nav className="tabs" aria-label="Sections du module">
          {(["cours", "exercice", "suivi"] as Tab[]).map((t) => (
            <a key={t} href={`#/${mod.id}/${t}`} aria-current={tab === t ? "page" : undefined}>
              {t === "cours" ? "Cours" : t === "exercice" ? (mod.kind === "projet" ? "Projet" : "Exercice") : "Suivi"}
            </a>
          ))}
        </nav>
      </header>

      {tab === "cours" && (
        <>
          <section className="objectives">
            <h2>Objectifs</h2>
            <ul>
              {mod.objectives.map((o) => (
                <li key={o}>{o}</li>
              ))}
            </ul>
          </section>
          <Markdown source={mod.cours} lang={lang} />
          {mod.qcm.length > 0 && <Qcm moduleId={mod.id} questions={mod.qcm} />}
          <a className="cta cta-secondary" href={`#/${mod.id}/exercice`}>
            {mod.kind === "projet" ? "Passer au projet" : "Passer à l'exercice"} : {mod.exercise.title}
          </a>
        </>
      )}

      {tab === "exercice" && (
        <>
          <section className="commands" aria-label="Commandes">
            <p>
              Ton fichier : <code>{mod.kind === "projet" ? `exercises/${mod.exercise.dir}/` : file}</code>
            </p>
            <dl>
              {mod.kind !== "projet" && (
                <>
                  <dt>Tester (gratuit)</dt>
                  <dd>
                    <code>pnpm verify {mod.id}{flag}</code>
                  </dd>
                </>
              )}
              <dt>Lancer pour de vrai</dt>
              <dd>
                <code>pnpm ex {mod.id}{flag}</code>
              </dd>
              <dt>Faire relire</dt>
              <dd>
                <code>pnpm review {mod.id}{flag}</code>
              </dd>
            </dl>
          </section>
          <Markdown source={mod.exercice} lang={lang} />
        </>
      )}

      {tab === "suivi" && <Suivi mod={mod} progress={progress} lang={lang} />}

      <footer className="pager">
        {prev ? <a href={`#/${prev.id}/cours`}>← {prev.id} {prev.title.split(" : ")[0]}</a> : <span />}
        {next ? <a href={`#/${next.id}/cours`}>{next.id} {next.title.split(" : ")[0]} →</a> : <span />}
      </footer>
    </article>
  );
}

function Suivi({ mod, progress, lang }: { mod: ModuleContent; progress?: ModuleProgress; lang: Lang }) {
  const runs = (["ts", "py"] as Lang[]).map((l) => [l, progress?.verify?.[l]] as const).filter(([, r]) => r);
  return (
    <div className="suivi">
      <section>
        <h2>Tests automatiques</h2>
        {runs.length === 0 ? (
          <p className="empty">
            {mod.kind === "projet" ? (
              "Les projets finaux n'ont pas de tests automatiques : c'est le correcteur qui évalue."
            ) : (
              <>
                Pas encore de résultat. Lance <code>pnpm verify {mod.id}{lang === "py" ? " --py" : ""}</code> : les résultats
                apparaîtront ici.
              </>
            )}
          </p>
        ) : (
          runs.map(([l, r]) => <VerifyBlock key={l} lang={l} run={r!} />)
        )}
      </section>
      <section>
        <h2>Retour du correcteur</h2>
        {progress?.review ? (
          <ReviewBlock review={progress.review} />
        ) : (
          <p className="empty">
            Pas encore de relecture. Quand tes tests passent, lance <code>pnpm review {mod.id}{lang === "py" ? " --py" : ""}</code>.
          </p>
        )}
      </section>
    </div>
  );
}

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

function VerifyBlock({ lang, run }: { lang: Lang; run: VerifyRecord }) {
  const ok = run.passed === run.total;
  return (
    <div className={`verify ${ok ? "verify-ok" : "verify-ko"}`}>
      <p className="verify-head">
        <strong>{lang === "ts" ? "TypeScript" : "Python"}</strong> : {run.passed}/{run.total} tests réussis
        <span className="muted"> · {fmtDate(run.at)}</span>
      </p>
      <ul>
        {run.tests.map((t) => (
          <li key={t.name} className={t.ok ? "test-ok" : "test-ko"}>
            <span className="test-icon" aria-hidden="true">
              {t.ok ? "✓" : "✗"}
            </span>
            <span>
              {t.name}
              {!t.ok && t.message && <pre className="test-msg">{t.message}</pre>}
              {!t.ok && t.hint && <span className="test-hint">{t.hint}</span>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ReviewBlock({ review }: { review: ReviewRecord }) {
  return (
    <div className={`review review-${review.verdict}`}>
      <p className="review-score">
        <span className="review-note">{review.note}</span>
        <span className="review-on">/20</span>
        <span className="review-verdict">{review.verdict === "valide" ? "Validé" : "À retravailler"}</span>
      </p>
      <p className="muted">
        {review.lang === "ts" ? "TypeScript" : "Python"} · {fmtDate(review.at)} · {review.cout_usd.toFixed(3)} $
      </p>
      <p>{review.resume}</p>
      {review.points_forts.length > 0 && (
        <>
          <h3>Points forts</h3>
          <ul>
            {review.points_forts.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </>
      )}
      {review.ameliorations.length > 0 && (
        <>
          <h3>À améliorer</h3>
          <ul className="improvements">
            {review.ameliorations.map((a) => (
              <li key={a.titre} className={`gravite-${a.gravite}`}>
                <strong>{a.titre}</strong> <span className="muted">({a.gravite})</span>
                <p>{a.explication}</p>
                <p className="piste">Piste : {a.piste}</p>
              </li>
            ))}
          </ul>
        </>
      )}
      {review.concepts_a_revoir.length > 0 && (
        <p>
          <strong>À revoir :</strong> {review.concepts_a_revoir.join(", ")}
        </p>
      )}
      <p className="defi">
        <strong>Défi bonus :</strong> {review.defi_bonus}
      </p>
    </div>
  );
}
