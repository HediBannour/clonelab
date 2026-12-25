import { containsSensitive, itemSummarySchema, MAX_ITEM_BYTES, publicItemSchema } from "@clonelab/core";
import type { D1Database } from "@cloudflare/workers-types";
import * as z from "zod";
import project from "../../../clonelab.config.json";
import { allow, sha256 } from "./rate-limit.ts";

export interface Env { DB: D1Database; AUTO_APPROVE?: string; /** Origins that may read the gallery besides the site, with a space between them. */ ALSO_READABLE_FROM?: string }

const HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "x-content-type-options": "nosniff",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
  "referrer-policy": "no-referrer",
};
/**
 * In a browser, only the pages of the site may read the gallery. This keeps other sites from living off it. It is not a secret:
 * everything here is public. Writing is for the command line, so POST gets no CORS header at all.
 */
function readable(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get("origin");
  const allowed = [project.siteUrl, ...(env.ALSO_READABLE_FROM ?? "").split(/\s+/)].filter(Boolean).map((url) => new URL(url).origin);
  // Vary: an answer kept for one origin must not be given to another.
  return { "cache-control": "public, max-age=60", vary: "origin", ...(origin && allowed.includes(origin) ? { "access-control-allow-origin": origin } : {}) };
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { ...HEADERS, "cache-control": "no-store", ...headers } });
const problem = (status: number, error: string, headers?: Record<string, string>) => json(status, { error }, headers);

const PAGE_SIZE = 24;
const ID = /^[a-z0-9]{12}$/;
const cursorSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}T[\d:.]{8,12}Z_[a-z0-9]{12}$/);

interface Row { id: string; title: string; source: string; pattern: string; created_at: string }
const summary = ({ created_at, ...row }: Row) => itemSummarySchema.parse({ ...row, createdAt: created_at });

async function list(env: Env, request: Request, url: URL): Promise<Response> {
  const { DB } = env;
  const wanted = url.searchParams.get("cursor");
  const cursor = wanted === null ? null : cursorSchema.safeParse(wanted);
  if (cursor && !cursor.success) return problem(400, "This cursor is not valid.");
  const [date = "", id = ""] = cursor?.data.split("_") ?? [];
  const columns = "SELECT id, title, source, pattern, created_at FROM items WHERE status = 'approved'";
  const order = `ORDER BY created_at DESC, id DESC LIMIT ${PAGE_SIZE + 1}`;
  const query = cursor ? DB.prepare(`${columns} AND (created_at, id) < (?, ?) ${order}`).bind(date, id) : DB.prepare(`${columns} ${order}`);
  const { results } = await query.all<Row>();
  const page = results.slice(0, PAGE_SIZE);
  const last = page.at(-1);
  return json(200, { items: page.map(summary), next: results.length > PAGE_SIZE && last ? `${last.created_at}_${last.id}` : null }, readable(request, env));
}

async function read(env: Env, request: Request, id: string): Promise<Response> {
  const row = ID.test(id) ? await env.DB.prepare("SELECT data, created_at FROM items WHERE id = ? AND status = 'approved'").bind(id).first<{ data: string; created_at: string }>() : null;
  if (!row) return problem(404, "There is no such item.", readable(request, env));
  return json(200, { id, createdAt: row.created_at, ...(JSON.parse(row.data) as object) }, readable(request, env));
}

/** Stops reading as soon as the limit is passed, whatever the request claims about its size. */
async function readBody(request: Request): Promise<string | null> {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_ITEM_BYTES) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = (request.body as ReadableStream<Uint8Array> | null)?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_ITEM_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) { all.set(chunk, at); at += chunk.byteLength; }
  return new TextDecoder().decode(all);
}

const newId = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => (b % 36).toString(36)).join("");

async function create(env: Env, request: Request, now: Date): Promise<Response> {
  if (!/^application\/json\b/i.test(request.headers.get("content-type") ?? "")) return problem(415, "Send JSON.");
  if (!(await allow(env.DB, request.headers.get("cf-connecting-ip") ?? "unknown", now))) return problem(429, "Too many items for now. Try again later.", { "retry-after": "3600" });
  const text = await readBody(request);
  if (text === null) return problem(413, `An item is limited to ${MAX_ITEM_BYTES / 1000} kB.`);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return problem(400, "This is not valid JSON.");
  }
  const parsed = publicItemSchema.safeParse(body);
  if (!parsed.success) {
    const [issue] = parsed.error.issues;
    return problem(422, `Not a valid item. ${issue ? `${issue.path.join(".").slice(0, 100)}: ${issue.message.slice(0, 150)}` : ""}`.trim());
  }
  // The command line has already cleaned it. This is for whoever does not use the command line.
  if (containsSensitive(parsed.data)) return problem(422, "This item seems to contain personal data, a key or a local path.");

  const data = JSON.stringify(parsed.data);
  const fingerprint = await sha256(data);
  const status = env.AUTO_APPROVE === "true" ? "approved" : "pending";
  const { title, source, pattern } = parsed.data;
  const saved = await env.DB.prepare("INSERT INTO items (id, title, source, pattern, status, fingerprint, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (fingerprint) DO NOTHING RETURNING id, status")
    .bind(newId(), title, source, pattern, status, fingerprint, data, now.toISOString()).first<{ id: string; status: string }>();
  if (saved) return json(201, saved);
  return json(200, await env.DB.prepare("SELECT id, status FROM items WHERE fingerprint = ?").bind(fingerprint).first());
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    // HEAD is a GET without its body, and the platform leaves the body out.
    const reads = request.method === "GET" || request.method === "HEAD";
    const id = /^\/api\/items\/([^/]+)$/.exec(url.pathname)?.[1];
    try {
      if (url.pathname === "/api/items" && reads) return await list(env, request, url);
      if (url.pathname === "/api/items" && request.method === "POST") return await create(env, request, new Date());
      if (id && reads) return await read(env, request, id);
      if (url.pathname === "/api/items" || id) return problem(405, "This method is not available here.", { allow: id ? "GET, HEAD" : "GET, HEAD, POST" });
      return problem(404, "CloneLab gallery API. See /api/items.");
    } catch (error) {
      console.error(error);
      return problem(500, "Something went wrong. Try again later.");
    }
  },
};
