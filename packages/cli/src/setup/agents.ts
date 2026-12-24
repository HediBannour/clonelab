import { spawn } from "node:child_process";
import { access, constants, readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { type Edit, editJson, editToml, type Entry, isObject, keepCopy, readEntry, readText, replaceFile } from "./files.ts";

export const SERVER_NAME = "clonelab";
export const AGENT_IDS = ["claude-code", "claude-desktop", "cursor", "codex"] as const;
export type AgentId = (typeof AGENT_IDS)[number];

export interface Machine { platform: NodeJS.Platform; home: string; env: NodeJS.ProcessEnv }
export const thisMachine = (): Machine => ({ platform: process.platform, home: homedir(), env: process.env });

export interface Plan {
  agent: AgentId;
  label: string;
  /** Whether this agent seems to be on this computer. */
  found: boolean;
  path: string;
  state: "add" | "update" | "remove" | "same" | "blocked";
  /** What the person is about to accept, or can paste by hand. */
  preview: string;
  reason?: string;
  after: string;
  apply(): Promise<{ backup: string | null }>;
}

const exists = (path: string) => stat(path).then(() => true, () => false);

async function onPath(name: string, { platform, env }: Machine): Promise<boolean> {
  const names = platform === "win32" ? [`${name}.cmd`, `${name}.exe`, `${name}.ps1`] : [name];
  for (const folder of (env.PATH ?? env.Path ?? "").split(platform === "win32" ? ";" : delimiter).filter(Boolean)) {
    for (const file of names) if (await access(join(folder, file), constants.X_OK).then(() => true, () => false)) return true;
  }
  return false;
}

/** npx has to go through cmd on Windows, because it is a script there and not a program. */
export function entryFor(command: { kind: "npx"; packageName: string } | { kind: "local"; node: string; script: string }, platform: NodeJS.Platform): Entry {
  if (command.kind === "local") return { command: command.node, args: [command.script, "mcp"] };
  const args = ["-y", command.packageName, "mcp"];
  return platform === "win32" ? { command: "cmd", args: ["/c", "npx", ...args] } : { command: "npx", args };
}

async function desktopFolder({ platform, home, env }: Machine): Promise<string> {
  if (platform === "darwin") return join(home, "Library", "Application Support", "Claude");
  if (platform !== "win32") return join(env.XDG_CONFIG_HOME ?? join(home, ".config"), "Claude");
  // The Microsoft Store build keeps its files in its own package folder.
  const packages = join(env.LOCALAPPDATA ?? join(home, "AppData", "Local"), "Packages");
  const store = (await readdir(packages).catch((): string[] => [])).find((name) => name.startsWith("Claude_"));
  const inside = store && join(packages, store, "LocalCache", "Roaming", "Claude");
  return inside && (await exists(inside)) ? inside : join(env.APPDATA ?? join(home, "AppData", "Roaming"), "Claude");
}

const jsonSnippet = ({ command, args }: Entry) => `{
  "mcpServers": {
    "${SERVER_NAME}": {
      "command": ${JSON.stringify(command)},
      "args": [${args.map((arg) => JSON.stringify(arg)).join(", ")}]
    }
  }
}`;

async function fileFor(agent: Exclude<AgentId, "claude-code">, machine: Machine) {
  const { home, env } = machine;
  if (agent === "claude-desktop") {
    const folder = await desktopFolder(machine);
    return { label: "Claude Desktop", path: join(folder, "claude_desktop_config.json"), found: await exists(folder), edit: editJson, after: "Quit Claude Desktop completely, then open it again." };
  }
  if (agent === "cursor") {
    const folder = join(home, ".cursor");
    return { label: "Cursor", path: join(folder, "mcp.json"), found: await exists(folder), edit: editJson, after: "Open Cursor Settings, then MCP, and check that clonelab is on." };
  }
  const folder = env.CODEX_HOME ?? join(home, ".codex");
  return { label: "Codex", path: join(folder, "config.toml"), found: (await exists(folder)) || (await onPath("codex", machine)), edit: editToml, after: "Start a new Codex session." };
}

const run = (args: string[], { platform, env }: Machine) => new Promise<void>((resolve, reject) => {
  const [command, list] = platform === "win32" ? ["cmd", ["/c", "claude", ...args]] : ["claude", args];
  const child = spawn(command, list, { env, stdio: ["ignore", "ignore", "pipe"], timeout: 60_000 });
  let problem = "";
  child.stderr.on("data", (chunk: Buffer) => { problem = (problem + chunk.toString()).slice(-400); });
  child.on("error", reject);
  child.on("close", (code) => { if (code === 0) resolve(); else reject(new Error(problem.trim() || `claude exited with code ${code}`)); });
});

const isText = (value: unknown): value is string => typeof value === "string";

/** An entry as the claude command can write it again, or null when it holds something the command has no option for. */
function readClaudeEntry(value: unknown): { entry: Entry; env: Record<string, string> } | null {
  if (!isObject(value)) return null;
  const { type = "stdio", command, args = [], env = {}, ...rest } = value;
  if (type !== "stdio" || !isText(command) || !Array.isArray(args) || !args.every(isText) || !isObject(env) || !Object.values(env).every(isText) || Object.keys(rest).length) return null;
  return { entry: { command, args }, env: env as Record<string, string> };
}

/** Claude Code rewrites its own settings file while it runs, so the change goes through its own command. */
async function planClaudeCode(entry: Entry | null, machine: Machine): Promise<Plan> {
  const path = join(machine.env.CLAUDE_CONFIG_DIR ?? machine.home, ".claude.json");
  const text = await readText(path).catch(() => null);
  const command = await onPath("claude", machine);
  const edit = editJson(text, SERVER_NAME, entry);
  const current = readEntry(text, SERVER_NAME);
  const known = current !== undefined;
  const old = readClaudeEntry(current);
  const env = old?.env ?? {};
  const addArgs = (one: Entry) => ["mcp", "add", "--scope", "user", "--transport", "stdio", SERVER_NAME, ...Object.entries(env).flatMap(([name, value]) => ["--env", `${name}=${value}`]), "--", one.command, ...one.args];
  const add = entry && addArgs(entry);
  const remove = ["mcp", "remove", "--scope", "user", SERVER_NAME];
  // Variables often hold keys, and this is shown on a screen.
  const quote = (arg: string, i: number, all: string[]) => (all[i - 1] === "--env" ? `${arg.slice(0, arg.indexOf("="))}=...` : /^[\w@%+=:,./-]+$/.test(arg) ? arg : `"${arg}"`);
  const base = { agent: "claude-code" as const, label: "Claude Code", found: command || text !== null, path, after: "Start a new Claude Code session." };
  const shown = [...(known ? [remove] : []), ...(add ? [add] : [])].map((args) => `claude ${args.map(quote).join(" ")}`).join("\n");
  const leave = (reason: string): Plan => ({ ...base, state: "blocked", reason, preview: shown, apply: () => Promise.resolve({ backup: null }) });
  if (edit.state === "same") return { ...base, state: "same", preview: "", apply: () => Promise.resolve({ backup: null }) };
  if (!command) return leave("The claude command was not found. Run this where it is available:");
  if (entry && known && !old) return leave("This entry has settings that the claude command cannot write again, so it was left alone. To replace it:");
  // On Windows the command goes through cmd, which would give these characters a meaning of its own.
  if (machine.platform === "win32" && add?.some((arg) => /["%!^&|<>\r\n]/.test(arg))) return leave("This entry contains characters that cannot be passed on safely on Windows. To change it yourself:");
  return {
    ...base,
    state: !entry ? "remove" : known ? "update" : "add",
    preview: shown,
    apply: async () => {
      const backup = text === null ? null : await keepCopy(path);
      if (known) await run(remove, machine);
      try {
        if (add) await run(add, machine);
      } catch (error) {
        const problem = error instanceof Error ? error.message : String(error);
        if (!old) throw error;
        const restored = await run(addArgs(old.entry), machine).then(() => true, () => false);
        throw new Error(`${problem.replace(/\.$/, "")}. ${restored ? "The previous entry was put back." : `The previous settings are in ${backup}.`}`, { cause: error });
      }
      return { backup };
    },
  };
}

/** Works out what would change, without changing anything. `entry` is null to remove CloneLab. */
export async function planAgent(agent: AgentId, entry: Entry | null, machine: Machine = thisMachine()): Promise<Plan> {
  if (agent === "claude-code") return planClaudeCode(entry, machine);
  const { edit, ...target } = await fileFor(agent, machine);
  const text = await readText(target.path);
  const result: Edit = edit(text, SERVER_NAME, entry);
  const known = text !== null && edit(text, SERVER_NAME, null).state !== "same";
  const whole = !entry ? "" : agent === "codex" ? tomlSnippet(entry) : jsonSnippet(entry);
  // An update only touches the command: the rest of the section is not shown, because it does not change.
  const snippet = known && agent === "codex" ? whole.split("\n").slice(0, 3).join("\n") : whole;
  if (result.state === "blocked") return { agent, ...target, state: "blocked", reason: result.reason, preview: snippet, apply: () => Promise.resolve({ backup: null }) };
  if (result.state === "same") return { agent, ...target, state: "same", preview: "", apply: () => Promise.resolve({ backup: null }) };
  return {
    agent,
    ...target,
    state: !entry ? "remove" : known ? "update" : "add",
    preview: snippet,
    apply: async () => {
      // The file may have changed while the person was reading the preview.
      const fresh = edit(await readText(target.path), SERVER_NAME, entry);
      if (fresh.state === "blocked") throw new Error(fresh.reason);
      return { backup: fresh.state === "change" ? await replaceFile(target.path, fresh.next) : null };
    },
  };
}

const tomlSnippet = (entry: Entry) => {
  const edit = editToml(null, SERVER_NAME, entry);
  return edit.state === "change" ? edit.next.trim() : "";
};
