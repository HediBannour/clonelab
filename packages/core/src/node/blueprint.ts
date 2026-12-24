import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { canJoin, describeWhole, type Part, type Whole, writeWhole } from "../blueprint.ts";
import { generateCode, PATTERNS } from "../codegen/index.ts";
import { tally } from "../evidence.ts";
import { agentSpecSchema } from "../labs/agent/spec.ts";
import { apiSpecSchema } from "../labs/api/spec.ts";
import { contractOf, exampleIds } from "../labs/api/write.ts";
import { checksOf, findingsSchema } from "../labs/judge.ts";
import { KITS } from "../labs/kits.ts";
import { type Check, toResult } from "../score.ts";
import { TARGETS, type VerifyResult } from "../schema.ts";
import { runDemo } from "./demo.ts";
import { CloneLabError } from "./errors.ts";
import { NODE_LABS, studyDemo, verifyAny } from "./labs/index.ts";
import { runProgram } from "./labs/run.ts";
import { readLedger } from "./ledger.ts";
import { createFolder, writeInside } from "./store.ts";
import { lastScore, listAll, openAny, type Opened, readCode } from "./study.ts";
import { lastVerify } from "./verify.ts";

const MOST = 12;

export interface BlueprintOptions {
  name?: string;
  /** False runs nothing: parts without a score stay without one. */
  verify?: boolean;
  /** Told before each slow step. */
  tell?: (what: string) => void;
}
export interface BlueprintOutcome {
  id: string;
  folder: string;
  files: string[];
  parts: Part[];
  joints: { done: boolean; says: string; how: string }[];
  unknowns: number;
  evidence: string;
  /** What the agent did with the API, or null when there is nothing to join. */
  joined: VerifyResult | null;
  warnings: string[];
}

/** Every interface, and the newest of each other kind. */
async function choose(root: string, ids: readonly string[]): Promise<Opened[]> {
  if (ids.length > MOST) throw new CloneLabError(`A blueprint takes ${MOST} studies at most.`);
  const all = await listAll(root);
  const seen = new Set<string>();
  const wanted = ids.length ? [...new Set(ids)] : all.filter(({ kind }) => kind === "interface" || (!seen.has(kind) && seen.add(kind))).slice(0, MOST).map(({ id }) => id);
  if (!wanted.length) throw new CloneLabError("There is nothing here to put together yet.", "Study the parts of the product first, or see it work with: clonelab demo all");
  return Promise.all(wanted.map((id) => openAny(root, id)));
}

const about = (opened: Opened) => (opened.kind === "study" ? opened.stored.study.source.label : PATTERNS[opened.stored.spec.pattern].title);

/** The code of one study, as it stands on the disk now, changes made by hand included. */
async function filesOf(opened: Opened): Promise<Record<string, string>> {
  if (opened.kind === "study") return (await readCode(opened.stored, /\.(?:ts|js|html|css|json|md)$/)).files;
  const { folder, spec } = opened.stored;
  const files = TARGETS.flatMap((target) => generateCode(spec, target).files.map(async ({ path, content }): Promise<[string, string]> => [`${target}/${path}`, await readFile(join(folder, "code", target, path), "utf8").catch(() => content)]));
  return Object.fromEntries(await Promise.all(files));
}

const RULES = [
  { name: "Uses the API", outOf: 13, fix: "Give the agent one tool for each route, in product/bridge.ts.", none: "Nothing could be tried" },
  { name: "Is understood", outOf: 6, fix: "Send each value where the route wants it: in the path, the query or the body.", none: "Nothing could be tried" },
  { name: "Every route", outOf: 6, fix: "Make a tool for each route, each with a name of its own.", none: "Nothing could be tried" },
  { name: "Asks before a change", outOf: 10, fix: "Give tools that change something the effect \"write\", and keep the rule \"ask\" for it.", none: "The API changes nothing" },
  { name: "Does it after a yes", outOf: 7, fix: "Make each allowed call once.", none: "The API changes nothing" },
  { name: "Drops it after a no", outOf: 8, fix: "Never call the API for something that was refused.", none: "The API changes nothing" },
  { name: "Signs in", outOf: 10, fix: "Add the credential in the bridge.", none: "Nothing could be tried" },
  { name: "Keeps the key", outOf: 15, fix: "Never put the credential in a message, an input or an answer.", none: "Nothing could be tried" },
  { name: "Keeps the contract", outOf: 25, fix: "Run clonelab verify on the API, and correct what it lists.", none: "Nothing could be tried" },
] as const;
const GROUPS = [["use", "Use", 0, 3], ["consent", "Consent", 3, 6], ["secrets", "Secrets", 6, 8], ["contract", "Contract", 8, 9]] as const;

/** Lets the agent use the API, with a yes and with a no, and looks at what reaches it. */
async function judgeJoint(id: string, whole: Whole, code: { api: Record<string, string>; agent: Record<string, string>; untouched: boolean }): Promise<VerifyResult> {
  if (!whole.api) throw new Error("There is no API to join");
  const scripts = (folder: string, files: Record<string, string>, leave: readonly string[]) => Object.fromEntries(Object.entries(files).filter(([path]) => path.endsWith(".ts") && !path.endsWith(".test.ts") && !leave.includes(path)).map(([path, text]) => [`${folder}/${path}`, text]));
  const modules = {
    ...scripts("agent", code.agent, ["server.ts", "disk.ts", "claude.ts"]), ...scripts("api", code.api, ["server.ts"]),
    // The judge and its contract are ours. The API and the agent are the ones that were given.
    "api/contract.ts": KITS["api/contract.ts"].source,
    ...Object.fromEntries((["bridge", "product", "judge"] as const).map((name) => [`product/${name}.ts`, KITS[`product/${name}.ts`].source])),
  };
  const { result } = await runProgram({ modules, entry: "product/judge.ts", input: { contract: contractOf(whole.api), ids: exampleIds(whole.api) } }, { untouched: code.untouched });
  const checks: Check[] = checksOf(findingsSchema.parse(result), RULES);
  return toResult({ id, file: "product/product.ts", comparedWith: "source" }, GROUPS.map(([key, label, from, to]) => ({ id: key, label, checks: checks.slice(from, to) })));
}

/** Puts several studies together: their code in one folder that starts, and one document that says what is known. */
export async function makeBlueprint(root: string, ids: readonly string[], { name, verify = true, tell = () => undefined }: BlueprintOptions = {}): Promise<BlueprintOutcome> {
  const chosen = await choose(root, ids);
  const warnings: string[] = [];
  const count = new Map<string, number>();
  const parts: Part[] = [];
  const code = new Map<string, Record<string, string>>();
  for (const opened of chosen) {
    const { id } = opened.stored;
    const kind = opened.kind === "study" ? opened.stored.study.lab : "interface";
    const n = (count.get(kind) ?? 0) + 1;
    count.set(kind, n);
    const folder = n === 1 ? kind : `${kind}-${n}`;
    const last = () => (opened.kind === "study" ? lastScore(opened.stored) : lastVerify(opened.stored));
    let score = (await last())?.score ?? null;
    if (score === null && verify) {
      tell(`Running ${id}`);
      score = await verifyAny(root, id).then(({ result }) => result.score, (error: Error) => { warnings.push(`${id} has no score. ${error.message}`); return null; });
    }
    const evidence = await readLedger(opened.stored.folder);
    code.set(folder, await filesOf(opened));
    const lab = opened.kind === "study" ? opened.stored.lab : null;
    parts.push({
      id, kind, folder, score, about: about(opened), title: `${lab?.title ?? "Interface"}${n === 1 ? "" : ` ${n}`}`,
      page: lab ? lab.page : `single-file-html/${generateCode((opened as Opened & { kind: "interface" }).stored.spec, "single-file-html").files[0]?.path ?? ""}`,
      start: lab?.start ?? null, facts: opened.kind === "study" ? opened.stored.lab.facts(opened.stored.study.spec) : [],
      tally: evidence && tally(evidence.ledger), unknowns: evidence?.ledger.unknowns ?? [],
    });
  }
  const first = (kind: "api" | "agent") => { const found = chosen.find((opened) => opened.kind === "study" && opened.stored.study.lab === kind); return found?.kind === "study" ? found.stored : null; };
  const [api, agent] = [first("api"), first("agent")];
  const whole: Whole = { name: (name ?? "Product").slice(0, 60), parts, ...(api && { api: apiSpecSchema.parse(api.study.spec) }), ...(agent && { agent: agentSpecSchema.parse(agent.study.spec) }) };
  const id = `blueprint-${whole.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "product"}-${randomBytes(3).toString("hex")}`;

  let joined: VerifyResult | null = null;
  if (api && agent && !canJoin(whole)) warnings.push("This API is GraphQL, with one address for every question. The agent needs tools written by hand for it.");
  if (api && agent && verify && canJoin(whole)) {
    tell("Letting the agent use the API");
    const [ofApi, ofAgent] = await Promise.all([readCode(api), readCode(agent)]);
    joined = await judgeJoint(id, whole, { api: ofApi.files, agent: ofAgent.files, untouched: ofApi.untouched && ofAgent.untouched }).catch((error: Error) => { warnings.push(`The agent and the API were not tried together. ${error.message}`); return null; });
    whole.joined = joined?.score ?? null;
  }

  const folder = await createFolder(root, id);
  const files: string[] = [];
  const put = async (path: string, content: string) => { await writeInside(folder, path, content); files.push(path); };
  for (const { path, content } of writeWhole(whole)) await put(path, content);
  for (const [where, own] of code) for (const [path, content] of Object.entries(own)) await put(`${where}/${path}`, content);
  await put("blueprint.json", `${JSON.stringify({ version: 1, id, name: whole.name, createdAt: new Date().toISOString(), parts: parts.map(({ id: study, kind, folder: at, score }) => ({ study, kind, folder: at, score })), joined }, null, 2)}\n`);
  const { joints, unknowns, evidence } = describeWhole(whole);
  return { id, folder, files, parts, joints, unknowns: unknowns.length, evidence, joined, warnings };
}

/** One invented example of each kind, put together. */
export async function demoBlueprint(root: string, options: BlueprintOptions = {}): Promise<BlueprintOutcome> {
  const ids = [(await runDemo(root)).id];
  for (const { id } of NODE_LABS) ids.push((await studyDemo(id, root)).id);
  return makeBlueprint(root, ids, { name: "Demo product", ...options });
}
