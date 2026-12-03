import { useState, type ReactNode } from "react";
import type { QcmQuestion } from "./content";

/** Part de bonnes réponses à partir de laquelle on considère les points clés compris. */
const SEUIL = 0.75;

interface BestScore {
  score: number;
  total: number;
  at: string;
}

const storageKey = (moduleId: string) => `qcm:${moduleId}`;

function readBest(moduleId: string): BestScore | null {
  try {
    const raw = localStorage.getItem(storageKey(moduleId));
    return raw ? (JSON.parse(raw) as BestScore) : null;
  } catch {
    return null;
  }
}

function saveBest(moduleId: string, best: BestScore) {
  try {
    localStorage.setItem(storageKey(moduleId), JSON.stringify(best));
  } catch {
    /* stockage indisponible : le score vaut pour la session */
  }
}

/** Rend les `backticks` d'un texte de QCM en <code>. */
function inline(text: string): ReactNode[] {
  return text.split(/(`[^`]+`)/g).map((part, i) =>
    part.startsWith("`") && part.endsWith("`") && part.length > 1 ? <code key={i}>{part.slice(1, -1)}</code> : part,
  );
}

/** Fait défiler jusqu'à la section ## du cours qui porte ce titre. */
function scrollToSection(title: string) {
  // Le titre vient du Markdown (`code`, **gras**) ; le texte rendu n'a plus ces marques.
  const plain = (s: string) => s.replace(/[`*_]/g, "").replace(/\s+/g, " ").trim();
  const heading = [...document.querySelectorAll(".prose h2")].find((h) => plain(h.textContent ?? "") === plain(title));
  heading?.scrollIntoView({ behavior: "smooth", block: "start" });
}

export function Qcm({ moduleId, questions }: { moduleId: string; questions: QcmQuestion[] }) {
  const [answers, setAnswers] = useState<(number | null)[]>(() => questions.map(() => null));
  const [submitted, setSubmitted] = useState(false);
  const [best, setBest] = useState<BestScore | null>(() => readBest(moduleId));

  const answered = answers.filter((a) => a !== null).length;
  const score = answers.filter((a, i) => a === questions[i].answer).length;
  const reussi = score >= Math.ceil(questions.length * SEUIL);
  const aRelire = [...new Set(questions.filter((q, i) => answers[i] !== q.answer).map((q) => q.section))];

  const submit = () => {
    setSubmitted(true);
    if (!best || score > best.score || best.total !== questions.length) {
      const next = { score, total: questions.length, at: new Date().toISOString() };
      saveBest(moduleId, next);
      setBest(next);
    }
  };

  const restart = () => {
    setAnswers(questions.map(() => null));
    setSubmitted(false);
    document.getElementById("qcm")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <section className="qcm" id="qcm" aria-labelledby="qcm-title">
      <header className="qcm-head">
        <h2 id="qcm-title">As-tu retenu l'essentiel ?</h2>
        <p className="muted">
          {questions.length} questions sur les points clés du chapitre. Il en faut {Math.ceil(questions.length * SEUIL)} justes
          pour passer sereinement à l'exercice.
          {best && (
            <>
              {" "}
              Ton meilleur score : <strong>{best.score}/{best.total}</strong>.
            </>
          )}
        </p>
      </header>

      <ol className="qcm-list">
        {questions.map((q, qi) => {
          const chosen = answers[qi];
          const ok = chosen === q.answer;
          return (
            <li key={qi} className={`qcm-question${submitted ? (ok ? " is-ok" : " is-ko") : ""}`}>
              <fieldset disabled={submitted}>
                <legend>{inline(q.question)}</legend>
                {q.choices.map((choice, ci) => {
                  const state = submitted
                    ? ci === q.answer
                      ? " choice-correct"
                      : ci === chosen
                        ? " choice-wrong"
                        : ""
                    : "";
                  return (
                    <label key={ci} className={`qcm-choice${chosen === ci ? " is-chosen" : ""}${state}`}>
                      <input
                        type="radio"
                        name={`qcm-${moduleId}-${qi}`}
                        checked={chosen === ci}
                        onChange={() => setAnswers((prev) => prev.map((a, i) => (i === qi ? ci : a)))}
                      />
                      <span>{inline(choice)}</span>
                      {submitted && ci === q.answer && <span className="sr-only"> (bonne réponse)</span>}
                      {submitted && ci === chosen && ci !== q.answer && <span className="sr-only"> (ta réponse, fausse)</span>}
                    </label>
                  );
                })}
              </fieldset>
              {submitted && (
                <div className="qcm-feedback">
                  <p className="qcm-verdict">{ok ? "✓ Bonne réponse" : chosen === null ? "Sans réponse" : "✗ Pas tout à fait"}</p>
                  <p>{inline(q.explanation)}</p>
                  {!ok && (
                    <button type="button" className="link-button" onClick={() => scrollToSection(q.section)}>
                      Relire « {inline(q.section)} »
                    </button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>

      {submitted ? (
        <div className={`qcm-result ${reussi ? "qcm-result-ok" : "qcm-result-ko"}`} role="status">
          <p className="qcm-score">
            <span className="qcm-score-value">{score}</span>
            <span className="muted">/{questions.length}</span>
          </p>
          <p>
            {reussi
              ? score === questions.length
                ? "Sans faute : tu as compris les points importants du chapitre."
                : "Les points importants sont acquis. Jette un œil aux explications des questions manquées, puis passe à l'exercice."
              : "Quelques notions clés ne sont pas encore acquises : relis les sections ci-dessous, puis retente le QCM."}
          </p>
          {aRelire.length > 0 && (
            <ul className="qcm-relire">
              {aRelire.map((s) => (
                <li key={s}>
                  <button type="button" className="link-button" onClick={() => scrollToSection(s)}>
                    {inline(s)}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button type="button" className="qcm-button qcm-button-secondary" onClick={restart}>
            Recommencer le QCM
          </button>
        </div>
      ) : (
        <div className="qcm-actions">
          <button type="button" className="qcm-button" onClick={submit} disabled={answered < questions.length}>
            Valider mes réponses
          </button>
          {answered < questions.length && (
            <span className="muted">
              {answered}/{questions.length} réponses
            </span>
          )}
        </div>
      )}
    </section>
  );
}
