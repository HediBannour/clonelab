import { realpathSync } from "node:fs";
import { type Check, checkTools, CloneLabError, storeRoot } from "@clonelab/core/node";
import { config, isInstalled } from "../meta.ts";
import type { Ui } from "../ui.ts";
import { AGENT_IDS, type AgentId, entryFor, type Plan, planAgent } from "./agents.ts";

export interface SetupOptions { agents: string[]; yes: boolean; dryRun: boolean; remove: boolean; local: boolean; npx: boolean }

const MARK = { ok: ["green", "ok"], limited: ["yellow", "limited"], failed: ["red", "failed"] } as const;

export function showChecks(ui: Ui, checks: Check[]): void {
  const width = Math.max(...checks.map((check) => check.name.length));
  for (const { name, status, detail, hint } of checks) {
    const [color, word] = MARK[status];
    ui.line(`  ${name.padEnd(width)}  ${ui.paint(color, word.padEnd(7))}  ${detail}`);
    if (hint && status !== "ok") ui.note(`  ${" ".repeat(width)}           ${hint}`);
  }
}

/** From npm, agents start CloneLab with npx. From a source checkout, they start that very copy. */
export function launchEntry({ local, npx }: Pick<SetupOptions, "local" | "npx">) {
  const useNpx = npx || (!local && isInstalled);
  return entryFor(useNpx ? { kind: "npx", packageName: config.npmPackageName } : { kind: "local", node: process.execPath, script: realpathSync(process.argv[1] ?? "") }, process.platform);
}

const publicPlan = ({ apply: _apply, ...plan }: Plan) => plan;
const DONE = { add: "added", update: "updated", remove: "removed", same: "already set up", blocked: "not changed" } as const;

export async function setup(ui: Ui, options: SetupOptions): Promise<number> {
  const unknown = options.agents.filter((agent) => !(AGENT_IDS as readonly string[]).includes(agent));
  if (unknown.length) throw new CloneLabError(`Unknown agent: ${unknown.join(", ")}.`, `Choose from ${AGENT_IDS.join(", ")}.`);
  const entry = options.remove ? null : launchEntry(options);
  const wanted = options.agents.length ? (options.agents as AgentId[]) : [...AGENT_IDS];

  const [checks, all] = await Promise.all([options.remove ? [] : checkTools(storeRoot()), Promise.all(wanted.map((agent) => planAgent(agent, entry)))]);
  const plans = options.agents.length ? all : all.filter((plan) => plan.found);
  const changes = plans.filter((plan) => plan.state === "add" || plan.state === "update" || plan.state === "remove");

  if (checks.length) {
    ui.title("This computer");
    showChecks(ui, checks);
  }
  ui.title(options.remove ? "Agents to disconnect" : "Your agents");
  if (!plans.length) ui.line("  No agent was found. Install Claude Code, Claude Desktop, Cursor or Codex, or name one with --agent.");
  for (const plan of plans) {
    const word = { add: "will be added", update: "will be updated", remove: "will be removed", same: options.remove ? "not set up" : "already set up", blocked: "needs you" }[plan.state];
    ui.line(`\n  ${ui.paint("bold", plan.label)}  ${word}`);
    ui.note(`  ${plan.path}`);
    if (plan.reason) ui.line(`  ${plan.reason}`);
    if (plan.preview) ui.line(plan.preview.split("\n").map((line) => `    ${line}`).join("\n"));
  }

  const report = { checks, agents: plans.map(publicPlan) };
  if (!changes.length || options.dryRun) {
    if (options.dryRun && changes.length) ui.note("\nDry run: nothing was changed.");
    ui.result({ ...report, applied: false });
    return 0;
  }
  if (!options.yes && !(await ui.confirm(`Change ${changes.length === 1 ? "this configuration" : `these ${changes.length} configurations`}? A copy of each file is kept.`))) {
    ui.line(ui.canAsk ? "Nothing was changed." : "\nNothing was changed. Run again with --yes to accept this.");
    ui.result({ ...report, applied: false, reason: "Add --yes to accept these changes." });
    return ui.canAsk ? 0 : 1;
  }

  ui.line();
  const results: { agent: AgentId; done: boolean; backup: string | null; error?: string }[] = [];
  for (const plan of changes) {
    try {
      const { backup } = await plan.apply();
      results.push({ agent: plan.agent, done: true, backup });
      ui.line(`  ${ui.paint("green", DONE[plan.state])}  ${plan.label}${options.remove ? "" : `. ${plan.after}`}`);
      if (backup) ui.note(`          Previous version: ${backup}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      results.push({ agent: plan.agent, done: false, backup: null, error: message });
      ui.line(`  ${ui.paint("red", "failed")}  ${plan.label}. ${message}`);
    }
  }
  if (!options.remove && results.some((one) => one.done)) {
    ui.title("Try it");
    ui.line("  Ask your agent: Use CloneLab to analyse https://example.com and rebuild its layout in React.");
  }
  ui.result({ ...report, applied: true, results });
  return results.every((one) => one.done) ? 0 : 1;
}
