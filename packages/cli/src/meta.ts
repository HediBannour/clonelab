import { fileURLToPath } from "node:url";
import { resolveConfig } from "@clonelab/core";
import configFile from "../../../clonelab.config.json" with { type: "json" };
import manifest from "../package.json" with { type: "json" };

export const VERSION = manifest.version;

/** The settings of this build. Environment variables win, so a fork can point somewhere else without rebuilding. */
export const config = resolveConfig(configFile, process.env);

/** npx says so in npm_command. Only an installed CloneLab has a command of its own, so with npx the name of the package comes first. */
export const COMMAND = process.env.npm_command === "exec" ? `npx ${config.npmPackageName}` : "clonelab";

export const COMMANDS = ["setup", "doctor", "analyze", "analyze-url", "analyze-image", "analyze-video", "evidence", "demo", "blueprint", "list", "match", "verify", "card", "generate", "preview", "publish", "mcp"] as const;
const written = new RegExp(`(?<![\\w./-])clonelab (?=(?:${COMMANDS.join("|")}|--help)\\b)`, "g");

/** Messages call the command "clonelab". This turns them into what the person can type, and leaves the name of the server alone. */
export const typed = (text: string) => text.replace(written, `${COMMAND} `);

const entry = fileURLToPath(import.meta.url);

/** False in a source checkout, where the package may not be on npm yet. */
export const isInstalled = /[\\/]node_modules[\\/]/.test(entry);
