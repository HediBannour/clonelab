import * as z from "zod";
import { fieldName, schemaSchema } from "../shape.ts";

/** Names like "read_file", "Bash" or "mcp__tracker__create_issue". They end up in code. */
export const toolName = z.string().regex(/^[A-Za-z][\w.-]{0,63}$/).refine((name) => !/^(?:constructor|prototype|toString|valueOf|hasOwnProperty|then)$/.test(name), "Reserved name");
const times = z.number().int().min(0).max(1_000_000_000);

export const toolSchema = z.object({
  name: toolName,
  /** What it does for the agent. All but "other" work as soon as they are written. */
  kind: z.enum(["list", "read", "search", "write", "edit", "run", "helper", "notes", "question", "other"]),
  effect: z.enum(["read", "write", "run", "send"]),
  /** How the effect is known: the tool says it, its name says it, or nobody does and the careful one was taken. */
  known: z.enum(["declared", "name", "nothing"]),
  /** It brings back words of strangers. */
  outside: z.boolean(),
  input: schemaSchema,
  /** Which field holds what, for the kinds that work with files. */
  fields: z.object({ path: fieldName, content: fieldName, before: fieldName, after: fieldName, every: fieldName, pattern: fieldName, command: fieldName, from: fieldName, many: fieldName, goal: fieldName }).partial(),
  /** The shape of its answers when they are JSON. */
  answer: schemaSchema.nullable(),
  declared: z.boolean(),
  calls: times, failed: times, refused: times,
  typicalMs: z.number().min(0).max(86_400_000).nullable(),
  /** Characters of its longest answer. */
  longest: times,
});

export const agentSpecSchema = z.object({
  title: z.string().regex(/^[A-Z][A-Za-z0-9 ]{1,48}$/),
  tools: z.array(toolSchema).min(1).max(200),
  /** Which tool came after which. "" is the start and the end. */
  order: z.array(z.tuple([z.union([toolName, z.literal("")]), z.union([toolName, z.literal("")]), times])).max(400),
  loop: z.object({
    /** Goals that a person gave. */
    goals: times,
    turns: times,
    /** Turns of the longest answer to one goal. */
    longest: times,
    /** Calls asked for in one turn, at most. */
    together: times,
    /** Tokens of the longest answer to one goal, when the recording counts them. */
    tokens: times.nullable(),
    helpers: times,
    /** How often old messages were replaced by a summary. */
    summaries: times,
    /** Times the agent went on after a tool that failed. */
    recovered: times,
  }),
  /** What the generated harness uses. Worked out from the loop, with room to spare. */
  limits: z.object({ steps: z.number().int().min(1).max(1000), tokens: z.number().int().min(1000).max(100_000_000), parallel: z.number().int().min(1).max(32) }),
  counts: z.object({ records: times, kept: times, broken: times }),
});

export type AgentSpec = z.infer<typeof agentSpecSchema>;
export type AgentTool = z.infer<typeof toolSchema>;
