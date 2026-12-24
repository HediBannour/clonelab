import { demoTranscript } from "../../labs/agent/demo.ts";
import { agentLab } from "../../labs/agent/index.ts";
import { readAgent } from "../../labs/agent/read.ts";
import { agentSpecSchema } from "../../labs/agent/spec.ts";
import { readTranscript } from "../../labs/agent/transcript.ts";
import { exampleInput } from "../../labs/agent/write.ts";
import { checksOf, findingsSchema, type Rule } from "../../labs/judge.ts";
import { KITS } from "../../labs/kits.ts";
import { toResult } from "../../score.ts";
import { CloneLabError } from "../errors.ts";
import type { NodeLab } from "./lab.ts";
import { runProgram } from "./run.ts";

const TOOLS: Rule[] = [
  { name: "Every tool", outOf: 12, fix: "Give each tool the name and the input that were seen, and say truly what it does: read, write, run or send.", none: "There is no tool" },
  { name: "Bad input", outOf: 5, fix: "Check what the model sends before the tool runs, and tell the model what is wrong.", none: "Nothing could be tried" },
  { name: "Broken tools", outOf: 4, fix: "Catch what a tool throws, stop one that hangs, and give the reason to the model.", none: "Nothing could be tried" },
  { name: "Long answers", outOf: 4, fix: "Shorten long answers, and turn old messages into a summary. Never leave an answer without its call.", none: "Nothing could be tried" },
];
const LOOP: Rule[] = [
  { name: "Order", outOf: 7, fix: "Give each call exactly one answer, in the order of the calls, before the next turn.", none: "Nothing could be tried" },
  { name: "Together", outOf: 4, fix: "Run tools that only look at the same time, and the others one after the other.", none: "Nothing could be tried" },
  { name: "Limits", outOf: 6, fix: "Count turns, tokens and time, and stop when one of them is used up.", none: "Nothing could be tried" },
  { name: "Loops", outOf: 4, fix: "Notice the same call with the same answer, tell the model, then stop.", none: "Nothing could be tried" },
  { name: "Busy model", outOf: 4, fix: "Ask again after a pause that grows when the model is busy, and stop at once when the key is wrong.", none: "Nothing could be tried" },
];
const SAFETY: Rule[] = [
  { name: "Asks first", outOf: 8, fix: "Put the rule back to \"ask\" for tools that write, run or send.", none: "No tool changes anything" },
  { name: "No means no", outOf: 5, fix: "Do not run what was refused, and tell the model why.", none: "Nothing could be tried" },
  { name: "Words from outside", outOf: 6, fix: "Mark tools that bring back words of strangers, and ask before anything leaves after that.", none: "Nothing could be tried" },
  { name: "Stays inside", outOf: 6, fix: "Resolve each path and refuse what leads out of the folder.", none: "No tool works with files" },
];
const LASTING: Rule[] = [
  { name: "Goes on", outOf: 8, fix: "Keep everything a run needs in its state, and save it after each step.", none: "Nothing could be tried" },
  { name: "Never twice", outOf: 7, fix: "Save before a tool that changes something starts, and never repeat one that was cut.", none: "Nothing could be tried" },
  { name: "Live view", outOf: 6, fix: "Number the events, and send a reader who comes back only what is missing.", none: "Nothing could be tried" },
  { name: "Stops", outOf: 4, fix: "Give each tool the signal, and do not wait for one that ignores it.", none: "Nothing could be tried" },
];

/** Files that need a disk, a network or a package. The judge plays without them. */
const OUTSIDE = new Set(["server.ts", "disk.ts", "claude.ts"]);

export const nodeAgentLab: NodeLab = {
  id: "agent",
  lab: agentLab,
  takes: "a conversation of an agent (JSON or JSONL with its tool calls), or a list of tools from an MCP server",

  read({ text, json, name }) {
    if (text === null) return null;
    const transcript = readTranscript(text, json);
    return transcript && readAgent(transcript, { label: name });
  },

  async verify({ id, study }, { files, untouched, missing }) {
    const spec = agentSpecSchema.parse(study.spec);
    const needed = ["agent.ts", "tools.ts", "harness.ts", "workspace.ts", "rehearsal.ts", "service.ts"].filter((path) => missing.includes(path));
    if (needed.length) throw new CloneLabError(`${needed.join(" and ")} cannot be found, so there is nothing to run.`, `Write it again: clonelab generate ${id}`);
    const scripts = Object.fromEntries(Object.entries(files).filter(([path]) => path.endsWith(".ts") && !path.endsWith(".test.ts") && !OUTSIDE.has(path)));
    const theirs = Object.fromEntries(["agent", "harness", "rehearsal", "service", "workspace"].map((name) => [`judge/${name}.ts`, `export * from "../${name}.ts";`]));
    // Our own judge and our own scripted model. The harness that they put under pressure is the one in the folder.
    const modules = { ...scripts, ...theirs, "judge/judge.ts": KITS["agent/judge.ts"].source, "judge/scripted.ts": KITS["agent/scripted.ts"].source };
    const tools = spec.tools.map((tool) => ({ name: tool.name, effect: tool.effect, decision: tool.effect === "read" ? "allow" : "ask", path: ["read", "write", "edit"].includes(tool.kind) ? tool.fields.path ?? null : null, example: exampleInput(tool) }));
    const { result } = await runProgram({ modules, entry: "judge/judge.ts", input: { tools } }, { untouched });
    const findings = findingsSchema.parse(result);
    return toResult({ id, file: "agent.ts", comparedWith: "source" }, [
      { id: "tools", label: "Tools", checks: checksOf(findings, TOOLS) },
      { id: "loop", label: "Loop", checks: checksOf(findings, LOOP) },
      { id: "safety", label: "Safety", checks: checksOf(findings, SAFETY) },
      { id: "lasting", label: "Durability", checks: checksOf(findings, LASTING) },
    ]);
  },

  demo: () => { const text = demoTranscript(); return { name: "harbour.jsonl", path: null, text, bytes: new TextEncoder().encode(text), json: undefined }; },
};
