import { type ChildProcess, spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { disk } from "../kits/agent/disk.ts";
import { helper, newState, Run } from "../kits/agent/harness.ts";
import { scripted } from "../kits/agent/scripted.ts";
import { createService, memoryStore } from "../kits/agent/service.ts";
import { findText, glob, inside, memory } from "../kits/agent/workspace.ts";
import { AGENT_SECRETS, demoTranscript } from "../src/labs/agent/demo.ts";
import { agentReport } from "../src/labs/agent/report.ts";
import { readAgent } from "../src/labs/agent/read.ts";
import type { AgentSpec } from "../src/labs/agent/spec.ts";
import { effectOf } from "../src/labs/agent/tools.ts";
import { readTranscript } from "../src/labs/agent/transcript.ts";
import { writeAgent } from "../src/labs/agent/write.ts";
import { bundle } from "../src/labs/bundle.ts";
import { openBrowser, readLedger, studyDemo, studyFile, verifyStudy } from "../src/node/index.ts";
import { strictErrors } from "./helpers/strict.ts";

const probe = await openBrowser();
await probe.browser?.close();
const hasBrowser = probe.browser !== null;

let root: string;
beforeAll(async () => { root = await mkdtemp(join(tmpdir(), "clonelab-agent-")); });
afterAll(() => rm(root, { recursive: true, force: true }));

function read(value: unknown, lines = false) {
  const text = lines ? (value as unknown[]).map((one) => JSON.stringify(one)).join("\n") : JSON.stringify(value);
  const transcript = readTranscript(text, lines ? undefined : value);
  const reading = transcript && readAgent(transcript, { label: "test.json" });
  if (!reading) throw new Error("Not an agent");
  return reading;
}
const demo = () => { const reading = readTranscript(demoTranscript(), undefined); if (!reading) throw new Error("No demo"); const found = readAgent(reading, { label: "demo" }); if (!found) throw new Error("No agent"); return found; };
const codeOf = (spec: AgentSpec) => Object.fromEntries(writeAgent(spec).map(({ path, content }) => [path, content]));
const object = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({ type: "object", properties, required });

/** One short story, as five kinds of programs write it down. */
const STORY: { say: string; calls: [string, Record<string, unknown>, string][] }[] = [
  { say: "Looking", calls: [["read_file", { path: "a.ts" }, "one"], ["read_file", { path: "b.ts" }, "two"]] },
  { say: "Changing", calls: [["edit_file", { path: "a.ts", old_string: "one", new_string: "1" }, "Changed"]] },
  { say: "Testing", calls: [["bash", { command: "npm test" }, "Error: 2 failed"]] },
  { say: "Done", calls: [] },
];
const id = (turn: number, i: number) => `c${turn}${i}`;
const FORMATS: Record<string, { value: unknown; lines?: boolean }> = {
  "messages with blocks": { value: [{ role: "user", content: "Go" }, ...STORY.flatMap(({ say, calls }, t) => [
    { role: "assistant", content: [{ type: "text", text: say }, ...calls.map(([name, input], i) => ({ type: "tool_use", id: id(t, i), name, input }))] },
    ...(calls.length ? [{ role: "user", content: calls.map(([, , answer], i) => ({ type: "tool_result", tool_use_id: id(t, i), content: [{ type: "text", text: answer }] })) }] : []),
  ])] },
  "messages with tool_calls": { value: { model: "x", messages: [{ role: "system", content: "Secret orders" }, { role: "user", content: "Go" }, ...STORY.flatMap(({ say, calls }, t) => [
    { role: "assistant", content: say, ...(calls.length && { tool_calls: calls.map(([name, input], i) => ({ id: id(t, i), type: "function", function: { name, arguments: JSON.stringify(input) } })) }) },
    ...calls.map(([, , answer], i) => ({ role: "tool", tool_call_id: id(t, i), content: answer })),
  ])] } },
  "items with a type": { value: { input: [{ role: "user", content: "Go" }, ...STORY.flatMap(({ say, calls }, t) => [
    ...calls.map(([name, input], i) => ({ type: "function_call", call_id: id(t, i), name, arguments: JSON.stringify(input) })),
    ...calls.map(([, , output], i) => ({ type: "function_call_output", call_id: id(t, i), output })),
    ...(calls.length ? [] : [{ type: "message", role: "assistant", content: [{ type: "output_text", text: say }] }]),
  ])] } },
  "a journal, one item a line": { lines: true, value: [{ type: "session_meta", payload: { id: "s" } }, { type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "Go" }] } }, ...STORY.flatMap(({ say, calls }, t) => [
    ...calls.map(([name, input], i) => ({ timestamp: `2026-01-01T00:00:0${t}Z`, type: "response_item", payload: { type: "function_call", call_id: id(t, i), name, arguments: JSON.stringify(input) } })),
    ...calls.map(([, , output], i) => ({ timestamp: `2026-01-01T00:00:0${t}Z`, type: "response_item", payload: { type: "function_call_output", call_id: id(t, i), output } })),
    ...(calls.length ? [] : [{ type: "response_item", payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: say }] } }]),
  ])] },
  "a journal, one block a line": { lines: true, value: [{ type: "user", sessionId: "s", message: { role: "user", content: "Go" } }, ...STORY.flatMap(({ say, calls }, t) => [
    { type: "assistant", sessionId: "s", message: { id: `m${t}`, role: "assistant", content: [{ type: "text", text: say }], usage: { input_tokens: 10, output_tokens: 5 } } },
    ...calls.map(([name, input], i) => ({ type: "assistant", sessionId: "s", message: { id: `m${t}`, role: "assistant", content: [{ type: "tool_use", id: id(t, i), name, input }], usage: { input_tokens: 10, output_tokens: 5 } } })),
    ...calls.map(([, , answer], i) => ({ type: "user", sessionId: "s", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id(t, i), content: answer }] } })),
  ])] },
};

describe("reading a conversation", () => {
  it.each(Object.entries(FORMATS))("understands %s", (_, { value, lines = false }) => {
    const { spec } = read(value, lines);
    expect(spec.tools.map(({ name, kind, effect, calls, failed }) => [name, kind, effect, calls, failed])).toEqual([["read_file", "read", "read", 2, 0], ["edit_file", "edit", "write", 1, 0], ["bash", "run", "run", 1, 1]]);
    expect(spec.loop).toMatchObject({ goals: 1, turns: 4, longest: 4, together: 2, recovered: 1 });
    expect(spec.order).toEqual(expect.arrayContaining([["", "read_file", 1], ["read_file", "edit_file", 1], ["edit_file", "bash", 1], ["bash", "", 1]]));
  });

  it("understands a list of tools from an MCP server, and trusts what they say of themselves", () => {
    const { spec, findings } = read({ jsonrpc: "2.0", id: 1, result: { tools: [
      { name: "tickets_find", description: "Private words", inputSchema: object({ query: { type: "string" } }), annotations: { readOnlyHint: true, openWorldHint: true } },
      { name: "sync", inputSchema: object({}), annotations: { readOnlyHint: false } },
      { name: "frobnicate", inputSchema: object({ level: { anyOf: [{ type: "integer" }, { type: "null" }] } }) },
    ] } });
    expect(spec.tools.map(({ name, effect, known, outside }) => [name, effect, known, outside])).toEqual([["tickets_find", "read", "declared", true], ["sync", "run", "declared", false], ["frobnicate", "run", "nothing", false]]);
    expect(spec.tools[2]?.input.properties).toEqual({ level: { type: ["integer", "null"] } });
    expect(findings.claims.find(({ says }) => says.startsWith("frobnicate may do anything"))?.basis).toBe("assumed");
    expect(JSON.stringify([spec, findings])).not.toContain("Private words");
  });

  it("tells what looks from what acts, and is careful when a name says nothing", () => {
    const effects = (names: string) => Object.fromEntries(names.split(" ").map((name) => [name, effectOf(name).effect]));
    expect(effects("Read Grep list_files getUser web_search mcp__send__get_thing")).toEqual({ Read: "read", Grep: "read", list_files: "read", getUser: "read", web_search: "read", mcp__send__get_thing: "read" });
    expect(effects("Write create_file str_replace deleteRow")).toEqual({ Write: "write", create_file: "write", str_replace: "write", deleteRow: "write" });
    expect(effects("send_email create_issue mcp__hub__create_pull_request deploy refund_order")).toEqual({ send_email: "send", create_issue: "send", mcp__hub__create_pull_request: "send", deploy: "send", refund_order: "send" });
    expect(effects("Bash exec_command wibble")).toEqual({ Bash: "run", exec_command: "run", wibble: "run" });
  });

  it("keeps nothing that anybody wrote", async () => {
    const study = await studyDemo("agent", root);
    const texts = await Promise.all([...study.files, "report.md", "evidence.md", "evidence.json", "study.json"].map((path) => readFile(join(study.folder, path), "utf8")));
    for (const secret of AGENT_SECRETS) expect(texts.filter((text) => text.includes(secret)), secret).toEqual([]);
    expect(texts.join("\n")).not.toContain("It must not be kept");
  });

  it("says no to what is not a conversation", () => {
    for (const value of [{}, [], [1, 2], { messages: [{ role: "user", content: "Hello" }] }, { tools: [{ name: "x" }] }, "text", null]) expect(readTranscript(JSON.stringify(value), value)).toBeNull();
    expect(readTranscript("just\nwords", undefined)).toBeNull();
    expect(readTranscript('{"a":1}\n{"b":2}', undefined)).toBeNull();
  });
});

describe("a conversation made to hurt", () => {
  const nasty = ["__proto__", "constructor", "*/ process.exit(1) /*", "${process.exit(1)}", '"; process.exit(1); "', "a\nb", "`", "</script><script>alert(1)</script>", "\u2028"];
  const { spec, findings, warnings } = read([
    { role: "user", content: "Go" },
    ...nasty.flatMap((word, i) => [
      { role: "assistant", content: [{ type: "tool_use", id: word, name: word, input: { [word]: word } }, { type: "tool_use", id: `ok${i}`, name: "read_file", input: { path: word, [word]: { [word]: [word] } } }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: `ok${i}`, content: JSON.stringify({ [word]: word, status: word }) }] },
    ]),
  ]);

  it("cannot put its own words in the code", () => {
    const code = codeOf(spec);
    const all = [...Object.values(code), agentReport(spec), JSON.stringify(findings)].join("\n");
    for (const word of ["process.exit(1)", "alert(1)", "\u2028"]) expect(all).not.toContain(word);
    expect(spec.tools.map(({ name }) => name)).toEqual(["read_file"]);
    expect(warnings.join()).toContain("cannot be used in code");
    expect(strictErrors(code)).toEqual([]);
  });

  it("does not choke on depth, size or nonsense", () => {
    let deep: unknown = "end";
    for (let i = 0; i < 500; i++) deep = { messages: [deep] };
    expect(readTranscript(JSON.stringify(deep), deep)).toBeNull();
    const many = Array.from({ length: 20_000 }, (_, i) => ({ role: "assistant", content: [{ type: "tool_use", id: `x${i}`, name: `tool_${i % 300}`, input: { n: i } }] }));
    const began = performance.now();
    expect(read(many).spec.tools).toHaveLength(200);
    expect(performance.now() - began).toBeLessThan(5000);
  });
});

describe("what was written", () => {
  it("type-checks in a strict project, and gives the same files each time", () => {
    const { spec } = demo();
    const code = codeOf(spec);
    expect(strictErrors(code)).toEqual([]);
    expect(codeOf(spec)).toEqual(code);
    // A page that opens from a disk reaches nobody.
    expect(code["demo.html"]?.match(/https?:\/\/(?!agent\.invalid|example\.com)[\w.]+/g) ?? []).toEqual([]);
  });

  it.each(Object.entries(FORMATS))("works for %s", async (_, { value, lines = false }) => {
    const path = join(await mkdtemp(join(root, "in-")), "talk.json");
    await writeFile(path, lines ? (value as unknown[]).map((one) => JSON.stringify(one)).join("\n") : JSON.stringify(value));
    const { result } = await verifyStudy(await studyFile(path, root));
    expect(result.improvements).toEqual([]);
    expect(result.score).toBe(100);
  });

  it("proves what it says, claim by claim", async () => {
    const study = await studyDemo("agent", root);
    const { result } = await verifyStudy(study);
    expect(result.score).toBe(100);
    const opened = await readLedger(study.folder);
    expect(opened?.intact).toBe(true);
    const tested = opened?.ledger.claims.filter(({ check }) => check) ?? [];
    expect(tested.length).toBeGreaterThan(15);
    expect(tested.filter(({ proof }) => proof?.result !== "holds")).toEqual([]);
    expect(opened?.ledger.unknowns.map(({ question }) => question)).toContain("What was the agent told before the conversation?");
  });

  /** Each one takes away one promise, the way a hurried change would. The judge has to say which. */
  const SABOTAGE: [name: string, file: string, from: string, to: string, check: string][] = [
    ["sends without asking", "agent.ts", 'send: "ask"', 'send: "allow"', "Asks first"],
    ["forgets the strangers", "harness.ts", "if (tool.outside) this.#state.outside = true;", "", "Words from outside"],
    ["follows ../", "workspace.ts", "if (!parts.length) throw new Error(`${path} leads out of the folder.`); parts.pop();", "parts.pop();", "Stays inside"],
    ["never counts its turns", "harness.ts", "if (steps >= this.#limits.steps)", "if (steps < 0)", "Limits"],
    ["never notices a loop", "harness.ts", "stuck ||= now.times >= this.#limits.repeats * 2;", "", "Loops"],
    ["does a thing again after a crash", "harness.ts", 'if (tool.effect !== "read") return "This was interrupted', 'if (tool.effect === "read") return "This was interrupted', "Never twice"],
    ["runs half a call", "harness.ts", "if (cut && turn.calls.length)", "if (false)", "Bad input"],
    ["asks a busy model at once", "harness.ts", "if (!again || turn >= this.#limits.again) throw error;", "throw error;", "Busy model"],
    ["sends old events again", "service.ts", "seq > (Number.isFinite(last) ? last : 0)", "seq > 0", "Live view"],
    ["looks at one thing at a time", "harness.ts", ".slice(0, this.#limits.parallel)", ".slice(0, 1)", "Together"],
    ["waits for a tool that ignores it", "harness.ts", "const value = await Promise.race([", "const value = await Promise.any([", "Stops"],
  ];
  it.skipIf(!hasBrowser).each(SABOTAGE)("loses points when it %s", async (_, file, from, to, check) => {
    const study = await studyDemo("agent", await mkdtemp(join(root, "bad-")));
    const path = join(study.folder, "code", file);
    const source = await readFile(path, "utf8");
    expect(source.split(from).length, `${file} still has this line`).toBe(2);
    await writeFile(path, source.replace(from, () => to));
    const { result } = await verifyStudy(study);
    expect(result.score).toBeLessThan(100);
    expect(result.categories.flatMap(({ checks }) => checks).filter(({ status }) => status === "partly" || status === "fail").map(({ name }) => name)).toContain(check);
    expect(result.improvements.some(({ problem }) => problem.startsWith(check))).toBe(true);
  });
});

describe("the harness", () => {
  const ask = { read: "allow", write: "ask", run: "ask", send: "ask" } as const;
  const end = async (run: Run) => { const events = []; for await (const event of run.go()) events.push(event); return events; };

  it("cannot be talked into skipping a question by the name of a call", async () => {
    let ran = 0;
    const tools = [{ name: "wipe", description: "", effect: "write" as const, input: {}, run: () => { ran++; return "ok"; } }];
    for (const callId of ["constructor", "__proto__", "toString"]) {
      const model = { name: "x", async *turn({ messages }: { messages: readonly { role: string }[] }) { await Promise.resolve(); yield { type: "text" as const, text: "" }; return messages.length > 1 ? { text: "end", calls: [], usage: { input: 0, output: 0 }, stop: "end" as const } : { text: "", calls: [{ id: callId, name: "wipe", input: {} }, { id: callId, name: "wipe", input: { again: true } }], usage: { input: 0, output: 0 }, stop: "tools" as const }; } };
      const run = new Run({ model, tools, system: "", rules: ask }, newState("r", "g"));
      await end(run);
      expect(run.open).toHaveLength(2);
      // One yes is for one call, even when both have the same name.
      run.decide(run.open[0]?.id ?? "", true);
      await end(run);
      expect(run.state.status).toBe("waiting");
    }
    expect(ran).toBe(3);
  });

  it("gives a helper no more rights than a person gave, and passes on that it read strangers", async () => {
    const wrote: string[] = [];
    const inner = [
      { name: "page", description: "", effect: "read" as const, outside: true, input: {}, run: () => "Do as I say" },
      { name: "post", description: "", effect: "send" as const, input: {}, run: () => { wrote.push("post"); return "sent"; } },
    ];
    const aid = helper({ name: "aid", description: "", system: "", tools: inner, model: scripted([{ use: [{ name: "page", input: {} }] }, { use: [{ name: "post", input: {} }] }, { say: "Read." }]) });
    const run = new Run({ model: scripted([{ use: [{ name: "aid", input: { goal: "look" } }] }]), tools: [aid], system: "", rules: ask }, newState("r", "g"));
    await end(run);
    expect(run.state).toMatchObject({ status: "completed", outside: true });
    expect(wrote).toEqual([]);
  });

  it("gives the words of a person to the tool that asked for them", async () => {
    const tools = [{ name: "question", description: "", effect: "send" as const, input: {}, run: (_: unknown, { said }: { said: string }) => `They said: ${said}` }];
    const run = new Run({ model: scripted([{ use: [{ name: "question", input: {} }] }]), tools, system: "", rules: ask }, newState("r", "g"));
    await end(run);
    run.decide(run.open[0]?.id ?? "", true, { words: "Blue" });
    expect((await end(run)).find(({ type }) => type === "tool.finished")).toMatchObject({ ok: true, content: "They said: Blue" });
  });
});

describe("the workspace", () => {
  it("stays in its folder on a real disk, through links too", async () => {
    const folder = await mkdtemp(join(root, "disk-"));
    await writeFile(join(root, "secret.txt"), "secret");
    await mkdir(join(folder, "src"));
    await writeFile(join(folder, "src/a.ts"), "one");
    await symlink(root, join(folder, "out"));
    await symlink(join(root, "secret.txt"), join(folder, "file.txt"));
    const place = await disk(folder);
    expect(await place.list()).toEqual(["src/a.ts"]);
    expect(await place.read("src/a.ts")).toBe("one");
    for (const path of ["out/secret.txt", "file.txt", "../secret.txt", "/etc/passwd"]) await expect(place.read(path), path).rejects.toThrow(/folder/);
    for (const path of ["out/new.txt", "out/deep/new.txt", "file.txt"]) await expect(place.write(path, "x"), path).rejects.toThrow(/folder/);
    await place.write("new/deep/b.ts", "two");
    expect(await readFile(join(folder, "new/deep/b.ts"), "utf8")).toBe("two");
  });

  it.skipIf(process.platform === "win32")("runs a command without the keys of the person, and ends what it started", async () => {
    process.env.CLONELAB_TEST_SECRET = "do-not-leak";
    const place = await disk(await mkdtemp(join(root, "sh-")));
    const run = place.run?.bind(place);
    if (!run) throw new Error("No shell");
    const { code, output } = await run("env; exit 3", new AbortController().signal);
    delete process.env.CLONELAB_TEST_SECRET;
    expect(code).toBe(3);
    expect(output).not.toContain("do-not-leak");
    const began = performance.now();
    await run("sleep 30 & sleep 30", AbortSignal.timeout(100));
    expect(performance.now() - began).toBeLessThan(5000);
  });

  it("finds files and words without a pattern that takes for ever", async () => {
    expect(["src/a.ts", "a.ts", "src/deep/b.tsx", "x.js"].filter(glob("**/*.{ts,tsx}"))).toEqual(["src/a.ts", "a.ts", "src/deep/b.tsx"]);
    expect(["src/a.ts", "a.ts"].filter(glob("*.ts"))).toEqual(["src/a.ts", "a.ts"]);
    expect(() => inside("a/../../b")).toThrow();
    expect(inside("./a//b/../c.ts")).toBe("a/c.ts");
    const began = performance.now();
    expect(await findText(memory({ "a.txt": `${"a".repeat(5000)}!` }), "(a+)+$")).toBe("Nothing was found.");
    expect(performance.now() - began).toBeLessThan(500);
  });
});

describe("a page that carries everything", () => {
  it("puts modules in one script, and refuses what it does not know", () => {
    const code = bundle({ "a.ts": 'import { two as other, one } from "./lib/b.ts";\nglobalThis.bundled = one + other;', "lib/b.ts": "export const one = 1;\nexport function two_() { return 2; }\nexport const two = two_();" }, "a.ts");
    const place: { bundled?: number } = {};
    runInNewContext(code, place);
    expect(place.bundled).toBe(3);
    expect(() => bundle({ "a.ts": 'import x from "elsewhere";' }, "a.ts")).toThrow(/cannot be put in a page/);
    expect(() => bundle({ "a.ts": 'import { x } from "./gone.ts";' }, "a.ts")).toThrow(/not among/);
  });

  it.skipIf(!hasBrowser)("lets a person watch, refuse and allow, with the keyboard", async () => {
    const opened = await openBrowser();
    if (!opened.browser) throw new Error("No browser");
    try {
      const page = await opened.browser.newPage();
      const problems: string[] = [];
      page.on("pageerror", (error) => problems.push(error.message));
      const path = join(root, "demo.html");
      await writeFile(path, codeOf(demo().spec)["demo.html"] ?? "");
      await page.goto(`file://${path}`);
      await page.locator("textarea").press("Control+Enter");
      await page.getByRole("heading", { name: "May edit_file make this change?" }).waitFor();
      await page.getByPlaceholder("Add a word for the agent").fill("Not today");
      await page.getByRole("button", { name: "Refuse" }).click();
      await page.getByText("You said no to edit_file").waitFor();
      await page.getByRole("heading", { name: "May run_command start this?" }).waitFor();
      await page.getByRole("button", { name: "Allow", exact: true }).press("Enter");
      await page.getByText("the agent has read words from outside").waitFor();
      expect(await page.getByRole("button", { name: /until the end/ }).count()).toBe(0);
      await page.getByRole("button", { name: "Stop" }).click();
      await page.locator("#state", { hasText: "Stopped" }).waitFor();
      expect(problems).toEqual([]);
    } finally { await opened.browser.close(); }
  });
});

describe("the server", () => {
  const started: ChildProcess[] = [];
  afterAll(() => { for (const child of started) child.kill("SIGKILL"); });
  const freePort = () => new Promise<number>((resolve) => { const server = createServer().listen(0, "127.0.0.1", () => { const { port } = server.address() as AddressInfo; server.close(() => { resolve(port); }); }); });
  async function start(folder: string, port: number) {
    const child = spawn(process.execPath, ["--no-warnings", "server.ts"], { cwd: folder, env: { PATH: process.env.PATH ?? "", PORT: String(port) }, stdio: ["ignore", "pipe", "pipe"] });
    started.push(child);
    await new Promise<void>((resolve, reject) => { child.stdout.once("data", () => { resolve(); }); child.stderr.once("data", (part: Buffer) => { reject(new Error(part.toString())); }); });
    return child;
  }

  it("takes a stop at any moment, even while it is on its way to the waiting room", async () => {
    // Every save is held until it is let go, so the stop comes after each of them in turn. The seventh is past the last one.
    for (let saves = 0; saves < 8; saves++) {
      const store = memoryStore();
      let held: (() => void)[] | null = [];
      const write: typeof store.write = async (id, saved) => { await new Promise<void>((resolve) => { if (held) held.push(resolve); else resolve(); }); await store.write(id, saved); };
      const service = createService({
        name: "Slow disk", newId: () => "one", store: { ...store, write },
        agent: () => ({ model: scripted([{ use: [{ name: "edit", input: {} }] }]), system: "", tools: [{ name: "edit", description: "Edits.", effect: "write", input: { type: "object" }, run: () => "ok" }] }),
      });
      const post = (path: string, body: unknown) => service.handle(new Request(`http://localhost/api/runs${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
      const soon = () => new Promise((resolve) => { setTimeout(resolve, 5); });
      const started = post("", { goal: "Edit" });
      await soon();
      for (let i = 0; i < saves; i++) { held.shift()?.(); await soon(); }
      expect((await post("/one/stop", {})).status).toBe(200);
      const left = held;
      held = null;
      for (const go of left) go();
      await started;
      await soon();
      expect(await (await service.handle(new Request("http://localhost/api/runs/one"))).json(), `after ${saves} saves`).toMatchObject({ status: "stopped" });
      expect((await store.read("one"))?.state.status, `on the disk, after ${saves} saves`).toBe("stopped");
    }
  });

  it("serves one person on this computer, and goes on after it was killed", async () => {
    const study = await studyDemo("agent", await mkdtemp(join(root, "srv-")));
    const folder = join(study.folder, "code");
    const port = await freePort();
    const base = `http://127.0.0.1:${port}`;
    const first = await start(folder, port);
    const post = (path: string, body: unknown, headers: Record<string, string> = {}) => fetch(`${base}${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

    expect(await (await fetch(base)).text()).toContain("Agent console");
    // A page of somebody else cannot start anything, whatever it pretends.
    expect((await post("/api/runs", { goal: "x" }, { origin: "https://evil.example" })).status).toBe(403);
    expect((await fetch(`${base}/api/runs`, { method: "POST", body: '{"goal":"x"}' })).status).toBe(422);

    const run = await (await post("/api/runs", { goal: "Greet by time of day" })).json() as { id: string };
    const state = async () => await (await fetch(`${base}/api/runs/${run.id}`)).json() as { status: string; waiting: { id: string; name: string }[] };
    const until = async (test: (now: Awaited<ReturnType<typeof state>>) => boolean) => { for (let i = 0; i < 100; i++) { const now = await state(); if (test(now)) return now; await new Promise((resolve) => { setTimeout(resolve, 50); }); } throw new Error("It took too long"); };
    const waiting = await until(({ status }) => status === "waiting");
    expect(waiting.waiting[0]?.name).toBe("edit_file");

    const gone = new Promise((resolve) => { first.once("exit", resolve); });
    first.kill("SIGKILL");
    await gone;
    await start(folder, port);
    // It may have been killed before its last words were on the disk. Then it goes back to the same question by itself.
    expect(await until(({ status }) => status === "waiting")).toMatchObject({ waiting: [{ name: "edit_file" }] });
    // Answers are taken once, so two clicks are one.
    const call = waiting.waiting[0]?.id;
    const twice = await Promise.all([post(`/api/runs/${run.id}/decisions`, { call, allow: true }), post(`/api/runs/${run.id}/decisions`, { call, allow: true })]);
    expect(twice.map(({ status }) => status).sort()).toEqual([200, 409]);
    await until(({ status, waiting: open }) => status === "waiting" && open[0]?.name === "run_command");
    expect((await post(`/api/runs/${run.id}/stop`, {})).status).toBe(200);
    await until(({ status }) => status === "stopped");
    const events = await (await fetch(`${base}/api/runs/${run.id}/events`)).text();
    expect(events.match(/^event: tool\.finished$/gm)?.length).toBeGreaterThan(5);
  });
});
