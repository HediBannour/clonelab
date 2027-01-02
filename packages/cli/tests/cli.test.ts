import { access, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { TARGETS } from "@clonelab/core";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEMO_SECRETS, demoHar } from "../../core/src/labs/api/demo.ts";
import { startSite, type FixtureSite } from "../../core/tests/helpers/server.ts";
import { CLI, startWorkspace, type Workspace } from "./helpers/workspace.ts";

let work: Workspace;
let dir: string;
const clonelab: Workspace["clonelab"] = (...args) => work.clonelab(...args);
const json: Workspace["json"] = (...args) => work.json(...args);
let site: FixtureSite;
beforeAll(async () => {
  [work, site] = await Promise.all([startWorkspace(), startSite()]);
  dir = work.dir;
});
afterAll(() => Promise.all([site.close(), work.close()]));

describe("command line", () => {
  it("explains itself and its mistakes", async () => {
    const [help, version, unknown, typo, missing, machine] = await Promise.all([clonelab(["--help"]), clonelab(["--version"]), clonelab(["fly"]), clonelab(["list", "--jsn"]), clonelab(["analyze-url"]), json(["analyze-image", "absent.png"])]);
    for (const name of ["setup", "doctor", "analyze", "evidence", "blueprint", "generate", "list", "analyze-url", "analyze-image", "analyze-video", "match", "verify", "demo", "card", "preview", "publish", "mcp"]) expect(help.out).toContain(`clonelab ${name}`);
    expect(version.out).toMatch(/^\d+\.\d+\.\d+\n$/);
    expect(unknown).toMatchObject({ code: 1, out: "", err: expect.stringContaining("Unknown command: fly") });
    expect(typo).toMatchObject({ code: 1, err: expect.stringContaining("--jsn") });
    expect(missing).toMatchObject({ code: 1, err: expect.stringContaining("needs an address") });
    expect(machine).toMatchObject({ code: 1, value: { error: { message: "There is no file at absent.png." } } });
  });

  it("names a command that the person can type, installed or through npx", async () => {
    const npx = { npm_command: "exec" };
    const [plain, through, lost, help, machine, cursor] = await Promise.all([clonelab(["demo"]), clonelab(["demo"], npx), clonelab(["analyze-url"], npx), clonelab(["--help"], npx), json(["preview", "absent"], npx), clonelab(["setup", "--agent", "cursor", "--npx", "--yes"], { ...npx, HOME: join(dir, "elsewhere"), USERPROFILE: join(dir, "elsewhere") })]);
    expect(plain.out).toMatch(/Next: clonelab preview \S+ --open/);
    expect(through.out).toMatch(/Next: npx clonelab-agents preview \S+ --open/);
    expect(through.out).not.toMatch(/(?<!npx )\bclonelab [a-z]/);
    expect(lost.err).toBe("npx clonelab-agents analyze-url needs an address.\nRun npx clonelab-agents --help for examples.\n");
    expect(help.out).toContain("Write npx clonelab-agents in place of clonelab");
    expect(machine.value.error?.hint).toContain("Run npx clonelab-agents list");
    // There, it is the name of the server and not a command.
    expect(cursor.out).toContain("check that clonelab is on");
  });

  it("goes from a picture to code, then to an export", async () => {
    const { value } = await json(["analyze-image", "shot.png"]);
    const folder = join(dir, "work", ".clonelab", value.id);
    expect(value.folder).toBe(folder);
    expect(await readFile(join(folder, "analysis.md"), "utf8")).toContain("clean-room reconstruction");
    expect(await readFile(join(folder, "code", "gsap", "PageLayout.tsx"), "utf8")).toContain("export function PageLayout(");

    expect((await json(["generate", "latest", "--target", "motion", "--pattern", "tab-morph", "--name", "PlanTabs"])).value).toMatchObject({ written: ["spec.json", join("code", "motion", "PlanTabs.tsx")], kept: [] });
    expect((await clonelab(["list"])).out).toContain(value.id);
    const exported = (await json(["publish", "latest", "--title", "Plan tabs", "--export"])).value;
    expect(exported).toMatchObject({ sent: false, exported: join(folder, "publish", "item.json") });
    expect(JSON.stringify(exported.item)).not.toMatch(/shot|clonelab-cli-/);
  });

  it("does not send anything without a yes", async () => {
    await json(["analyze-image", "shot.png"]);
    // Nothing listens there: an attempt to send would fail differently.
    const { code, value } = await json(["publish", "latest"]);
    expect(code).toBe(1);
    expect(value).toMatchObject({ sent: false, reason: expect.stringContaining("--yes") });
    expect((await json(["publish", "latest", "--yes"])).value.error?.message).toContain("did not answer");
  });

  it("reads a page without a browser, and refuses a private address by default", async () => {
    expect((await json(["analyze-url", site.url])).value.error?.message).toContain("private network");
    const { value } = await json(["analyze-url", site.url, "--allow-private", "--no-interact"]);
    expect(value.analysis).toMatchObject({ mode: "degraded" });
  });

  it("sets up, reports and removes, one file at a time", async () => {
    const refused = await json(["setup"]);
    expect(refused).toMatchObject({ code: 1, value: { applied: false } });
    await expect(readFile(join(dir, "home", ".cursor", "mcp.json"))).rejects.toThrow();

    const done = await json(["setup", "--yes", "--npx"]);
    expect(done.value.results).toEqual([{ agent: "cursor", done: true, backup: null }, { agent: "codex", done: true, backup: null }]);
    expect(JSON.parse(await readFile(join(dir, "home", ".cursor", "mcp.json"), "utf8"))).toEqual({ mcpServers: { clonelab: { command: "npx", args: ["-y", "clonelab-agents", "mcp"] } } });
    const { agents } = (await json(["doctor"])).value as unknown as { agents: { agent: string; connected: boolean }[] };
    expect(agents.filter((one) => one.connected).map((one) => one.agent)).toEqual(["cursor", "codex"]);

    await json(["setup", "--remove", "--yes"]);
    expect(JSON.parse(await readFile(join(dir, "home", ".cursor", "mcp.json"), "utf8"))).toEqual({ mcpServers: {} });
    expect((await json(["setup", "--agent", "emacs"])).value.error?.message).toContain("Unknown agent");
  });

  it("shows the whole thing with nothing: no network, no browser, no ffmpeg", async () => {
    const { code, value } = await json(["demo"]);
    expect(code).toBe(0);
    const { measured, truth, error, files } = value as unknown as { measured: { spring: { stiffness: number; damping: number }; staggerMs: number }; truth: { spring: { stiffness: number; damping: number }; staggerMs: number }; error: number; files: string[] };
    expect(error).toBeLessThan(0.02);
    expect(Math.abs(measured.spring.stiffness / truth.spring.stiffness - 1)).toBeLessThan(0.05);
    expect(Math.abs(measured.spring.damping / truth.spring.damping - 1)).toBeLessThan(0.05);
    expect(Math.abs(measured.staggerMs - truth.staggerMs)).toBeLessThanOrEqual(10);
    for (const target of TARGETS) expect(files.some((path) => path.startsWith(join("code", target))), target).toBe(true);

    // The next steps work on it, and say what is missing instead of failing without a word.
    const match = (await json(["match", "demo"])).value as unknown as { advice: string; matches: { name: string; licence: string; url: string }[] };
    expect(match.matches.length).toBeGreaterThan(0);
    for (const one of match.matches) expect(one).toMatchObject({ licence: expect.any(String), url: expect.stringMatching(/^https:\/\//) });
    expect((await clonelab(["match", "demo"])).out).toMatch(/licen[cs]e/i);
    expect((await json(["verify", "demo"])).value.error).toMatchObject({ message: expect.stringContaining("browser"), hint: expect.any(String) });
    const card = (await json(["card", "demo"])).value as unknown as { path: string; warning: string | null };
    const drawing = await readFile(card.path, "utf8");
    expect(card).toMatchObject({ path: expect.stringMatching(/card\.svg$/), warning: expect.any(String) });
    expect(drawing).toContain("Clean-Room · MIT");
    expect(drawing).not.toMatch(/<image|<script|href=|clonelab-cli-/);
  });

  it("studies a recording of the network, runs what it wrote, and keeps what was changed by hand", async () => {
    await writeFile(join(dir, "work", "orchard.har"), JSON.stringify(demoHar()));
    const { value } = await json(["analyze", "orchard.har"]);
    expect(value).toMatchObject({ kind: "api", start: expect.stringContaining("node "), warnings: expect.any(Array) });
    const folder = join(dir, "work", ".clonelab", value.id);
    const untouched = await json(["verify", value.id, "--min", "100"]);
    expect(untouched).toMatchObject({ code: 0, value: { score: 100 } });
    const shown = await clonelab(["evidence", value.id]);
    for (const heading of ["## Seen", "## Worked out", "## Not known"]) expect(shown.out).toContain(heading);
    expect((await json(["evidence", value.id])).value).toMatchObject({ intact: true, verifiedAt: expect.any(String) });

    const file = join(folder, "code", "README.md");
    await writeFile(file, "# Mine\n");
    const again = await json(["generate", value.id]);
    expect(again).toMatchObject({ code: 1, value: { kept: [join("code", "README.md")] } });
    expect((await clonelab(["generate", value.id, "--target", "css"])).err).toContain("are for interfaces");
    const card = (await json(["card", value.id])).value as unknown as { path: string; score: number };
    expect(card).toMatchObject({ score: 100, path: join(folder, "card.svg") });
    for (const text of [shown.out, await readFile(card.path, "utf8"), await readFile(join(folder, "report.md"), "utf8")]) for (const secret of DEMO_SECRETS) expect(text).not.toContain(secret);

    // Only a server of this computer can be tried, and only an API has something to try.
    expect((await clonelab(["verify", value.id, "--against", "https://example.com"])).err).toContain("not on this computer");
    expect((await clonelab(["analyze", "orchard.har", "--as", "film"])).err).toContain("not a kind of study");
    expect((await clonelab(["publish", value.id])).code).toBe(1);
  });

  it("asks for a star in one line, at the end of a demo or a blueprint, and never in JSON", async () => {
    const ask = "If CloneLab helps, a star keeps it going: https://github.com/HediBannour/clonelab\n";
    const [plain, lab, machine, fork, list] = await Promise.all([clonelab(["demo"]), clonelab(["demo", "sound"]), clonelab(["demo", "--json"]), clonelab(["demo"], { CLONELAB_GITHUB_REPO: "someone/else" }), clonelab(["list"])]);
    for (const { out } of [plain, lab]) {
      expect(out.endsWith(`\n${ask}`)).toBe(true);
      expect(out.split("github.com")).toHaveLength(2);
    }
    expect(fork.out).toMatch(/https:\/\/github\.com\/someone\/else\n$/);
    expect(() => JSON.parse(machine.out)).not.toThrow();
    for (const { out } of [machine, list]) expect(out).not.toContain("a star");
  });

  it("puts a whole product together from invented parts, and it starts from one folder", async () => {
    await json(["demo", "api"]);
    const { value: agent } = await json(["demo", "agent"]);
    const said = await clonelab(["blueprint", "latest", "--name", "Tidewater", "--no-verify"]);
    expect(said).toMatchObject({ code: 0, out: expect.stringContaining("no score") });
    expect(said.out).toMatch(/npm start\n\nIf CloneLab helps, .*\n$/);
    const { code, value } = await json(["blueprint", "--name", "Tidewater"]);
    expect(code).toBe(0);
    expect(value).toMatchObject({ id: expect.stringMatching(/^blueprint-tidewater-/), joined: { score: 100 } });
    for (const path of ["BLUEPRINT.md", "index.html", "package.json", join("product", "start.ts"), join("agent", "harness.ts"), join("api", "api.ts")]) await access(join(value.folder as string, path));
    // It is made of studies, so it is not one of them.
    expect(((await json(["list"])).value as unknown as { id: string }[]).map(({ id }) => id)).toEqual(expect.arrayContaining([agent.id]));
    expect((await clonelab(["list"])).out).not.toContain("blueprint-");
    expect((await clonelab(["preview", value.id])).err).toContain("npm start");
    expect((await clonelab(["blueprint", "nope"])).err).toContain("There is no analysis");
    expect((await clonelab(["demo", "nope"])).err).toContain("There is no demo");
  }, 180_000);

  it("explains what each stack is allowed to do, GSAP included", async () => {
    const [gsap, motion, wrong] = await Promise.all([clonelab(["generate", "pill-navigation", "--target", "gsap", "--json"]), clonelab(["generate", "pill-navigation", "--target", "motion", "--json"]), clonelab(["generate", "pill-navigation", "--target", "flash"])]);
    expect(JSON.parse(gsap.out)).toMatchObject({ licence: { name: "GSAP standard licence", url: "https://gsap.com/community/standard-license/" } });
    expect((JSON.parse(gsap.out) as { files: { content: string }[] }).files[0]?.content).toContain("https://gsap.com/community/standard-license/");
    expect(JSON.parse(motion.out)).toMatchObject({ licence: { name: "MIT" } });
    expect(wrong.err).toContain("single-file-html");
  });

  it("speaks MCP on stdin and stdout", async () => {
    const client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: ["--no-warnings", CLI, "mcp"], env: work.env, cwd: join(dir, "work") }));
    expect((await client.listTools()).tools).toHaveLength(12);
    const result = await client.callTool({ name: "clonelab_analyze_image", arguments: { path: "shot.png" } });
    expect(JSON.stringify(result.content)).toContain(".clonelab");
    await client.close();
  });

  it("explains a refused specification in one sentence with and without --json", async () => {
    const harPath = join(dir, "work", "bad-status.har");
    await writeFile(
      harPath,
      JSON.stringify({
        log: {
          version: "1.2",
          entries: [
            {
              startedDateTime: "2026-01-01T00:00:00.000Z",
              time: 10,
              request: { method: "GET", url: "https://api.example.test/items", httpVersion: "HTTP/1.1", headers: [], queryString: [], cookies: [] },
              response: { status: 99, statusText: "Bad", httpVersion: "HTTP/1.1", headers: [], cookies: [], content: { size: 0, mimeType: "application/json", text: "{}" } },
            },
          ],
        },
      }),
    );
    const [plain, machine] = await Promise.all([
      clonelab(["analyze", harPath, "--as", "api"]),
      json(["analyze", harPath, "--as", "api"]),
    ]);
    expect(plain.code).toBe(1);
    expect(plain.err).toMatch(/CloneLab could not describe what it read/);
    expect(plain.err).toContain("operations.0.answers.0.status");
    expect(plain.err).toContain("template=study.yml");
    expect(plain.err).not.toContain('"too_small"');
    expect(machine.code).toBe(1);
    expect(machine.value.error?.message).toMatch(/CloneLab could not describe what it read/);
    expect(machine.value.error?.message).toContain("operations.0.answers.0.status");
    expect(machine.value.error?.hint).toContain("template=study.yml");
  });
});
