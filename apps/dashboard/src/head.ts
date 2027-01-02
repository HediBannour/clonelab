import { bezierCss, CLEAN_ROOM_NOTICE, describeMotion, type Example, generateCode, TARGET_INFO, TARGETS } from "@clonelab/core";
import { EXAMPLES, findExample } from "./examples.ts";
import { FAQ } from "./faq.ts";
import { findLab, type LabData, LABS, type LabText } from "./labs.ts";
import { type Page, pathOf, SETUP, site, version } from "./site.ts";

const DESCRIPTION = "Show your agent a page, an API recording, an agent, a game or a sound. CloneLab works out how it behaves, writes original MIT code, runs it and scores it. Free, local, CLI and MCP server.";

/** "<" is the only character that could close a script early. */
export const inScript = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");
const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const url = (page: Page) => site.siteUrl + pathOf(page).replace(/^\/$/, "/");
const repo = site.githubRepo ? `https://github.com/${site.githubRepo}` : undefined;
const MIT = "https://opensource.org/license/mit";

function about(page: Page): { title: string; description: string; index: boolean } {
  const example = page.kind === "example" ? findExample(page.slug) : undefined;
  if (example) return { title: `${example.title}: clean-room CSS, React, Vue and Svelte code | CloneLab`, description: `${example.summary} See how it moves, why, shape its curve, and copy the MIT code in eight formats.`, index: true };
  const lab = page.kind === "lab" ? findLab(page.id) : undefined;
  if (lab) return { title: `${lab.search ?? `${lab.title}: ${lab.heading.replace(/^./, (one) => one.toLowerCase())}`} | CloneLab`, description: `${lab.summary.split(". ").slice(0, 2).join(". ").replace(/\.$/, "").slice(0, 210)}.`, index: true };
  if (page.kind === "home") return { title: "CloneLab: rebuild any software from the outside, in clean MIT code", description: DESCRIPTION, index: true };
  if (page.kind === "community") return { title: "Community | CloneLab", description: "Analyses shared by people who use CloneLab. Measurements and settings, never code or addresses.", index: site.apiBaseUrl !== "" };
  return { title: "Page not found | CloneLab", description: DESCRIPTION, index: false };
}

function data(page: Page): object[] {
  const app = {
    "@type": "SoftwareApplication", "@id": `${site.siteUrl}/#app`, name: "CloneLab", url: `${site.siteUrl}/`, description: DESCRIPTION, softwareVersion: version,
    applicationCategory: "DeveloperApplication", operatingSystem: "macOS, Windows, Linux", softwareRequirements: "Node.js 22.13 or later", isAccessibleForFree: true, license: MIT,
    offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" }, ...(repo && { sameAs: repo }),
  };
  const source = ({ slug, title, summary }: Example) => ({
    "@type": "SoftwareSourceCode", name: title, description: summary, url: url({ kind: "example", slug }), programmingLanguage: ["CSS", "TypeScript"], runtimePlatform: "Web browser", license: MIT, isPartOf: { "@id": `${site.siteUrl}/#app` }, ...(repo && { codeRepository: repo }),
  });
  if (page.kind === "home") return [app, ...EXAMPLES.map(source), { "@type": "FAQPage", mainEntity: FAQ.map(({ question, answer }) => ({ "@type": "Question", name: question, acceptedAnswer: { "@type": "Answer", text: answer } })) }];
  const example = page.kind === "example" ? findExample(page.slug) : undefined;
  const lab = page.kind === "lab" ? findLab(page.id) : undefined;
  if (lab) return [{ "@type": "HowTo", name: lab.heading, description: lab.summary, url: url(page), isPartOf: { "@id": `${site.siteUrl}/#app` }, step: lab.how.map((text, i) => ({ "@type": "HowToStep", position: i + 1, text })) }];
  return example ? [source(example)] : [];
}

export function head(page: Page): string {
  const { title, description, index } = about(page);
  const graph = data(page);
  const meta = (name: string, content: string, key = "name") => `<meta ${key}="${name}" content="${escape(content)}">`;
  return [
    `<title>${escape(title)}</title>`,
    meta("description", description),
    ...(index ? [`<link rel="canonical" href="${escape(url(page))}">`] : [meta("robots", "noindex")]),
    meta("og:type", "website", "property"), meta("og:site_name", "CloneLab", "property"), meta("og:title", title, "property"), meta("og:description", description, "property"), meta("og:url", url(page), "property"),
    meta("og:image", `${site.siteUrl}/og.png`, "property"), meta("og:image:width", "1200", "property"), meta("og:image:height", "630", "property"), meta("og:image:alt", "CloneLab. Rebuild any software from the outside. Get clean MIT code.", "property"),
    meta("twitter:card", "summary_large_image"),
    ...(graph.length ? [`<script type="application/ld+json">${inScript({ "@context": "https://schema.org", "@graph": graph })}</script>`] : []),
  ].join("\n  ");
}

export const robots = () => `User-agent: *\nAllow: /\nDisallow: /frames/\n\nSitemap: ${site.siteUrl}/sitemap.xml\n`;
export const sitemap = (pages: Page[]) => `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.filter((page) => about(page).index).map((page) => `  <url><loc>${escape(url(page))}</loc></url>`).join("\n")}\n</urlset>\n`;

export const llms = () => `# CloneLab

> ${DESCRIPTION}

CloneLab runs locally. It works with Claude Code, Claude Desktop, Cursor and Codex through MCP (stdio), or as a command line. Every result is a ${CLEAN_ROOM_NOTICE}: behaviour is measured, source code is never copied. Each study keeps its evidence: what was seen, worked out, assumed, and what is not known.

## Install

- Connect every agent on this computer: \`${SETUP}\`
- Any MCP client: command \`npx\`, arguments \`-y ${site.npmPackageName} mcp\`

## MCP tools

- clonelab_analyze_url: measure a public page (structure, tokens, states, CSS motion)
- clonelab_analyze_image: measure a screenshot (palette, contrast, blocks, spacing, radius)
- clonelab_analyze_video: measure a screen recording (timing, stagger, easing or spring, storyboard)
- clonelab_analyze_file: study an API (HAR), an agent (conversation), a game, sounds or a design system
- clonelab_evidence: what is certain about a study, and what is not
- clonelab_blueprint: put several studies in one folder that starts
- clonelab_generate_code: write the component in ${TARGETS.join(", ")}
- clonelab_verify: run what was written and score it out of 100, with what to fix
- clonelab_match: look for an open-source component that already does this
- clonelab_list_local, clonelab_doctor
- clonelab_publish: share an anonymised result, only when the person asks

## Kinds of software

${LABS.map(({ id, title, search, summary }) => `- [${search ? `${title}, ${search}` : title}](${site.siteUrl}/labs/${id}.md): ${summary}`).join("\n")}

## Formats and licences, for interfaces

${TARGETS.map((target) => `- ${target}: ${TARGET_INFO[target].needs} ${TARGET_INFO[target].licence.note}${target === "gsap" ? ` ${TARGET_INFO.gsap.licence.url}` : ""}`).join("\n")}

## Official examples

${EXAMPLES.map(({ slug, title, summary }) => `- [${title}](${site.siteUrl}/x/${slug}.md): ${summary}`).join("\n")}

## Questions

${FAQ.map(({ question, answer }) => `### ${question}\n\n${answer}`).join("\n\n")}
${repo ? `\n## Source\n\n- [Repository](${repo})\n` : ""}`;

/** A lab page, for agents: what goes in, what comes out, and what is not certain. */
export function labMarkdown({ heading, summary, how, command, limits }: LabText, { given, facts, score, claims, unknowns, written, start }: LabData): string {
  const list = (title: string, lines: string[]) => (lines.length ? `\n## ${title}\n\n${lines.map((line) => `- ${line}`).join("\n")}\n` : "");
  return `# ${heading}

${summary} ${CLEAN_ROOM_NOTICE.replace(/^./, (one) => one.toUpperCase())}, MIT.

\`\`\`sh
npx ${site.npmPackageName} ${command.replace(/^clonelab /, "")}
\`\`\`
${list("How to do it", how)}${list(`Found in the invented example${given ? ` (${given})` : ""}, which scores ${score}/100`, facts)}${list("What it rests on", claims.slice(0, 20).map(({ says, basis, proof }) => `${says} (${basis}${proof ? `, ${proof}` : ""})`))}${list("Not known", unknowns.map(({ question, find }) => `${question} ${find}`))}${list(`Files, started with ${start}`, written.map(({ path, lines }) => `${path}, ${lines} lines`))}${list("What it does not do", limits)}`;
}

/** The same page, for agents: the reasoning first, then the code. */
export function markdown({ title, summary, breakdown, spec }: Example): string {
  const css = generateCode(spec, "css").files[0];
  const motion = generateCode(spec, "motion").files[0];
  return `# ${title}

${summary} Official CloneLab example, ${CLEAN_ROOM_NOTICE}, MIT.

- Trigger: ${breakdown.trigger}
- Anchored: ${breakdown.anchored}
- Moves: ${breakdown.moves}
- States: ${breakdown.states}
- Principle: ${breakdown.principle}
- Enter: ${describeMotion(spec)}
- Leave: ${spec.motion.exitMs} ms
- Fallback curve without a spring: ${bezierCss(spec.motion.bezier)}

## CSS

\`\`\`html
${css?.content ?? ""}\`\`\`

## Motion (React)

\`\`\`tsx
${motion?.content ?? ""}\`\`\`
`;
}
