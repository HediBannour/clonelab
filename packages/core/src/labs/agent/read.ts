import { Notebook, places } from "../../evidence.ts";
import { many } from "../../table.ts";
import type { Reading } from "../lab.ts";
import { isObject, type Schema, schemaText, Shape } from "../shape.ts";
import { type AgentSpec, agentSpecSchema, type AgentTool, toolName } from "./spec.ts";
import { effectOf, isOutside, kindOfTool, shapeOfDeclared } from "./tools.ts";
import type { Asked, Happened, Transcript } from "./transcript.ts";

const median = (numbers: number[]) => numbers.sort((a, b) => a - b)[numbers.length >> 1] ?? 0;
const DOES = { read: "only looks", write: "changes something", run: "starts something", send: "reaches somebody else" } as const;
const round = (value: number, steps: readonly number[]) => steps.find((step) => step >= value) ?? steps.at(-1) ?? value;

interface Seen { calls: { call: Asked; n: number }[]; failed: number[]; refused: number[]; tookMs: number[]; answers: Shape; json: number; words: number; longest: number }

/** What was done, with which tools and in which order. No text of anybody comes out of here. */
export function readAgent({ tools: declared, happened, records, broken }: Transcript, { label }: { label: string }): Reading<AgentSpec> | null {
  const notes = new Notebook();
  const seen = new Map<string, Seen>();
  const about = (name: string): Seen => {
    let one = seen.get(name);
    if (!one) seen.set(name, (one = { calls: [], failed: [], refused: [], tookMs: [], answers: new Shape(), json: 0, words: 0, longest: 0 }));
    return one;
  };
  const strange = new Set<string>();
  const kept = (name: string) => { const ok = toolName.safeParse(name).success; if (!ok) strange.add(name); return ok; };

  const open = new Map<string, { name: string; at: number | null }>();
  const order = new Map<string, [string, string, number]>();
  const step = (from: string, to: string) => { const key = `${from}>${to}`; const known = order.get(key); if (known) known[2]++; else order.set(key, [from, to, 1]); };
  const goals: { turns: number; tokens: number }[] = [];
  const together: { n: number; many: number }[] = [];
  const summaries: number[] = [];
  const recovered: number[] = [];
  let [turns, helpers, before, counted] = [0, 0, "", false];
  let failedAt: number | null = null;
  const endGoal = () => { if (before) step(before, ""); before = ""; failedAt = null; };

  for (const one of happened) {
    if (one.type === "summary") { summaries.push(one.n); continue; }
    if (one.type === "answer") {
      const call = open.get(one.id);
      if (!call) continue;
      open.delete(one.id);
      const tool = about(call.name);
      tool.longest = Math.max(tool.longest, one.length);
      if (one.refused) tool.refused.push(one.n); else if (one.failed) tool.failed.push(one.n);
      else if (one.json !== undefined) { tool.answers.add(one.json); tool.json++; } else tool.words++;
      if (call.at !== null && one.at !== null && one.at >= call.at) tool.tookMs.push(one.at - call.at);
      if (one.failed && !one.aside) failedAt = one.n;
      continue;
    }
    if (one.type === "person") { if (!one.aside) { endGoal(); goals.push({ turns: 0, tokens: 0 }); } continue; }
    const calls = one.calls.filter(({ name }) => kept(name));
    for (const call of calls) { about(call.name).calls.push({ call, n: one.n }); open.set(call.id, { name: call.name, at: one.at }); }
    if (one.aside) { helpers ||= 1; continue; }
    turns++;
    if (!goals.length) goals.push({ turns: 0, tokens: 0 });
    const goal = goals[goals.length - 1];
    if (goal) { goal.turns++; goal.tokens += one.tokens ?? 0; }
    counted ||= one.tokens !== null;
    if (failedAt !== null) { recovered.push(failedAt); failedAt = null; }
    if (calls.length > 1) together.push({ n: one.n, many: calls.length });
    // Calls made together are one step: each follows what came before.
    for (const name of new Set(calls.map((call) => call.name))) step(before, name);
    if (calls.length) before = calls.at(-1)?.name ?? before;
  }
  endGoal();

  const known = new Map(declared.filter(({ name }) => kept(name)).map((tool) => [tool.name, tool]));
  const names = [...new Set([...seen.keys(), ...known.keys()])].sort((a, b) => (seen.get(b)?.calls.length ?? 0) - (seen.get(a)?.calls.length ?? 0)).slice(0, 200);
  if (!names.length) return null;

  const tools = names.map((name): AgentTool => {
    const one = about(name);
    const said = known.get(name);
    const used = one.calls.reduce((shape, { call }) => shape.add(call.input), new Shape()).schema();
    const input: Schema = said ? shapeOfDeclared(said.input) : isObject(used) ? { ...used, type: "object" } : { type: "object", properties: {} };
    const guess = effectOf(name);
    const fits = kindOfTool(name, input, guess.effect);
    // Our helpers can only look, whatever those of the original could do.
    const effect = fits.kind === "notes" || fits.kind === "helper" ? "read" as const : fits.kind === "question" ? "send" as const : said?.readOnly === true ? "read" as const : said?.readOnly === false && guess.effect === "read" ? "write" as const : guess.effect;
    // A tool that says something else than its name is an example, and not one of ours.
    const agreed = effect === guess.effect || ["notes", "question", "helper"].includes(fits.kind) ? fits : { kind: "other" as const, fields: {} };
    const how = typeof said?.readOnly === "boolean" ? "declared" as const : guess.known || agreed.kind !== "other" ? "name" as const : "nothing" as const;
    const outside = agreed.kind === "other" && effect === "read" && (said?.open === true || isOutside(name, effect));
    const answer = one.json > one.words && one.json > 0 ? one.answers.schema() : null;
    const fields = Object.keys(input.properties ?? {}).length ? `takes ${schemaText(input)}` : "takes nothing";

    const sources = [...(said ? [notes.saw(`${name} is declared, with the shape of its input`, "list of tools")] : []), ...(one.calls.length ? [notes.saw(`${many(one.calls.length, "call")} of ${name}`, places("record", one.calls.map(({ n }) => n)))] : [])];
    notes.claim(`${name} ${fields}.`, sources, { check: "Every tool" });
    if (how === "nothing") notes.assume(`${name} may do anything: neither its name nor its declaration says what. It asks a person first.`, "Asks first");
    else if (agreed.kind === "helper") notes.assume(`${name} gives work to a helper that can only look. What the helpers of the original may do cannot be seen.`, "Every tool");
    else notes.claim(`${name} ${DOES[effect]}${outside ? ", and brings back words of strangers" : ""}.`, sources, { basis: how === "declared" ? "seen" : "worked out", ...(effect !== "read" && { check: "Asks first" }) });
    if (agreed.kind === "other") notes.assume(`${name} answers with an invented example. What the real one does behind its answer cannot be seen.`);
    if (one.refused.length) notes.claim(`A person said no to ${name}, and the agent went on without it.`, notes.saw(`${many(one.refused.length, "call")} of ${name} refused`, places("record", one.refused)), { check: "No means no" });
    return {
      name, ...agreed, effect, known: how, outside, input, answer, declared: Boolean(said),
      calls: one.calls.length, failed: one.failed.length, refused: one.refused.length, typicalMs: one.tookMs.length ? Math.min(86_400_000, Math.round(median(one.tookMs))) : null, longest: one.longest,
    };
  });

  const longest = Math.max(0, ...goals.map((goal) => goal.turns));
  const tokens = counted ? Math.max(0, ...goals.map((goal) => goal.tokens)) : null;
  const most = Math.max(turns ? 1 : 0, ...together.map((turn) => turn.many));
  const limits = { steps: round(longest * 1.5, [20, 40, 60, 100, 200, 400, 1000]), tokens: round((tokens ?? 400_000) * 2, [200_000, 500_000, 1_000_000, 2_000_000, 5_000_000, 10_000_000, 50_000_000, 100_000_000]), parallel: Math.min(32, Math.max(4, most)) };

  if (turns) {
    const everywhere = notes.saw(`${many(turns, "turn")} for ${many(goals.length, "goal")}, ${longest} at most for one`, "all records");
    notes.claim("The agent works in turns: it asks for tools, reads the answers, and ends with a turn that asks for nothing.", everywhere, { check: "Order" });
    notes.claim(`A run may take ${limits.steps} turns${tokens === null ? "" : ` and ${limits.tokens.toLocaleString("en")} tokens`}, half as much again as the longest one that was seen, or more.`, everywhere, { basis: "worked out", check: "Limits" });
  } else notes.assume(`A run may take ${limits.steps} turns and ${limits.tokens.toLocaleString("en")} tokens.`, "Limits");
  if (together.length) notes.claim(`It asks for up to ${most} tools in one turn.`, notes.saw(`${many(together.length, "turn")} with several calls`, places("record", together.map(({ n }) => n))), { check: "Together" });
  else notes.assume("Tools that only look can run at the same time.", "Together");
  if (recovered.length) notes.claim("When a tool fails, the agent is told why and goes on.", notes.saw(`${many(recovered.length, "answer")} that failed, with a turn after it`, places("record", recovered)), { check: "Broken tools" });
  else notes.assume("When a tool fails, the agent is told why and goes on.", "Broken tools");
  if (summaries.length) notes.claim("Old messages are replaced by a summary when the conversation gets long.", notes.saw(many(summaries.length, "summary", "summaries"), places("record", summaries)), { check: "Long answers" });
  else notes.assume("Old messages become a summary when the conversation gets long.", "Long answers");
  // Nobody can see these in a conversation. They are what keeps an agent safe, so they are there, and tested.
  notes.assume("Once the agent has read words of strangers, nothing leaves without a person.", "Words from outside");
  notes.assume("The same call over and over is a loop, and ends the run.", "Loops");
  notes.assume("A model that is busy is asked again, later each time.", "Busy model");
  notes.assume("A run is saved after each step and goes on after a crash. What may have happened already is not done twice.", "Never twice");
  notes.assume("Files outside the folder of the agent cannot be reached.", "Stays inside");

  notes.ask("What was the agent told before the conversation?", "Instructions belong to whoever wrote them and are never copied. Write your own in agent.ts.");
  if (!tools.some(({ refused }) => refused)) notes.ask("What does a person have to approve?", "A conversation does not show what was allowed without a question. Read the settings of the original, then change RULES in agent.ts.");
  const unused = tools.filter(({ calls }) => !calls).length;
  if (unused && turns) notes.ask(`${many(unused, "tool")} of ${tools.length} ${unused === 1 ? "was" : "were"} declared and never used. What do they answer?`, "Give CloneLab a conversation where they are used.");
  if (!known.size) notes.ask("Which other tools does the agent have?", "Only the ones that were used are here. The request that is sent to the model lists all of them.");
  if (!turns) notes.ask("How does the agent work with these tools?", "This is a list of tools. Give CloneLab a conversation to see the loop.");

  const busy = [...order.values()].sort((a, b) => b[2] - a[2]).slice(0, 400);
  const kinds = new Set(tools.map(({ kind }) => kind));
  const title = kinds.has("edit") || kinds.has("write") ? "Workspace agent" : kinds.has("run") ? "Command agent" : tools.some(({ effect }) => effect === "send") ? "Operations agent" : "Research agent";
  const spec: AgentSpec = {
    title, tools, order: busy,
    loop: { goals: goals.length, turns, longest, together: most, tokens, helpers: Math.max(helpers, tools.reduce((sum, { kind, calls }) => sum + (kind === "helper" ? calls : 0), 0)), summaries: summaries.length, recovered: recovered.length },
    limits, counts: { records, kept: happened.length, broken },
  };
  const warnings = [
    ...(broken ? [`${many(broken, "line")} of the file could not be read.`] : []),
    ...(strange.size ? [`${many(strange.size, "tool")} had a name that cannot be used in code, and was left out.`] : []),
  ];
  return { spec: agentSpecSchema.parse(spec), findings: notes.close(), label, warnings };
}

export type { Happened };
