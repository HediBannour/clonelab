import type { ComponentSpec, SpecTokens } from "../schema.ts";
import type { Pattern } from "./shared.ts";
import { compact, cssMotion, gsapMotion, indent, motionTransition, tsx } from "./shared.ts";

/** One tree, printed either as HTML with class names or as JSX with Tailwind utilities. */
interface Node {
  tag: string;
  css?: string;
  tw?: string;
  attrs?: Record<string, string>;
  children?: (Node | string)[];
}

type SpecSection = ComponentSpec["sections"][number];

const h = (tag: string, look: { css?: string; tw?: string }, children: (Node | string)[] = [], attrs: Record<string, string> = {}): Node => ({ tag, ...look, attrs, children });
const times = <T>(count: number, make: (i: number) => T) => Array.from({ length: count }, (_, i) => make(i));

const VOID = new Set(["input"]);
const JSX_ATTR: Record<string, string> = { for: "htmlFor", autocomplete: "autoComplete" };

function print(node: Node | string, mode: "html" | "jsx"): string {
  if (typeof node === "string") return node;
  const className = mode === "html" ? node.css : node.tw;
  const attrs = [
    className && `${mode === "html" ? "class" : "className"}="${className}"`,
    ...Object.entries(node.attrs ?? {}).map(([key, value]) => `${mode === "jsx" ? (JSX_ATTR[key] ?? key) : key}="${value}"`),
  ].filter(Boolean);
  const open = `<${[node.tag, ...attrs].join(" ")}`;
  if (VOID.has(node.tag)) return mode === "jsx" ? `${open} />` : `${open}>`;
  const children = node.children ?? [];
  if (children.length === 0) return mode === "jsx" ? `${open} />` : `${open}></${node.tag}>`;
  if (children.length === 1 && typeof children[0] === "string") return `${open}>${children[0]}</${node.tag}>`;
  return `${open}>\n${children.map((child) => indent(print(child, mode), 2)).join("\n")}\n</${node.tag}>`;
}

function theme(t: SpecTokens, ease: string, ms: number) {
  const border = compact(t.border);
  const hover = `transition-colors duration-[${Math.min(ms, 400)}ms] ease-[${compact(ease)}] motion-reduce:transition-none`;
  return {
    box: `rounded-[${t.radius}px] border border-[${border}] bg-[${t.surface}]`,
    primary: `inline-block rounded-full border border-transparent bg-[${t.accent}] px-5 py-2.5 font-medium text-[${t.accentText}] no-underline outline-offset-2 focus-visible:outline-2 focus-visible:outline-[${t.text}]`,
    secondary: `inline-block rounded-full border border-[${border}] px-5 py-2.5 font-medium text-[${t.text}] no-underline ${hover} outline-offset-2 hover:bg-[${t.raised}] focus-visible:outline-2 focus-visible:outline-[${t.text}]`,
    link: `text-[${t.muted}] no-underline ${hover} outline-offset-4 hover:text-[${t.text}] focus-visible:outline-2 focus-visible:outline-[${t.text}]`,
    muted: `text-[${t.muted}]`,
    title: "m-0 text-2xl leading-tight font-semibold tracking-tight",
    border,
  };
}

const GRID_COLUMNS: Record<number, string> = { 1: "grid-cols-1", 2: "sm:grid-cols-2", 3: "sm:grid-cols-2 lg:grid-cols-3", 4: "sm:grid-cols-2 lg:grid-cols-4", 5: "sm:grid-cols-3 lg:grid-cols-5", 6: "sm:grid-cols-3 lg:grid-cols-6" };
const ALIGN = { start: "items-start text-left", center: "items-center text-center", end: "items-end text-right" };

function section(spec: ComponentSpec, { kind, columns, items, align }: SpecSection, index: number, isFirstHero: boolean): Node {
  const { ease, ms } = cssMotion(spec);
  const t = theme(spec.tokens, ease, ms);
  const gap = `gap-[${spec.tokens.gap}px]`;
  const pad = `p-[${spec.tokens.padding}px]`;
  const heading = h("h2", { css: "title", tw: t.title }, ["Section title"]);
  const copy = (text: string) => h("p", { css: "muted", tw: `m-0 max-w-[60ch] ${t.muted}` }, [text]);
  const link = (i: number) => h("a", { css: "link", tw: t.link }, [`Link ${i + 1}`], { href: "#" });

  switch (kind) {
    case "nav":
      return h("header", { css: "bar", tw: "flex flex-wrap items-center justify-between gap-x-8 gap-y-3 py-2" }, [
        h("a", { css: "brand", tw: `font-semibold text-[${spec.tokens.text}] no-underline outline-offset-4 focus-visible:outline-2` }, ["Your brand"], { href: "#" }),
        h("nav", { css: "links", tw: "flex flex-wrap gap-x-6 gap-y-2" }, times(Math.min(5, Math.max(2, items)), link), { "aria-label": index === 0 ? "Main" : `Secondary ${index}` }),
      ]);
    case "hero":
      return h("section", { css: `hero align-${align}`, tw: `flex flex-col ${ALIGN[align]} gap-5 py-12` }, [
        h(isFirstHero ? "h1" : "h2", { css: "display", tw: "m-0 max-w-[18ch] text-[clamp(34px,6vw,60px)] leading-[1.05] font-semibold tracking-[-0.03em] text-balance" }, ["Say what this page is for"]),
        copy("One or two sentences that explain it to someone who has never seen it."),
        h("div", { css: "actions", tw: "flex flex-wrap gap-3" }, [
          h("a", { css: "button primary", tw: t.primary }, ["Main action"], { href: "#" }),
          h("a", { css: "button secondary", tw: t.secondary }, ["Other action"], { href: "#" }),
        ]),
      ]);
    case "grid":
      return h("section", { css: "stack", tw: "flex flex-col gap-5" }, [
        heading,
        h("ul", { css: `grid columns-${columns}`, tw: `m-0 grid list-none ${GRID_COLUMNS[columns] ?? "sm:grid-cols-3"} ${gap} p-0` },
          times(Math.min(12, Math.max(columns, items)), (i) =>
            h("li", { css: "box item", tw: `${t.box} ${pad}` }, [
              h("h3", { tw: "m-0 text-base font-semibold" }, [`Item ${i + 1}`]),
              h("p", { css: "muted", tw: `m-0 mt-1 ${t.muted}` }, ["A short description."]),
            ]))),
      ]);
    case "split":
      return h("section", { css: "split", tw: "grid items-center gap-10 md:grid-cols-2" }, [
        h("div", { css: "stack", tw: "flex flex-col gap-4" }, [heading, copy("Explain one idea next to the picture that shows it.")]),
        h("div", { css: "box media", tw: `${t.box} aspect-[4/3]` }),
      ]);
    case "list":
      return h("section", { css: "stack", tw: "flex flex-col gap-4" }, [
        heading,
        h("ul", { css: "rows", tw: "m-0 list-none p-0" }, times(Math.min(8, Math.max(3, items)), (i) =>
          h("li", { tw: `flex justify-between gap-6 border-t border-[${t.border}] py-3` }, [h("span", {}, [`Row ${i + 1}`]), h("span", { css: "muted", tw: t.muted }, ["Value"])]))),
      ]);
    case "form":
      return h("form", { css: "stack form", tw: "flex max-w-[420px] flex-col gap-4" }, [
        heading,
        ...times(Math.min(6, Math.max(2, items)), (i) =>
          h("div", { css: "field", tw: "flex flex-col gap-1.5" }, [
            h("label", { tw: "font-medium" }, [`Field ${i + 1}`], { for: `field-${index}-${i}` }),
            h("input", { tw: `rounded-[${Math.min(12, spec.tokens.radius)}px] border border-[${t.border}] bg-[${spec.tokens.surface}] px-3 py-2.5 text-[16px] text-[${spec.tokens.text}] outline-offset-2 focus-visible:outline-2 focus-visible:outline-[${spec.tokens.text}]` }, [], { id: `field-${index}-${i}`, name: `field-${i}` }),
          ])),
        h("button", { css: "button primary", tw: `${t.primary} cursor-pointer self-start` }, ["Send"], { type: "submit" }),
      ]);
    case "media":
      return h("div", { css: "box media", tw: `${t.box} aspect-video` });
    case "footer":
      return h("footer", { css: "bar footer", tw: `flex flex-wrap justify-between gap-x-8 gap-y-3 border-t border-[${t.border}] py-6` }, [
        h("p", { css: "muted", tw: `m-0 ${t.muted}` }, ["Your brand"]),
        h("div", { css: "links", tw: "flex flex-wrap gap-x-6 gap-y-2" }, times(Math.min(6, Math.max(2, items)), link)),
      ]);
    case "text":
      return h("section", { css: `stack align-${align}`, tw: `flex flex-col ${ALIGN[align]} gap-3` }, [heading, copy("Replace this paragraph with your own words. Keep lines short enough to read comfortably.")]);
    case "block":
      return h("div", { css: "box block", tw: `${t.box} min-h-24` });
  }
}

const FALLBACK: SpecSection[] = [
  { kind: "nav", columns: 1, items: 3, align: "start" },
  { kind: "hero", columns: 1, items: 0, align: "center" },
  { kind: "grid", columns: 3, items: 3, align: "start" },
  { kind: "footer", columns: 1, items: 3, align: "start" },
];

function tree(spec: ComponentSpec): Node[] {
  const sections = spec.sections.length ? spec.sections : FALLBACK;
  const firstHero = sections.findIndex((s) => s.kind === "hero");
  return sections.map((s, i) => section(spec, s, i, i === firstHero));
}

/** Drops the rules, and the parts of rules, that match nothing in this page. Nobody wants to read styles for a form that is not there. */
function used(css: string, html: string): string {
  const matches = (selector: string) =>
    [...selector.matchAll(/(^|[\s.])([a-z][a-z0-9-]*)/g)].every(([, before, name]) => (before === "." ? new RegExp(`class="[^"]*(?<![\\w-])${name}(?![\\w-])`) : new RegExp(`<${name}\\b`)).test(html));
  return css
    .replace(/([ \n]*)([.a-z][^{}@;]*)(\{[^{}]*\})/g, (_all, space: string, selectors: string, body: string) => {
      const kept = selectors.split(",").map((selector) => selector.trim()).filter((selector) => matches(selector.replace(/:[a-z-]+/g, "")));
      return kept.length ? `${space}${kept.join(", ")} ${body}` : "";
    })
    .replace(/\n@media [^{]*\{\s*\}/g, "")
    .replace(/\n{3,}/g, "\n\n");
}

const page = (t: SpecTokens) => `mx-auto flex w-full max-w-[1080px] flex-col gap-16 px-5 py-6 text-[${t.fontSize}px] leading-normal text-[${t.text}]`;

const CSS = `
.page { display: flex; flex-direction: column; gap: 64px; width: min(100%, 1080px); margin: 0 auto; padding: 24px 20px; }
.page h1, .page h2, .page h3, .page p, .page ul { margin: 0; }
.page ul { padding: 0; list-style: none; }

.bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px 32px; padding: 8px 0; }
.footer { padding: 24px 0; border-top: 1px solid var(--border); }
.brand { color: inherit; font-weight: 600; text-decoration: none; }
.links, .actions { display: flex; flex-wrap: wrap; gap: 8px 24px; }
.actions { gap: 12px; }
.link { color: var(--muted); text-decoration: none; transition: color min(var(--duration), 400ms) var(--ease); }
.link:hover { color: var(--text); }
.muted { max-width: 60ch; color: var(--muted); }

.stack, .hero { display: flex; flex-direction: column; gap: 20px; }
.hero { padding: 48px 0; }
.align-center { align-items: center; text-align: center; }
.align-end { align-items: end; text-align: right; }
.hero.align-start { align-items: start; }
.display { max-width: 18ch; font-size: clamp(34px, 6vw, 60px); font-weight: 600; line-height: 1.05; letter-spacing: -0.03em; text-wrap: balance; }
.title { font-size: 24px; font-weight: 600; line-height: 1.25; letter-spacing: -0.015em; }

.button { display: inline-block; padding: 10px 20px; border: 1px solid transparent; border-radius: 999px; font: inherit; font-weight: 500; text-decoration: none; cursor: pointer; transition: background min(var(--duration), 400ms) var(--ease); }
.primary { background: var(--accent); color: var(--accent-text); }
.secondary { border-color: var(--border); color: var(--text); }
.secondary:hover { background: var(--raised); }

.box { border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface); }
.item { padding: var(--padding); }
.item h3 { font-size: 16px; font-weight: 600; }
.media { aspect-ratio: 16 / 9; }
.block { min-height: 96px; }

.grid { --columns: 1; display: grid; grid-template-columns: repeat(var(--columns), minmax(0, 1fr)); gap: var(--gap); }
@media (min-width: 640px) { .columns-2, .columns-3, .columns-4 { --columns: 2; } .columns-5, .columns-6 { --columns: 3; } }
@media (min-width: 1024px) { ${[3, 4, 5, 6].map((n) => `.columns-${n} { --columns: ${n}; }`).join(" ")} }
.split { display: grid; align-items: center; gap: 40px; }
@media (min-width: 768px) { .split { grid-template-columns: 1fr 1fr; } }

.rows li { display: flex; justify-content: space-between; gap: 24px; padding: 12px 0; border-top: 1px solid var(--border); }
.form { max-width: 420px; }
.form .button { align-self: start; }
.field { display: flex; flex-direction: column; gap: 6px; }
.field label { font-weight: 500; }
.field input { padding: 10px 12px; border: 1px solid var(--border); border-radius: min(12px, var(--radius)); background: var(--surface); color: inherit; font: inherit; font-size: 16px; }

@media (prefers-reduced-motion: reduce) {
  .link, .button { transition: none; }
}`;

export const layout: Pattern = {
  title: "Page layout",
  play: null,
  parts: (spec) => {
    const html = `<main class="page">\n${tree(spec).map((node) => indent(print(node, "html"), 2)).join("\n\n")}\n</main>`;
    return { root: "page", page: "body { display: block; padding: 0; }", html, css: used(CSS, html) };
  },
  render: {
    "react-tailwind": (spec) =>
      tsx(`// Structure rebuilt from measurements. All copy is placeholder text.
export function ${spec.name}() {
  return (
    <main className="${page(spec.tokens)}">
${tree(spec).map((node) => indent(print(node, "jsx"), 6)).join("\n\n")}
    </main>
  );
}`),

    motion: (spec) =>
      tsx(`import type { ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";

const ENTER = ${motionTransition(spec)} as const;

/** Each section settles once, when it first comes into view. */
function Settle({ children }: { children: ReactNode }) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      initial={reduced ? false : { opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.2 }}
      transition={ENTER}
    >
      {children}
    </motion.div>
  );
}

// Structure rebuilt from measurements. All copy is placeholder text.
export function ${spec.name}() {
  return (
    <main className="${page(spec.tokens)}">
${tree(spec).map((node) => `      <Settle>\n${indent(print(node, "jsx"), 8)}\n      </Settle>`).join("\n\n")}
    </main>
  );
}`),

    gsap: (spec) => {
      const { imports, setup } = gsapMotion(spec);
      return tsx(`import { useRef } from "react";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
${imports}import { ScrollTrigger } from "gsap/ScrollTrigger";

${setup}
gsap.registerPlugin(ScrollTrigger);

// Structure rebuilt from measurements. All copy is placeholder text.
export function ${spec.name}() {
  const root = useRef<HTMLElement>(null);

  // Each section settles once, when it first comes into view.
  useGSAP(() => {
    gsap.matchMedia().add("(prefers-reduced-motion: no-preference)", () => {
      for (const node of gsap.utils.toArray<HTMLElement>(root.current?.children ?? [])) {
        gsap.from(node, { opacity: 0, y: 16, duration: DURATION, ease: EASE, scrollTrigger: { trigger: node, start: "top 90%", once: true } });
      }
    });
  }, { scope: root });

  return (
    <main ref={root} className="${page(spec.tokens)}">
${tree(spec).map((node) => indent(print(node, "jsx"), 6)).join("\n\n")}
    </main>
  );
}`, "gsap");
    },
  },
};
