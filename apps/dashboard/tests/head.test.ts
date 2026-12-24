import { describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { EXAMPLES, generateCode, TARGETS } from "@clonelab/core";
import { readLabs } from "../scripts/labs.mjs";
import labScores from "../src/lab-scores.json";
import scores from "../src/scores.json";
import type { Page } from "../src/site.ts";

const EXAMPLE: Page = { kind: "example", slug: "pill-navigation" };
/** The settings are fixed when the site is built, so each case loads its own copy of the pages. */
async function siteWith(config: Partial<Record<"siteUrl" | "githubRepo" | "npmPackageName" | "apiBaseUrl" | "libraryUrl", string>> = {}) {
  vi.resetModules();
  vi.stubGlobal("__CONFIG__", { siteUrl: "https://one.test", githubRepo: "", npmPackageName: "clonelab", apiBaseUrl: "", libraryUrl: "", ...config });
  vi.stubGlobal("__VERSION__", "0.1.0");
  const [head, site, examples, faq] = await Promise.all([import("../src/head.ts"), import("../src/site.ts"), import("../src/examples.ts"), import("../src/faq.ts")]);
  const { LABS } = await import("../src/labs.ts");
  const pages: Page[] = [{ kind: "home" }, ...LABS.map(({ id }): Page => ({ kind: "lab", id })), ...examples.EXAMPLES.map(({ slug }): Page => ({ kind: "example", slug })), { kind: "community" }, { kind: "missing" }];
  return { ...head, ...site, ...examples, ...faq, LABS, pages };
}
const graph = (html: string) => (JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/s.exec(html)?.[1] ?? "null") as { "@graph": Record<string, unknown>[] } | null)?.["@graph"] ?? [];

describe("what search engines and agents read", () => {
  it("follows one setting for every address", async () => {
    const { head, sitemap, robots, llms, shareLink, pages } = await siteWith({ siteUrl: "https://clonelab.pages.dev" });
    const everything = [...pages.map(head), sitemap(pages), robots(), llms(), decodeURIComponent(shareLink("Pill", EXAMPLE))].join("\n");
    expect(head({ kind: "home" })).toContain('<link rel="canonical" href="https://clonelab.pages.dev/">');
    expect(head(EXAMPLE)).toContain('<link rel="canonical" href="https://clonelab.pages.dev/x/pill-navigation">');
    expect(everything).toContain("https://clonelab.pages.dev/og.png");
    expect(everything).not.toContain("sillageresearch");
  });

  it("gives each page its own title and description", async () => {
    const { head, pages } = await siteWith();
    const titles = pages.map((page) => /<title>(.*?)<\/title>/.exec(head(page))?.[1]);
    expect(new Set(titles).size).toBe(pages.length);
    for (const page of pages) expect(/name="description" content="([^"]{50,220})"/.test(head(page)), pathName(page)).toBe(true);
  });

  it("keeps empty pages out of search results", async () => {
    const without = await siteWith();
    expect(without.head({ kind: "missing" })).toContain('name="robots" content="noindex"');
    expect(without.head({ kind: "community" })).toContain("noindex");
    expect(without.sitemap(without.pages)).not.toContain("/community");
    const withGallery = await siteWith({ apiBaseUrl: "https://api.test" });
    expect(withGallery.sitemap(withGallery.pages)).toContain("https://one.test/community");
  });

  it("describes the tool, the examples and the questions as valid structured data", async () => {
    const { head, EXAMPLES, FAQ } = await siteWith();
    const items = graph(head({ kind: "home" }));
    expect(items.filter((item) => item["@type"] === "SoftwareSourceCode")).toHaveLength(EXAMPLES.length);
    expect((items.find((item) => item["@type"] === "FAQPage")?.mainEntity as { name: string }[]).map(({ name }) => name)).toEqual(FAQ.map(({ question }) => question));
    expect(JSON.stringify(items)).not.toContain("github.com");
    expect(JSON.stringify(graph((await siteWith({ githubRepo: "someone/clonelab" })).head({ kind: "home" })))).toContain("https://github.com/someone/clonelab");
  });

  it("lists every example and every tool in llms.txt", async () => {
    const { llms, markdown, EXAMPLES, LABS } = await siteWith();
    for (const { slug } of EXAMPLES) expect(llms()).toContain(`https://one.test/x/${slug}.md`);
    for (const { id } of LABS) expect(llms()).toContain(`https://one.test/labs/${id}.md`);
    for (const tool of ["analyze_url", "analyze_image", "analyze_video", "analyze_file", "evidence", "blueprint", "generate_code", "verify", "match", "list_local", "doctor", "publish"]) expect(llms()).toContain(`clonelab_${tool}`);
    for (const example of EXAMPLES) expect(markdown(example)).toMatch(/clean-room reconstruction[\s\S]+```html\n<!doctype html>[\s\S]+```tsx\n/);
  });
});

describe("what the site says about the code", () => {
  it("never lets GSAP pass for MIT", async () => {
    const { llms, FAQ } = await siteWith();
    expect(llms()).toMatch(/- gsap: .*GSAP itself is not.*https:\/\/gsap\.com\/community\/standard-license\//);
    for (const target of TARGETS.filter((one) => one !== "gsap")) expect(llms()).toMatch(new RegExp(`- ${target}: .*MIT, 100 % open source`));
    expect(FAQ.find(({ question }) => question === "Is it free?")?.answer).toContain("GSAP is free, commercial use included, under its own standard licence");
  });

  it("shows a score only for the code that was checked", () => {
    for (const { slug, spec } of EXAMPLES) {
      const code = createHash("sha256").update(generateCode(spec, "css").files[0]!.content).digest("hex").slice(0, 16);
      expect((scores as Record<string, { code: string }>)[slug]?.code, `${slug} has changed: run node --no-warnings scripts/scores.mjs in apps/dashboard`).toBe(code);
    }
  });
});

describe("the labs", () => {
  it("shows a score only for the code that was run", async () => {
    const { labs, product } = await readLabs();
    const kept = labScores as Record<string, { code: string; score: number }>;
    for (const { id, code } of [...labs, { id: "product", code: product.code }]) expect(kept[id]?.code, `${id} has changed: run pnpm --filter @clonelab/dashboard scores`).toBe(code);
  });

  it("says for each kind what goes in, how, and what it does not do", async () => {
    const { LABS, head } = await siteWith();
    for (const lab of LABS) {
      expect(lab.how.length, lab.id).toBeGreaterThanOrEqual(3);
      expect(lab.limits.length, lab.id).toBeGreaterThanOrEqual(3);
      expect(graph(head({ kind: "lab", id: lab.id }))[0]).toMatchObject({ "@type": "HowTo", step: expect.arrayContaining([expect.objectContaining({ position: 1 })]) });
    }
  });
});

describe("what people copy", () => {
  it("connects each agent to the same program", async () => {
    const { CLAUDE_CODE, CURSOR_LINK, JSON_SNIPPET, SETUP, TOML_SNIPPET } = await siteWith({ npmPackageName: "@someone/clonelab" });
    const entry = { command: "npx", args: ["-y", "@someone/clonelab", "mcp"] };
    expect(SETUP).toBe("npx @someone/clonelab setup");
    expect(CLAUDE_CODE).toBe("claude mcp add --scope user clonelab -- npx -y @someone/clonelab mcp");
    expect(JSON.parse(JSON_SNIPPET)).toEqual({ mcpServers: { clonelab: entry } });
    expect(TOML_SNIPPET).toContain('args = ["-y", "@someone/clonelab", "mcp"]');
    const link = new URL(CURSOR_LINK);
    expect(link.searchParams.get("name")).toBe("clonelab");
    expect(JSON.parse(atob(link.searchParams.get("config") ?? ""))).toMatchObject(entry);
  });
});

function pathName(page: Page) { return page.kind === "example" ? page.slug : page.kind === "lab" ? page.id : page.kind; }
