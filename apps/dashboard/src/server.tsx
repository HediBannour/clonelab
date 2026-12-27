import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { App } from "./App.tsx";
import { EXAMPLES } from "./examples.ts";
import highlighted from "./generated/highlighted.json";
import type { Highlighted } from "./pages/Example.tsx";
import { head, inScript, labMarkdown, llms, markdown, robots, sitemap } from "./head.ts";
import { type LabData, LABS } from "./labs.ts";
import { type Page, pathOf, serialize, site, type Stack } from "./site.ts";

export const pages: Page[] = [{ kind: "home" }, ...LABS.map(({ id }): Page => ({ kind: "lab", id })), ...EXAMPLES.map(({ slug }): Page => ({ kind: "example", slug })), { kind: "community" }, { kind: "missing" }];
export { pathOf, site };
const studies = import.meta.glob<LabData>("./generated/labs/*.json", { import: "default", eager: true });
const studyOf = (id: string) => studies[`./generated/labs/${id}.json`] ?? null;

/** Cloudflare hides the addresses it finds in a page, and React would then find another page than the one it wrote. These comments tell it not to. */
const keepAddress = (html: string) => html.replace(/<a href="mailto:[^"]*">[^<]*<\/a>/g, "<!--email_off-->$&<!--/email_off-->");

/** Fills the template: content is in the page before any script runs, for readers, search engines and agents. */
export function render(template: string, page: Page): string {
  const code = page.kind === "example" ? (highlighted as Record<string, Record<Stack, Highlighted>>)[page.slug] : undefined;
  const data = page.kind === "lab" ? studyOf(page.id) : null;
  const app = keepAddress(renderToString(<StrictMode><App page={page} highlighted={code ?? {}} data={data} /></StrictMode>));
  const study = data ? `\n  <script type="application/json" id="study">${inScript(data)}</script>` : "";
  return template.replace("<!--head-->", () => head(page)).replace('<div id="root"><!--app--></div>', () => `<div id="root" data-page="${serialize(page)}">${app}</div>${study}`);
}

export const files = (): Record<string, string> => ({
  "robots.txt": robots(),
  "sitemap.xml": sitemap(pages),
  "llms.txt": llms(),
  ...Object.fromEntries(LABS.flatMap((lab) => { const data = studyOf(lab.id); return data ? [[`labs/${lab.id}.md`, labMarkdown(lab, data)]] : []; })),
  ...Object.fromEntries(EXAMPLES.map((example) => [`x/${example.slug}.md`, markdown(example)])),
});
