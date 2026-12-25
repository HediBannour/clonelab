import { spawn } from "node:child_process";
import { stat } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { buildPrompt, describeMotion, EXAMPLES, findExample, generateCode, PATTERNS, labIdSchema, patternIdSchema, renderLedger, renderMatch, specFromAnalysis, tallyText, targetSchema, type VerifyResult } from "@clonelab/core";
import {
  analyze, type BlueprintOutcome, checkTools, CloneLabError, curveText, demoBlueprint, expandHome, exportPublication, kindOf, listAll, makeBlueprint, matchAnalysis, NODE_LABS, openAny, openInterface, type Outcome, preparePublication, readLedger, regenerate,
  type Request, runDemo, saveCard, saveCode, sendPublication, storeRoot, studyAny, studyDemo, type StudyOutcome, verifyAny, verifyExample, type VerifyOptions,
} from "@clonelab/core/node";
import { config, VERSION } from "./meta.ts";
import { startPreview } from "./preview/server.ts";
import { startStudyPreview } from "./preview/study.ts";
import { AGENT_IDS, planAgent } from "./setup/agents.ts";
import { launchEntry, showChecks } from "./setup/index.ts";
import type { Ui } from "./ui.ts";

const here = (path: string) => {
  const short = relative(process.cwd(), path);
  return short && !short.startsWith("..") ? short : path;
};

export async function doctor(ui: Ui, options: { online: boolean }): Promise<number> {
  const [checks, plans] = await Promise.all([checkTools(storeRoot()), Promise.all(AGENT_IDS.map((agent) => planAgent(agent, launchEntry({ local: false, npx: false }))))]);
  if (options.online) {
    const reach = async (name: string, url: string) => {
      const answer = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: "manual" }).catch(() => null);
      return { name, status: answer ? "ok" as const : "limited" as const, detail: answer ? `${new URL(url).host} answers` : `${new URL(url).host} does not answer. Only publishing and updates need it.` };
    };
    checks.push(...(await Promise.all([reach("npm", "https://registry.npmjs.org/"), ...(config.apiBaseUrl ? [reach("Gallery", `${config.apiBaseUrl}/api/items`)] : [])])));
  }
  const agents = plans.map(({ agent, label, found, path, state }) => ({ agent, label, found, path, connected: state === "same" || state === "update" }));
  ui.title(`CloneLab ${VERSION}`);
  showChecks(ui, checks);
  ui.title("Agents");
  for (const { label, found, connected } of agents) ui.line(`  ${label.padEnd(16)}${connected ? ui.paint("green", "connected") : found ? "not connected, run clonelab setup" : ui.paint("dim", "not found")}`);
  const failed = checks.some((check) => check.status === "failed");
  if (!failed && checks.some((check) => check.status === "limited")) ui.note("\nLimited means it works, with less detail.");
  ui.result({ version: VERSION, ok: !failed, checks, agents });
  return failed ? 1 : 0;
}

function showOutcome(ui: Ui, { id, folder, analysis, files, spec }: Outcome): void {
  ui.line(`\n${ui.paint("green", "Analysed")}  ${id}${analysis.mode === "degraded" ? ui.paint("yellow", "  limited") : ""}`);
  const { tokens, sections, motion, states, pattern } = analysis;
  const facts = [
    sections.length && `${sections.length} section${sections.length > 1 ? "s" : ""}: ${sections.map((s) => s.kind).join(", ")}`,
    tokens.colors.length && `Colours: ${tokens.colors.slice(0, 6).map((c) => c.hex).join(" ")}`,
    states.length && `${states.length} hover or focus states`,
    motion.tracks.length && `${motion.tracks.length} moving part${motion.tracks.length > 1 ? "s" : ""} over ${motion.totalMs} ms${motion.staggerMs ? `, ${Math.round(motion.staggerMs)} ms apart` : ""}`,
    motion.tracks[0] && `Easing: ${motion.tracks[0].easing.nearest === "spring" ? "spring" : motion.tracks[0].easing.css}, ${motion.tracks[0].easing.confidence} confidence`,
    `Rebuilt as: ${PATTERNS[spec.pattern].title.toLowerCase()} (${pattern.confidence} confidence)`,
  ].filter((line): line is string => Boolean(line));
  for (const fact of facts) ui.line(`  ${fact}`);
  for (const warning of analysis.warnings) ui.note(`  ${warning}`);
  ui.line(`\n  ${here(join(folder, "analysis.md"))}`);
  for (const file of files.filter((path) => path.startsWith("code"))) ui.line(`  ${here(join(folder, file))}`);
  ui.line(`\nSee it run: clonelab preview ${id}`);
}

export async function analyse(ui: Ui, request: Request, out?: string): Promise<number> {
  ui.note(request.kind === "url" ? "Opening the page" : request.kind === "video" ? "Reading the frames" : "Reading the picture");
  const outcome = await analyze(request, out ?? storeRoot());
  showOutcome(ui, outcome);
  ui.result({ id: outcome.id, folder: outcome.folder, files: outcome.files, picture: outcome.picture, analysis: outcome.analysis });
  return 0;
}

/** The last line of a demo and of a blueprint. Like every line, it stays out of --json. */
function thanks(ui: Ui): void {
  if (config.githubRepo) ui.note(`\nIf CloneLab helps, a star keeps it going: https://github.com/${config.githubRepo}`);
}

async function showStudy(ui: Ui, { id, folder, lab, study, facts, files }: StudyOutcome): Promise<void> {
  ui.line(`\n${ui.paint("green", "Studied")}  ${id}`);
  for (const fact of facts) ui.line(`  ${fact}`);
  for (const warning of study.warnings) ui.note(`  ${warning}`);
  const evidence = await readLedger(folder);
  if (evidence) ui.line(`  Evidence: ${tallyText(evidence.ledger)}`);
  ui.line(`\n  ${here(join(folder, "report.md"))}`);
  ui.line(`  ${here(join(folder, "evidence.md"))}`);
  ui.line(`  ${here(join(folder, "code"))}, ${files.filter((path) => path.startsWith("code/")).length} files of original MIT code`);
  ui.line(`\nRun it and score it: clonelab verify ${id}`);
  ui.note(`${lab.page ? `See it: clonelab preview ${id} --open` : `Start it: cd ${here(join(folder, "code"))} && ${lab.start}`}`);
}

const studyResult = ({ id, folder, files, facts, study, lab }: StudyOutcome) => ({ id, kind: study.lab, folder, files, facts, warnings: study.warnings, start: lab.start, spec: study.spec });

/** Takes anything: an address, a picture, a recording, or a file that one of the labs knows. */
export async function analyseAny(ui: Ui, input: string, options: { as?: string; host?: string; url: Request & { kind: "url" } }, out?: string): Promise<number> {
  const lab = options.as === undefined || options.as === "ui" ? undefined : labIdSchema.safeParse(options.as);
  if (lab && !lab.success) throw new CloneLabError(`"${options.as}" is not a kind of study.`, `Choose from ui, ${NODE_LABS.map(({ id }) => id).join(", ")}.`);
  const { kind } = kindOf(input, await stat(resolve(expandHome(input))).then(() => true, () => false));
  if (!lab && kind === "url") return analyse(ui, { ...options.url, input }, out);
  if (!lab && kind !== "lab") return analyse(ui, { kind, input }, out);
  ui.note(kind === "lab" ? "Reading it" : "Looking at it first");
  const outcome = await studyAny(input, out ?? storeRoot(), { ...(lab && { as: lab.data }), ...(options.host && { host: options.host }) }, options.url.options);
  await showStudy(ui, outcome);
  ui.result(studyResult(outcome));
  return 0;
}

export async function evidence(ui: Ui, id: string): Promise<number> {
  const { stored } = await openAny(storeRoot(), id);
  const found = await readLedger(stored.folder);
  if (!found) throw new CloneLabError(`"${stored.id}" has no evidence. It was studied by an older version.`, "Study it again.");
  ui.line(renderLedger(found.ledger));
  if (!found.intact) ui.line(ui.paint("yellow", "This file was changed since CloneLab wrote it."));
  ui.result({ ...found.ledger, intact: found.intact });
  return 0;
}

function showBlueprint(ui: Ui, { id, folder, parts, joints, joined, unknowns, warnings }: BlueprintOutcome): void {
  ui.line(`\n${ui.paint("green", "Put together")}  ${id}`);
  for (const { title, about, score } of parts) ui.line(`  ${title.padEnd(16)}${(score === null ? "no score" : `${score}/100`).padEnd(10)}${ui.paint("dim", about.slice(0, 48))}`);
  if (joined) ui.line(`  ${"Agent with API".padEnd(16)}${`${joined.score}/100`.padEnd(10)}${ui.paint("dim", "The agent uses the API, and asks before it changes anything")}`);
  for (const warning of warnings) ui.note(`  ${warning}`);
  const left = joints.filter(({ done }) => !done).length;
  if (left) ui.line(`  ${left} connection${left > 1 ? "s" : ""} left for you, each explained`);
  if (unknowns) ui.line(`  ${unknowns} thing${unknowns > 1 ? "s" : ""} still not known, each with the way to find out`);
  ui.line(`\n  ${here(join(folder, "BLUEPRINT.md"))}`);
  ui.line(`  ${here(join(folder, "index.html"))}`);
  ui.line(`\nStart it: cd ${here(folder)} && npm start`);
}

/** Several studies in one folder: a document, a page, and a program that starts. */
export async function blueprint(ui: Ui, ids: readonly string[], options: { name?: string; verify: boolean; open: boolean; demo?: boolean }): Promise<number> {
  const settings = { ...(options.name !== undefined && { name: options.name }), verify: options.verify, tell: (what: string) => ui.note(what) };
  if (options.demo) ui.title("One invented example of each kind is studied, run and put together.");
  const made = await (options.demo ? demoBlueprint(storeRoot(), settings) : makeBlueprint(storeRoot(), ids, settings));
  showBlueprint(ui, made);
  thanks(ui);
  ui.result(made);
  if (options.open) openInBrowser(pathToFileURL(join(made.folder, "index.html")).href);
  return 0;
}

/** An invented thing to study, for each lab, so everybody can see it work without a file of their own. */
export async function demoLab(ui: Ui, name: string, options: { open: boolean }): Promise<number> {
  const id = labIdSchema.safeParse(name);
  if (!id.success) throw new CloneLabError(`There is no demo called "${name}".`, `Choose from ui, ${NODE_LABS.map((one) => one.id).join(", ")}, all.`);
  const outcome = await studyDemo(id.data, storeRoot());
  ui.title(`An invented example was studied: ${outcome.study.source.label}`);
  await showStudy(ui, outcome);
  thanks(ui);
  ui.result(studyResult(outcome));
  return options.open ? preview(ui, outcome.id, { open: true }) : 0;
}

const SECONDS = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

export async function demo(ui: Ui, options: { open: boolean }): Promise<number> {
  const started = performance.now();
  const { id, folder, files, analysis, curve, truth, error, spec } = await runDemo(storeRoot());
  const took = performance.now() - started;
  const { stiffness, damping } = curve.spring.value;
  ui.title("A recording of three cards was drawn in memory, then measured.");
  ui.line(`\n${curveText(curve).split("\n").map((row) => `  ${row}`).join("\n")}\n`);
  const row = (name: string, found: string, real: string) => ui.line(`  ${name.padEnd(12)}${found.padEnd(14)}${ui.paint("dim", real)}`);
  row("", "Measured", "True");
  row("Stiffness", String(stiffness), String(truth.spring.stiffness));
  row("Damping", String(damping), String(truth.spring.damping));
  row("Apart", `${Math.round(analysis.motion.staggerMs ?? 0)} ms`, `${truth.staggerMs} ms`);
  row("Overshoot", `${(curve.overshoot * 100).toFixed(1)} %`, "");
  ui.line(`\n  The curve is ${(error * 100).toFixed(1)} % off. Read in ${SECONDS(took)}, without a network, a browser or ffmpeg.`);
  ui.line(`  Written: ${files.filter((path) => path.startsWith("code")).length} files of original MIT code in ${here(join(folder, "code"))}`);
  ui.line(`\nNext: clonelab preview ${id} --open`);
  ui.note("Then your own: clonelab analyze <address, picture, recording or file>");
  thanks(ui);
  ui.result({ id, folder, files, measured: { spring: curve.spring.value, staggerMs: analysis.motion.staggerMs, overshoot: curve.overshoot }, truth, error, tookMs: Math.round(took), motion: describeMotion(spec) });
  return options.open ? preview(ui, id, { open: true }) : 0;
}

export async function match(ui: Ui, id: string): Promise<number> {
  const result = await matchAnalysis(storeRoot(), id, { catalogUrl: config.catalogUrl, allowPrivate: process.env.CLONELAB_ALLOW_PRIVATE === "1" });
  ui.line(renderMatch(result));
  ui.result(result);
  return 0;
}

function showVerify(ui: Ui, { score, categories, improvements, comparedWith, file }: VerifyResult): void {
  ui.title(`${score}/100  ${file}`);
  for (const { label, score: points, checks } of categories) {
    ui.line(`\n  ${ui.paint("bold", label.padEnd(16))}${points === null ? ui.paint("dim", "nothing to try") : `${points}/25`}`);
    for (const { name, status, detail } of checks) {
      const mark = status === "pass" ? ui.paint("green", "ok") : status === "skipped" ? ui.paint("dim", "--") : ui.paint(status === "fail" ? "red" : "yellow", "to do");
      ui.line(`    ${name.padEnd(22)}${mark}${" ".repeat(status === "partly" || status === "fail" ? 2 : 5)}${ui.paint("dim", detail)}`);
    }
  }
  if (improvements.length) ui.title("What to change, most valuable first");
  for (const { points, problem, fix } of improvements) ui.line(`  +${points}  ${problem}\n${" ".repeat(String(points).length + 5)}${fix}`);
  if (["structure", "technique"].includes(categories[0]?.id ?? "")) ui.note(`\nMeasured in a browser cut from the network, and compared with ${comparedWith === "source" ? "the numbers of the original" : "the numbers it was generated from"}. No picture is compared.`);
}

export async function verify(ui: Ui, id: string, options: { min?: number; against?: string } = {}): Promise<number> {
  ui.note("Running it");
  const { min } = options;
  const settings: VerifyOptions = {};
  if (options.against !== undefined) {
    if (!URL.canParse(options.against)) throw new CloneLabError(`"${options.against}" is not an address.`, "Example: --against http://localhost:3000");
    settings.against = new URL(options.against);
    // From the environment and not from an option, so it stays out of the history of the terminal.
    if (process.env.CLONELAB_TOKEN) settings.token = process.env.CLONELAB_TOKEN;
  }
  const done = findExample(id) && !settings.against ? null : await verifyAny(storeRoot(), id, settings);
  const result = done?.result ?? await verifyExample(id);
  showVerify(ui, result);
  const ledger = done && !settings.against && (await readLedger(done.folder))?.ledger;
  if (ledger) ui.line(`\nEvidence: ${tallyText(ledger)}`);
  ui.result(result);
  if (min !== undefined && result.score < min) {
    ui.line(ui.paint("red", `\nBelow ${min}.`));
    return 1;
  }
  return 0;
}

export async function card(ui: Ui, id: string): Promise<number> {
  const { path, score, warning } = await saveCard(storeRoot(), id);
  ui.line(`${ui.paint("green", "Drawn")}  ${here(path)}${score === null ? "" : `, with its score of ${score}/100`}`);
  if (warning) ui.note(warning);
  ui.note("It holds numbers, colours and the score. No screenshot, no name, no address.");
  ui.result({ path, score, warning });
  return 0;
}

export async function list(ui: Ui): Promise<number> {
  const root = storeRoot();
  const found = await listAll(root);
  if (!found.length) ui.line(`There is nothing in ${root} yet. Try: clonelab demo`);
  for (const one of found) ui.line(`${one.id.padEnd(48)} ${one.kind.padEnd(10)} ${one.about.slice(0, 30).padEnd(31)}${one.createdAt.slice(0, 16).replace("T", " ")}`);
  ui.result(found);
  return 0;
}

export async function generate(ui: Ui, id: string, options: { target?: string; pattern?: string; name?: string; overwrite: boolean }): Promise<number> {
  const target = targetSchema.safeParse(options.target ?? "react-tailwind");
  if (!target.success) throw new CloneLabError(`Unknown stack: ${options.target}.`, `Choose from ${targetSchema.options.join(", ")}.`);
  const pattern = options.pattern === undefined ? undefined : patternIdSchema.safeParse(options.pattern);
  if (pattern && !pattern.success) throw new CloneLabError(`Unknown pattern: ${options.pattern}.`, `Choose from ${patternIdSchema.options.join(", ")}.`);
  if (options.name !== undefined && !/^[A-Z][A-Za-z0-9]{1,59}$/.test(options.name)) throw new CloneLabError(`"${options.name}" is not a component name.`, "Use PascalCase, for example PriceCard.");
  const named = options.name ? { name: options.name } : {};

  const example = findExample(id);
  if (example) {
    const spec = { ...example.spec, ...named };
    const code = generateCode(spec, target.data);
    for (const file of code.files) ui.line(file.content);
    ui.result({ ...code, prompt: buildPrompt(example.title, spec, example.breakdown, target.data) });
    return 0;
  }
  const opened = await openAny(storeRoot(), id);
  if (opened.kind === "study") {
    const { folder, study } = opened.stored;
    if (options.target ?? options.pattern ?? options.name) throw new CloneLabError("--target, --pattern and --name are for interfaces.", "A study writes all its files at once.");
    const { written, kept } = await regenerate(opened.stored, options.overwrite);
    ui.line(`${ui.paint("green", "Written")}  ${written.length} files in ${here(join(folder, "code"))}`);
    for (const path of kept) ui.line(`${ui.paint("yellow", "Kept")}  ${here(join(folder, path))} was changed by hand. Add --overwrite to replace it.`);
    ui.result({ id: study.id, folder, written, kept });
    return kept.length ? 1 : 0;
  }
  const { stored } = opened;
  const spec = { ...(pattern && pattern.data !== stored.spec.pattern ? specFromAnalysis(stored.analysis, { pattern: pattern.data }) : stored.spec), ...named };
  const code = generateCode(spec, target.data);
  const { written, kept } = await saveCode(stored.folder, spec, { targets: [target.data], overwrite: options.overwrite });
  for (const path of written.filter((one) => one !== "spec.json")) ui.line(`${ui.paint("green", "Written")}  ${here(join(stored.folder, path))}`);
  for (const path of kept) ui.line(`${ui.paint("yellow", "Kept")}  ${here(join(stored.folder, path))} was changed by hand. Add --overwrite to replace it.`);
  if (code.dependencies.length) ui.note(`npm install ${code.dependencies.join(" ")}`);
  for (const note of code.notes) ui.note(note);
  ui.result({ id: stored.id, folder: stored.folder, written, kept, ...code });
  return kept.length ? 1 : 0;
}

function openInBrowser(url: string): void {
  const [command, args] = process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]];
  spawn(command as string, args as string[], { stdio: "ignore", detached: true }).on("error", () => undefined).unref();
}

export async function preview(ui: Ui, id: string, options: { port?: string; open: boolean }): Promise<number> {
  const port = options.port === undefined ? 0 : Number(options.port);
  if (!Number.isInteger(port) || port < 0 || port > 65_535) throw new CloneLabError(`"${options.port}" is not a port.`);
  const opened = await openAny(storeRoot(), id);
  const { id: found } = opened.stored;
  const title = opened.kind === "study" ? opened.stored.lab.title : PATTERNS[opened.stored.spec.pattern].title;
  const running = await (opened.kind === "study" ? startStudyPreview : startPreview)(storeRoot(), found, port).catch((error: NodeJS.ErrnoException) => {
    throw error.code === "EADDRINUSE" ? new CloneLabError(`Port ${port} is already in use.`, "Leave --port out to use a free one.") : error;
  });
  ui.line(`${title}, running at ${ui.paint("bold", running.url)}`);
  ui.note("Press Ctrl+C to stop.");
  ui.result({ id: found, url: running.url });
  if (options.open) openInBrowser(running.url);
  await new Promise<void>((resolve) => { process.once("SIGINT", resolve); process.once("SIGTERM", resolve); });
  await running.close();
  return 0;
}

export async function publish(ui: Ui, id: string, options: { title?: string; yes: boolean; exportOnly: boolean }): Promise<number> {
  const stored = await openInterface(storeRoot(), id);
  const { item, removed, bytes } = preparePublication(stored, options.title);
  const api = options.exportOnly ? "" : config.apiBaseUrl;

  ui.title(`"${item.title}"`);
  ui.line(`  Published: pattern, component settings, ${item.tokens.colors.length} colours, ${item.sections.length} sections, ${item.motion.tracks.length + item.motion.transitions.length} movements. ${bytes} bytes, MIT licence.`);
  ui.line("  Never published: the address, file names, pictures, typefaces, your code.");
  ui.line(removed.length ? `  Removed: ${removed.map((one) => `${one.kind} in ${one.at}`).join(", ")}.` : "  No personal data was found.");

  if (!api) {
    const path = await exportPublication(stored.folder, item);
    ui.line(`\n${ui.paint("green", "Exported")}  ${here(path)}`);
    if (!options.exportOnly) ui.note("No gallery is set up, so nothing was sent. Set apiBaseUrl or CLONELAB_API_BASE_URL to use one.");
    ui.result({ sent: false, exported: path, removed, item });
    return 0;
  }
  ui.line("\n  The exact content:\n");
  ui.note(JSON.stringify(item, null, 2));
  if (!options.yes && !(await ui.confirm(`Send this to ${new URL(api).host}? It will be public.`))) {
    ui.line(ui.canAsk ? "Nothing was sent." : "\nNothing was sent. Run again with --yes to accept.");
    ui.result({ sent: false, removed, item, reason: "Add --yes to send this." });
    return ui.canAsk ? 0 : 1;
  }
  const receipt = await sendPublication(item, api);
  ui.line(receipt.status === "approved" ? `\n${ui.paint("green", "Published")}  ${receipt.id}` : `\n${ui.paint("green", "Sent")}  ${receipt.id}. It appears once a maintainer has approved it.`);
  ui.result({ sent: true, ...receipt, removed, item });
  return 0;
}

export const exampleNames = EXAMPLES.map((example) => example.slug);
export const stackNames: readonly string[] = targetSchema.options;
export const labNames = NODE_LABS.map(({ id }) => id);
export const labHelp = NODE_LABS.map(({ takes }) => takes);
