import type { D1Database } from "@cloudflare/workers-types";

export const PER_VISITOR_HOUR = 10;
export const PER_DAY = 300;

const hex = (bytes: ArrayBuffer | Uint8Array) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
export const sha256 = async (text: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));

/** One household usually holds a whole IPv6 /64, so it counts as one visitor. */
export function network(ip: string): string {
  if (!ip.includes(":")) return ip;
  const [head = "", tail] = ip.toLowerCase().split("::");
  const left = head.split(":").filter(Boolean);
  const right = tail === undefined ? [] : tail.split(":").filter(Boolean);
  const all = [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return all.slice(0, 4).map((part) => part.replace(/^0+(?=.)/, "")).join(":");
}

async function saltOf(db: D1Database, day: string): Promise<string> {
  const read = () => db.prepare("SELECT value FROM salts WHERE day = ?").bind(day).first<string>("value");
  const known = await read();
  if (known) return known;
  // A new day: the old salts and counters go away with it.
  await db.batch([
    db.prepare("DELETE FROM salts WHERE day < ?").bind(day),
    db.prepare("DELETE FROM rate_limits WHERE period < ?").bind(day),
    db.prepare("INSERT OR IGNORE INTO salts (day, value) VALUES (?, ?)").bind(day, hex(crypto.getRandomValues(new Uint8Array(32)))),
  ]);
  return (await read()) ?? "";
}

/** Counts one attempt. Once a limit is reached it only reads, so a flood cannot use up the free writes. */
export async function allow(db: D1Database, ip: string, now: Date): Promise<boolean> {
  const day = now.toISOString().slice(0, 10);
  const hour = now.toISOString().slice(0, 13);
  const visitor = (await sha256(`${await saltOf(db, day)}|${network(ip)}`)).slice(0, 32);
  const { results } = await db.prepare("SELECT bucket, hits FROM rate_limits WHERE (bucket = ? AND period = ?) OR (bucket = 'all' AND period = ?)").bind(visitor, hour, day).all<{ bucket: string; hits: number }>();
  const hits = (bucket: string) => results.find((row) => row.bucket === bucket)?.hits ?? 0;
  if (hits(visitor) >= PER_VISITOR_HOUR || hits("all") >= PER_DAY) return false;
  // Many requests can read the same count at once. So the limit is checked again by the write itself, which returns nothing when it is reached.
  const take = async (bucket: string, period: string, most: number) =>
    (await db.prepare("INSERT INTO rate_limits (bucket, period, hits) VALUES (?, ?, 1) ON CONFLICT (bucket, period) DO UPDATE SET hits = hits + 1 WHERE hits < ? RETURNING hits").bind(bucket, period, most).first("hits")) !== null;
  // One after the other: a visitor who is over the limit must not use up the share of everyone else.
  return (await take(visitor, hour, PER_VISITOR_HOUR)) && (await take("all", day, PER_DAY));
}
