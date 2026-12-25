import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { CLEAN_ROOM_NOTICE, emptyMotion, EXAMPLES, MAX_ITEM_BYTES, type PublicItem, publicItemSchema } from "@clonelab/core";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getPlatformProxy } from "wrangler";
import project from "../../../clonelab.config.json" with { type: "json" };
import worker, { type Env } from "../src/index.ts";
import { allow, network, PER_DAY, PER_VISITOR_HOUR } from "../src/rate-limit.ts";

const root = new URL("../", import.meta.url);
let env: Env;
let dispose: () => Promise<void>;

beforeAll(async () => {
  // The real D1 engine, in memory, with the real migrations.
  const proxy = await getPlatformProxy<Env & Record<string, unknown>>({ configPath: fileURLToPath(new URL("wrangler.toml", root)), persist: false, remoteBindings: false });
  env = proxy.env;
  dispose = proxy.dispose;
  for (const name of (await readdir(new URL("migrations/", root))).sort()) {
    const sql = (await readFile(new URL(`migrations/${name}`, root), "utf8")).replace(/--.*$/gm, "");
    for (const statement of sql.split(";").map((part) => part.trim()).filter(Boolean)) await env.DB.prepare(statement).run();
  }
});
afterAll(() => dispose());
beforeEach(async () => { await env.DB.batch(["items", "rate_limits", "salts"].map((table) => env.DB.prepare(`DELETE FROM ${table}`))); });

const spec = EXAMPLES[1]!.spec;
const { storyboard: _storyboard, ...motion } = emptyMotion();
const item = (over: Partial<PublicItem> = {}): PublicItem => publicItemSchema.parse({
  title: "A drawer", source: "video", notice: CLEAN_ROOM_NOTICE, license: "MIT", pattern: spec.pattern, spec,
  tokens: { colors: [], contrast: [], spacing: [], radii: [], borders: [], shadows: [], breakpoints: [] }, sections: [], motion, ...over,
});
const ask = async (path: string, init: RequestInit = {}, using = env) => {
  const response = await worker.fetch(new Request(`https://api.test${path}`, init), using);
  return { status: response.status, headers: response.headers, body: await response.json() as Record<string, unknown> & { id: string; items: { id: string; title: string }[]; next: string | null; error: string } };
};
const post = (body: unknown, { ip = "203.0.113.7", headers = {}, using = env }: { ip?: string; headers?: Record<string, string>; using?: Env } = {}) =>
  ask("/api/items", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": ip, ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) }, using);
const open = (): Env => ({ ...env, AUTO_APPROVE: "true" });

describe("gallery", () => {
  it("keeps a new item out of sight until someone approves it", async () => {
    const sent = await post(item());
    expect(sent).toMatchObject({ status: 201, body: { status: "pending" } });
    expect((await ask("/api/items")).body.items).toEqual([]);
    expect((await ask(`/api/items/${sent.body.id}`)).status).toBe(404);

    await env.DB.prepare("UPDATE items SET status = 'approved' WHERE id = ?").bind(sent.body.id).run();
    expect((await ask("/api/items")).body.items).toEqual([{ id: sent.body.id, title: "A drawer", source: "video", pattern: "spring-drawer", createdAt: expect.any(String) }]);
    const { id, createdAt, ...rest } = (await ask(`/api/items/${sent.body.id}`)).body;
    expect([id, typeof createdAt]).toEqual([sent.body.id, "string"]);
    expect(rest).toEqual(item());
  });

  it("does not store the same item twice", async () => {
    const [first, second] = [await post(item()), await post(item())];
    expect([first.status, second.status]).toEqual([201, 200]);
    expect(second.body.id).toBe(first.body.id);
  });

  it("goes through long lists page by page, without a gap or a repeat", async () => {
    await env.DB.batch(Array.from({ length: 60 }, (_, i) => env.DB.prepare("INSERT INTO items (id, title, source, pattern, status, fingerprint, data, created_at) VALUES (?, ?, 'url', 'layout', 'approved', ?, '{}', ?)").bind(String(i).padStart(12, "0"), `Item ${i}`, `f${i}`, `2026-01-01T00:00:${String(Math.floor(i / 7)).padStart(2, "0")}.000Z`)));
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const { body }: Awaited<ReturnType<typeof ask>> = await ask(`/api/items${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
      seen.push(...body.items.map((one) => one.id));
      cursor = body.next;
    } while (cursor);
    expect(seen).toEqual(Array.from({ length: 60 }, (_, i) => String(59 - i).padStart(12, "0")));
    expect((await ask("/api/items?cursor=' OR 1=1 --")).status).toBe(400);
  });
});

describe("what is refused", () => {
  it("rejects anything that is not exactly an item", async () => {
    const cases: [unknown, number][] = [
      ["{", 400], [{}, 422], [{ ...item(), code: "alert(1)" }, 422], [{ ...item(), title: "x" }, 422], [{ ...item(), license: "GPL" }, 422],
      [{ ...item(), spec: { ...spec, name: "</script><script>" } }, 422],
      [{ ...item(), sections: [{ kind: "hero", tag: "acme-hero", role: null, rect: { x: 0, y: 0, width: 1, height: 1 }, layout: "single", columns: 1, items: 0, align: "start", gap: 0, textLength: 0, headings: 0, controls: 0, media: 0 }] }, 422],
      [{ ...item(), motion: { ...motion, transitions: [{ trigger: "loops", properties: ["buy-now"], durationMs: 1, delayMs: 0, easing: "ease", count: 1 }] } }, 422],
      [{ ...item(), title: "Drawer by ada@lovelace.example" }, 422], [{ ...item(), title: "Found in /home/ada/project" }, 422],
      ["x".repeat(MAX_ITEM_BYTES + 1), 413],
    ];
    for (const [i, [body, status]] of cases.entries()) expect((await post(body, { ip: `198.51.100.${i}` })).status).toBe(status);
    expect((await post(item(), { headers: { "content-type": "text/plain" } })).status).toBe(415);
    expect(await env.DB.prepare("SELECT count(*) AS n FROM items").first("n")).toBe(0);
  });

  it("does not trust the announced size", async () => {
    const stream = new ReadableStream({ start(c) { for (let i = 0; i < 30; i++) c.enqueue(new Uint8Array(10_000).fill(32)); c.close(); } });
    const response = await worker.fetch(new Request("https://api.test/api/items", { method: "POST", headers: { "content-type": "application/json" }, body: stream, duplex: "half" } as RequestInit), env);
    expect(response.status).toBe(413);
  });

  it("answers other methods and paths, and never shows an internal error", async () => {
    expect((await ask("/api/items", { method: "DELETE" })).status).toBe(405);
    expect((await worker.fetch(new Request("https://api.test/api/items", { method: "HEAD" }), env)).status).toBe(200);
    expect((await ask("/api/items", { method: "OPTIONS" })).headers.get("access-control-allow-origin")).toBeNull();
    expect((await ask("/nothing")).status).toBe(404);
    expect((await ask("/api/items/..%2f..%2f")).status).toBe(404);
    const broken = await ask("/api/items", {}, { DB: { prepare() { throw new Error("secret table name"); } } } as unknown as Env);
    expect(broken).toMatchObject({ status: 500, body: { error: "Something went wrong. Try again later." } });
  });

  it("lets the pages of the site read, and nobody write from a browser", async () => {
    const from = async (origin: string, path = "/api/items", using = env) => (await ask(path, { headers: { origin } }, using)).headers;
    const also = { ...env, ALSO_READABLE_FROM: "https://one.test  https://two.test/" };
    for (const origin of [project.siteUrl, "https://one.test", "https://two.test"]) for (const path of ["/api/items", "/api/items/000000000000"]) {
      expect((await from(origin, path, also)).get("access-control-allow-origin")).toBe(origin);
    }
    for (const origin of ["https://evil.test", "null", `${project.siteUrl}.evil.test`, "http://one.test", "https://sub.one.test"]) {
      const headers = await from(origin, "/api/items", also);
      expect([headers.get("access-control-allow-origin"), headers.get("vary")]).toEqual([null, "origin"]);
    }
    expect((await from("https://one.test", "/api/items", { ...env, ALSO_READABLE_FROM: "" })).get("access-control-allow-origin")).toBeNull();
    expect((await post(item(), { using: open(), headers: { origin: project.siteUrl } })).headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("limits", () => {
  it("slows one visitor down without stopping the others, and stores no address", async () => {
    for (let i = 0; i < PER_VISITOR_HOUR; i++) expect((await post(item({ title: `Drawer ${i}` }))).status).toBe(201);
    const refused = await post(item({ title: "One more" }));
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("3600");
    expect((await post(item({ title: "Someone else" }), { ip: "198.51.100.1" })).status).toBe(201);
    const everything = JSON.stringify(await Promise.all(["items", "rate_limits", "salts"].map((table) => env.DB.prepare(`SELECT * FROM ${table}`).all().then((r) => r.results))));
    expect(everything).not.toMatch(/203\.0\.113|198\.51\.100/);
  });

  it("holds when everything arrives at once", async () => {
    const now = new Date("2026-03-01T10:00:00Z");
    const count = async (answers: Promise<boolean>[]) => (await Promise.all(answers)).filter(Boolean).length;
    expect(await count(Array.from({ length: 60 }, () => allow(env.DB, "192.0.2.1", now)))).toBe(PER_VISITOR_HOUR);
    // What was refused does not eat into the share of the others.
    expect(await env.DB.prepare("SELECT hits FROM rate_limits WHERE bucket = 'all'").first("hits")).toBe(PER_VISITOR_HOUR);
    await env.DB.prepare("UPDATE rate_limits SET hits = ? WHERE bucket = 'all'").bind(PER_DAY - 5).run();
    expect(await count(Array.from({ length: 40 }, (_, i) => allow(env.DB, `198.51.100.${i}`, now)))).toBe(5);
  });

  it("has a daily ceiling, and forgets the day before", async () => {
    const day = new Date("2026-03-01T10:00:00Z");
    expect(await allow(env.DB, "192.0.2.1", day)).toBe(true);
    await env.DB.prepare("UPDATE rate_limits SET hits = ? WHERE bucket = 'all'").bind(PER_DAY).run();
    expect(await allow(env.DB, "192.0.2.2", day)).toBe(false);
    expect(await allow(env.DB, "192.0.2.2", new Date("2026-03-02T00:00:01Z"))).toBe(true);
    expect(await env.DB.prepare("SELECT count(*) AS n FROM salts").first("n")).toBe(1);
    expect(await env.DB.prepare("SELECT count(*) AS n FROM rate_limits WHERE period < '2026-03-02'").first("n")).toBe(0);
  });

  it("counts an IPv6 household as one visitor", () => {
    expect(network("2001:db8:1:2:aaaa::1")).toBe(network("2001:0db8:0001:0002:ffff:1:2:3"));
    expect(network("2001:db8:1:3::1")).not.toBe(network("2001:db8:1:2::1"));
    expect(network("192.0.2.1")).toBe("192.0.2.1");
  });
});
