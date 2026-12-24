import { fileURLToPath } from "node:url";
import { resolveConfig } from "@clonelab/core";
import configFile from "../../../clonelab.config.json" with { type: "json" };
import manifest from "../package.json" with { type: "json" };

export const VERSION = manifest.version;

/** The settings of this build. Environment variables win, so a fork can point somewhere else without rebuilding. */
export const config = resolveConfig(configFile, process.env);

const entry = fileURLToPath(import.meta.url);

/** False in a source checkout, where the package may not be on npm yet. */
export const isInstalled = /[\\/]node_modules[\\/]/.test(entry);
