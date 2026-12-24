/**
 * Turns the many ways of writing down a conversation with an agent into one list of what happened. It knows shapes and
 * not products: messages with blocks, messages with tool_calls, items with a type, and lists of tools.
 * What people and models wrote is only counted here. It never leaves this file.
 */
type Json = Record<string, unknown>;
export interface Declared { name: string; input: unknown; readOnly: boolean | null; open: boolean | null }
export interface Asked { id: string; name: string; input: unknown }
interface Common { /** Place in the file, from 1. */ n: number; at: number | null; /** In the conversation of a helper. */ aside: boolean; thread: string }
export type Happened = Common & (
  | { type: "person" }
  | { type: "turn"; calls: Asked[]; tokens: number | null }
  | { type: "answer"; id: string; failed: boolean; refused: boolean; length: number; json: unknown }
  | { type: "summary" });
export interface Transcript { tools: Declared[]; happened: Happened[]; records: number; broken: number }

const isRecord = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const MOST = 200_000;

/** The words of an answer: plain, in blocks, or in an object around them. */
function wordsOf(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map((part) => (isRecord(part) ? text(part.text) || text(part.content) : text(part))).join("");
  return isRecord(value) ? text(value.output) || text(value.text) || (value.content !== undefined ? wordsOf(value.content) : "") : "";
}
function jsonOf(value: unknown): unknown {
  const words = wordsOf(value).trim();
  if (!words) return isRecord(value) && !("content" in value) && !("output" in value) ? value : undefined;
  if (!/^[[{]/.test(words)) return undefined;
  try { return JSON.parse(words) as unknown; } catch { return undefined; }
}
const inputOf = (value: unknown): unknown => {
  if (typeof value !== "string") return value ?? {};
  try { return JSON.parse(value) as unknown; } catch { return {}; }
};
/** How the tools that ask people write down a no. */
const REFUSED = /^(?:\W*(?:error|result)?\W*)?(?:the user (?:doesn'?t want|declined|rejected|denied|refused|said no)|user (?:declined|rejected|denied|refused)|(?:tool|command|request|call)[\w ]{0,20} (?:was )?(?:rejected|denied|declined|refused) by|permission (?:was )?(?:denied|refused) by the user|not approved|approval denied|the person said no)/i;
const FAILED = /^\W{0,3}(?:<\w*error>|error\b|exception\b|traceback\b|failed\b|fatal\b)/i;

/** The tokens of one turn, in and out, whatever the names. What was read from a cache was read all the same. */
function tokensOf(usage: unknown): number | null {
  if (!isRecord(usage)) return null;
  const number = (name: string) => (typeof usage[name] === "number" && Number.isFinite(usage[name]) && usage[name] >= 0 ? usage[name] : 0);
  const input = usage.input_tokens !== undefined ? number("input_tokens") + number("cache_read_input_tokens") + number("cache_creation_input_tokens") : number("prompt_tokens");
  const total = input + (usage.output_tokens !== undefined ? number("output_tokens") : number("completion_tokens"));
  return total > 0 ? Math.round(total) : null;
}

export function declaredTools(value: unknown): Declared[] {
  return list(value).flatMap((tool): Declared[] => {
    if (!isRecord(tool)) return [];
    const inner = isRecord(tool.function) ? tool.function : tool;
    const name = text(inner.name);
    const input = inner.input_schema ?? inner.inputSchema ?? inner.parameters;
    if (!name || !isRecord(input)) return [];
    const hints = isRecord(tool.annotations) ? tool.annotations : {};
    const flag = (hint: unknown) => (typeof hint === "boolean" ? hint : null);
    return [{ name, input, readOnly: flag(hints.readOnlyHint), open: flag(hints.openWorldHint) }];
  });
}

/** One value for each line, or the one value of the file. Null when it is neither. */
function recordsOf(source: string, json: unknown): { records: unknown[]; broken: number } | null {
  if (json !== undefined) return { records: Array.isArray(json) ? json : [json], broken: 0 };
  const lines = source.split("\n").filter((line) => line.trim());
  if (lines.length < 2 || !lines[0]?.trimStart().startsWith("{")) return null;
  const records: unknown[] = [];
  let broken = 0;
  for (const line of lines.slice(0, MOST)) try { records.push(JSON.parse(line)); } catch { broken++; }
  return broken > records.length ? null : { records, broken };
}

export function readTranscript(source: string, json: unknown): Transcript | null {
  const found = recordsOf(source, json);
  if (!found) return null;
  const tools: Declared[] = [];
  const happened: Happened[] = [];
  /** The turn a message belongs to. Some programs write each block of a message on its own line. */
  const turns = new Map<string, Extract<Happened, { type: "turn" }>>();
  let count = 0;

  function visit(value: unknown, common: Common, depth: number): void {
    if (!isRecord(value) || depth > 4) return;
    const stamp = value.timestamp ?? value.created_at ?? value.ts;
    const time = typeof stamp === "number" ? (stamp < 1e11 ? stamp * 1000 : stamp) : Date.parse(text(stamp));
    const here: Common = { ...common, at: Number.isFinite(time) ? time : common.at, aside: common.aside || value.isSidechain === true || typeof value.parent_tool_use_id === "string", thread: text(value.sessionId) || text(value.session_id) || common.thread };
    tools.push(...declaredTools(value.tools));
    if (isRecord(value.result)) visit(value.result, here, depth + 1);

    // Something inside something: a line of a journal, a request, an answer of an API.
    if (isRecord(value.message) && (typeof value.message.role === "string" || value.message.content !== undefined)) { visit(value.message, here, depth + 1); return; }
    if (isRecord(value.payload)) { visit(value.payload, here, depth + 1); return; }
    if (isRecord(value.response)) visit(value.response, here, depth + 1);
    const nested = [value.messages, value.input, value.output, value.items, value.choices, value.events].filter((one): one is unknown[] => Array.isArray(one) && one.some(isRecord));
    if (nested.length && value.role === undefined && !/_output$|^function_call|^tool_/.test(text(value.type))) {
      for (const part of nested) for (const one of part) { count++; visit(one, { ...here, n: count }, depth + 1); }
      return;
    }

    if (/compact|summary/.test(text(value.subtype)) || /^(?:summary|compacted|compaction|context_compacted)$/.test(text(value.type))) { happened.push({ ...here, type: "summary" }); return; }

    // One call and one answer are items of their own.
    const type = text(value.type);
    if (/^(?:function_call|custom_tool_call|local_shell_call|tool_call|tool_use|mcp_call)$/.test(type)) {
      const name = text(value.name) || (type === "local_shell_call" ? "local_shell" : "");
      if (!name) return;
      const call: Asked = { id: text(value.call_id) || text(value.id) || `${name}-${here.n}`, name, input: inputOf(value.arguments ?? value.input ?? value.action) };
      const last = happened.at(-1);
      // Calls that follow each other without an answer between them were asked for together.
      if (last?.type === "turn" && last.aside === here.aside) last.calls.push(call); else happened.push({ ...here, type: "turn", calls: [call], tokens: null });
      return;
    }
    if (/^(?:function_call_output|custom_tool_call_output|local_shell_call_output|tool_result)$/.test(type)) { answer(value, text(value.call_id) || text(value.tool_use_id) || text(value.id), here); return; }

    const role = text(value.role);
    if (!role) return;
    if (role === "tool" || role === "function") { answer(value, text(value.tool_call_id) || text(value.name), here); return; }
    const blocks = list(value.content).filter(isRecord);
    if (role === "assistant" || role === "model") {
      const calls = [
        ...blocks.filter((block) => block.type === "tool_use" && text(block.name)).map((block): Asked => ({ id: text(block.id), name: text(block.name), input: inputOf(block.input) })),
        ...list(value.tool_calls).filter(isRecord).flatMap((call): Asked[] => { const inner = isRecord(call.function) ? call.function : call; const name = text(inner.name); return name ? [{ id: text(call.id), name, input: inputOf(inner.arguments ?? inner.args) }] : []; }),
      ];
      const key = text(value.id);
      const known = key ? turns.get(key) : undefined;
      if (known) { known.calls.push(...calls.filter(({ id }) => !id || !known.calls.some((call) => call.id === id))); return; }
      const turn = { ...here, type: "turn" as const, calls, tokens: tokensOf(value.usage) };
      if (key) turns.set(key, turn);
      happened.push(turn);
      return;
    }
    if (role === "user") {
      const answers = blocks.filter((block) => block.type === "tool_result");
      for (const block of answers) answer(block, text(block.tool_use_id), here);
      if (!answers.length && wordsOf(value.content).trim()) happened.push({ ...here, type: "person" });
    }
  }

  function answer(value: Json, id: string, here: Common): void {
    const content = value.content ?? value.output;
    const words = wordsOf(content);
    const refused = REFUSED.test(words.slice(0, 400));
    const failed = refused || value.is_error === true || value.status === "failed" || value.success === false || FAILED.test(words.slice(0, 200));
    happened.push({ ...here, type: "answer", id, failed, refused, length: words.length || (content === undefined ? 0 : JSON.stringify(content).length), json: failed ? undefined : jsonOf(content) });
  }

  for (const record of found.records.slice(0, MOST)) { count++; visit(record, { n: count, at: null, aside: false, thread: "" }, 0); }
  // A list that is nothing but tools, as an MCP server gives it.
  if (Array.isArray(json)) tools.push(...declaredTools(json));
  return tools.length || happened.some((one) => one.type === "turn" && one.calls.length) ? { tools, happened, records: count, broken: found.broken } : null;
}
