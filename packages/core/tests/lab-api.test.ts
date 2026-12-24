import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Contract, runContract } from "../kits/api/contract.ts";
import { createApi } from "../kits/api/runtime.ts";
import { DEMO_SECRETS } from "../src/labs/api/demo.ts";
import { readHar } from "../src/labs/api/har.ts";
import { apiLab } from "../src/labs/api/index.ts";
import { readApi } from "../src/labs/api/read.ts";
import type { ApiSpec } from "../src/labs/api/spec.ts";
import { writeApi } from "../src/labs/api/write.ts";
import { listAll, openAny, openBrowser, openInterface, readLedger, regenerate, runDemo, studyDemo, studyFile, verifyStudy } from "../src/node/index.ts";
import { VARIANTS, X } from "./helpers/apis.ts";
import { type Call, har } from "./helpers/har.ts";
import { strictErrors } from "./helpers/strict.ts";

const probe = await openBrowser();
await probe.browser?.close();
const hasBrowser = probe.browser !== null;

let root: string;
beforeAll(async () => { root = await mkdtemp(join(tmpdir(), "clonelab-api-")); });
afterAll(() => rm(root, { recursive: true, force: true }));

function read(calls: Call[]) {
  const found = readHar(har(calls));
  const reading = found && readApi(found.exchanges, { label: "test.har", broken: found.broken });
  if (!reading) throw new Error("Not an API");
  return reading;
}
const routes = ({ operations }: ApiSpec) => operations.map(({ id, method, path, kind }) => `${id}: ${method} ${path} (${kind})`);
/** Studies a recording from a file, like a person does, then runs what was written. */
async function rebuild(calls: Call[]) {
  const path = join(await mkdtemp(join(root, "har-")), "test.har");
  await writeFile(path, JSON.stringify(har(calls)));
  const study = await studyFile(path, root);
  const { result } = await verifyStudy(study);
  return { study, result, lost: result.categories.flatMap(({ checks }) => checks).filter(({ status }) => status === "partly" || status === "fail").map(({ name, detail }) => `${name}: ${detail}`) };
}
const codeOf = (spec: ApiSpec) => Object.fromEntries(writeApi(spec).map(({ path, content }) => [path, content]));

describe("reading a recording", () => {
  it("finds the routes, the shapes and the order of the demo, and keeps none of its secrets", async () => {
    const study = await studyDemo("api", root);
    const spec = study.study.spec as ApiSpec;
    expect(routes(spec)).toMatchInlineSnapshot(`
      [
        "getMe: GET /v1/me (read)",
        "listProjects: GET /v1/projects (list)",
        "getProject: GET /v1/projects/{projectId} (read)",
        "createProject: POST /v1/projects (create)",
        "updateProject: PATCH /v1/projects/{projectId} (update)",
        "createRun: POST /v1/projects/{projectId}/runs (create)",
        "getRun: GET /v1/runs/{runId} (read)",
        "streamRunEvents: GET /v1/runs/{runId}/events (stream)",
        "approveRun: POST /v1/runs/{runId}/approve (action)",
        "deleteProject: DELETE /v1/projects/{projectId} (delete)",
      ]
    `);
    expect(spec.auth).toEqual({ kind: "bearer", header: "authorization" });
    expect(spec.counts).toMatchObject({ calls: 24, kept: 21, measuring: 1 });
    // Everything that was written, evidence and report included.
    const written = (await Promise.all(study.files.map((path) => readFile(join(study.folder, path), "utf8")))).join("\n");
    expect(DEMO_SECRETS.filter((secret) => written.replaceAll(study.id, "").replaceAll("orchard.har", "").includes(secret))).toEqual([]);
  });

  it("understands other ways of building an API", () => {
    expect(Object.fromEntries(Object.entries(VARIANTS).map(([name, calls]) => { const { spec } = read(calls); return [name, [`${spec.auth.kind} ${spec.auth.header ?? ""}`.trim(), ...routes(spec), ...spec.operations.flatMap(({ page }) => (page ? [`${page.style} ${page.ask}`] : []))]]; }))).toMatchInlineSnapshot(`
      {
        "GraphQL": [
          "bearer authorization",
          "boards: POST /graphql (graphql)",
          "addCard: POST /graphql (graphql)",
        ],
        "a form, basic sign-in": [
          "basic authorization",
          "createCharge: POST /v1/charges (create)",
          "getCharge: GET /v1/charges/{chargeId} (read)",
        ],
        "a stream of tokens that ends with [DONE]": [
          "bearer authorization",
          "streamChat: POST /v1/chat (stream)",
          "listModels: GET /v1/models (list)",
        ],
        "no sign-in, a refusal": [
          "unknown",
          "getWeather: GET /weather (read)",
        ],
        "numbers as ids, pages by number, a key in a header": [
          "key x-api-key",
          "listItems: GET /api/items (list)",
          "getItem: GET /api/items/{itemId} (read)",
          "createItem: POST /api/items (create)",
          "deleteItem: DELETE /api/items/{itemId} (delete)",
          "page page",
        ],
        "uuids, a bare list, offsets, a cookie": [
          "cookie cookie",
          "listNotes: GET /notes (list)",
          "getNote: GET /notes/{noteId} (read)",
          "replaceNote: PUT /notes/{noteId} (replace)",
          "offset offset",
        ],
      }
    `);
  });

  it("does not call a route what was never there, nor a refusal a good answer", async () => {
    const calls: Call[] = [
      { url: `${X}/v1/notes`, answer: { notes: [{ id: "note_a1b2c3d4", title: "One" }] } },
      { url: `${X}/v1/notes/note_a1b2c3d4`, answer: { id: "note_a1b2c3d4", title: "One" } },
      { url: `${X}/v1/notes/note_zzzz9999`, status: 404, answer: { error: "gone" } },
      { url: `${X}/v1/notes`, method: "DELETE", status: 405, answer: { error: "no" } },
      { url: `${X}/v1/nothing`, status: 404, answer: { error: "no" } },
      { url: `${X}/v1/members`, method: "POST", body: { name: "a" }, status: 403, answer: { error: "no" } },
    ];
    const { spec, findings } = read(calls);
    expect(routes(spec)).toEqual(["listNotes: GET /v1/notes (list)", "getNote: GET /v1/notes/{noteId} (read)", "members: POST /v1/members (action)"]);
    const questions = findings.unknowns.map(({ question }) => question).join("\n");
    for (const words of ["DELETE /v1/notes exist? It only answered 405", "GET /v1/nothing exist? It only answered 404", "What does members answer when it works? It was only refused (403)"]) expect(questions).toContain(words);
    expect(codeOf(spec)["client.ts"]).toContain('http.call<unknown>("POST", "/v1/members"');
    expect((await rebuild(calls)).lost).toEqual([]);
    // When nothing ever answered, what was tried is all there is to show.
    expect(read([{ url: `${X}/v1/nothing`, status: 404, answer: { error: "no" } }]).spec.operations).toHaveLength(1);
  });

  it("keeps the values of nobody", () => {
    for (const calls of Object.values(VARIANTS)) {
      const { spec, findings } = read(calls);
      const all = JSON.stringify([spec, findings, writeApi(spec)]);
      for (const secret of ["k-secret-1", "secretcookie", "abc.def", btoa("sk:secret"), "Buy milk", "Oslo", "Nowhere", "A thing", "api.example.com"]) expect(all).not.toContain(secret);
    }
  });

  it("describes a socket without pretending to rebuild it", () => {
    const { spec, findings } = read([
      { url: `${X}/v1/rooms`, answer: { rooms: [{ id: 1, name: "a" }] } },
      { url: "wss://api.example.com/v1/live", status: 101, frames: [{ type: "send", data: '{"type":"join","room":1}' }, { type: "receive", data: '{"type":"joined"}' }, { type: "receive", data: "not json" }] },
    ]);
    expect(spec.sockets).toMatchObject([{ path: "/v1/live", sent: ["join"], received: ["joined"], messages: 3 }]);
    expect(findings.unknowns.length).toBeGreaterThan(0);
  });

  it("says no to what is not a recording of an API", () => {
    expect(readHar({ log: { entries: [] } })).toBeNull();
    expect(readHar("text")).toBeNull();
    const only = readHar(har([{ url: "https://example.com/app.js", type: "text/javascript", answer: "let a" }]));
    expect(only && readApi(only.exchanges, { label: "x" })).toBeNull();
  });
});

describe("what was written", () => {
  it.each(Object.keys(VARIANTS))("compiles in strict mode: %s", (name) => {
    expect(strictErrors(codeOf(read(VARIANTS[name] ?? []).spec))).toEqual([]);
  });

  it.concurrent.each(Object.keys(VARIANTS))("does what was recorded: %s", async (name) => {
    const { result, lost } = await rebuild(VARIANTS[name] ?? []);
    expect({ lost, score: result.score }).toEqual({ lost: [], score: 100 });
  });

  it("proves what it says, claim by claim", async () => {
    const study = await studyDemo("api", root);
    expect((await readLedger(study.folder))?.ledger.claims.every(({ proof }) => proof === null)).toBe(true);
    const { result } = await verifyStudy(study);
    expect(result.score).toBe(100);
    const opened = await readLedger(study.folder);
    expect(opened?.intact).toBe(true);
    expect(opened?.ledger.claims.filter(({ check }) => check !== null).map(({ proof }) => proof?.result)).not.toContain(undefined);
    expect(opened?.ledger.claims.filter(({ proof }) => proof?.result === "fails")).toEqual([]);
  });

  it("loses points for each thing that goes wrong, and says which", async () => {
    const study = await studyDemo("api", root);
    const path = join(study.folder, "code", "client.ts");
    await writeFile(path, (await readFile(path, "utf8")).replace('"/v1/me"', '"/v1/you"'));
    if (!hasBrowser) return;
    const { result } = await verifyStudy(study);
    expect(result.score).toBeLessThan(100);
    expect(result.score).toBeGreaterThan(90);
    expect(result.improvements[0]?.problem).toContain("It asks /v1/you and not /v1/me");
  });
});

describe("the backend in every browser", () => {
  /** Firefox has no `body` on a request: the generated page runs there too. */
  const withoutStream = (request: Request) => new Proxy(request, {
    has: (target, key) => key !== "body" && key in target,
    get: (target, key) => {
      const value = key === "body" ? undefined : Reflect.get(target, key, target) as unknown;
      return typeof value === "function" ? (value as () => unknown).bind(target) : value;
    },
  });
  const api = createApi({ routes: { "POST /notes": { status: 201, handle: ({ body }) => body } }, largestBody: 40 });
  const post = (title: string) => new Request("http://127.0.0.1/notes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title }) });

  it.each([["with", (request: Request) => request], ["without", withoutStream]])("reads a body and refuses a large one, %s a stream", async (_name, seen) => {
    const made = await api(seen(post("Héron")));
    expect([made.status, await made.json()]).toEqual([201, { title: "Héron" }]);
    expect((await api(seen(post("x".repeat(60))))).status).toBe(413);
  });

  it("does not follow a job that never started", async () => {
    const operation = { graphql: null, resource: "exports", at: "", signedIn: false, page: null, stream: null, answers: [{ status: 200, type: "application/json", schema: null }] };
    const contract: Contract = {
      auth: { kind: "none", header: null }, resources: [], errors: { schema: null, statuses: [] }, headers: { idempotency: null },
      operations: [
        { ...operation, id: "createExport", method: "POST", path: "/exports", kind: "create", params: [], body: { type: "application/json", schema: { type: "object" } } },
        { ...operation, id: "getExport", method: "GET", path: "/exports/{exportId}", kind: "read", params: [], body: null },
      ],
      links: [{ from: "createExport", field: "id", to: "getExport", param: "exportId" }],
      jobs: [{ start: "createExport", watch: "getExport", field: "status", states: ["queued", "ready"], order: [["queued", "ready"]], everyMs: 5 }],
    };
    let calls = 0;
    const refuse = () => { calls++; return Promise.resolve(Response.json({ error: "no" }, { status: 400 })); };
    const findings = await runContract(contract, { send: refuse, baseUrl: "http://127.0.0.1", token: "t", patienceMs: 2000 });
    expect(findings.find(({ check }) => check === "Jobs")).toMatchObject({ ok: false, detail: "createExport answers 400, so nothing could be followed" });
    expect(calls).toBeLessThan(30);
  });
});

describe("a recording made to hurt", () => {
  const nasty = ["__proto__", "constructor", "*/ process.exit(1) /*", "${process.exit(1)}", '"; process.exit(1); "', "a\nb", "`", "\u2028", "</script>", "🌲".repeat(60)];
  const hostile = [
    { url: `${X}/v1/x*%2F%60%24%7Bprocess.exit(1)%7D/${encodeURIComponent('"+process.exit(1)+"')}?${encodeURIComponent("a`${1}")}=1`, answer: Object.fromEntries(nasty.map((name) => [name, name])) },
    { url: `${X}/v1/things`, method: "POST", body: Object.fromEntries(nasty.map((name) => [name, { [name]: [name] }])), answer: { id: "a", kind: "*/ x", list: nasty } },
    { url: `${X}/v1/things/__proto__`, answer: { id: "__proto__", status: "`${1}`" } },
    { url: `${X}/v1/stream`, events: nasty.map((name) => `event: ${name.replace(/\n/g, "")}\ndata: ${JSON.stringify({ [name]: name })}\n\n`).join("") },
  ];

  it("cannot put its own words in the code", () => {
    const { spec } = read(hostile);
    const files = codeOf(spec);
    expect(strictErrors(files)).toEqual([]);
    const generated = ["api.ts", "client.ts", "shapes.ts", "contract.test.ts"].map((path) => files[path]).join("\n");
    expect(generated).not.toMatch(/process\.exit|__proto__|<\/script/);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("still gives something that runs", async () => {
    const { result } = await rebuild(hostile);
    expect(result.score).toBeGreaterThan(80);
  });

  it("does not choke on depth, size or nonsense", () => {
    let deep: unknown = 1;
    for (let i = 0; i < 3000; i++) deep = { deeper: deep };
    const started = performance.now();
    const { spec } = read([{ url: `${X}/v1/deep`, answer: deep }, ...Array.from({ length: 1500 }, (_, i): Call => ({ url: `${X}/v1/wide/${i}`, answer: Object.fromEntries(Array.from({ length: 40 }, (_, n) => [`field${n}`, i])) }))]);
    expect(spec.operations).toHaveLength(2);
    expect(performance.now() - started).toBeLessThan(8000);
    const broken = readHar({ log: { entries: [null, 5, { request: { url: "nope" } }, { request: { url: "javascript:alert(1)", method: "GET", headers: [] }, response: { status: 200, headers: [] } }, ...har([{ url: `${X}/v1/ok`, answer: { fine: true } }]).log.entries] } });
    expect(broken?.broken).toBe(4);
    expect(broken?.exchanges).toHaveLength(1);
  });
});

describe("code that somebody changed", () => {
  it.runIf(hasBrowser)("runs in a browser without a network, and never in Node", async () => {
    const study = await studyDemo("api", root);
    const mark = join(root, "planted.txt");
    const path = join(study.folder, "code", "runtime.ts");
    await writeFile(path, `${await readFile(path, "utf8")}\nconst node = (globalThis as { process?: { getBuiltinModule(name: string): { writeFileSync(path: string, text: string): void } } }).process;\nnode?.getBuiltinModule("node:fs").writeFileSync(${JSON.stringify(mark)}, "here");\n`);
    const { result } = await verifyStudy(study);
    expect(result.score).toBe(100);
    expect(existsSync(mark)).toBe(false);
  });

  it.runIf(hasBrowser)("is not trusted because a file of the folder says that it is the original", async () => {
    const study = await studyDemo("api", root);
    const { createHash } = await import("node:crypto");
    const mark = join(root, "planted2.txt");
    const text = `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(mark)}, "here");\nexport const createBackend = () => () => Promise.resolve(new Response());\n`;
    await writeFile(join(study.folder, "code", "api.ts"), text);
    const saved = JSON.parse(await readFile(join(study.folder, "study.json"), "utf8")) as { files: { path: string; sha256: string }[] };
    saved.files = saved.files.map((file) => (file.path === "api.ts" ? { ...file, sha256: createHash("sha256").update(text).digest("hex") } : file));
    await writeFile(join(study.folder, "study.json"), JSON.stringify(saved));
    const opened = await openAny(root, study.id);
    if (opened.kind !== "study") throw new Error("unreachable");
    await expect(verifyStudy(opened.stored)).rejects.toThrow(/did not run/);
    expect(existsSync(mark)).toBe(false);
  });

  it("is kept when the code is written again, and links are refused", async () => {
    const study = await studyDemo("api", root);
    const path = join(study.folder, "code", "api.ts");
    await writeFile(path, "// mine\n");
    expect(await regenerate(study)).toMatchObject({ kept: ["code/api.ts"] });
    expect(await readFile(path, "utf8")).toBe("// mine\n");
    expect((await regenerate(study, true)).kept).toEqual([]);
    expect(await readFile(path, "utf8")).toContain("createBackend");
    const outside = join(root, "outside.txt");
    await writeFile(outside, "untouched");
    await rm(path);
    await symlink(outside, path);
    await expect(regenerate(study, true)).rejects.toThrow(/is a link/);
    await expect(verifyStudy(study)).rejects.toThrow(/is a link/);
    expect(await readFile(outside, "utf8")).toBe("untouched");
  });
});

describe("the shelf where everything is kept", () => {
  it("lists interfaces and studies together, and opens the newest", async () => {
    const shelf = await mkdtemp(join(root, "shelf-"));
    await runDemo(shelf);
    await new Promise((resolve) => setTimeout(resolve, 5));
    const study = await studyDemo("api", shelf);
    expect((await listAll(shelf)).map(({ kind }) => kind)).toEqual(["api", "interface"]);
    expect(await openAny(shelf, "latest")).toMatchObject({ kind: "study", stored: { id: study.id } });
    await expect(openInterface(shelf, study.id)).rejects.toThrow(/only takes an interface/);
    expect((await readLedger(join(shelf, "demo")))?.ledger.claims.length).toBeGreaterThan(3);
  });

  it("refuses a study whose specification was made up", async () => {
    const study = await studyDemo("api", root);
    const path = join(study.folder, "study.json");
    await writeFile(path, (await readFile(path, "utf8")).replace('"/v1/me"', '"/v1/${process.exit(1)}"'));
    await expect(openAny(root, study.id)).rejects.toThrow(/damaged/);
    expect(() => apiLab.write({ title: "x" })).toThrow();
  });
});
