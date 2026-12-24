import http from "node:http";
import type { AddressInfo } from "node:net";

export interface Preview { url: string; close(): Promise<void> }
export interface Answer { type: string; body: string | Buffer; policy?: string }
/** Something the page asked for that makes no sense. Its words go back to the page. */
export class BadRequest extends Error {}

export const PAGE_POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
/** What was generated runs without an origin: it cannot read the page around it, call the network or open anything. */
export const FRAME_POLICY = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; frame-ancestors 'self'";

/** A small server for one page, on this computer only. */
export async function listen(port: number, answer: (path: string, query: URLSearchParams) => Promise<Answer | null>): Promise<Preview> {
  const server = http.createServer((request, response) => {
    // Only this machine, and only under its own name: a site cannot reach the preview by pointing a domain at it.
    const host = (request.headers.host ?? "").replace(/:\d+$/, "");
    if (!["127.0.0.1", "localhost"].includes(host) || request.method !== "GET") {
      response.writeHead(403).end();
      return;
    }
    const [path = "/", query = ""] = (request.url ?? "/").split(/\?(.*)/s);
    answer(path, new URLSearchParams(query)).then((found) => {
      if (!found) response.writeHead(404, { "content-type": "text/plain" }).end("Not found");
      else response.writeHead(200, {
        "content-type": `${found.type}${found.type === "image/jpeg" ? "" : "; charset=utf-8"}`,
        "content-security-policy": found.policy ?? PAGE_POLICY,
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
        "cross-origin-resource-policy": "same-origin",
        "cache-control": "no-store",
      }).end(found.body);
    }).catch((error: unknown) => {
      response.writeHead(error instanceof BadRequest ? 400 : 500, { "content-type": "text/plain; charset=utf-8", "x-content-type-options": "nosniff" }).end(error instanceof Error ? error.message : "Error");
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }),
  };
}
