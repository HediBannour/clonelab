import { execFile } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import * as nodeModule from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { closing, CUT_OFF, openBrowser } from "../browser.ts";
import { CloneLabError } from "../errors.ts";

/** Modules by path, TypeScript or JavaScript. They import each other with relative paths. */
export type Modules = Record<string, string>;

export interface Program {
  modules: Modules;
  /** Path of the module whose default export is `async (input) => result`. It is ours, never a file from the disk. */
  entry: string;
  /** Anything JSON can carry. */
  input: unknown;
}
export interface Ran { result: unknown; where: "node" | "browser" }

const LONGEST = 5_000_000;

/** Takes the types out. Everything else stays where it was, so the lines of an error still match the file. */
export function toJavaScript(path: string, source: string): string {
  if (!path.endsWith(".ts")) return source;
  // Node says once that this function is new. That is for people who write programs, not for those who run this one.
  const warn = process.emitWarning.bind(process);
  process.emitWarning = () => undefined;
  try {
    return nodeModule.stripTypeScriptTypes(source);
  } catch (error) {
    throw new CloneLabError(`${path} cannot be read as TypeScript: ${(error as Error).message.split("\n")[0] ?? ""}`, "Correct the file, or generate it again with --overwrite.");
  } finally {
    process.emitWarning = warn;
  }
}

/** Browsers and older versions of Node want .mjs, so names change on the way, in the files and in what they import. */
const renamed = (path: string) => path.replace(/\.(?:ts|js)$/, ".mjs");
const prepare = (modules: Modules): Modules => Object.fromEntries(Object.entries(modules).map(([path, source]) => [
  renamed(path),
  toJavaScript(path, source).replace(/((?:from|import)\s*\(?\s*")(\.{1,2}\/[^"]+)\.ts(")/g, "$1$2.mjs$3"),
]));

/** In Node, for code that is exactly what CloneLab writes. It can read its own folder and nothing else, and start nothing. */
async function runInNode(modules: Modules, entry: string, input: unknown, budgetMs: number): Promise<unknown> {
  const folder = await realpath(await mkdtemp(join(tmpdir(), "clonelab-run-")));
  try {
    await writeFile(join(folder, "package.json"), '{"type":"module"}');
    await writeFile(join(folder, "input.json"), JSON.stringify(input ?? null));
    await writeFile(join(folder, "start.mjs"), `import { readFileSync } from "node:fs";
import run from ${JSON.stringify(`./${entry}`)};
console.error = console.warn = console.log = () => {};
const result = await run(JSON.parse(readFileSync(new URL("./input.json", import.meta.url), "utf8")));
process.stdout.write(JSON.stringify(result ?? null), () => process.exit(0));
`);
    for (const [path, source] of Object.entries(modules)) {
      await mkdir(dirname(join(folder, path)), { recursive: true });
      await writeFile(join(folder, path), source);
    }
    const out = await new Promise<string>((resolve, reject) => {
      execFile(process.execPath, ["--no-warnings", "--permission", `--allow-fs-read=${folder}`, join(folder, "start.mjs")], {
        cwd: folder, timeout: budgetMs, killSignal: "SIGKILL", maxBuffer: LONGEST, windowsHide: true,
        env: { ...(process.env.SystemRoot && { SystemRoot: process.env.SystemRoot }) },
      }, (error, stdout, stderr) => {
        if (!error) resolve(stdout);
        else reject(new CloneLabError(error.killed ? "The code ran for too long, so it was stopped." : `The code did not run: ${/^\w*Error.*$/m.exec(stderr)?.[0] ?? error.message.split("\n")[0] ?? ""}`, "Look for a loop that never ends, or a missing import."));
      });
    });
    return JSON.parse(out) as unknown;
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

const ORIGIN = "https://lab.invalid/";
const POLICY = "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";

/** In a browser cut from the network, for code that somebody changed. It has no files, no network and no other program. */
async function runInBrowser(modules: Modules, entry: string, input: unknown, budgetMs: number): Promise<unknown> {
  const opened = await openBrowser(CUT_OFF);
  if (!opened.browser) throw new CloneLabError(`These files were changed since CloneLab wrote them, so they only run in a browser that is cut from the network. ${opened.reason}`, opened.hint);
  const end = closing(opened.browser, budgetMs);
  try {
    const context = await opened.browser.newContext({ acceptDownloads: false, serviceWorkers: "block" });
    await context.route("**/*", (route, request) => {
      const path = request.url().startsWith(ORIGIN) ? request.url().slice(ORIGIN.length) : null;
      const headers = { "content-security-policy": POLICY };
      if (path === "") return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", headers, body: "<!doctype html><title>lab</title>" });
      const module = path === null || !Object.hasOwn(modules, path) ? undefined : modules[path];
      return module === undefined ? route.abort("aborted") : route.fulfill({ status: 200, contentType: "text/javascript; charset=utf-8", headers, body: module });
    });
    const page = await context.newPage();
    page.on("dialog", (dialog) => void dialog.dismiss().catch(() => undefined));
    await page.goto(ORIGIN, { timeout: 15_000 });
    // As text and not as a function: whatever builds this file must not change what the page runs.
    const text: unknown = await page.evaluate(`import(${JSON.stringify(`${ORIGIN}${entry}`)}).then(async ({ default: run }) => JSON.stringify((await run(JSON.parse(${JSON.stringify(JSON.stringify(input ?? null))}))) ?? null))`);
    if (typeof text !== "string" || text.length > LONGEST) throw new CloneLabError("The code answered with more than can be read.");
    return JSON.parse(text) as unknown;
  } catch (error) {
    if (error instanceof CloneLabError) throw error;
    if (end.late()) throw new CloneLabError("The code kept the browser busy for too long, so it was stopped.", "Look for a loop that never ends.");
    throw new CloneLabError(`The code did not run: ${(error as Error).message.replace(/^page\.evaluate: /, "").split("\n")[0] ?? ""}`, "Correct the file, or generate it again with --overwrite.");
  } finally {
    // This browser was started above, for this one run. Nothing else is closed.
    await end.close();
  }
}

/**
 * Runs generated code to see what it does. Code that is word for word what CloneLab writes runs in Node, with the rights
 * of a reader. Anything else may come from anybody, for example from a project that was downloaded, so it only gets a
 * browser without a network.
 */
export async function runProgram({ modules, entry, input }: Program, options: { untouched: boolean; budgetMs?: number }): Promise<Ran> {
  const ready = prepare(modules);
  const budgetMs = options.budgetMs ?? 90_000;
  return options.untouched
    ? { result: await runInNode(ready, renamed(entry), input, budgetMs), where: "node" }
    : { result: await runInBrowser(ready, renamed(entry), input, budgetMs), where: "browser" };
}
