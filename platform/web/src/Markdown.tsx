import { Children, createContext, isValidElement, memo, useContext, useEffect, useState, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import remarkDirective from "remark-directive";
import remarkGfm from "remark-gfm";
import { visit } from "unist-util-visit";
import type { Lang } from "./content";

/**
 * Directives supportées dans les .md du parcours :
 *   :::tabs       → blocs de code TS / Python affichés selon le langage choisi
 *   :::info / :::tip / :::warning [Titre optionnel]
 */
function remarkCourseDirectives() {
  return (tree: any) => {
    visit(tree, (node: any) => {
      if (node.type !== "containerDirective") return;
      node.data ??= {};
      if (node.name === "tabs") {
        node.data.hName = "code-tabs";
      } else if (["info", "tip", "warning"].includes(node.name)) {
        const label = node.children?.[0]?.data?.directiveLabel ? node.children.shift() : null;
        node.data.hName = "aside";
        node.data.hProperties = {
          className: ["callout", `callout-${node.name}`],
          "data-title": label ? label.children.map((c: any) => c.value ?? "").join("") : undefined,
        };
      }
    });
  };
}

const CALLOUT_TITLE: Record<string, string> = { info: "Bon à savoir", tip: "Astuce", warning: "Attention" };
const LANG_NAME: Record<string, string> = { ts: "TypeScript", typescript: "TypeScript", python: "Python", py: "Python" };

function hastText(node: any): string {
  if (!node) return "";
  if (node.type === "text") return node.value;
  return (node.children ?? []).map(hastText).join("");
}

function codeLangOf(preNode: any): string {
  const code = preNode?.children?.find((c: any) => c.tagName === "code");
  const cls: string[] = code?.properties?.className ?? [];
  return cls.find((c) => c.startsWith("language-"))?.replace("language-", "") ?? "";
}

// Mermaid ne supporte pas bien les rendus simultanés (plusieurs schémas, et le double montage
// du mode strict de React en dev) : on les exécute l'un après l'autre, avec un id unique chacun.
let mermaidQueue: Promise<unknown> = Promise.resolve();
let mermaidRenders = 0;

function renderMermaid(chart: string): Promise<string> {
  const job = mermaidQueue.then(async () => {
    const { default: mermaid } = await import("mermaid");
    const dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    mermaid.initialize({
      startOnLoad: false,
      theme: "base",
      fontFamily: "Atkinson Hyperlegible, system-ui, sans-serif",
      themeVariables: dark
        ? { primaryColor: "#1f2a44", primaryTextColor: "#e6eaec", primaryBorderColor: "#7d93ff", lineColor: "#8a96a3", background: "#15191d", secondaryColor: "#20262c", tertiaryColor: "#1a1f24" }
        : { primaryColor: "#e7ecfd", primaryTextColor: "#20262c", primaryBorderColor: "#2f5bea", lineColor: "#5d6873", background: "#ffffff", secondaryColor: "#eef1f3", tertiaryColor: "#f6f8f9" },
    });
    const { svg } = await mermaid.render(`mermaid-${++mermaidRenders}`, chart);
    return svg;
  });
  mermaidQueue = job.catch(() => undefined);
  return job;
}

function Mermaid({ chart }: { chart: string }) {
  const [svg, setSvg] = useState<string>("");
  const [error, setError] = useState<string>("");
  useEffect(() => {
    let cancelled = false;
    renderMermaid(chart).then(
      (result) => !cancelled && setSvg(result),
      (e) => !cancelled && setError(String(e)),
    );
    return () => {
      cancelled = true;
    };
  }, [chart]);
  if (error) return <pre className="mermaid-error">{chart}</pre>;
  return <div className="mermaid" dangerouslySetInnerHTML={{ __html: svg }} aria-label="Schéma" />;
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="copy"
      onClick={() => {
        navigator.clipboard.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
    >
      {done ? "Copié" : "Copier"}
    </button>
  );
}

// Langage choisi, lu par les onglets de code via un contexte : ainsi les composants
// ci-dessous restent des constantes et React ne reconstruit jamais l'arbre (ni les schémas).
const LangContext = createContext<Lang>("ts");

function CodeBlock({ node, children }: { node?: any; children?: ReactNode }) {
  const language = codeLangOf(node);
  const text = hastText(node);
  if (language === "mermaid") return <Mermaid chart={text} />;
  return (
    <div className="codeblock">
      {language && <span className="codeblock-lang">{LANG_NAME[language] ?? language}</span>}
      <CopyButton text={text.replace(/\n$/, "")} />
      <pre>{children}</pre>
    </div>
  );
}

function CodeTabs({ node, children }: { node?: any; children?: ReactNode }) {
  const lang = useContext(LangContext);
  const pres = (node?.children ?? []).filter((c: any) => c.type === "element");
  const kids = Children.toArray(children).filter(isValidElement);
  const wanted = lang === "py" ? ["python", "py"] : ["ts", "typescript"];
  const index = Math.max(
    0,
    pres.findIndex((p: any) => wanted.includes(codeLangOf(p))),
  );
  return <div className="code-tabs">{kids[index]}</div>;
}

function Callout({ node, children, className }: { node?: any; children?: ReactNode; className?: string }) {
  const kind = String(className ?? "").match(/callout-(\w+)/)?.[1];
  if (!kind) return <aside className={className}>{children}</aside>;
  const title = node?.properties?.dataTitle || CALLOUT_TITLE[kind];
  return (
    <aside className={className}>
      <p className="callout-title">{title}</p>
      {children}
    </aside>
  );
}

function Table({ children }: { children?: ReactNode }) {
  return (
    <div className="table-wrap">
      <table>{children}</table>
    </div>
  );
}

const COMPONENTS = { pre: CodeBlock, "code-tabs": CodeTabs, aside: Callout, table: Table } as unknown as Components;
const REMARK_PLUGINS = [remarkGfm, remarkDirective, remarkCourseDirectives];
const REHYPE_PLUGINS: any[] = [[rehypeHighlight, { plainText: ["mermaid", "text"] }]];

export const Markdown = memo(function Markdown({ source, lang }: { source: string; lang: Lang }) {
  return (
    <LangContext.Provider value={lang}>
      <div className="prose">
        <ReactMarkdown remarkPlugins={REMARK_PLUGINS} rehypePlugins={REHYPE_PLUGINS} components={COMPONENTS}>
          {source}
        </ReactMarkdown>
      </div>
    </LangContext.Provider>
  );
});
