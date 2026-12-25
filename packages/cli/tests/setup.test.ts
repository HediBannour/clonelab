import { chmod, lstat, mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parse } from "smol-toml";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AGENT_IDS, entryFor, type Machine, planAgent } from "../src/setup/agents.ts";
import { editJson, editToml, replaceFile } from "../src/setup/files.ts";

const entry = { command: "npx", args: ["-y", "clonelab-agents", "mcp"] };
const changed = (edit: ReturnType<typeof editJson>) => {
  if (edit.state !== "change") throw new Error(`Expected a change, got ${edit.state}`);
  return edit.next;
};

let dir: string;
beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), "clonelab-setup-")); });
afterAll(() => rm(dir, { recursive: true, force: true }));

describe("JSON settings", () => {
  it("starts a file, adds to one, updates one, and is done the second time", () => {
    expect(JSON.parse(changed(editJson(null, "clonelab", entry)))).toEqual({ mcpServers: { clonelab: entry } });
    const text = '{\n\t"theme": "dark",\n\t"mcpServers": {\n\t\t"other": { "url": "https://x.test" },\n\t\t"clonelab": { "command": "old", "args": [], "env": { "CLONELAB_ALLOW_PRIVATE": "1" } }\n\t}\n}';
    const next = changed(editJson(text, "clonelab", entry));
    // Settings the person added to our own entry survive an update.
    expect(JSON.parse(next)).toEqual({ theme: "dark", mcpServers: { other: { url: "https://x.test" }, clonelab: { ...entry, env: { CLONELAB_ALLOW_PRIVATE: "1" } } } });
    expect(next).toContain('\n\t"theme"');
    expect(editJson(next, "clonelab", entry).state).toBe("same");
    expect(JSON.parse(changed(editJson(next, "clonelab", null)))).toEqual({ theme: "dark", mcpServers: { other: { url: "https://x.test" } } });
    expect(editJson(null, "clonelab", null).state).toBe("same");
  });

  it("does not touch what it does not understand", () => {
    for (const text of ['{ "mcpServers": {}, // note\n }', "[1]", '{ "mcpServers": [] }', '"text"']) expect(editJson(text, "clonelab", entry).state).toBe("blocked");
  });
});

describe("TOML settings", () => {
  const text = '# mine\nmodel = "a"\n\n[mcp_servers.docs] # keep\ncommand = "docs"\n\n[mcp_servers.clonelab]\ncommand = "old"\nargs = []\n\n[mcp_servers.clonelab.env]\nA = "1"\n\n[profiles.fast]\nmodel = "b"\n';
  it("changes one section and keeps comments and order", () => {
    const next = changed(editToml(text, "clonelab", entry));
    expect(next).toContain("# mine");
    expect(next).toContain("[mcp_servers.docs] # keep");
    expect(parse(next)).toMatchObject({ model: "a", profiles: { fast: { model: "b" } }, mcp_servers: { docs: { command: "docs" }, clonelab: entry } });
    expect(editToml(next, "clonelab", entry).state).toBe("same");
    expect(parse(changed(editToml(next, "clonelab", null)))).toEqual({ model: "a", profiles: { fast: { model: "b" } }, mcp_servers: { docs: { command: "docs" } } });
    expect(parse(changed(editToml(null, "clonelab", entry)))).toMatchObject({ mcp_servers: { clonelab: entry } });
  });

  it("keeps the comments that follow the section, and the settings the person added", () => {
    const own = '[mcp_servers.clonelab]\n# slow computer\ncommand = "old" # mine\nargs = [\n  "a", # first\n  "b",\n]\nenabled = false\ntool_timeout_sec = 300\n\n[mcp_servers.clonelab.env]\nCLONELAB_ALLOW_PRIVATE = "1"\n';
    const after = '\n# [mcp_servers.github]\n# command = "gh-mcp"\n\n\n[profiles.fast]\nmodel = "b"\n';
    const updated = changed(editToml(own + after, "clonelab", entry));
    expect(parse(updated)).toMatchObject({ mcp_servers: { clonelab: { ...entry, enabled: false, tool_timeout_sec: 300, env: { CLONELAB_ALLOW_PRIVATE: "1" } } } });
    expect(updated).toBe('[mcp_servers.clonelab]\n# slow computer\ncommand = "npx" # mine\nargs = ["-y", "clonelab-agents", "mcp"]\nenabled = false\ntool_timeout_sec = 300\n\n[mcp_servers.clonelab.env]\nCLONELAB_ALLOW_PRIVATE = "1"\n' + after);
    expect(changed(editToml(`model = "a"\n\n${own}${after}`, "clonelab", null))).toBe(`model = "a"\n${after}`);
    // Windows line ends stay as they are.
    expect(changed(editToml('model = "a"\r\n', "clonelab", entry))).toMatch(/^model = "a"\r\n\r\n\[mcp_servers\.clonelab\]\r\n/);
  });

  it("refuses shapes it cannot edit safely", () => {
    expect(editToml("model = ", "clonelab", entry).state).toBe("blocked");
    expect(editToml('mcp_servers = { clonelab = { command = "x" } }\n', "clonelab", entry).state).toBe("blocked");
    expect(editToml('note = """\n[mcp_servers.clonelab]\n"""\n', "clonelab", entry).state).not.toBe("same");
    expect(editToml('note = """\n[mcp_servers.clonelab]\ntext\n"""\n', "clonelab", entry).state).toBe("blocked");
  });
});

describe("writing", () => {
  it("keeps every previous version, the permissions and the link", async () => {
    const real = join(dir, "real.json");
    const link = join(dir, "link.json");
    await writeFile(real, "one");
    await chmod(real, 0o600);
    await symlink(real, link);
    const now = new Date();
    const first = await replaceFile(link, "two", now);
    const second = await replaceFile(link, "three", now);
    expect(await readFile(first!, "utf8")).toBe("one");
    expect(await readFile(second!, "utf8")).toBe("two");
    expect(await readFile(real, "utf8")).toBe("three");
    expect((await lstat(link)).isSymbolicLink()).toBe(true);
    expect((await stat(real)).mode & 0o777).toBe(0o600);
    expect((await readdir(dir)).filter((name) => name.endsWith(".tmp"))).toEqual([]);
  });
});

describe("agents", () => {
  const machine = (platform: NodeJS.Platform, home: string, env: NodeJS.ProcessEnv = {}): Machine => ({ platform, home, env: { PATH: "", ...env } });

  it("starts npx the way each system needs", () => {
    expect(entryFor({ kind: "npx", packageName: "clonelab-agents" }, "linux")).toEqual(entry);
    expect(entryFor({ kind: "npx", packageName: "clonelab-agents" }, "win32")).toEqual({ command: "cmd", args: ["/c", "npx", "-y", "clonelab-agents", "mcp"] });
    expect(entryFor({ kind: "local", node: "/bin/node", script: "/x/cli.js" }, "darwin")).toEqual({ command: "/bin/node", args: ["/x/cli.js", "mcp"] });
  });

  it("knows where each agent keeps its settings", async () => {
    const path = async (agent: (typeof AGENT_IDS)[number], where: Machine) => (await planAgent(agent, entry, where)).path;
    expect(await path("claude-desktop", machine("darwin", "/Users/x"))).toBe("/Users/x/Library/Application Support/Claude/claude_desktop_config.json");
    expect(await path("claude-desktop", machine("linux", "/home/x"))).toBe("/home/x/.config/Claude/claude_desktop_config.json");
    expect(await path("claude-desktop", machine("win32", "/w", { APPDATA: "/w/Roaming", LOCALAPPDATA: "/w/Local" }))).toBe("/w/Roaming/Claude/claude_desktop_config.json");
    const store = join(dir, "win", "Local", "Packages", "Claude_abc123", "LocalCache", "Roaming", "Claude");
    await mkdir(store, { recursive: true });
    expect(await path("claude-desktop", machine("win32", dir, { APPDATA: join(dir, "win", "Roaming"), LOCALAPPDATA: join(dir, "win", "Local") }))).toBe(join(store, "claude_desktop_config.json"));
    expect(await path("cursor", machine("linux", "/home/x"))).toBe("/home/x/.cursor/mcp.json");
    expect(await path("codex", machine("linux", "/home/x", { CODEX_HOME: "/data/codex" }))).toBe("/data/codex/config.toml");
    expect(await path("claude-code", machine("linux", "/home/x"))).toBe("/home/x/.claude.json");
  });

  it("finds nothing on an empty computer, and offers a command when claude is missing", async () => {
    const plans = await Promise.all(AGENT_IDS.map((agent) => planAgent(agent, entry, machine("linux", join(dir, "nobody")))));
    expect(plans.map((plan) => plan.found)).toEqual([false, false, false, false]);
    expect(plans[0]).toMatchObject({ state: "blocked", preview: "claude mcp add --scope user --transport stdio clonelab -- npx -y clonelab-agents mcp" });
  });

  describe.skipIf(process.platform === "win32")("Claude Code", () => {
    /** Stands in for the real command: writes down what it was asked, edits the settings the same way, and can fail on demand. */
    async function fakeClaude(name: string, settings: unknown, failing: "never" | "once" | "always" = "never") {
      const home = join(dir, name);
      const bin = join(home, "bin");
      await mkdir(bin, { recursive: true });
      await writeFile(join(home, ".claude.json"), JSON.stringify(settings));
      await writeFile(join(bin, "claude"), `#!${process.execPath}
const fs = require("node:fs");
const [, , ...args] = process.argv;
const file = ${JSON.stringify(join(home, ".claude.json"))}, log = ${JSON.stringify(join(home, "log"))};
fs.appendFileSync(log, JSON.stringify(args) + "\\n");
const settings = JSON.parse(fs.readFileSync(file, "utf8"));
if (args[1] === "remove") delete settings.mcpServers.clonelab;
if (args[1] === "add") {
  const adds = fs.readFileSync(log, "utf8").split("\\n").filter((line) => line.includes('"add"')).length;
  if (${JSON.stringify(failing)} === "always" || (${JSON.stringify(failing)} === "once" && adds === 1)) { console.error("no room"); process.exit(1); }
  const cut = args.indexOf("--");
  const env = Object.fromEntries(args.slice(0, cut).flatMap((arg, i) => (args[i - 1] === "--env" ? [[arg.slice(0, arg.indexOf("=")), arg.slice(arg.indexOf("=") + 1)]] : [])));
  settings.mcpServers = { ...settings.mcpServers, clonelab: { type: "stdio", command: args[cut + 1], args: args.slice(cut + 2), env } };
}
fs.writeFileSync(file, JSON.stringify(settings));
`, { mode: 0o755 });
      const read = async () => JSON.parse(await readFile(join(home, ".claude.json"), "utf8")) as { mcpServers: Record<string, unknown> };
      return { home, read, plan: (next: typeof entry | null) => planAgent("claude-code", next, machine("linux", home, { PATH: bin })) };
    }
    const old = { type: "stdio", command: "/bin/old", args: ["mcp"], env: { CLONELAB_ALLOW_PRIVATE: "1", KEY: "s3cret value" } };

    it("keeps the variables of the entry and a copy of the file", async () => {
      const { read, plan } = await fakeClaude("cc-update", { theme: "dark", mcpServers: { clonelab: old } });
      const change = await plan(entry);
      expect(change.state).toBe("update");
      expect(change.preview).toContain("--env CLONELAB_ALLOW_PRIVATE=");
      expect(change.preview).not.toContain("s3cret");
      const { backup } = await change.apply();
      expect((await read()).mcpServers.clonelab).toEqual({ type: "stdio", ...entry, env: old.env });
      expect(JSON.parse(await readFile(backup!, "utf8"))).toEqual({ theme: "dark", mcpServers: { clonelab: old } });
    });

    it("puts the previous entry back when the new one is refused", async () => {
      const { read, plan } = await fakeClaude("cc-once", { mcpServers: { clonelab: old } }, "once");
      await expect((await plan(entry)).apply()).rejects.toThrow(/no room.*put back/s);
      expect((await read()).mcpServers.clonelab).toEqual(old);
      const lost = await fakeClaude("cc-always", { mcpServers: { clonelab: old } }, "always");
      await expect((await lost.plan(entry)).apply()).rejects.toThrow(/no room.*\.bak/s);
    });

    it("leaves an entry alone when it cannot carry everything over", async () => {
      const { plan, home } = await fakeClaude("cc-extra", { mcpServers: { clonelab: { ...old, timeout: 9 } } });
      expect(await plan(entry)).toMatchObject({ state: "blocked", preview: expect.stringContaining("claude mcp remove") });
      expect(await plan(null)).toMatchObject({ state: "remove" });
      expect(await readdir(home)).not.toContain("log");
    });
  });

  it("applies to the file as it is now, not as it was when the preview was shown", async () => {
    const home = join(dir, "race");
    const file = join(home, ".cursor", "mcp.json");
    await mkdir(dirname(file), { recursive: true });
    const plan = await planAgent("cursor", entry, machine("linux", home));
    await writeFile(file, '{ "mcpServers": { "late": { "command": "x" } } }');
    await plan.apply();
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual({ mcpServers: { late: { command: "x" }, clonelab: entry } });
  });
});
