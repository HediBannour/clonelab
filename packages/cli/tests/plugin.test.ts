import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, it } from "vitest";
import { entryFor } from "../src/setup/agents.ts";
import { startWorkspace, type Workspace } from "./helpers/workspace.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const folder = "plugins/clonelab";
const text = (path: string) => readFile(join(root, path), "utf8");
const json = async (path: string) => JSON.parse(await text(path)) as Record<string, unknown>;

let work: Workspace;
beforeAll(async () => { work = await startWorkspace(); });
afterAll(() => work.close());

it("Claude Code and Codex read the same plugin, at the version of the package", async () => {
  const [{ version, license }, { siteUrl, githubRepo }, portable, claude] = await Promise.all([json("packages/cli/package.json"), json("clonelab.config.json"), json(`${folder}/plugin.json`), json(`${folder}/.claude-plugin/plugin.json`)]);
  const { $schema, extensions, ...identity } = portable;
  const { displayName, mcpServers, ...same } = claude;
  expect(same).toEqual(identity);
  expect(identity).toMatchObject({ name: "clonelab", version, license, homepage: siteUrl, repository: `https://github.com/${String(githubRepo)}` });
  expect($schema).toBe("https://agent-plugins.org/schemas/1.0.0/plugin.schema.json");
  expect(extensions).toMatchObject({ "com.openai": { interface: { displayName } } });
  expect(mcpServers).toEqual({ clonelab: entryFor({ kind: "npx", packageName: "clonelab-agents" }, "linux") });
});

it("an agent that starts plugins in their own folder keeps the studies through an update", async () => {
  // Without cwd, the server starts in the folder of the plugin, and an update throws that folder away.
  expect((await json(`${folder}/mcp.json`)).mcpServers).toEqual({ clonelab: { type: "stdio", ...entryFor({ kind: "npx", packageName: "clonelab-agents" }, "linux"), cwd: "${PLUGIN_DATA}" } });
});

it("both catalogues lead to the plugin", async () => {
  const [claude, codex] = await Promise.all([json(".claude-plugin/marketplace.json"), json(".agents/plugins/marketplace.json")]);
  expect(claude).toMatchObject({ name: "clonelab", plugins: [{ name: "clonelab", source: `./${folder}` }] });
  expect(codex).toMatchObject({ name: "clonelab", plugins: [{ name: "clonelab", source: { source: "local", path: `./${folder}` } }] });
  expect(await text(`${folder}/assets/icon.svg`)).toBe(await text("apps/dashboard/public/icon.svg"));
});

it("the skill can be found, and names only tools and commands that exist", async () => {
  expect(await readdir(join(root, folder, "skills"))).toEqual(["clonelab"]);
  const skill = await text(`${folder}/skills/clonelab/SKILL.md`);
  expect(skill).toMatch(/^---\nname: clonelab\ndescription: .{100,1024}\n/);
  const tools = new Set([...(await text("packages/mcp/src/server.ts")).matchAll(/registerTool\("(\w+)"/g)].map(([, name = ""]) => name));
  expect([...new Set(skill.match(/\bclonelab_[a-z_]+/g))].filter((name) => !tools.has(name))).toEqual([]);
  const help = (await work.clonelab(["--help"])).out;
  const commands = [...skill.matchAll(/npx clonelab-agents ([a-z]+)/g)].map(([, name = ""]) => name);
  expect(commands.length).toBeGreaterThan(4);
  expect(commands.filter((name) => !help.includes(`clonelab ${name}`))).toEqual([]);
});
