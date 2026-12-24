// The heavy half of the core (validation and code generation), in its own file so it is only downloaded for community items.
import "./strict.ts";

export { buildPrompt, generateCode, itemSummarySchema, PATTERNS, publicItemSchema, specSchema, tuneCode, tuneSpec, withRemote } from "@clonelab/core";
