import { createSocket } from "node:dgram";
import { once } from "node:events";
import http from "node:http";
import net from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isPrivateAddress, openBrowser, parseWebUrl, safeFetch, startGuardProxy } from "../src/node/index.ts";
import { startSite, type FixtureSite } from "./helpers/server.ts";

let site: FixtureSite;
beforeAll(async () => { site = await startSite(); });
afterAll(() => site.close());

describe("addresses", () => {
  it.each(["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "::1", "::", "fe80::1", "fc00::1", "fd12::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "64:ff9b::7f00:1", "2002:7f00:1::", "[::1]", "not-an-ip"])("%s is private", (ip) => {
    expect(isPrivateAddress(ip)).toBe(true);
  });
  it.each(["1.1.1.1", "8.8.8.8", "172.32.0.1", "93.184.216.34", "2606:4700:4700::1111"])("%s is public", (ip) => {
    expect(isPrivateAddress(ip)).toBe(false);
  });

  it("accepts web addresses only", () => {
    expect(parseWebUrl("example.com/a").href).toBe("https://example.com/a");
    expect(parseWebUrl("localhost:3000").href).toBe("https://localhost:3000/");
    for (const bad of ["file:///etc/passwd", "javascript:alert(1)", "ftp://example.com", "data:text/html,x"]) expect(() => parseWebUrl(bad)).toThrow("Only http and https");
    expect(() => parseWebUrl("https://ada:pw@example.com")).toThrow("password");
    expect(() => parseWebUrl("https://")).toThrow("not a web address");
  });
});

describe("safeFetch", () => {
  it("refuses this machine by number, by odd spelling and by name", async () => {
    const port = new URL(site.url).port;
    const before = site.hits.length;
    // 2130706433 and 0x7f.1 are other ways to write 127.0.0.1.
    for (const host of ["127.0.0.1", "2130706433", "0x7f.1", "localhost", "[::1]"]) await expect(safeFetch(`http://${host}:${port}/`)).rejects.toThrow("private network");
    expect(site.hits.length).toBe(before);
  });

  it("reads a page when private addresses are allowed, and follows redirects within limits", async () => {
    const page = await safeFetch(`${site.url}/account`, { allowPrivate: true });
    expect(page).toMatchObject({ status: 200, url: `${site.url}/login?next=/account` });
    await expect(safeFetch(`${site.url}/loop`, { allowPrivate: true })).rejects.toThrow("too many times");
    await expect(safeFetch(site.url, { allowPrivate: true, maxBytes: 50 })).rejects.toThrow("larger than");
  });
});

describe("a page that stops half way", () => {
  it.each(["/cut", "/stuck"])("ends with an error: %s", async (path) => {
    await expect(safeFetch(`${site.url}${path}`, { allowPrivate: true, timeoutMs: 1500 })).rejects.toThrow();
  }, 5000);
});

describe("guard proxy", () => {
  it("refuses private targets, for pages and for tunnels", async () => {
    const guard = await startGuardProxy();
    const { hostname, port } = new URL(guard.url);
    const target = new URL(site.url);
    const before = site.hits.length;
    const plain = (host: string) => new Promise<number>((resolve, reject) => {
      http.get({ hostname, port, path: `http://${host}:${target.port}/`, headers: { host } }, (r) => { r.resume(); resolve(r.statusCode ?? 0); }).on("error", reject);
    });
    const tunnel = (host: string) => new Promise<string>((resolve) => {
      let answer = "";
      const socket = net.connect(Number(port), hostname, () => socket.write(`CONNECT ${host}:${target.port} HTTP/1.1\r\n\r\n`));
      socket.on("data", (chunk) => { answer += chunk.toString(); });
      socket.on("close", () => resolve(answer));
      socket.on("error", () => resolve(answer));
    });
    expect(await plain("127.0.0.1")).toBe(403);
    expect(await plain("localhost")).toBe(502);
    expect(await tunnel("127.0.0.1")).toContain("403");
    expect(await tunnel("localhost")).not.toContain("200");
    expect([...guard.blocked].sort()).toEqual(["127.0.0.1", "localhost"]);
    expect(site.hits.length).toBe(before);
    await guard.close();
  });
});

describe("the browser", () => {
  it("sends nothing around the proxy, not even with WebRTC", async (context) => {
    const proxy = http.createServer((_, response) => response.writeHead(200, { "content-type": "text/html" }).end("<h1>ok</h1>")).listen(0, "127.0.0.1");
    await once(proxy, "listening");
    const { browser } = await openBrowser({ proxy: { server: `http://127.0.0.1:${(proxy.address() as net.AddressInfo).port}` } });
    if (!browser) return context.skip();
    const udp = createSocket("udp4");
    let packets = 0;
    udp.on("message", () => { packets++; });
    udp.bind(0, "127.0.0.1");
    await once(udp, "listening");
    const page = await browser.newPage();
    await page.goto("http://page.test/");
    await page.evaluate(async (port) => {
      const peer = new RTCPeerConnection({ iceServers: [{ urls: `stun:127.0.0.1:${port}` }] });
      peer.createDataChannel("x");
      await peer.setLocalDescription(await peer.createOffer());
      await new Promise((resolve) => setTimeout(resolve, 1200));
    }, udp.address().port);
    expect(packets).toBe(0);
    await browser.close();
    udp.close();
    proxy.close();
  });
});
