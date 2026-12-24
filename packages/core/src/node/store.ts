import { randomBytes } from "node:crypto";
import { lstat, mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, parse, resolve } from "node:path";
import { generateCode } from "../codegen/index.ts";
import { curveSvg } from "../curve-svg.ts";
import { renderReport } from "../report.ts";
import type { Analysis, ComponentSpec, Target } from "../schema.ts";
import { analysisSchema, idSchema, specSchema, TARGETS } from "../schema.ts";
import { CloneLabError } from "./errors.ts";

/** Analyses live next to the project. An agent started from nowhere in particular uses the home folder. */
export function storeRoot(cwd = process.cwd(), env: NodeJS.ProcessEnv = process.env): string {
  if (env.CLONELAB_DIR) return resolve(env.CLONELAB_DIR);
  const here = resolve(cwd);
  const nowhere = here === parse(here).root || here === homedir();
  return join(nowhere ? homedir() : here, ".clonelab");
}

export function newId(type: Analysis["source"]["type"], label: string): string {
  const slug = label.toLowerCase().replace(/\.[a-z0-9]{2,5}$/, "").replace(/^www\./, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32).replace(/-+$/, "");
  return [type, slug, randomBytes(3).toString("hex")].filter(Boolean).join("-");
}

async function refuseLink(path: string): Promise<void> {
  if ((await lstat(path).catch(() => null))?.isSymbolicLink()) throw new CloneLabError(`${path} is a link, so nothing was read or written through it.`, "Delete the link, then try again.");
}

/**
 * Writes one file of a folder and returns its full path. Someone else's project can contain a folder of analyses
 * with links planted in it: following one would write over a file anywhere on this computer.
 */
export async function writeInside(folder: string, path: string, content: string | Uint8Array): Promise<string> {
  let at = folder;
  for (const part of path.split(/[\\/]/)) {
    at = join(at, part);
    await refuseLink(at);
  }
  await mkdir(dirname(at), { recursive: true });
  await writeFile(at, content);
  return at;
}

export async function createFolder(root: string, id: string): Promise<string> {
  const folder = join(root, idSchema.parse(id));
  await refuseLink(folder);
  await mkdir(folder, { recursive: true });
  // Analyses may contain a reference picture of someone else's page: keep them out of git by default.
  // In the folder of the analysis and not above it, because "--out ." makes the project itself the root.
  await writeFile(join(folder, ".gitignore"), "*\n", { flag: "wx" }).catch(() => undefined);
  return folder;
}

export interface SavedCode {
  written: string[];
  /** Files someone changed by hand since they were generated. They are left as they are. */
  kept: string[];
}

export async function saveCode(folder: string, spec: ComponentSpec, options: { targets?: readonly Target[]; overwrite?: boolean } = {}): Promise<SavedCode> {
  const { targets = TARGETS, overwrite = false } = options;
  const before = specSchema.safeParse(await readJson(join(folder, "spec.json")));
  const written = ["spec.json"];
  const kept: string[] = [];
  await writeInside(folder, "spec.json", `${JSON.stringify(specSchema.parse(spec), null, 2)}\n`);
  for (const target of targets) {
    for (const file of generateCode(spec, target).files) {
      const path = join("code", target, file.path);
      const current = await readFile(join(folder, path), "utf8").catch(() => null);
      const untouched = current === null || current === file.content || (before.success && generateCode(before.data, target).files.some((old) => old.content === current));
      if (!untouched && !overwrite) {
        kept.push(path);
        continue;
      }
      await writeInside(folder, path, file.content);
      written.push(path);
    }
  }
  return { written, kept };
}

export async function saveAnalysis(folder: string, analysis: Analysis, spec: ComponentSpec): Promise<string[]> {
  const valid = analysisSchema.parse(analysis);
  await writeInside(folder, "analysis.json", `${JSON.stringify(valid, null, 2)}\n`);
  await writeInside(folder, "analysis.md", renderReport(valid));
  const drawings = valid.motion.curves.map((curve) => ({ path: join("curves", `${curve.of}.svg`), svg: curveSvg(curve, { width: 720, height: 360, title: `Motion curve ${curve.of}` }) }));
  for (const { path, svg } of drawings) await writeInside(folder, path, svg);
  // The two parts an agent asks for most, on their own, so it does not have to read the rest.
  const maps = Object.entries({ "states.json": valid.graph, "accessibility.json": valid.accessibility }).flatMap(([path, value]) => (value ? [{ path, value }] : []));
  for (const { path, value } of maps) await writeInside(folder, path, `${JSON.stringify({ id: valid.id, notice: valid.notice, ...value }, null, 2)}\n`);
  return ["analysis.md", "analysis.json", ...maps.map(({ path }) => path), ...drawings.map(({ path }) => path), ...(await saveCode(folder, spec)).written];
}

export interface StoredAnalysis { id: string; folder: string; analysis: Analysis; spec: ComponentSpec }

async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    return null;
  }
}

export async function listAnalyses(root: string): Promise<{ id: string; type: string; pattern: string; createdAt: string; folder: string }[]> {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  const found = await Promise.all(entries.filter((entry) => entry.isDirectory() && idSchema.safeParse(entry.name).success).map(async (entry) => {
    const parsed = analysisSchema.safeParse(await readJson(join(root, entry.name, "analysis.json")));
    if (!parsed.success) return null;
    const { source, pattern, createdAt } = parsed.data;
    return { id: entry.name, type: source.type, pattern: pattern.id, createdAt, folder: join(root, entry.name) };
  }));
  return found.filter((item) => item !== null).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Opens an analysis by id. "latest" is the most recent one. */
export async function openAnalysis(root: string, id: string): Promise<StoredAnalysis> {
  if (id === "latest") {
    const newest = (await listAnalyses(root))[0];
    if (!newest) throw new CloneLabError("There is no analysis yet.", "Start with: clonelab analyze-url https://example.com");
    return openAnalysis(root, newest.id);
  }
  if (!idSchema.safeParse(id).success) throw new CloneLabError(`"${id}" is not an analysis id.`, "Use the id printed by analyze-url, analyze-image or analyze-video, or \"latest\".");
  const folder = join(root, id);
  if (!(await stat(folder).catch(() => null))) throw new CloneLabError(`There is no analysis called "${id}" in ${root}.`, "Run clonelab list to see them, or use \"latest\".");
  await refuseLink(folder);
  const analysis = analysisSchema.safeParse(await readJson(join(folder, "analysis.json")));
  const spec = specSchema.safeParse(await readJson(join(folder, "spec.json")));
  if (!analysis.success || !spec.success) throw new CloneLabError(`The files of "${id}" are damaged.`, "Run the analysis again.");
  return { id, folder, analysis: analysis.data, spec: spec.data };
}
