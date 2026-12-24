import type { Tally } from "./evidence.ts";
import type { AgentSpec } from "./labs/agent/spec.ts";
import { agentModules, consolePage } from "./labs/agent/write.ts";
import type { ApiSpec } from "./labs/api/spec.ts";
import { backendModules, contractOf } from "./labs/api/write.ts";
import { bundle } from "./labs/bundle.ts";
import { KITS } from "./labs/kits.ts";
import { type LabFile, type LabId, tsHeader } from "./labs/lab.ts";

/** One study that goes into a whole. */
export interface Part {
  id: string;
  kind: "interface" | LabId;
  title: string;
  about: string;
  /** Where its code stands in the whole. The first of a kind has the name of the kind, the next one is "interface-2". */
  folder: string;
  /** The page that shows it at work, inside its folder. */
  page: string | null;
  start: string | null;
  facts: readonly string[];
  score: number | null;
  tally: Tally | null;
  unknowns: readonly { question: string; find: string }[];
}
export interface Whole { name: string; parts: readonly Part[]; /** Specifications of the first API and the first agent, which are joined. */ api?: ApiSpec; agent?: AgentSpec; /** What the two earned together, or null when nobody tried. */ joined?: number | null }

/** What everything else stands on comes first. */
const ORDER: readonly Part["kind"][] = ["system", "api", "interface", "agent", "sound", "game"];
const WHY: Record<Part["kind"], string> = {
  system: "Every screen takes its colours, sizes and times from here, so changing it later costs the most.",
  api: "Screens and agents only know its answers. Its contract test goes on working when you replace the examples with your database.",
  interface: "Put your own words and data in, then connect it to the API with the typed client.",
  agent: "It needs something to act on, so it comes after the API. It asks before each change from the first day.",
  sound: "Last, because each sound answers to something that has to exist first.",
  game: "It stands on its own, so it can wait or go first.",
};
const total = (parts: readonly Part[]): Tally => parts.reduce<Tally>((sum, { tally }) => (tally ? Object.fromEntries(Object.entries(sum).map(([key, value]) => [key, value + tally[key as keyof Tally]])) as unknown as Tally : sum), { seen: 0, workedOut: 0, assumed: 0, unknown: 0, proved: 0, failed: 0, testable: 0 });
const saidOf = ({ seen, workedOut, assumed, unknown, proved, testable, failed }: Tally) => `${seen} seen, ${workedOut} worked out, ${assumed} assumed, ${unknown} unknown. Tested: ${proved} of ${testable} hold${failed ? `, ${failed} do not` : ""}.`;

const code = (value: unknown) => JSON.stringify(value).replace(/[\u2028\u2029]/g, (one) => `\\u${one.charCodeAt(0).toString(16)}`);
/** JSON inside a page: "<" could close the script around it. */
const inPage = (value: unknown) => code(value).replace(/</g, "\\u003c");
const cell = (text: string) => text.replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ");

/** An API and an agent meet when at least one route can become a tool. GraphQL has one address for everything, so it cannot. */
export const canJoin = ({ api, agent }: Whole): boolean => agent !== undefined && api !== undefined && api.operations.some(({ graphql }) => !graphql);

export const GOAL = "Add one more to what the product holds, and check that it is there.";

export function describeWhole(whole: Whole) {
  const { name, parts, api } = whole;
  const of = (kind: Part["kind"]) => parts.filter((part) => part.kind === kind);
  const joined = canJoin(whole);
  const [system] = of("system");
  const [sound] = of("sound");
  const [screen] = of("interface");
  /** `done` is what runs already. The others are left to the person, with the way to do it. */
  const joints = [
    ...(joined && api ? [{ done: true, says: "The agent uses the API", how: `${contractOf(api).operations.filter(({ graphql }) => !graphql).length} routes became tools, in product/bridge.ts. Those that change something ask a person first. ${whole.joined === undefined || whole.joined === null ? "Nobody has tried it yet." : `When it runs, it earns ${whole.joined} out of 100.`}` }] : []),
    ...(of("api")[0] && screen ? [{ done: false, says: "Let the interface read the API", how: `Use ${of("api")[0]?.folder ?? "api"}/client.ts in the folder ${screen.folder}. It knows the type of every answer.` }] : []),
    ...(system && screen ? [{ done: false, says: "Decide how it looks in one place", how: `Load ${system.folder}/tokens.css, then use its names in the folder ${screen.folder}. They were studied separately, so compare the two before you replace anything.` }] : []),
    ...(sound && screen ? [{ done: false, says: "Let the interface be heard", how: `Call the player of ${sound.folder}/player.ts from the handlers of the interface.` }] : []),
  ];
  const order = [...parts].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind)).map((part) => ({ what: `${part.title}, in the folder ${part.folder}`, why: WHY[part.kind] }));
  const unknowns = parts.flatMap((part) => part.unknowns.map(({ question, find }) => ({ part: part.title, question, find })));
  const scored = parts.filter(({ score }) => score !== null);
  const lowest = Math.min(...scored.map(({ score }) => score ?? 0));
  return {
    name, joints, order, unknowns, joined, evidence: saidOf(total(parts)),
    sum: `${parts.length} parts${scored.length ? lowest === 100 ? ", each at 100 out of 100" : `, the lowest at ${lowest} out of 100` : ""}`,
  };
}

/** The agent and the API together in one page, with the console around them. */
export function productPage(name: string, api: ApiSpec, agent: AgentSpec): string {
  const under = (folder: string, modules: Record<string, string>) => Object.fromEntries(Object.entries(modules).map(([path, text]) => [`${folder}/${path}`, text]));
  const script = bundle({
    ...under("agent", agentModules(agent)), ...under("api", backendModules(api)), "api/http.ts": KITS["api/http.ts"].js,
    "product/bridge.ts": KITS["product/bridge.ts"].js, "product/product.ts": KITS["product/product.ts"].js,
    "product/main.ts": `import { createService } from "../agent/service.ts";
import { createBackend } from "../api/api.ts";
import { createProduct } from "./product.ts";
const send = createBackend({ token: "demo" });
globalThis.agentGoal = ${code(GOAL)};
globalThis.agentService = createService({ name: ${code(name)}, agent: () => createProduct({ contract: ${code(contractOf(api))}, send, token: "demo", everyMs: 24 }) });`,
  }, "product/main.ts");
  return consolePage(script);
}

const startFile = (whole: Whole, pages: readonly string[]) => {
  const { api } = whole;
  const joined = canJoin(whole);
  const paces = api && (api.jobs.length > 0 || api.operations.some(({ stream }) => stream));
  return `${tsHeader("Start everything with: node product/start.ts (Node.js 22.18 or later)", ...(joined ? ["Without a key it rehearses: a script plays the model, and nothing is billed."] : []))}${[
    ...(joined ? ['import { NAME } from "../agent/agent.ts";', 'import { createService } from "../agent/service.ts";'] : []),
    ...(api ? ['import { createBackend } from "../api/api.ts";'] : []),
    ...(joined ? ['import type { Contract } from "../api/contract.ts";', 'import contract from "../api/spec.json" with { type: "json" };', 'import { createProduct } from "./product.ts";'] : []),
    'import { serve } from "./serve.ts";',
  ].join("\n")}

const PAGES = [${pages.map((path) => `\n  ${code(path)},`).join("")}
];
${api ? `const TOKEN = process.env.TOKEN ?? "demo";
const api = createBackend({ token: TOKEN${paces ? ", pace: 1" : ""} });
` : ""}${joined ? `const real = Boolean(process.env.ANTHROPIC_API_KEY ?? process.env.ANTHROPIC_AUTH_TOKEN) && process.argv.includes("--live");
const model = real ? (await import("../agent/claude.ts")).claude() : undefined;
const service = createService({ name: NAME, agent: () => createProduct({ contract: contract as unknown as Contract, send: api, token: TOKEN, ...(model && { model }) }) });
` : ""}
const { url } = await serve({ root: new URL("../", import.meta.url), pages: PAGES${api ? ", api" : ""}${joined ? `, agent: { page: "agent/console.html", handle: service.handle }` : ""} });
console.log(\`Everything is at \${url}\`);
${joined ? `console.log(\`The agent is at \${url}agent/, played by \${model?.name ?? "a script"}\`);\n` : ""}${api ? "console.log(`The API is at the same address, with the token \"${TOKEN}\"`);\n" : ""}`;
};

const testFile = () => `${tsHeader("Run every test of the product with: npm test")}import assert from "node:assert/strict";
import { test } from "node:test";
import { newState, Run } from "../agent/harness.ts";
import { createBackend } from "../api/api.ts";
import type { Contract } from "../api/contract.ts";
import contract from "../api/spec.json" with { type: "json" };
import { createProduct } from "./product.ts";

async function play(yes: boolean): Promise<{ methods: string[]; run: Run }> {
  const methods: string[] = [];
  const backend = createBackend();
  const send = (request: Request) => { methods.push(request.method); return backend(request); };
  const run = new Run(createProduct({ contract: contract as unknown as Contract, send, token: "demo" }), newState("test", "Add one."));
  while (!run.finished) {
    for await (const event of run.go()) if (yes && event.type === "tool.finished") assert.ok(event.ok, \`\${event.name}: \${event.content}\`);
    for (const { id } of run.open) run.decide(id, yes);
  }
  return { methods, run };
}

test("the agent uses the API, and changes it after a yes", async () => {
  const { methods, run } = await play(true);
  assert.equal(run.state.status, "completed", run.state.why);
  assert.ok(methods.length > 0);
});

test("nothing changes after a no", async () => {
  const { methods } = await play(false);
  assert.ok(methods.every((method) => method === "GET"));
});
`;

export function renderBlueprint(whole: Whole): string {
  const { parts } = whole;
  const { sum, evidence, joints, order, unknowns, joined } = describeWhole(whole);
  return [
    `# ${whole.name}`, "",
    `A blueprint by CloneLab: ${sum}. Original code, MIT, clean-room. Evidence: ${evidence}`, "",
    "| Part | Studied from | Score | Look at it |", "| --- | --- | --- | --- |",
    ...parts.map(({ title, about, score, folder, page, facts }) => `| ${title} | ${cell(about)}${facts[0] ? `. ${cell(facts[0])}` : ""} | ${score === null ? "not judged" : `${score}/100`} | \`${folder}/${page ?? ""}\` |`), "",
    "```sh", "npm start   # every part at one address", "npm test    # the tests of every part", "```", "",
    "There is nothing to install. Node.js 22.18 or later runs the TypeScript files as they are.", "",
    ...[["## Already connected", true], ["## Left for you to connect", false]].flatMap(([heading, wanted]) => {
      const those = joints.filter(({ done }) => done === wanted);
      return those.length ? [heading as string, "", ...those.map(({ says, how }) => `- **${says}.** ${how}`), ""] : [];
    }),
    "## In which order to build it", "", ...order.map(({ what, why }, i) => `${i + 1}. **${what}.** ${why}`), "",
    ...(unknowns.length ? ["## What nobody knows yet", "", "| Part | Question | How to find out |", "| --- | --- | --- |", ...unknowns.map(({ part, question, find }) => `| ${part} | ${cell(question)} | ${cell(find)} |`), ""] : []),
    "## What this is not", "",
    "- It is a start, not a finished product. The API keeps invented examples in memory, and there are no accounts.",
    ...(joined ? ["- The agent is played by a script until you give it a model, with your own key: `npm start -- --live`."] : ["- The parts stand next to each other. Only an API and an agent are connected for you."]),
    "- Each part was studied on its own. What was not shown to CloneLab is not here.", "",
  ].join("\n");
}

/** Everything around the parts: the page that shows them, the server, the bridge, and the words. */
export function writeWhole(whole: Whole): LabFile[] {
  const { name, parts, api, agent } = whole;
  const about = describeWhole(whole);
  const kit = (file: "bridge" | "product" | "serve"): LabFile => ({ path: `product/${file}.ts`, language: "ts", content: KITS[`product/${file}.ts`].source });
  const shown = [
    ...(about.joined ? [{ title: "Together", about: "The agent uses the API", page: "product/product.html", score: whole.joined ?? null }] : []),
    ...parts.flatMap(({ title, about: words, folder, page, score }) => (page ? [{ title, about: words, page: `${folder}/${page}`, score }] : [])),
  ];
  return [
    { path: "BLUEPRINT.md", language: "markdown", content: renderBlueprint(whole) },
    { path: "index.html", language: "html", content: KITS["product/whole.html"].source.replace('id="data">{}', () => `id="data">${inPage({ name, sum: about.sum, evidence: about.evidence, joints: about.joints, order: about.order, unknowns: about.unknowns, parts: shown })}`) },
    { path: "package.json", language: "json", content: `${JSON.stringify({ private: true, type: "module", license: "MIT", engines: { node: ">=22.18" }, scripts: { start: "node product/start.ts", test: "node --test" } }, null, 2)}\n` },
    { path: "product/start.ts", language: "ts", content: startFile(whole, shown.map(({ page }) => page)) },
    kit("serve"),
    ...(about.joined && api && agent ? [kit("bridge"), kit("product"), { path: "product/product.html", language: "html" as const, content: productPage(name, api, agent) }, { path: "product/product.test.ts", language: "ts" as const, content: testFile() }] : []),
  ];
}
