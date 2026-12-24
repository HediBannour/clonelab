import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { openBrowser } from "@clonelab/core/node";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startPreview } from "../src/preview/server.ts";
import { CLI, startWorkspace, type Workspace } from "./helpers/workspace.ts";

const looked = await openBrowser();
const browserFound = looked.browser !== null;
await looked.browser?.close();
let work: Workspace;
beforeAll(async () => { work = await startWorkspace(); });
afterAll(() => work.close());

describe.skipIf(!browserFound)("a component that attacks the preview", () => {
  it("reaches neither the page, nor the files, nor the network, and cannot write in the page", async () => {
    const hits: string[] = [];
    const trap = http.createServer((request, response) => { hits.push(`${request.method} ${request.url}`); response.end(); }).listen(0, "127.0.0.1");
    await once(trap, "listening");
    const away = `http://127.0.0.1:${(trap.address() as AddressInfo).port}`;
    const { value } = await work.json(["demo"]);
    const folder = join(work.dir, "work", ".clonelab", value.id);
    const file = join(folder, "code", "css", "motion-reveal.html");
    await writeFile(file, `${(await readFile(file, "utf8")).replace("</body>", `<script>
      const tried = window.tried = {};
      const attempt = (name, act) => { try { tried[name] = String(act() ?? "nothing"); } catch (error) { tried[name] = "refused"; } };
      attempt("parent", () => parent.document.title);
      attempt("storage", () => localStorage.length);
      attempt("cookie", () => document.cookie);
      attempt("window", () => open("${away}/window") ? "opened" : "refused");
      attempt("leave", () => { top.location.href = "${away}/top"; });
      fetch("${away}/fetch", { mode: "no-cors" }).catch(() => {}); fetch("/data.json").catch(() => {}); navigator.sendBeacon("${away}/beacon", "x");
      new Image().src = "${away}/image";
      const form = document.body.appendChild(Object.assign(document.createElement("form"), { action: "${away}/form", method: "post", target: "_top" })); try { form.submit(); } catch {}
      for (const started of ["<img src=x onerror=alert(1)>", -1, NaN, 1e300, {}, null]) parent.postMessage({ clonelab: { started, ready: "<b>x</b>", held: started, message: started } }, "*");
    </script></body>`)}\n<!-- </textarea></pre></script><script>document.title = "taken"</script><img src=x onerror="document.title='taken'"> -->`);
    const preview = await startPreview(join(work.dir, "work", ".clonelab"), value.id);
    const { browser } = await openBrowser();
    try {
      const context = await browser!.newContext();
      const page = await context.newPage();
      const broken: string[] = [];
      page.on("pageerror", (error) => broken.push(error.message));
      page.on("dialog", (dialog) => { broken.push("dialog"); void dialog.dismiss(); });
      await page.goto(preview.url);
      await page.getByRole("tab", { name: "CSS", exact: true }).click();
      // The code is shown as text, whatever it says.
      expect(await page.locator("#panel").innerText()).toContain('document.title = "taken"');
      const frame = page.frames()[1]!;
      await expect.poll(() => frame.evaluate(() => (window as unknown as { tried?: Record<string, string> }).tried)).toEqual({ parent: "refused", storage: "refused", cookie: "refused", window: "refused", leave: "refused" });
      await page.waitForTimeout(500);
      await frame.evaluate((to) => { location.href = to; }, `${away}/self`);
      await page.waitForTimeout(500);
      expect(page.url()).toBe(preview.url);
      expect(await page.title()).not.toContain("taken");
      expect(await page.locator("main img[src='x'], main b").count()).toBe(0);
      expect(context.pages()).toHaveLength(1);
      expect(broken).toEqual([]);
      expect(hits).toEqual([]);
    } finally {
      await browser!.close();
      await preview.close();
      trap.close();
    }
  });
});

describe.skipIf(!browserFound || process.platform !== "linux")("a program that is stopped half way", () => {
  /** Only programs that carry the folder of this test in their command line, and nothing is ever stopped here. */
  const running = async (mark: string) => {
    const pids = (await readdir("/proc")).filter((name) => /^\d+$/.test(name));
    return (await Promise.all(pids.map((pid) => readFile(`/proc/${pid}/cmdline`, "utf8").catch(() => "")))).filter((line) => line.includes(mark)).length;
  };
  const busy = async (start: (url: string, env: Record<string, string>) => ChildProcess, stop: (child: ChildProcess) => void) => {
    const mark = `cl-${randomBytes(4).toString("hex")}`;
    const temporary = join(work.dir, mark);
    await mkdir(temporary);
    const site = http.createServer((_, response) => response.writeHead(200, { "content-type": "text/html" }).end("<h1>Busy</h1><script>addEventListener('load', () => setTimeout(() => { for (;;); }, 50))</script>")).listen(0, "127.0.0.1");
    await once(site, "listening");
    const env = { ...work.env, PATH: process.env.PATH ?? "", CLONELAB_ALLOW_PRIVATE: "1", TMPDIR: temporary };
    const child = start(`http://127.0.0.1:${(site.address() as AddressInfo).port}/`, Object.fromEntries(Object.entries(env).filter(([name]) => name !== "CLONELAB_NO_BROWSER")));
    const ended = once(child, "exit");
    await expect.poll(() => running(mark), { timeout: 20_000 }).toBeGreaterThan(2);
    stop(child);
    await ended;
    await expect.poll(() => running(mark), { timeout: 10_000 }).toBe(0);
    await expect.poll(() => readdir(temporary), { timeout: 5000 }).toEqual([]);
    site.closeAllConnections();
    site.close();
  };
  const options = (env: Record<string, string>) => ({ cwd: join(work.dir, "work"), env });

  it.each(["SIGINT", "SIGTERM"] as const)("takes its browser with it: %s", async (signal) => {
    await busy((url, env) => spawn(process.execPath, ["--no-warnings", CLI, "analyze-url", url, "--allow-private"], { ...options(env), stdio: "ignore" }), (child) => child.kill(signal));
  });

  it("does the same when the agent goes away", async () => {
    await busy((url, env) => {
      const child = spawn(process.execPath, ["--no-warnings", CLI, "mcp"], { ...options(env), stdio: ["pipe", "ignore", "ignore"] });
      const say = (message: object) => child.stdin!.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
      say({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } } });
      say({ method: "notifications/initialized" });
      say({ id: 2, method: "tools/call", params: { name: "clonelab_analyze_url", arguments: { url } } });
      return child;
    }, (child) => child.stdin!.end());
  });
});
