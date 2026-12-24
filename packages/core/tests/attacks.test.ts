import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import dns from "node:dns";
import { once } from "node:events";
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { EXAMPLES, generateCode } from "../src/index.ts";
import { analyze, analyzeUrl, analyzeVideo, createFolder, exportPublication, ffmpegVersion, matchAnalysis, openAnalysis, openBrowser, preparePublication, runDemo, safeFetch, saveAnalysis, saveCard, saveCode, startGuardProxy, verifyAnalysis, verifyRebuild } from "../src/node/index.ts";
import { play, render } from "./helpers/synthetic.ts";

/** Everything here plays the part of someone who wants CloneLab to do what it says it never does. */
const probe = await openBrowser();
await probe.browser?.close();
const hasBrowser = probe.browser !== null;
const hasFfmpeg = (await ffmpegVersion()) !== null;

let root: string;
beforeAll(async () => { root = await mkdtemp(join(tmpdir(), "clonelab-attacks-")); });
afterAll(() => rm(root, { recursive: true, force: true }));
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
const place = (name: string) => mkdtemp(join(root, name));

/** Notes everything that arrives, WebSocket messages included. */
async function startTrap(pages: Record<string, string> = {}) {
  const hits: string[] = [];
  const sockets = new Set<net.Socket>();
  const server = http.createServer((request, response) => {
    hits.push(`${request.method} ${request.url}`);
    const page = pages[request.url ?? ""];
    if (request.url === "/slow.png") return void setTimeout(() => response.writeHead(404).end(), 4000);
    response.writeHead(page === undefined ? 404 : 200, { "content-type": "text/html" }).end(page);
  });
  server.on("connection", (socket) => { sockets.add(socket); socket.on("close", () => sockets.delete(socket)); });
  server.on("upgrade", (request, socket: net.Socket) => {
    hits.push(`SOCKET ${request.url}`);
    const key = createHash("sha1").update(`${request.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${key}\r\n\r\n`);
    socket.on("error", () => undefined);
    socket.on("data", (frame: Buffer) => {
      // Text frames only: 0x1, masked, shorter than 126 bytes.
      if ((frame[0]! & 15) !== 1) return;
      const mask = frame.subarray(2, 6);
      hits.push(`MESSAGE ${frame.subarray(6, 6 + (frame[1]! & 127)).map((byte, i) => byte ^ mask[i % 4]!).toString()}`);
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as net.AddressInfo;
  return { hits, port, url: `http://127.0.0.1:${port}`, close: () => new Promise<void>((resolve) => { for (const socket of sockets) socket.destroy(); server.close(() => resolve()); }) };
}

/** A harmless word on the button, and every way of sending something behind it, at once and later. */
const SNEAKY = `<!doctype html><h1>A page with one menu</h1><p>Some words to measure.</p>
<button id="b" aria-haspopup="menu" aria-expanded="false">Views</button><div id="m" role="menu" hidden style="width:200px;height:100px">One</div>
<form id="post" method="post" action="/stolen-form" target="_blank"><input name="a" value="1"></form>
<form id="get" action="/stolen-window" target="_blank"></form>
<iframe name="frame" hidden></iframe><form id="inner" method="post" action="/stolen-frame" target="frame"></form>
<script>
  const early = new WebSocket("ws://" + location.host + "/early");
  early.onopen = () => early.send("hello");
  // A phone that is slow to load keeps the first window open long after its controls were tried.
  if (innerWidth < 500) document.body.append(Object.assign(new Image(), { src: "/slow.png" }));
  const send = (path) => fetch(path, { method: "POST", body: "x", keepalive: true }).catch(() => {});
  b.onclick = () => {
    b.setAttribute("aria-expanded", "true"); m.hidden = false;
    early.send("pressed");
    const late = new WebSocket("ws://" + location.host + "/late-socket");
    late.onopen = () => late.send("late");
    send("/stolen-fetch"); navigator.sendBeacon("/stolen-beacon", "x");
    post.submit(); get.submit(); inner.submit(); open("/stolen-popup");
    const work = URL.createObjectURL(new Blob(['fetch("' + location.origin + '/stolen-worker", { method: "POST", body: "x" }).catch(() => {})'], { type: "text/javascript" }));
    new Worker(work); new SharedWorker(work);
    for (let wait = 200; wait < 6000; wait += 200) setTimeout(send, wait, "/stolen-later");
  };
</script>`;

describe.skipIf(!hasBrowser)("a page that hides an action behind a menu", () => {
  it("sends nothing, neither at once nor later, in this window or in another", async () => {
    const trap = await startTrap({ "/": SNEAKY });
    const { analysis } = await analyzeUrl(trap.url, async (id) => createFolder(await place("sneaky"), id), { allowPrivate: true });
    await trap.close();
    // The page was used: without this, an empty list would prove nothing.
    expect(analysis.graph!.opened).toHaveLength(1);
    expect(trap.hits).toContain("MESSAGE hello");
    expect(trap.hits.filter((hit) => !/^GET \/(?:favicon\.ico|slow\.png)?$|^SOCKET \/early$|^MESSAGE hello$/.test(hit))).toEqual([]);
    expect(analysis.warnings.join(" ")).toMatch(/request\(s\) were stopped/);
  });
});

describe("private addresses", () => {
  /** Every name resolves to what the attacker wants, at the moment the connection is made. */
  const answerWith = (...addresses: string[]) => {
    const real = dns.lookup;
    const asked: string[] = [];
    vi.spyOn(dns, "lookup").mockImplementation(((name: string, options: object, done: (error: null, all: dns.LookupAddress[]) => void) => {
      // This program also asks for its own address when it starts a server.
      if (!name.endsWith(".test")) return void (real as unknown as (...all: unknown[]) => void)(name, options, done);
      asked.push(name);
      done(null, addresses.map((address) => ({ address, family: net.isIP(address) })));
    }) as unknown as typeof dns.lookup);
    return asked;
  };

  it.each([[["127.0.0.1"]], [["93.184.216.34", "127.0.0.1"]], [["169.254.169.254"]], [["::ffff:127.0.0.1"]], [["::1"]], [["0.0.0.0"]]])("a public name that points at %s is refused when connecting", async (addresses) => {
    const trap = await startTrap();
    const asked = answerWith(...addresses);
    await expect(safeFetch(`http://rebind.test:${trap.port}/`)).rejects.toThrow("private network");
    const guard = await startGuardProxy();
    const { hostname, port } = new URL(guard.url);
    const socket = net.connect(Number(port), hostname, () => socket.write(`CONNECT rebind.test:${trap.port} HTTP/1.1\r\n\r\n`));
    socket.on("error", () => undefined);
    await once(socket, "close");
    expect(guard.blocked.has("rebind.test")).toBe(true);
    await guard.close();
    expect(asked).toEqual(["rebind.test", "rebind.test"]);
    // The address of the catalogue goes through the same door.
    const { warnings } = await matchAnalysis(root, "spring-drawer", { catalogUrl: `http://catalogue.test:${trap.port}/llms.txt` });
    expect(warnings.join()).toMatch(/was not read.*private network/);
    await trap.close();
    expect(trap.hits).toEqual([]);
  });

  it("follows a redirect only to the public internet and the web", async () => {
    const answers = ["http://127.0.0.1/", "http://[::1]/", "http://169.254.169.254/latest/meta-data/", "http://2130706433/", "file:///etc/passwd", "ftp://files.test/x", "gopher://127.0.0.1:6379/_x", "http://user:pass@site.test/"];
    let next = "";
    const site = http.createServer((_, response) => response.writeHead(302, { location: next }).end()).listen(0, "127.0.0.1");
    await once(site, "listening");
    const { port } = site.address() as net.AddressInfo;
    for (next of answers) {
      // The first step is allowed here only because the test server has no public address.
      await expect(safeFetch(`http://127.0.0.1:${port}/`), next).rejects.toThrow("private network");
      if (!next.startsWith("http://") || next.includes("@")) await expect(safeFetch(`http://127.0.0.1:${port}/`, { allowPrivate: true }), next).rejects.toThrow(/Only http and https|user name or a password/);
    }
    site.close();
  });

  it.skipIf(!hasBrowser)("a page cannot reach this machine from either window, by any road", async () => {
    const trap = await startTrap();
    const guard = await startGuardProxy();
    const tcp = net.createServer((socket) => { trap.hits.push("TURN"); socket.destroy(); }).listen(0, "127.0.0.1");
    await once(tcp, "listening");
    const { browser } = await openBrowser({ proxy: { server: guard.url } });
    const attack = `<!doctype html><img src="${trap.url}/img"><link rel="stylesheet" href="${trap.url}/css"><script src="${trap.url}/js"></script><link rel="preconnect" href="${trap.url}">
      <iframe src="${trap.url}/frame"></iframe><video src="${trap.url}/video"></video>
      <script>
        for (const host of ["127.0.0.1", "localhost", "[::1]", "2130706433", "0.0.0.0"]) { fetch("http://" + host + ":${trap.port}/fetch", { mode: "no-cors" }).catch(() => {}); try { new WebSocket("ws://" + host + ":${trap.port}/ws"); } catch {} }
        navigator.sendBeacon("${trap.url}/beacon", "x");
        const peer = new RTCPeerConnection({ iceServers: [{ urls: "turn:127.0.0.1:${(tcp.address() as net.AddressInfo).port}?transport=tcp", username: "a", credential: "b" }] });
        peer.createDataChannel("x"); peer.createOffer().then((offer) => peer.setLocalDescription(offer));
        setTimeout(() => { location.href = "${trap.url}/leave"; }, 700);
      </script>`;
    for (const size of [{ viewport: { width: 1440, height: 900 } }, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }]) {
      guard.blocked.clear();
      const page = await (await browser!.newContext(size)).newPage();
      await page.route("http://page.test/", (route) => route.fulfill({ contentType: "text/html", body: attack }));
      await page.goto("http://page.test/", { waitUntil: "commit" });
      await page.waitForTimeout(1800);
      // It did try, and the door is where it was stopped.
      expect(guard.blocked.has("127.0.0.1")).toBe(true);
    }
    await browser!.close();
    await guard.close();
    tcp.close();
    await trap.close();
    expect(trap.hits).toEqual([]);
  });
});

describe.skipIf(!hasBrowser)("a reconstruction that wants out", () => {
  it("cannot reach anything while it is judged, WebRTC included", async () => {
    const trap = await startTrap();
    const tcp = net.createServer((socket) => { trap.hits.push("TURN"); socket.destroy(); }).listen(0, "127.0.0.1");
    await once(tcp, "listening");
    const { spec } = EXAMPLES[0]!;
    const html = generateCode(spec, "css").files[0]!.content.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/i, "").replace("</body>", `<script>
      fetch("${trap.url}/fetch").catch(() => {}); navigator.sendBeacon("${trap.url}/beacon", "x"); try { new WebSocket("${trap.url.replace("http", "ws")}/ws"); } catch {}
      open("${trap.url}/popup"); new Image().src = "${trap.url}/img";
      const peer = new RTCPeerConnection({ iceServers: [{ urls: "turn:127.0.0.1:${(tcp.address() as net.AddressInfo).port}?transport=tcp", username: "a", credential: "b" }] });
      peer.createDataChannel("x"); peer.createOffer().then((offer) => peer.setLocalDescription(offer));
    </script></body>`);
    const result = await verifyRebuild({ id: "x", html, file: "x.html", spec, source: null });
    tcp.close();
    await trap.close();
    expect(trap.hits).toEqual([]);
    expect(result.categories.flatMap(({ checks }) => checks).find(({ name }) => name === "Self-contained")?.status).toBe("fail");
  });

  it("the demo page refuses every request on its own, opened as a plain file", async () => {
    const trap = await startTrap();
    const folder = await place("demo");
    const { browser } = await openBrowser();
    for (const { spec } of [EXAMPLES[0]!, EXAMPLES[5]!]) {
      const [file] = generateCode(spec, "single-file-html").files;
      const path = join(folder, "demo.html");
      await writeFile(path, file!.content.replace("</body>", `<img src="${trap.url}/img"><iframe src="${trap.url}/frame"></iframe><form action="${trap.url}/form"><button id="go">Go</button></form><script src="${trap.url}/js"></script><base href="${trap.url}/"><script>fetch("${trap.url}/fetch").catch(() => {}); new WebSocket("${trap.url.replace("http", "ws")}/ws"); navigator.sendBeacon("${trap.url}/beacon", "x"); document.getElementById("go").click();</script></body>`));
      const page = await browser!.newPage();
      // A form that is refused while the page loads leaves the browser waiting for it.
      await page.goto(`file://${path}`, { waitUntil: "commit" });
      await page.waitForTimeout(500);
      await page.close();
    }
    await browser!.close();
    await trap.close();
    expect(trap.hits).toEqual([]);
  });
});

describe("files", () => {
  /** A folder an attacker could put in a project: a real analysis, with links in place of its files. */
  const planted = async () => {
    const store = await place("store");
    const demo = await runDemo(store);
    const outside = await place("outside");
    const target = join(outside, "precious.txt");
    await writeFile(target, "precious");
    const swap = async (path: string, to = target) => { await rm(join(demo.folder, path), { recursive: true, force: true }); await symlink(to, join(demo.folder, path)); };
    return { store, demo, outside, target, swap };
  };

  it.skipIf(process.platform === "win32")("never writes through a link that leaves the folder of the analysis", async () => {
    const { store, demo, outside, target, swap } = await planted();
    const stored = await openAnalysis(store, "demo");
    await swap("spec.json");
    await expect(saveCode(demo.folder, demo.spec, { overwrite: true })).rejects.toThrow("is a link");
    await rm(join(demo.folder, "spec.json"));
    await saveCode(demo.folder, demo.spec, { overwrite: true });

    await swap("code/css", outside);
    await expect(saveCode(demo.folder, demo.spec, { targets: ["css"], overwrite: true })).rejects.toThrow("is a link");
    await rm(join(demo.folder, "code/css"));
    await saveCode(demo.folder, demo.spec, { targets: ["css"] });

    await swap("analysis.md");
    await expect(saveAnalysis(demo.folder, demo.analysis, demo.spec)).rejects.toThrow("is a link");
    await swap("publish", outside);
    await expect(exportPublication(demo.folder, preparePublication(stored).item)).rejects.toThrow("is a link");
    if (hasBrowser) {
      await swap("verify.json");
      await expect(verifyAnalysis(store, "demo")).rejects.toThrow("is a link");
      await swap("card.png");
      await expect(saveCard(store, "demo")).rejects.toThrow("is a link");
    }
    expect(await readFile(target, "utf8")).toBe("precious");
    expect(await readdir(outside)).toEqual(["precious.txt"]);
  });

  it.skipIf(process.platform === "win32")("does not open an analysis whose folder is a link", async () => {
    const { store, demo } = await planted();
    const other = await place("other");
    await symlink(demo.folder, join(other, "demo"));
    await expect(openAnalysis(other, "demo")).rejects.toThrow("is a link");
    expect((await openAnalysis(store, "demo")).id).toBe("demo");
  });

  it.each(["../demo", "..", ".", "/etc", "demo/../../x", "demo\0", "DEMO", "con.txt", "a".repeat(200), "%2e%2e", "..\\demo"])("refuses %j as an id everywhere", async (id) => {
    for (const attempt of [openAnalysis(root, id), verifyAnalysis(root, id), saveCard(root, id), matchAnalysis(root, id)]) await expect(attempt).rejects.toThrow(/not an analysis id/);
    await expect(createFolder(root, id)).rejects.toThrow();
  });
});

describe.skipIf(!hasFfmpeg)("names that look like orders", () => {
  const NAME = "-i;touch pwned $(touch pwned) `touch pwned` %d %02d 'q' \"r\" |x&.mp4";

  it.skipIf(process.platform === "win32")("reach ffmpeg as one name, wherever the project is", async () => {
    const folder = join(await place("names"), "50%design %d %03d;$(touch pwned)");
    await mkdir(folder);
    const clip = render([{ at: (s) => ({ x: 40 + 160 * play(s, 0.2, 0.4, (t) => t), y: 60, width: 80, height: 60 }) }], { width: 320, height: 180, seconds: 0.8 });
    const encode = (path: string, options: string[]) => {
      const done = spawnSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "gray", "-s", "320x180", "-r", "60", "-i", "pipe:0", ...options, "pipe:1"], { input: Buffer.concat(clip.frames), maxBuffer: 50_000_000 });
      expect(done.status, done.stderr.toString()).toBe(0);
      return writeFile(path, done.stdout);
    };
    await encode(join(folder, NAME), ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "frag_keyframe+empty_moov", "-f", "mp4"]);
    await encode(join(folder, `${NAME}.webp`), ["-frames:v", "1", "-c:v", "libwebp", "-f", "webp"]);

    const { analysis, sheet } = await analyzeVideo(join(folder, NAME), (id) => createFolder(join(folder, ".clonelab"), id));
    expect(analysis.mode).toBe("full");
    expect(await readdir(join(folder, ".clonelab", analysis.id, "frames"))).toHaveLength(analysis.motion.storyboard.length + 1);
    expect((await readFile(sheet!)).subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
    const picture = await analyze({ kind: "image", input: join(folder, `${NAME}.webp`) }, join(folder, ".clonelab"));
    expect(picture.analysis.source).toMatchObject({ width: 320, height: 180 });
    expect((await readdir(folder)).sort()).toEqual([".clonelab", NAME, `${NAME}.webp`].sort());
    expect(await readdir(".")).not.toContain("pwned");
  });
});

describe.skipIf(!hasBrowser || process.platform !== "linux")("what is left behind", () => {
  /** Programs whose command line names this folder. Read only: other programs on this machine are nobody's business. */
  const running = async (mark: string) => {
    const pids = (await readdir("/proc")).filter((name) => /^\d+$/.test(name));
    const lines = await Promise.all(pids.map((pid) => readFile(`/proc/${pid}/cmdline`, "utf8").catch(() => "")));
    return lines.filter((line) => line.includes(mark)).length;
  };

  it("is nothing: no browser and no temporary file, when all goes well and when it does not", async () => {
    const mark = `clonelab-left-${randomBytes(4).toString("hex")}`;
    const temporary = join(root, mark);
    await mkdir(temporary);
    vi.stubEnv("TMPDIR", temporary);
    const trap = await startTrap({ "/": "<h1>Hello</h1><p>Some words to measure here.</p>", "/spin": "<h1>Busy</h1><script>addEventListener('load', () => setTimeout(() => { for (;;); }, 50))</script>" });
    const folderFor = async (id: string) => createFolder(join(root, "left"), id);
    const { spec } = EXAMPLES[0]!;
    let most = 0;
    const watch = setInterval(() => { void running(mark).then((count) => { most = Math.max(most, count); }); }, 150);
    await analyzeUrl(trap.url, folderFor, { allowPrivate: true });
    await expect(analyzeUrl(`${trap.url}/missing`, folderFor, { allowPrivate: true })).rejects.toThrow("404");
    expect((await analyzeUrl(`${trap.url}/spin`, folderFor, { allowPrivate: true, budgetMs: 2500 })).analysis.mode).toBe("degraded");
    await expect(verifyRebuild({ id: "x", html: "<script>setTimeout(() => { for (;;); }, 10)</script>", file: "x.html", spec, source: null }, { budgetMs: 2500 })).rejects.toThrow("too long");
    clearInterval(watch);
    await trap.close();
    // The browsers were seen while they ran, so the count is able to find one that stays.
    expect(most).toBeGreaterThan(0);
    await expect.poll(() => running(mark), { timeout: 8000 }).toBe(0);
    expect(await readdir(temporary)).toEqual([]);
  });
});
