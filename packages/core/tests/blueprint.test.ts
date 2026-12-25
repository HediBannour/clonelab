import { execFile, spawn } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newState, Run } from "../kits/agent/harness.ts";
import { scripted } from "../kits/agent/scripted.ts";
import type { Contract } from "../kits/api/contract.ts";
import { apiTools, toolNames } from "../kits/product/bridge.ts";
import { type Part, renderBlueprint, writeWhole } from "../src/blueprint.ts";
import { type BlueprintOutcome, demoBlueprint, makeBlueprint, openAny, openBrowser, studyDemo, studyFile } from "../src/node/index.ts";
import { showPage } from "../src/node/labs/page.ts";
import { VARIANTS } from "./helpers/apis.ts";
import { har } from "./helpers/har.ts";
import { strictErrors } from "./helpers/strict.ts";

const probe = await openBrowser();
await probe.browser?.close();
const hasBrowser = probe.browser !== null;

let root: string;
let demo: BlueprintOutcome;
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "clonelab-whole-"));
  demo = await demoBlueprint(join(root, "demo"), { verify: hasBrowser });
});
afterAll(() => rm(root, { recursive: true, force: true }));

const textOf = async (folder: string) => Object.fromEntries(await Promise.all((await readdir(folder, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile() && entry.name !== ".gitignore").map(async (entry): Promise<[string, string]> => {
  const path = join(entry.parentPath, entry.name);
  return [path.slice(folder.length + 1).replaceAll("\\", "/"), await readFile(path, "utf8")];
})));
async function variant(name: string) {
  const path = join(await mkdtemp(join(root, "har-")), "test.har");
  await writeFile(path, JSON.stringify(har(VARIANTS[name] ?? [])));
  const folder = await mkdtemp(join(root, "one-"));
  const [api, agent] = [await studyFile(path, folder), await studyDemo("agent", folder)];
  return { folder, api, agent };
}
const only = (outcome: BlueprintOutcome) => outcome.joined?.categories.flatMap(({ checks }) => checks).filter(({ status }) => status === "partly" || status === "fail").map(({ name }) => name);

describe("a whole product", () => {
  it.runIf(hasBrowser)("joins one study of each kind, and proves that the agent can use the API", () => {
    expect(demo.warnings).toEqual([]);
    expect(demo.parts.map(({ folder, score }) => [folder, score])).toEqual([["interface", 100], ["api", 100], ["agent", 100], ["game", 100], ["sound", 100], ["system", 100]]);
    expect(demo.joined?.score).toBe(100);
    expect(demo.joined?.categories.map(({ label }) => label)).toEqual(["Use", "Consent", "Secrets", "Contract"]);
  });

  it("says what is known, what is not, and in which order to build", async () => {
    const text = await readFile(join(demo.folder, "BLUEPRINT.md"), "utf8");
    for (const part of demo.parts) expect(text).toContain(`\`${part.folder}/`);
    const { unknowns } = JSON.parse(/id="data">(.*)<\/script>/.exec(await readFile(join(demo.folder, "index.html"), "utf8"))?.[1] ?? "") as { unknowns: { question: string }[] };
    expect(unknowns).toHaveLength(demo.unknowns);
    for (const { question } of unknowns) expect(text).toContain(question);
    expect(text.indexOf("**Design system")).toBeLessThan(text.indexOf("**API, in"));
    expect(text).toMatch(/not a finished product/);
  });

  it("passes the strictest types, and the tests of every part, with nothing installed", async () => {
    const files = await textOf(demo.folder);
    const own = Object.fromEntries(Object.entries(files).filter(([path]) => /\.(?:ts|json)$/.test(path) && !path.startsWith("interface/") && path !== "agent/claude.ts" && path !== "package.json" && path !== "blueprint.json"));
    // The real model needs a package that nobody installed here. Everything else is checked.
    own["agent/claude.ts"] = 'import type { Model } from "./harness.ts";\nexport declare function claude(): Model;\n';
    expect(strictErrors(own)).toEqual([]);
    const { stdout } = await promisify(execFile)(process.execPath, ["--test"], { cwd: demo.folder, env: { PATH: process.env.PATH } });
    expect(stdout).toMatch(/^(?:# |ℹ )fail 0$/m);
    expect(Number(/^(?:# |ℹ )pass (\d+)$/m.exec(stdout)?.[1])).toBeGreaterThan(60);
  });

  it("starts, serves its pages, and answers nobody but this computer", async () => {
    const child = spawn(process.execPath, ["product/start.ts"], { cwd: demo.folder, env: { PATH: process.env.PATH, PORT: "0" } });
    try {
      const url = await new Promise<string>((resolve, reject) => {
        child.stdout.on("data", (chunk: Buffer) => { const found = /http:\/\/localhost:\d+\//.exec(chunk.toString()); if (found) resolve(found[0]); });
        child.stderr.on("data", (chunk: Buffer) => { reject(new Error(chunk.toString())); });
      });
      const ask = (path: string, headers: Record<string, string> = {}, init: RequestInit = {}) => fetch(url + path, { ...init, headers });
      const page = await ask("");
      expect(page.headers.get("content-security-policy")).toContain("default-src 'none'");
      for (const path of ["product/product.html", "game/game.html", "sound/sounds.html", "system/system.html", "api/explorer.html", "agent/"]) expect((await ask(path)).status, path).toBe(200);
      for (const path of ["blueprint.json", "api/spec.json", "product/start.ts", "../package.json", "%2e%2e/package.json"]) expect((await ask(path)).status, path).toBe(404);
      const { tools } = await (await ask("agent/api/agent")).json() as { tools: { name: string }[] };
      expect(tools.map(({ name }) => name)).toEqual(expect.arrayContaining(["read_file", "list_projects", "create_project"]));
      expect((await ask("v1/projects")).status).toBe(401);
      expect((await ask("v1/projects", { authorization: "Bearer demo" })).status).toBe(200);
      expect((await ask("agent/api/runs", { origin: "https://evil.example", "content-type": "application/json" }, { method: "POST", body: '{"goal":"x"}' })).status).toBe(403);
      expect((await ask("", { origin: "null" })).status).toBe(403);
    } finally {
      // The one started above.
      child.kill();
    }
  });

  it("starts all the same when its port is taken, and each part says so in plain words", async () => {
    const holder = createServer();
    // Another program may be there already. That does as well.
    await new Promise<void>((resolve) => { holder.once("error", () => { resolve(); }).listen(8080, "127.0.0.1", () => { resolve(); }); });
    const child = spawn(process.execPath, ["product/start.ts"], { cwd: demo.folder, env: { PATH: process.env.PATH } });
    try {
      const url = await new Promise<string>((resolve, reject) => {
        child.stdout.on("data", (chunk: Buffer) => { const found = /http:\/\/localhost:\d+\//.exec(chunk.toString()); if (found) resolve(found[0]); });
        child.stderr.on("data", (chunk: Buffer) => { reject(new Error(chunk.toString())); });
      });
      expect(url).not.toContain(":8080");
      expect((await fetch(url)).status).toBe(200);
      const { port } = new URL(url);
      for (const file of ["api/server.ts", "agent/server.ts", "game/serve.ts"]) {
        const failed = await promisify(execFile)(process.execPath, ["--no-warnings", file], { cwd: demo.folder, env: { PATH: process.env.PATH, PORT: port }, timeout: 30_000 }).catch((error: unknown) => error);
        expect(failed, file).toMatchObject({ code: 1, stderr: `Port ${port} is taken by another program. Set PORT to another number.\n` });
      }
    } finally {
      child.kill();
      holder.close();
    }
  });

  it.runIf(hasBrowser)("runs in one page too: a person says yes, and the API holds one more", async () => {
    const shown = await showPage(await readFile(join(demo.folder, "product", "product.html"), "utf8"), {}, async (page) => {
      await page.locator("form.compose button[type=submit]").click();
      await page.locator(".gate button.main").click();
      await page.locator("#state").filter({ hasText: "Done" }).waitFor({ timeout: 15_000 });
      return page.locator(".road summary .mono:nth-child(2)").allTextContents();
    });
    expect(shown?.errors).toEqual([]);
    expect(shown?.result).toEqual(["list_projects", "create_project", "list_projects"]);
  });

  it.each(Object.keys(VARIANTS))("joins an API with %s", async (name) => {
    const { folder } = await variant(name);
    const outcome = await makeBlueprint(folder, [], { name });
    // One address for every question: there is no route to make a tool of, and it says so.
    expect(outcome.warnings).toEqual(name === "GraphQL" ? [expect.stringContaining("GraphQL")] : []);
    expect(outcome.joined?.score).toBe(name === "GraphQL" ? undefined : 100);
    const { "agent/claude.ts": _, ...files } = await textOf(outcome.folder);
    expect(strictErrors({ ...Object.fromEntries(Object.entries(files).filter(([path]) => path.endsWith(".ts") || path.endsWith("spec.json"))), "agent/claude.ts": 'import type { Model } from "./harness.ts";\nexport declare function claude(): Model;\n' })).toEqual([]);
  });

  it.runIf(hasBrowser)("shows an API at work in a page, whatever its habits", async () => {
    for (const name of Object.keys(VARIANTS)) {
      const { api } = await variant(name);
      const shown = await showPage(await readFile(join(api.folder, "code", "explorer.html"), "utf8"), {}, async (page) => {
        await page.locator("[data-send]").click();
        await page.locator("[data-status]").filter({ hasText: /^\d{3}, / }).waitFor({ timeout: 5000 });
        const status = await page.locator("[data-status]").textContent();
        await page.locator("[data-all]").click();
        await page.locator("[data-verdict]").filter({ hasText: /check/ }).waitFor({ timeout: 15_000 });
        return { status, verdict: await page.locator("[data-verdict]").textContent() };
      });
      expect(shown?.errors, name).toEqual([]);
      expect(shown?.result.status, name).toMatch(/^20\d, /);
      expect(shown?.result.verdict, name).toMatch(/^All \d+ checks hold/);
    }
  });
});

describe("the joint, spoiled on purpose", () => {
  it.runIf(hasBrowser)("notices an agent that no longer asks", async () => {
    const { folder, agent } = await variant("numbers as ids, pages by number, a key in a header");
    const path = join(agent.folder, "code", "agent.ts");
    await writeFile(path, (await readFile(path, "utf8")).replace('write: "ask"', 'write: "allow"'));
    const outcome = await makeBlueprint(folder, [], { verify: true });
    expect(outcome.parts.find(({ kind }) => kind === "agent")?.score).toBeLessThan(100);
    expect(only(outcome)).toContain("Asks before a change");
  });

  it.runIf(hasBrowser)("notices an API that forgets its contract, and never runs changed code outside a browser", async () => {
    const { folder, api } = await variant("numbers as ids, pages by number, a key in a header");
    const path = join(api.folder, "code", "api.ts");
    await writeFile(path, `${(await readFile(path, "utf8")).replace("status: 201", "status: 200")}\nif (typeof process !== "undefined") throw new Error("This ran in Node");\n`);
    const outcome = await makeBlueprint(folder, []);
    expect(outcome.warnings).toEqual([]);
    expect(only(outcome)).toContain("Keeps the contract");
  });
});

describe("the bridge", () => {
  const contract: Contract = {
    auth: { kind: "bearer", header: "authorization" }, resources: [], links: [], jobs: [], errors: { schema: null, statuses: [] }, headers: { idempotency: "idempotency-key" },
    operations: [
      { id: "readFile", method: "GET", path: "/files/{fileId}", kind: "read", graphql: null, resource: null, at: "", signedIn: true, params: [{ name: "fileId", in: "path", schema: { type: "string" } }, { name: "part", in: "query", schema: { type: "integer" } }], body: null, answers: [], page: null, stream: null },
      { id: "sendNote", method: "POST", path: "/files/{id}/notes", kind: "create", graphql: null, resource: null, at: "", signedIn: true, params: [{ name: "id", in: "path", schema: { type: "string" } }], body: { type: "application/json", schema: { type: "object", properties: { id: { type: "string" }, text: { type: "string" } }, required: ["id"] } }, answers: [], page: null, stream: null },
    ],
  };
  const answering = (seen: Request[], answer: () => Response = () => Response.json({ ok: true })) => apiTools({ contract, token: "hidden-token", taken: ["read_file"], send: (request) => { seen.push(request); return Promise.resolve(answer()); } });
  const context = { signal: new AbortController().signal, note: () => undefined, said: "", outside: () => undefined };

  it("gives each route a name of its own, and keeps fields apart that share one", async () => {
    expect([...toolNames(contract, ["read_file"]).values()]).toEqual(["api_read_file", "send_note"]);
    const seen: Request[] = [];
    const [read, send] = answering(seen);
    await read?.run({ fileId: "a/../b", part: 2 }, context);
    await send?.run({ id: "f1", body: { id: "n1", text: "Hello" } }, context);
    expect(seen.map(({ method, url }) => `${method} ${url}`)).toEqual(["GET http://api.invalid/files/a%2F..%2Fb?part=2", "POST http://api.invalid/files/f1/notes"]);
    expect(await seen[1]?.json()).toEqual({ id: "n1", text: "Hello" });
    expect(seen[1]?.headers.get("idempotency-key")).toMatch(/^[0-9a-f-]{36}$/);
    expect([read?.effect, read?.outside, send?.effect]).toEqual(["read", true, "write"]);
  });

  it("tells the agent why the API refused, without the credential", async () => {
    const tools = answering([], () => Response.json({ error: { message: "There is no such file." } }, { status: 404 }));
    const run = new Run({ model: scripted([{ use: [{ name: "api_read_file", input: { fileId: "x" } }] }]), tools, system: "" }, newState("t", "Look"));
    for await (const event of run.go()) void event;
    const all = JSON.stringify(run.state);
    expect(all).toContain("The API refused with 404: There is no such file.");
    expect(all).not.toContain("hidden-token");
  });
});

describe("what it refuses", () => {
  it("says what to do when there is nothing, and what a blueprint is when one is opened as a study", async () => {
    await expect(makeBlueprint(join(root, "nothing"), [])).rejects.toMatchObject({ hint: expect.stringContaining("clonelab demo all") });
    await expect(openAny(join(root, "demo"), demo.id)).rejects.toMatchObject({ message: expect.stringContaining("blueprint") });
  });

  it("lets no name out of its place", () => {
    const part: Part = { id: "x", kind: "game", title: "Game", about: "a|b</script><img src=x>", folder: "game", page: "game.html", start: null, facts: [], score: null, tally: null, unknowns: [{ question: "</script><script>alert(1)</script>", find: "x\ny" }] };
    const files = Object.fromEntries(writeWhole({ name: "</script><b>", parts: [part] }).map(({ path, content }) => [path, content]));
    expect(files["index.html"]).not.toMatch(/<\/script><b>|<img src=x>|<script>alert/);
    expect(files["product/start.ts"]).not.toContain("createBackend");
    expect(strictErrors({ "product/start.ts": files["product/start.ts"] ?? "", "product/serve.ts": files["product/serve.ts"] ?? "" })).toEqual([]);
    expect(renderBlueprint({ name: "x", parts: [part] })).toContain("a\\|b");
  });
});
