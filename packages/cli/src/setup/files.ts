import { constants, copyFile, mkdir, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { parse as parseToml } from "smol-toml";

export interface Entry { command: string; args: string[] }

/** What a config file becomes. `null` means it should not be touched. */
export type Edit = { state: "same" | "change"; next: string } | { state: "blocked"; reason: string };

export async function readText(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** Copies a file next to itself, with the date in the name. */
export async function keepCopy(path: string, stamp = new Date()): Promise<string> {
  const target = await realpath(path);
  const name = `${target}.${stamp.toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-")}`;
  // Never over an older copy: that one may be the original.
  for (let i = 0; ; i++) {
    const candidate = `${name}${i ? `-${i}` : ""}.bak`;
    try {
      await copyFile(target, candidate, constants.COPYFILE_EXCL);
      return candidate;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST" || i > 50) throw error;
    }
  }
}

/** Replaces a file in one step, so an agent never reads half of it. The old version is kept next to it. */
export async function replaceFile(path: string, content: string, stamp = new Date()): Promise<string | null> {
  const target = await realpath(path).catch(() => path);
  const before = await stat(target).catch(() => null);
  await mkdir(dirname(target), { recursive: true });
  const backup = before ? await keepCopy(target, stamp) : null;
  const draft = `${target}.${process.pid}.tmp`;
  try {
    await writeFile(draft, content, { mode: before ? before.mode & 0o777 : 0o600 });
    await rename(draft, target);
  } catch (error) {
    await rm(draft, { force: true });
    throw error;
  }
  return backup;
}

type Json = Record<string, unknown>;
export const isObject = (value: unknown): value is Json => value !== null && typeof value === "object" && !Array.isArray(value);

/** The entry of one server in an "mcpServers" file, or undefined when there is none or the file cannot be read. */
export function readEntry(text: string | null, name: string): unknown {
  try {
    const root: unknown = JSON.parse(text ?? "");
    return isObject(root) && isObject(root.mcpServers) ? root.mcpServers[name] : undefined;
  } catch {
    return undefined;
  }
}

/** Sets or removes one server in an "mcpServers" file, and leaves the rest exactly as it is. */
export function editJson(text: string | null, name: string, entry: Entry | null): Edit {
  let root: unknown = {};
  if (text?.trim()) {
    try {
      root = JSON.parse(text.replace(/^\uFEFF/, ""));
    } catch {
      return { state: "blocked", reason: "This file is not plain JSON, so it was left alone." };
    }
  }
  if (!isObject(root) || (root.mcpServers !== undefined && !isObject(root.mcpServers))) return { state: "blocked", reason: "This file does not have the expected shape, so it was left alone." };
  const servers = { ...(root.mcpServers as Json | undefined) };
  const current = servers[name];
  if (entry ? isDeepStrictEqual(isObject(current) ? { command: current.command, args: current.args } : null, { ...entry }) : current === undefined) return { state: "same", next: text ?? "" };
  if (entry) servers[name] = { ...(isObject(current) ? current : {}), ...entry };
  else Reflect.deleteProperty(servers, name);
  const indent = /^\{\r?\n([ \t]+)/.exec(text ?? "")?.[1] ?? "  ";
  return { state: "change", next: `${JSON.stringify({ ...root, mcpServers: servers }, null, indent)}\n` };
}

const tomlLines = ({ command, args }: Entry) => ({ command: `command = ${JSON.stringify(command)}`, args: `args = ${JSON.stringify(args).replace(/","/g, '", "')}` });

const readToml = (text: string): Json | null => {
  try {
    return parseToml(text) as Json;
  } catch {
    return null;
  }
};

/** Swaps `command` and `args` between two lines of a section. Everything else there belongs to the person. Null when a value has no clear end. */
function swapToml(lines: string[], entry: Entry): string[] | null {
  const fresh = tomlLines(entry);
  const out: string[] = [];
  const done = new Set<string>();
  for (let i = 0; i < lines.length; i++) {
    const first = lines[i] ?? "";
    if (/^\s*(?:#|$)/.test(first)) { out.push(first); continue; }
    // An array can go on over several lines: the value ends where the lines read so far make sense.
    let end = i;
    let piece = readToml(first);
    while (!piece && end + 1 < lines.length) piece = readToml(lines.slice(i, ++end + 1).join("\n"));
    if (!piece) return null;
    const [key = ""] = Object.keys(piece);
    if (key === "command" || key === "args") {
      const comment = end > i ? "" : [...first.matchAll(/\s*#/g)].map(({ index }) => index).find((at) => isDeepStrictEqual(readToml(first.slice(0, at)), piece));
      out.push(fresh[key] + (typeof comment === "number" ? first.slice(comment) : ""));
      done.add(key);
    } else out.push(...lines.slice(i, end + 1));
    i = end;
  }
  return [...(["command", "args"] as const).filter((key) => !done.has(key)).map((key) => fresh[key]), ...out];
}

/** Same thing for Codex. The file is edited as text, to keep comments, then checked by parsing it again. */
export function editToml(text: string | null, name: string, entry: Entry | null): Edit {
  const source = (text ?? "").replace(/\r\n/g, "\n");
  const before = readToml(source);
  if (!before) return { state: "blocked", reason: "This file is not valid TOML, so it was left alone." };
  const serversOf = (value: Json): Json => (isObject(value.mcp_servers) ? value.mcp_servers : {});
  const current = serversOf(before)[name];
  if (entry ? isDeepStrictEqual(isObject(current) ? { command: current.command, args: current.args } : null, { ...entry }) : current === undefined) return { state: "same", next: text ?? "" };

  const refused: Edit = { state: "blocked", reason: "This file writes its servers in a way CloneLab cannot edit safely, so it was left alone." };
  const lines = source.split("\n");
  const isOwn = (line: string) => new RegExp(`^\\s*\\[mcp_servers\\.(?:${name}|"${name}")(?:\\.[^\\]]+)?\\]`).test(line);
  const isMain = (line: string) => new RegExp(`^\\s*\\[mcp_servers\\.(?:${name}|"${name}")\\]`).test(line);
  const next: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!isOwn(line)) { next.push(line); continue; }
    // What follows the last value of a section, such as another section that is commented out, is not part of it.
    let end = i;
    for (let j = i + 1; j < lines.length && !/^\s*\[/.test(lines[j] ?? ""); j++) if (!/^\s*(?:#|$)/.test(lines[j] ?? "")) end = j;
    if (entry) {
      const inside = isMain(line) ? swapToml(lines.slice(i + 1, end + 1), entry) : lines.slice(i + 1, end + 1);
      if (!inside) return refused;
      next.push(line, ...inside);
    } else if (next.at(-1)?.trim() === "" && (lines[end + 1] ?? "").trim() === "") next.pop();
    i = end;
  }
  if (entry && current === undefined) {
    while (next.at(-1)?.trim() === "") next.pop();
    const { command, args } = tomlLines(entry);
    // The first start may have to download the package, and a page can take a while to measure.
    next.push(...(next.length ? [""] : []), `[mcp_servers.${name}]`, command, args, "startup_timeout_sec = 60", "tool_timeout_sec = 180", "");
  }

  const written = next.join("\n");
  const after = readToml(written);
  if (!after) return refused;
  const others = (value: Json) => {
    const { [name]: _own, ...servers } = serversOf(value);
    return { ...value, mcp_servers: servers };
  };
  const own = serversOf(after)[name];
  const wanted = entry && { ...(isObject(current) ? current : { startup_timeout_sec: 60, tool_timeout_sec: 180 }), ...entry };
  if (!isDeepStrictEqual(others(before), others(after)) || (wanted ? !isObject(own) || !isDeepStrictEqual({ ...own }, wanted) : own !== undefined)) return refused;
  return { state: "change", next: text?.includes("\r\n") ? written.replace(/\n/g, "\r\n") : written };
}
