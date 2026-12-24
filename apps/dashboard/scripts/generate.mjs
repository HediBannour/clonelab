// Writes the official examples to disk, from the same generators the command line uses.
// The gallery therefore runs the exact code it lets people copy.
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { buildPrompt, CURVE_EDITOR_CSS, EXAMPLES, generateCode, settle, tally, TARGETS, withRemote } from "@clonelab/core";
import { createHighlighter } from "shiki";
import { readLabs } from "./labs.mjs";

const root = new URL("../", import.meta.url);
const written = new Set();
/** Leaves a file alone when it is already right, so this can run while something else reads the result. */
const put = async (path, content) => {
  const file = new URL(path, root);
  written.add(file.href);
  if ((await readFile(file, "utf8").catch(() => null)) === content) return;
  await mkdir(new URL("./", file), { recursive: true });
  await writeFile(file, content);
};

// Greys only: weight and lightness tell keywords, strings and comments apart.
const theme = {
  name: "clonelab", type: "dark", colors: { "editor.background": "#0b0b0d", "editor.foreground": "#d6d6db" },
  tokenColors: [
    { scope: ["comment", "punctuation.definition.comment"], settings: { foreground: "#8e8e93", fontStyle: "italic" } },
    { scope: ["string", "constant.numeric", "constant.language", "support.constant"], settings: { foreground: "#ffffff" } },
    { scope: ["keyword", "storage", "entity.name.tag", "entity.name.function", "support.function"], settings: { foreground: "#ffffff", fontStyle: "bold" } },
    { scope: ["keyword.other.unit"], settings: { foreground: "#ffffff", fontStyle: "" } },
    { scope: ["punctuation", "keyword.operator", "meta.brace"], settings: { foreground: "#a1a1a8", fontStyle: "" } },
  ],
};
const highlighter = await createHighlighter({ themes: [theme], langs: ["html", "tsx", "ts", "vue", "svelte", "json", "css"] });

// One class per colour instead of a style on every word: the pages are six times lighter.
const classes = new Map();
const highlight = (text, lang) => highlighter.codeToHtml(text.trimEnd(), { lang, theme: "clonelab" })
  .replace(/<pre[^>]*>/, "<pre>")
  .replace(/<span class="line">/g, "")
  .replace(/<\/span>(?=\n|<\/code>)/g, "")
  .replace(/<span style="([^"]+)">([^<]*)<\/span>/g, (_all, style, words) => {
    if (style === "color:#D6D6DB") return words;
    if (!classes.has(style)) classes.set(style, `k${classes.size}`);
    return `<span class="${classes.get(style)}">${words}</span>`;
  });

/** How each kind of component is started in its own page. */
const starters = {
  tsx: (name, from) => ["tsx", `import { mount } from "../../src/frames/mount.tsx";
import { ${name} } from "${from}/${name}.tsx";

mount(${name});
`],
  vue: (name, from) => ["ts", `import { createApp } from "vue";
import "../../src/frames/plain.css";
import ${name} from "${from}/${name}.vue";

createApp(${name}).mount("#root");
`],
  svelte: (name, from) => ["ts", `import { mount } from "svelte";
import "../../src/frames/plain.css";
import ${name} from "${from}/${name}.svelte";

mount(${name}, { target: document.querySelector("#root")! });
`],
};

const highlighted = {};
const writes = [];
for (const { slug, title, spec, breakdown } of EXAMPLES) {
  const code = {};
  highlighted[slug] = {};
  for (const target of TARGETS) {
    const { files } = generateCode(spec, target);
    const [file] = files;
    code[target] = { files: files.map(({ path, content }) => ({ path, code: content })), prompt: buildPrompt(title, spec, breakdown, target) };
    highlighted[slug][target] = { html: files.map(({ content, language }) => highlight(content, language)), paths: files.map(({ path }) => path) };
    // The component as it is, plus the few lines that let the curve editor drive it.
    if (target === "css") writes.push(put(`public/frames/css/${slug}.html`, withRemote(file.content, spec)));
    if (target === "single-file-html") writes.push(put(`public/frames/${target}/${slug}.html`, file.content));
    const starter = starters[file.language];
    if (!starter) continue;
    const [extension, script] = starter(spec.name, `../../src/generated/components/${target}`);
    writes.push(put(`src/generated/components/${target}/${file.path}`, file.content));
    writes.push(put(`frames/${target}/${slug}.html`, `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>${title}</title>
  <script type="module" src="./${slug}.${extension}"></script>
</head>
<body>
  <div id="root"></div>
</body>
</html>
`));
    writes.push(put(`frames/${target}/${slug}.${extension}`, script));
  }
  // One file each: a page only fetches the examples it shows.
  writes.push(put(`src/generated/code/${slug}.json`, JSON.stringify(code)));
}

// The labs: each page runs as it is, and what is said about it comes from the study and from its last run.
/** The file somebody opens first. */
const FIRST = { api: "client.ts", agent: "agent.ts", game: "feel.ts", sound: "recipes.ts", system: "tokens.css" };
const scores = JSON.parse(await readFile(new URL("src/lab-scores.json", root), "utf8"));
const { labs, product } = await readLabs();
const summary = {};
for (const { id, lab, spec, findings, label, files, page } of labs) {
  const result = scores[id];
  const ledger = settle({ ...findings, verifiedAt: null }, { categories: result.categories }, result.at);
  const seen = new Map(ledger.observations.map((one) => [one.id, one]));
  const claims = ledger.claims.map(({ says, basis, from, proof }) => ({ says, basis, because: from.map((one) => seen.get(one)).filter(Boolean).slice(0, 2).map(({ what, where }) => `${what} (${where})`), proof: proof?.result ?? null }));
  const first = files.find(({ path }) => path === FIRST[id]);
  const facts = lab.facts(spec);
  summary[id] = { given: label, facts, score: result.score, files: files.length, tally: tally(ledger) };
  writes.push(put(`public/frames/labs/${id}.html`, page), put(`src/generated/labs/${id}.json`, JSON.stringify({
    ...summary[id], categories: result.categories, claims, unknowns: ledger.unknowns.map(({ question, find }) => ({ question, find })), start: lab.start,
    written: files.map(({ path, content }) => ({ path, lines: content.trimEnd().split("\n").length })), first: { path: first.path, html: highlight(first.content, first.language) },
  })));
}
summary.product = { given: null, facts: [], score: scores.product.score, files: 0, tally: null };
writes.push(put("public/frames/labs/product.html", product.page), put("src/generated/labs/product.json", JSON.stringify({ ...summary.product, categories: scores.product.categories, claims: [], unknowns: [], start: "npm start", written: [], first: null })));
writes.push(put("src/generated/labs.json", JSON.stringify(summary)));
writes.push(put("src/generated/highlighted.json", JSON.stringify(highlighted)), put("src/generated/editor.css", CURVE_EDITOR_CSS));
writes.push(put("src/generated/code.css", [...classes].map(([style, name]) => `.code .${name} { ${style} }\n`).join("")));
await Promise.all(writes);
// What an earlier version wrote and this one does not.
for (const folder of ["src/generated/", "frames/", "public/frames/"].map((path) => new URL(path, root))) {
  for (const entry of await readdir(folder, { recursive: true, withFileTypes: true })) {
    const file = pathToFileURL(join(entry.parentPath, entry.name));
    if (entry.isFile() && !written.has(file.href)) await rm(file);
  }
}
highlighter.dispose();
console.log(`Generated ${EXAMPLES.length} examples in ${TARGETS.length} stacks, and ${labs.length} labs.`);
