#!/usr/bin/env node
import { ZodError } from "zod";
import { resolve } from "node:path";
import { parseArgs, type ParseArgsConfig } from "node:util";
import { closeBrowsers, CloneLabError } from "@clonelab/core/node";
import { serveStdio } from "@clonelab/mcp";
import * as commands from "./commands.ts";
import { type COMMANDS, config, typed, VERSION } from "./meta.ts";
import { AGENT_IDS } from "./setup/agents.ts";
import { setup } from "./setup/index.ts";
import { Ui } from "./ui.ts";

/** Words on several lines, under the column of the descriptions. */
function wrap(words: readonly string[], left = 34): string {
  const lines = [""];
  for (const word of words) {
    const next = [lines.at(-1), word].filter(Boolean).join(", ");
    if (next.length > 78 - left) lines.push(word);
    else lines[lines.length - 1] = next;
  }
  return lines.join(`,\n${" ".repeat(left)}`);
}

const HELP = `CloneLab ${VERSION}
Rebuild any software from the outside. Get clean MIT code.
Not installed? Write npx ${config.npmPackageName} in place of clonelab.

  clonelab setup                  Connect your agents (${AGENT_IDS.join(", ")})
      --yes                       Accept without asking
      --agent <name>              Only this agent. Repeat for several
      --dry-run                   Show what would change
      --remove                    Disconnect
      --local, --npx              Start this copy, or the one from npm

  clonelab doctor                 Check Node.js, browser, ffmpeg and agents
      --online                    Also check the network

  clonelab demo [name]            See it work in seconds, with nothing to install
                                  ${wrap(["ui", ...commands.labNames, "all"])}
      --open                      Then open the result in a local page

  clonelab analyze <anything>     An address, a picture, a recording, or:
${commands.labHelp.map((line) => `                                  ${line}`).join("\n")}
      --as <name>                 Say what it is, when that is not clear
      --host <name>               Only this host of a recording of the network

  clonelab analyze-url <url>      Measure a public page, at two sizes
      --selector <css>            Only this part of the page
      --width <px>                Viewport width, 1440 by default
      --no-interact               Do not press menus, tabs and accordions
      --allow-private             Allow localhost and private networks
  clonelab analyze-image <path>   Measure a screenshot
  clonelab analyze-video <path>   Measure a screen recording (needs ffmpeg)
      --out <folder>              For all four: keep the result there

  clonelab blueprint [ids]        Put studies together: one document, and one
                                  program where the agent uses the API
      --name <name>               What the product is called
      --no-verify                 Do not run the parts that have no score yet
      --open                      Then open its page

  clonelab list                   Show everything you studied
  clonelab evidence <id>          What was seen, worked out, assumed, not known
  clonelab match <id>             Is there an open-source component like it?
  clonelab generate <id>          Write one stack again
      --target <stack>            ${wrap(commands.stackNames)}
      --pattern <name>            Use another pattern
      --name <Name>               Component name
      --overwrite                 Replace files you changed
  clonelab verify <id>            Run what was written and score it out of 100
      --min <score>               Fail below this score
      --against <url>             Try an API contract on your own local server
  clonelab preview <id>           See it run next to its score and its evidence.
                                  An interface: tune its curve by hand
      --port <n>, --open
  clonelab card <id>              Draw a picture to share
  clonelab publish <id>           Share an anonymised version, after you agree
      --title <text>, --yes, --export

  clonelab mcp                    Start the MCP server (your agent does this)

Everywhere: --json prints one JSON value. <id> can be "latest".
match, generate, verify and card also take an official example:
  ${wrap(commands.exampleNames, 2)}
Analyses are kept in .clonelab, in the current folder.`;

const flag = { type: "boolean", default: false } as const;
const value = { type: "string" } as const;
type Options = NonNullable<ParseArgsConfig["options"]>;

type Command = (typeof COMMANDS)[number];
/** Options of each command. Anything else is refused, so a typo is never ignored silently. */
const OPTIONS: Record<Command, { options: Options; operand?: string; optional?: boolean; many?: boolean }> = {
  setup: { options: { yes: { ...flag, short: "y" }, agent: { ...value, multiple: true }, "dry-run": flag, remove: flag, local: flag, npx: flag } },
  doctor: { options: { online: flag } },
  analyze: { operand: "an address or the path of a file", options: { as: value, host: value, selector: value, width: value, "no-interact": flag, "allow-private": flag, out: value } },
  evidence: { operand: 'an id, or "latest"', options: {} },
  "analyze-url": { operand: "an address", options: { selector: value, width: value, "no-interact": flag, "allow-private": flag, out: value } },
  "analyze-image": { operand: "the path of an image", options: { out: value } },
  "analyze-video": { operand: "the path of a video", options: { out: value } },
  demo: { options: { open: flag }, optional: true },
  blueprint: { options: { name: value, "no-verify": flag, open: flag }, many: true },
  list: { options: {} },
  match: { operand: "an analysis id or the name of an example", options: {} },
  verify: { operand: "an analysis id or the name of an example", options: { min: value, against: value } },
  card: { operand: "an analysis id or the name of an example", options: {} },
  generate: { operand: "an analysis id or the name of an example", options: { target: value, pattern: value, name: value, overwrite: flag } },
  preview: { operand: 'an analysis id, or "latest"', options: { port: value, open: flag } },
  publish: { operand: 'an analysis id, or "latest"', options: { title: value, yes: { ...flag, short: "y" }, export: flag } },
  mcp: { options: {} },
};

async function run(name: string, args: string[], ui: Ui): Promise<number> {
  const command = Object.hasOwn(OPTIONS, name) ? OPTIONS[name as Command] : undefined;
  if (!command) throw new CloneLabError(`Unknown command: ${name}.`, "Run clonelab --help to see them all.");
  let parsed;
  try {
    parsed = parseArgs({ args, allowPositionals: true, options: { ...command.options, json: flag } });
  } catch (error) {
    throw new CloneLabError((error as Error).message.split(". ")[0] ?? "Unknown option.", "Run clonelab --help to see the options.");
  }
  const { positionals } = parsed;
  const o = parsed.values as Record<string, string | boolean | string[] | undefined>;
  const text = (key: string) => (typeof o[key] === "string" ? o[key] : undefined);
  const on = (key: string) => o[key] === true;
  if (!command.many && positionals.length > (command.operand || command.optional ? 1 : 0)) throw new CloneLabError(`Too many arguments: ${positionals.join(" ")}.`, "Put quotes around a path or an address that contains spaces.");
  const operand = positionals[0] ?? "";
  if (command.operand && !operand) throw new CloneLabError(`clonelab ${name} needs ${command.operand}.`, "Run clonelab --help for examples.");
  const out = text("out") === undefined ? undefined : resolve(text("out") ?? "");

  switch (name) {
    case "setup":
      return setup(ui, { agents: (o.agent as string[] | undefined) ?? [], yes: on("yes"), dryRun: on("dry-run"), remove: on("remove"), local: on("local"), npx: on("npx") });
    case "doctor":
      return commands.doctor(ui, { online: on("online") });
    case "analyze":
    case "analyze-url": {
      const width = text("width") === undefined ? undefined : Number(text("width"));
      if (width !== undefined && !(Number.isInteger(width) && width >= 320 && width <= 2560)) throw new CloneLabError(`"${text("width")}" is not a usable width.`, "Choose between 320 and 2560.");
      const selector = text("selector");
      const page = { kind: "url" as const, input: operand, options: { ...(selector && { selector }), ...(width && { width }), interact: !on("no-interact"), allowPrivate: on("allow-private") || process.env.CLONELAB_ALLOW_PRIVATE === "1" } };
      if (name === "analyze-url") return commands.analyse(ui, page, out);
      return commands.analyseAny(ui, operand, { ...(text("as") && { as: text("as") as string }), ...(text("host") && { host: text("host") as string }), url: page }, out);
    }
    case "evidence":
      return commands.evidence(ui, operand);
    case "analyze-image":
      return commands.analyse(ui, { kind: "image", input: operand }, out);
    case "analyze-video":
      return commands.analyse(ui, { kind: "video", input: operand }, out);
    case "demo":
      if (operand === "all") return commands.blueprint(ui, [], { verify: true, open: on("open"), demo: true });
      return operand && operand !== "ui" ? commands.demoLab(ui, operand, { open: on("open") }) : commands.demo(ui, { open: on("open") });
    case "blueprint":
      return commands.blueprint(ui, positionals, { ...(text("name") !== undefined && { name: text("name") as string }), verify: !on("no-verify"), open: on("open") });
    case "match":
      return commands.match(ui, operand);
    case "verify": {
      const min = text("min") === undefined ? undefined : Number(text("min"));
      if (min !== undefined && !(Number.isInteger(min) && min >= 0 && min <= 100)) throw new CloneLabError(`"${text("min")}" is not a score.`, "Choose between 0 and 100.");
      return commands.verify(ui, operand, { ...(min !== undefined && { min }), ...(text("against") !== undefined && { against: text("against") as string }) });
    }
    case "card":
      return commands.card(ui, operand);
    case "list":
      return commands.list(ui);
    case "generate":
      return commands.generate(ui, operand, { ...(text("target") && { target: text("target") as string }), ...(text("pattern") && { pattern: text("pattern") as string }), ...(text("name") !== undefined && { name: text("name") as string }), overwrite: on("overwrite") });
    case "preview":
      return commands.preview(ui, operand, { ...(text("port") !== undefined && { port: text("port") as string }), open: on("open") });
    case "publish":
      return commands.publish(ui, operand, { ...(text("title") && { title: text("title") as string }), yes: on("yes"), exportOnly: on("export") });
    default:
      await serveStdio({ version: VERSION, config });
      // The agent is gone, and nobody will read what is still being measured.
      await closeBrowsers();
      return process.exit(0);
  }
}

async function main(): Promise<number> {
  const [first, ...rest] = process.argv.slice(2);
  if (first === undefined || first === "help" || first === "--help" || first === "-h" || rest.includes("--help") || rest.includes("-h")) {
    process.stdout.write(`${HELP}\n`);
    return 0;
  }
  if (first === "--version" || first === "-v") {
    process.stdout.write(`${VERSION}\n`);
    return 0;
  }
  const ui = new Ui(rest.includes("--json"));
  try {
    return await run(first, rest, ui);
  } catch (error) {
    if (error instanceof ZodError) {
      const firstPath = error.issues[0]?.path.join(".") || "root";
      const message = `CloneLab could not describe what it read (stopped at ${firstPath}).`;
      const hint = "Report it using the form: https://github.com/HediBannour/clonelab/issues/new?template=study.yml";
      if (ui.json) ui.result({ error: { message, hint } });
      else process.stderr.write(`${message} ${hint}\n`);
      if (process.env.CLONELAB_DEBUG) console.error(error);
      return 1;
    }
    const known = error instanceof CloneLabError;
    const message = typed(error instanceof Error ? error.message : String(error));
    const hint = known ? error.hint && typed(error.hint) : "This looks like a bug in CloneLab. Set CLONELAB_DEBUG=1 to see the details.";
    if (ui.json) ui.result({ error: { message, hint } });
    else process.stderr.write(`${message}\n${hint ? `${hint}\n` : ""}`);
    if (!known && process.env.CLONELAB_DEBUG) console.error(error);
    return 1;
  }
}

// "clonelab list | head" closes the pipe before the end. That is not an error.
process.stdout.on("error", (error: NodeJS.ErrnoException) => { if (error.code === "EPIPE") process.exit(0); throw error; });
process.exitCode = await main();
