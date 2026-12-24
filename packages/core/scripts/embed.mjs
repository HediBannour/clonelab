// The kits are real files, so they are linted, typed and tested as they are. This copies them into one module, because
// the command line, the site and the tests all need their text. Run it after a change: pnpm --filter @clonelab/core embed
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const kits = fileURLToPath(new URL("../kits/", import.meta.url));
const output = new URL("../src/labs/kits.ts", import.meta.url);

/** Files that a study writes. The ones here only let the others be checked. */
const STAND_INS = new Set(["api/api.ts", "api/client.ts", "agent/schema.ts", "agent/agent.ts", "agent/rehearsal.ts", "game/feel.ts", "sound/recipes.ts", "system/seed.ts"]);

export async function embed() {
  const files = (await readdir(kits, { recursive: true })).map((path) => path.replaceAll("\\", "/")).filter((path) => /\.(?:ts|css|html)$/.test(path) && !STAND_INS.has(path)).sort();
  const rows = await Promise.all(files.map(async (path) => {
    const text = await readFile(join(kits, path), "utf8");
    if (!path.endsWith(".ts")) return `  ${JSON.stringify(path)}: { source: ${JSON.stringify(text)}, js: "" },`;
    // The same code without its types, for the pages that carry it inside.
    const js = ts.transpileModule(text, { compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext, verbatimModuleSyntax: true, newLine: ts.NewLineKind.LineFeed } }).outputText;
    return `  ${JSON.stringify(path)}: { source: ${JSON.stringify(text)}, js: ${JSON.stringify(js)} },`;
  }));
  return `// Written by scripts/embed.mjs from packages/core/kits. Change the files there, then run: pnpm --filter @clonelab/core embed\nexport const KITS = {\n${rows.join("\n")}\n} as const satisfies Record<string, { source: string; js: string }>;\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const text = await embed();
  const old = await readFile(output, "utf8").catch(() => "");
  if (process.argv.includes("--check")) {
    if (text !== old) { console.error("src/labs/kits.ts is out of date. Run: pnpm --filter @clonelab/core embed"); process.exitCode = 1; }
  } else if (text !== old) await writeFile(output, text);
}
