import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { type Duplex, pipeline } from "node:stream";
import zlib from "node:zlib";
import { BlockedAddressError, CloneLabError } from "./errors.ts";

/** Everything that is not the public internet: this machine, the local network, cloud metadata, reserved ranges. */
const reserved = { ipv4: new net.BlockList(), ipv6: new net.BlockList() };
for (const [address, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
  ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) reserved.ipv4.addSubnet(address, bits, "ipv4");
for (const [address, bits] of [
  ["::", 127], ["::ffff:0:0", 96], ["64:ff9b::", 96], ["64:ff9b:1::", 48], ["100::", 64], ["2001::", 32], ["2001:db8::", 32],
  ["2002::", 16], ["fc00::", 7], ["fe80::", 10], ["fec0::", 10], ["ff00::", 8],
] as const) reserved.ipv6.addSubnet(address, bits, "ipv6");

export function isPrivateAddress(address: string): boolean {
  const bare = address.replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  const version = net.isIP(bare);
  if (version === 0) return true;
  if (version === 6) {
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(bare)?.[1];
    if (mapped) return isPrivateAddress(mapped);
  }
  // Two lists, because a single one matches every IPv4 address against "::ffff:0:0/96".
  return version === 6 ? reserved.ipv6.check(bare, "ipv6") : reserved.ipv4.check(bare, "ipv4");
}

/**
 * Checks the address at the moment of connecting, not before. A name that resolves to a public address
 * first and to a private one a moment later is refused as well.
 */
const guardedLookup: net.LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, "", 0);
    const first = addresses[0];
    if (!first || addresses.some(({ address }) => isPrivateAddress(address))) return callback(new BlockedAddressError(hostname), "", 0);
    if (options.all) (callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, addresses);
    else callback(null, first.address, first.family);
  });
};

/** Node skips the lookup for a literal address, so those are checked here. */
function refuseLiteral(host: string): void {
  const bare = host.replace(/^\[|\]$/g, "");
  if (net.isIP(bare) && isPrivateAddress(bare)) throw new BlockedAddressError(bare);
}

export function parseWebUrl(input: string): URL {
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(input) && !/^[\w.-]+:\d+(?:\/|$)/.test(input) ? input : `https://${input}`);
  } catch {
    throw new CloneLabError(`"${input}" is not a web address.`, "Example: clonelab analyze-url https://example.com");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new CloneLabError(`Only http and https addresses can be analysed, not "${url.protocol}".`, "For a file on this computer, use analyze-image or analyze-video.");
  if (url.username || url.password) throw new CloneLabError("This address contains a user name or a password.", "Remove it first: CloneLab does not sign in anywhere.");
  return url;
}

export interface FetchResult { status: number; headers: http.IncomingHttpHeaders; body: string; url: string }

export interface FetchOptions { allowPrivate?: boolean; maxBytes?: number; timeoutMs?: number; accept?: string }

export async function safeFetch(input: string | URL, options: FetchOptions = {}): Promise<FetchResult> {
  const { allowPrivate = false, maxBytes = 5_000_000, timeoutMs = 15_000, accept = "text/html" } = options;
  let url = parseWebUrl(String(input));
  const deadline = AbortSignal.timeout(timeoutMs);
  for (let hop = 0; hop < 6; hop++) {
    if (!allowPrivate) refuseLiteral(url.hostname);
    const response = await request(url, { allowPrivate, accept, signal: deadline });
    const { statusCode: status = 0, headers } = response;
    if (status >= 300 && status < 400 && headers.location) {
      response.destroy();
      url = parseWebUrl(new URL(headers.location, url).href);
      continue;
    }
    return { status, headers, body: await readBody(response, maxBytes), url: url.href };
  }
  throw new CloneLabError(`${url.hostname} redirects too many times.`, "Open it in your browser and use the address it ends on.");
}

function request(url: URL, { allowPrivate, accept, signal }: { allowPrivate: boolean; accept: string; signal: AbortSignal }): Promise<http.IncomingMessage> {
  return new Promise((resolve, reject) => {
    const client = url.protocol === "https:" ? https : http;
    const outgoing = client.get(url, {
      headers: { accept, "accept-encoding": "gzip, deflate, br", "user-agent": "CloneLab (local clean-room analyser)" },
      signal,
      ...(allowPrivate ? {} : { lookup: guardedLookup }),
    }, resolve);
    outgoing.on("error", (error) => reject(explain(error, url.hostname)));
  });
}

async function readBody(response: http.IncomingMessage, maxBytes: number): Promise<string> {
  const encoding = response.headers["content-encoding"];
  const decoder = encoding === "gzip" ? zlib.createGunzip() : encoding === "br" ? zlib.createBrotliDecompress() : encoding === "deflate" ? zlib.createInflate() : null;
  // Unlike pipe, pipeline passes on a cut connection: the loop below would wait for the rest for ever.
  const stream = decoder ? pipeline(response, decoder, () => undefined) : response;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > maxBytes) {
      response.destroy();
      throw new CloneLabError(`The page is larger than ${Math.round(maxBytes / 1_000_000)} MB, so it was not read.`, "Take a screenshot and use analyze-image.");
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function explain(error: unknown, host: string): Error {
  if (error instanceof CloneLabError) return error;
  const { code, name, message } = error as NodeJS.ErrnoException;
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return new CloneLabError(`${host} was not found.`, "Check the spelling and your connection.");
  if (code === "ECONNREFUSED") return new CloneLabError(`${host} refused the connection.`, "Check that the site is up, then try again.");
  if (name === "TimeoutError" || name === "AbortError" || code === "ABORT_ERR") return new CloneLabError(`${host} took too long to answer.`, "Try again, or take a screenshot and use analyze-image.");
  return new CloneLabError(`${host} could not be read: ${message}`, "Try again, or take a screenshot and use analyze-image.");
}

export interface GuardProxy { url: string; blocked: Set<string>; close(): Promise<void> }

/**
 * A tiny proxy on this machine that the analysis browser must go through. A browser follows redirects
 * and loads resources on its own: filtering every connection is the only place nothing slips past.
 */
export async function startGuardProxy(): Promise<GuardProxy> {
  const blocked = new Set<string>();
  const sockets = new Set<Duplex>();
  const keep = <T extends Duplex>(socket: T): T => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => socket.destroy());
    return socket;
  };
  const allow = (host: string) => {
    try {
      refuseLiteral(host);
      return true;
    } catch {
      blocked.add(host);
      return false;
    }
  };
  const failed = (host: string, error: Error) => { if (error instanceof BlockedAddressError) blocked.add(host); };

  const server = http.createServer((incoming, outgoing) => {
    let url: URL;
    try {
      url = new URL(incoming.url ?? "");
    } catch {
      return void outgoing.writeHead(400).end();
    }
    if (url.protocol !== "http:" || !allow(url.hostname)) return void outgoing.writeHead(403).end();
    const forward = http.request(url, { method: incoming.method, headers: incoming.headers, lookup: guardedLookup }, (answer) => {
      outgoing.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(outgoing);
    });
    forward.on("error", (error) => {
      failed(url.hostname, error);
      if (!outgoing.headersSent) outgoing.writeHead(502);
      outgoing.end();
    });
    incoming.pipe(forward);
  });
  server.on("connection", keep);
  server.on("connect", (incoming, client, head) => {
    const target = /^(.*):(\d+)$/.exec(incoming.url ?? "");
    const host = target?.[1]?.replace(/^\[|\]$/g, "") ?? "";
    if (!host || !allow(host)) return void client.end("HTTP/1.1 403 Forbidden\r\n\r\n");
    const upstream = keep(net.connect({ host, port: Number(target?.[2]), lookup: guardedLookup }, () => {
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
    }));
    upstream.on("error", (error) => {
      failed(host, error);
      client.destroy();
    });
    client.on("error", () => upstream.destroy());
    client.on("close", () => upstream.destroy());
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address() as net.AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    blocked,
    close: () => new Promise((resolve) => {
      for (const socket of sockets) socket.destroy();
      server.close(() => resolve());
    }),
  };
}
