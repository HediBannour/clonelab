import { access, readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { demoStylesheet, readSystem, TARGETS, writeSystem } from "@clonelab/core";
import { tokensOf } from "../../core/src/node/labs/system.ts";
import { afterAll, beforeAll, expect, it } from "vitest";
import { startWorkspace, type Workspace } from "./helpers/workspace.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const { npmPackageName } = JSON.parse(await readFile(join(root, "clonelab.config.json"), "utf8")) as { npmPackageName: string };
const text = (path: string) => readFile(join(root, path), "utf8");
const pages = [...(await readdir(root)), ...(await readdir(join(root, "docs"))).map((name) => join("docs", name))].filter((name) => name.endsWith(".md"));

let work: Workspace;
beforeAll(async () => { work = await startWorkspace(); });
afterAll(() => work.close());

it.each(pages)("%s only points to files that exist", async (page) => {
  const links = [...(await text(page)).matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)].map(([, link = ""]) => link).filter((link) => !/^[a-z]+:/.test(link));
  const missing = await Promise.all(links.map((link) => access(join(root, dirname(page), link)).then(() => null, () => link)));
  expect(missing.filter(Boolean)).toEqual([]);
});

it("every command to copy uses the name that is on npm", async () => {
  const words = (await Promise.all(["README.md", "README.zh-CN.md", "AGENTS.md", "docs/DEPLOY.md", "plugins/clonelab/skills/clonelab/SKILL.md"].map(text))).join("\n");
  const names = [...words.matchAll(/\bnpx (?:-y )?([@/\w-]*clonelab[\w-]*)|"-y", "([^"]+)"|npm install -g (\S+[\w-])/g)].map(([, a, b, c]) => a ?? b ?? c);
  expect(names.length).toBeGreaterThan(20);
  expect([...new Set(names)]).toEqual([npmPackageName]);
});

it("the command has its short name and the name of the package", async () => {
  const { bin } = JSON.parse(await text("packages/cli/package.json")) as { bin: Record<string, string> };
  expect(bin).toEqual({ clonelab: "dist/cli.js", [npmPackageName]: "dist/cli.js" });
});

it("the README names every command, tool and format, and no other", async () => {
  const readme = await text("README.md");
  const help = (await work.clonelab(["--help"])).out;
  const written = new Set([...readme.matchAll(new RegExp(`npx ${npmPackageName} ([a-z][a-z-]+)`, "g"))].map(([, name = ""]) => name));
  expect(written.size).toBeGreaterThan(10);
  expect([...written].filter((name) => !help.includes(`clonelab ${name}`))).toEqual([]);
  const tools = [...(await text("packages/mcp/src/server.ts")).matchAll(/registerTool\("(\w+)"/g)].map(([, name = ""]) => name);
  expect([...new Set(readme.match(/\bclonelab_\w+/g))].sort()).toEqual(tools.sort());
  for (const target of TARGETS) expect(readme).toContain(`\`${target}\``);
});

it("the numbers said about the design system are those of its code", async () => {
  const found = tokensOf(demoStylesheet());
  const spec = found && readSystem(found.tokens, found.transitions, { label: "x.css", where: "the stylesheet" })?.spec;
  if (!spec) throw new Error("The demo cannot be read");
  const parts = writeSystem(spec).find(({ path }) => path === "README.md")?.content.match(/`components\.css`, `behave\.ts` \| (.+) \|/)?.[1]?.split(", ") ?? [];
  expect([Object.keys(spec.seed).length, parts.length]).toEqual([20, 16]);
  for (const page of ["README.md", "apps/dashboard/src/labs.ts"]) expect(await text(page)).toMatch(/twenty values[^|"]*sixteen components/);
});
