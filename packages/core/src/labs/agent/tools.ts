import { fieldName, type Schema, word } from "../shape.ts";
import type { AgentTool } from "./spec.ts";

type Kind = AgentTool["kind"];
type Effect = AgentTool["effect"];
type Fields = AgentTool["fields"];

/** "mcp__tracker__createIssue" → ["create", "issue"]. The name of a server says nothing about what a tool does. */
export const wordsOfName = (name: string): string[] => (name.split("__").at(-1) ?? name).replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

const VERBS: [Effect, ReadonlySet<string>][] = [
  ["run", new Set("bash shell sh exec execute run terminal command cmd python script eval interpreter start restart kill launch spawn task agent delegate computer click type navigate press".split(" "))],
  ["send", new Set("send post publish email mail message reply comment notify push deploy release merge pay refund charge transfer invite tweet share submit order book buy call approve cancel tag".split(" "))],
  ["write", new Set("write edit create update delete remove set add insert replace patch apply save move rename put upload commit mkdir copy append modify change archive assign close open_issue".split(" "))],
  ["read", new Set("read get list search find fetch view open glob grep ls cat query lookup look show describe browse check status diff count head tail load retrieve inspect watch wait explore scan stat log logs".split(" "))],
];
const TO_OTHERS = new Set("issue ticket comment message email mail invite event post tweet pr pull review release payment order discussion thread channel".split(" "));
const OUTSIDE = new Set("web internet url page browser fetch browse website http download email emails mail inbox message messages issue issues ticket tickets comment comments review reviews feed rss tweet tweets slack discord".split(" "));

export function effectOf(name: string): { effect: Effect; known: boolean } {
  const words = wordsOfName(name);
  for (const one of words) {
    const found = VERBS.find(([, verbs]) => verbs.has(one));
    if (!found) continue;
    // Something that is made for other people to read is sent.
    if (found[0] === "write" && words.some((other) => other !== one && TO_OTHERS.has(other))) return { effect: "send", known: true };
    return { effect: found[0], known: true };
  }
  // Nobody knows, so a person decides.
  return { effect: "run", known: false };
}
export const isOutside = (name: string, effect: Effect) => effect === "read" && wordsOfName(name).some((one) => OUTSIDE.has(one));

const typeOf = (schema: Schema | undefined) => (Array.isArray(schema?.type) ? schema.type : schema?.type ? [schema.type] : []);
const FIELD = {
  path: /^(?:path|file|file_?path|file_?name|target_?file|notebook_?path|relative_?path|absolute_?path|uri)$/i,
  folder: /^(?:path|dir|directory|folder|cwd|root|dir_?path)$/i,
  content: /^(?:content|contents|text|file_?text|new_?content|new_?contents|body|data|source)$/i,
  before: /^(?:old|old_?str|old_?string|old_?text|before|search|find|original|from_?text)$/i,
  after: /^(?:new|new_?str|new_?string|new_?text|after|replace|replacement|replace_?with|to_?text)$/i,
  every: /^(?:all|every|replace_?all|global)$/i,
  pattern: /^(?:pattern|query|regex|regexp|q|text|search|glob|glob_?pattern|search_?term|term)$/i,
  command: /^(?:command|cmd|script|commands|bash|command_?line)$/i,
  from: /^(?:offset|from|start|start_?line|line|line_?start|begin)$/i,
  many: /^(?:limit|many|count|lines|line_?count|num_?lines|max_?lines)$/i,
  goal: /^(?:prompt|goal|task|instructions?|message|request|objective|input)$/i,
  question: /^(?:question|questions|prompt|message|text)$/i,
} as const;

/** What a tool is for, when its name and its fields agree. "other" when they do not: an example is better than a guess. */
export function kindOfTool(name: string, input: Schema, effect: Effect): { kind: Kind; fields: Fields } {
  const words = new Set(wordsOfName(name));
  const has = (...some: string[]) => some.some((one) => words.has(one));
  const properties = Object.entries(input.properties ?? {});
  const field = (test: RegExp, ...types: string[]) => properties.find(([key, schema]) => test.test(key) && typeOf(schema).some((type) => types.includes(type)))?.[0];
  const pack = (kind: Kind, fields: Record<string, string | undefined>) => ({ kind, fields: Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as Fields });
  const other = { kind: "other" as const, fields: {} };
  const path = field(FIELD.path, "string");
  const web = has("web", "internet", "url", "page", "browser", "http", "docs", "issue", "issues");

  if (has("todo", "todos", "plan", "think", "memo", "scratchpad", "note", "notes") && effect !== "send" && !path) return pack("notes", {});
  if (has("ask", "question", "clarify") && field(FIELD.question, "string", "array")) return pack("question", {});
  if (has("agent", "task", "delegate", "subagent", "spawn") && effect === "run" && field(FIELD.goal, "string")) return pack("helper", { goal: field(FIELD.goal, "string") });
  if (effect === "run" && has("bash", "shell", "sh", "exec", "execute", "run", "terminal", "command", "cmd") && field(FIELD.command, "string", "array")) return pack("run", { command: field(FIELD.command, "string", "array") });
  if (web) return other;
  const before = field(FIELD.before, "string");
  const after = field(FIELD.after, "string");
  if (effect === "write" && path && before && after) return pack("edit", { path, before, after, every: field(FIELD.every, "boolean") });
  const content = field(FIELD.content, "string");
  if (effect === "write" && path && content && !has("append", "insert", "add", "delete", "remove", "move", "rename")) return pack("write", { path, content });
  if (effect !== "read") return other;
  const pattern = field(FIELD.pattern, "string");
  const folder = field(FIELD.folder, "string") ?? field(/^(?:glob|include|file_?pattern)$/i, "string");
  if (pattern && (has("grep", "rg", "ripgrep") || (has("search", "find") && has("text", "code", "codebase", "content", "contents", "files", "workspace", "repo")))) return pack("search", { pattern, path: folder === pattern ? undefined : folder });
  if (has("glob", "ls", "tree") || (has("list", "find") && has("file", "files", "dir", "directory", "folder", "workspace"))) return pack("list", { pattern, path: folder === pattern ? undefined : folder });
  if (path && has("read", "view", "open", "cat", "get", "show", "load") && !properties.some(([key]) => /url|channel|user/i.test(key))) return pack("read", { path, from: field(FIELD.from, "integer", "number"), many: field(FIELD.many, "integer", "number") });
  return other;
}

const TYPES = new Set(["object", "array", "string", "integer", "number", "boolean", "null"]);
const FORMATS = new Set(["date-time", "date", "uuid", "uri", "email"]);
/** The shape of a declared input. Its descriptions, titles, defaults and examples are texts of the original, so they stay out. */
export function shapeOfDeclared(value: unknown, depth = 0): Schema {
  if (typeof value !== "object" || value === null || Array.isArray(value) || depth > 8) return {};
  const source = value as Record<string, unknown>;
  // "This or nothing" is the only choice between shapes that is kept.
  const choices = [source.anyOf, source.oneOf].find(Array.isArray) as unknown[] | undefined;
  if (choices) {
    const parts = choices.map((one) => shapeOfDeclared(one, depth + 1));
    const main = parts.filter((part) => part.type !== "null");
    if (main.length !== 1 || !main[0]?.type) return {};
    return parts.length > main.length ? { ...main[0], type: [...typeOf(main[0]), "null"] as NonNullable<Exclude<Schema["type"], string>> } : main[0];
  }
  const types = (Array.isArray(source.type) ? source.type : [source.type]).filter((type): type is string => typeof type === "string" && TYPES.has(type));
  const out: Schema = types.length > 1 ? { type: types as NonNullable<Exclude<Schema["type"], string>> } : types.length ? { type: types[0] as "string" } : {};
  if (typeof source.properties === "object" && source.properties !== null) {
    out.type ??= "object";
    const kept = Object.entries(source.properties).filter(([key]) => fieldName.safeParse(key).success).slice(0, 100);
    out.properties = Object.fromEntries(kept.map(([key, child]) => [key, shapeOfDeclared(child, depth + 1)]));
    const required = (Array.isArray(source.required) ? source.required : []).filter((key): key is string => typeof key === "string" && Object.hasOwn(out.properties ?? {}, key));
    if (required.length) out.required = required;
  }
  if (source.items !== undefined) out.items = shapeOfDeclared(source.items, depth + 1);
  const words = Array.isArray(source.enum) ? source.enum : source.const !== undefined ? [source.const] : [];
  if (words.length && words.length <= 24 && words.every((one) => word.safeParse(one).success)) out.enum = words as string[];
  if (typeof source.format === "string" && FORMATS.has(source.format)) out.format = source.format as NonNullable<Schema["format"]>;
  return out;
}
