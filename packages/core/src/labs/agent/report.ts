import { many, table } from "../../table.ts";
import { schemaText } from "../shape.ts";
import type { AgentSpec, AgentTool } from "./spec.ts";

const DOES: Record<AgentTool["effect"], string> = { read: "looks", write: "changes", run: "starts", send: "sends" };
const MADE: Record<AgentTool["kind"], string> = { list: "works", read: "works", search: "works", write: "works", edit: "works", run: "works", helper: "works", notes: "works", question: "works", other: "an example, to fill in" };
const node = (name: string) => name.replace(/[^A-Za-z0-9]+/g, "_").replace(/^(?=\d)/, "t") || "tool";
const long = (text: string) => (text.length > 140 ? `${text.slice(0, 139)}…` : text);

export function agentReport({ title, tools, order, loop, limits, counts }: AgentSpec): string {
  // More than a dozen arrows is a drawing nobody reads.
  const roads = order.slice(0, 14);
  return [
    `# ${title}`, "",
    "> Clean-room reconstruction. Tools, order and limits were read from a recording. No instruction, no message and no answer of the original was kept.", "",
    `- ${many(tools.length, "tool")}, ${many(loop.turns, "turn")} for ${many(loop.goals, "goal")}, read from ${many(counts.records, "record")}`,
    ...(loop.turns ? [`- Up to ${many(loop.together, "tool")} asked for in one turn, ${many(loop.longest, "turn")} for the longest goal${loop.tokens === null ? "" : `, about ${loop.tokens.toLocaleString("en")} tokens`}`] : ["- A list of tools only: no conversation was shown"]),
    ...(loop.summaries ? [`- Old messages were replaced by a summary ${many(loop.summaries, "time")}`] : []),
    ...(loop.helpers ? [`- Work was given to helpers ${many(loop.helpers, "time")}`] : []),
    ...(loop.recovered ? [`- After an error it went on ${many(loop.recovered, "time")}`] : []), "",
    "## Tools", "",
    ...table(["Name", "It", "Known from", "Input", "Used", "Failed", "Refused", "Typical time", "In our code"], tools.map((tool) => [
      tool.name, `${DOES[tool.effect]}${tool.outside ? ", words of strangers" : ""}`, { declared: "its declaration", name: "its name", nothing: "nobody says, so it asks" }[tool.known], long(schemaText(tool.input)), tool.calls, tool.failed, tool.refused, tool.typicalMs === null ? "" : `${tool.typicalMs} ms`, MADE[tool.kind],
    ])),
    ...(roads.length ? ["## What comes after what", "", "```mermaid", "flowchart LR", ...roads.map(([from, to, times]) => `  ${from ? node(from) : "goal((goal))"} -->|${times}| ${to ? node(to) : "done((done))"}`), "```", ""] : []),
    "## Limits of the generated harness", "",
    `${limits.steps} turns, ${limits.tokens.toLocaleString("en")} tokens, ${limits.parallel} tools that look at the same time. They are in \`agent.ts\`.`, "",
  ].join("\n");
}

export const agentFacts = ({ tools, loop, limits }: AgentSpec): string[] => {
  const ready = tools.filter(({ kind }) => kind !== "other").length;
  const asks = [...new Set(tools.map(({ effect }) => effect))].filter((effect) => effect !== "read").map((effect) => DOES[effect]);
  return [
    `${many(tools.length, "tool")}: ${tools.slice(0, 7).map(({ name }) => name).join(", ")}${tools.length > 7 ? ` and ${tools.length - 7} more` : ""}`,
    `${ready} of them ${ready === 1 ? "works" : "work"} as written${ready < tools.length ? `, ${tools.length - ready} to fill in` : ""}`,
    ...(loop.turns ? [`Loop: ${many(loop.turns, "turn")}, up to ${loop.together} at once${loop.recovered ? `, ${many(loop.recovered, "error")} overcome` : ""}`] : []),
    asks.length ? `Asks before it ${asks.length > 1 ? `${asks.slice(0, -1).join(", ")} or ${asks.at(-1)}` : asks[0]} anything` : "Never asks: every tool only looks",
    `Stops after ${limits.steps} turns`,
  ];
};
