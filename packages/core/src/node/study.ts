import { randomBytes } from "node:crypto";
import { lstat, readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { CLEAN_ROOM_NOTICE } from "../defaults.ts";
import type { Findings, Ledger } from "../evidence.ts";
import { LABS } from "../labs/index.ts";
import { type Lab, type LabFile, type Reading, type Study, studySchema } from "../labs/lab.ts";
import { idSchema, type VerifyResult, verifySchema } from "../schema.ts";
import { CloneLabError } from "./errors.ts";
import { closeLedger, saveLedger, sha256 } from "./ledger.ts";
import { createFolder, listAnalyses, openAnalysis, type SavedCode, type StoredAnalysis, writeInside } from "./store.ts";

export interface StoredStudy { id: string; folder: string; study: Study; lab: Lab }
export interface StudyOutcome extends StoredStudy { files: string[]; facts: string[]; findings: Findings }

const slugOf = (label: string) => label.toLowerCase().replace(/\.[a-z0-9]{2,5}$/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32).replace(/-+$/, "");
const labOf = (id: Study["lab"]): Lab => {
  const lab = LABS[id];
  if (!lab) throw new CloneLabError(`This version of CloneLab cannot open a study of kind "${id}".`, "Update CloneLab, then try again.");
  return lab;
};

/** What stands at this path, never through a link: a downloaded project can point one at any file of this computer. */
async function readOwn(folder: string, path: string): Promise<string | null> {
  let at = folder;
  for (const part of path.split("/")) {
    at = join(at, part);
    if ((await lstat(at).catch(() => null))?.isSymbolicLink()) throw new CloneLabError(`${at} is a link, so it was not read.`, "Delete the link, then try again.");
  }
  const found = await stat(at).catch(() => null);
  if (!found?.isFile()) return null;
  if (found.size > 2_000_000) throw new CloneLabError(`${at} is too large to be read.`);
  return readFile(at, "utf8");
}

/** Writes the code of a study. Files somebody changed since they were written stay as they are. */
async function writeCode(folder: string, files: readonly LabFile[], before: Study["files"], overwrite: boolean): Promise<SavedCode & { files: Study["files"] }> {
  const hashes = new Map(before.map(({ path, sha256: hash }) => [path, hash]));
  const written: string[] = [];
  const kept: string[] = [];
  for (const { path, content } of files) {
    const current = await readOwn(folder, `code/${path}`);
    const untouched = current === null || current === content || hashes.get(path) === sha256(current);
    if (!untouched && !overwrite) { kept.push(`code/${path}`); continue; }
    await writeInside(folder, `code/${path}`, content);
    hashes.set(path, sha256(content));
    written.push(`code/${path}`);
  }
  return { written, kept, files: files.flatMap(({ path }) => { const hash = hashes.get(path); return hash ? [{ path, sha256: hash }] : []; }) };
}

const saveFile = (folder: string, study: Study) => writeInside(folder, "study.json", `${JSON.stringify(studySchema.parse(study), null, 2)}\n`);

/** Keeps a study in its own folder: what was read, why it is said, and original code that does the same. */
export async function saveStudy(root: string, lab: Lab, { spec, findings, label, warnings }: Reading<unknown>, location?: string): Promise<StudyOutcome> {
  const id = [lab.id, slugOf(label), randomBytes(3).toString("hex")].filter(Boolean).join("-");
  const folder = await createFolder(root, id);
  const { files, written } = await writeCode(folder, lab.write(spec), [], true);
  const study: Study = {
    studyVersion: 1, id, lab: lab.id, createdAt: new Date().toISOString(), notice: CLEAN_ROOM_NOTICE,
    source: { label: label.slice(0, 200), ...(location && { location: location.slice(0, 4000) }) },
    warnings: warnings.slice(0, 30).map((one) => one.slice(0, 400)), spec: lab.schema.parse(spec), files,
  };
  await saveFile(folder, study);
  await writeInside(folder, "report.md", lab.report(spec));
  const evidence = await saveLedger(folder, closeLedger(id, lab.title, findings));
  return { id, folder, study, lab, findings, facts: lab.facts(spec), files: ["report.md", ...evidence, "study.json", ...written] };
}

async function readStudy(folder: string): Promise<Study | null> {
  try {
    const study = studySchema.parse(JSON.parse(await readOwn(folder, "study.json") ?? ""));
    return LABS[study.lab]?.schema.safeParse(study.spec).success ? study : null;
  } catch {
    return null;
  }
}

/** Writes the code again, after a change in study.json or in CloneLab. */
export async function regenerate({ folder, study, lab }: StoredStudy, overwrite = false): Promise<SavedCode> {
  const { files, ...saved } = await writeCode(folder, lab.write(study.spec), study.files, overwrite);
  await saveFile(folder, { ...study, files });
  await writeInside(folder, "report.md", lab.report(study.spec));
  return saved;
}

export interface Listed { id: string; kind: "interface" | Study["lab"]; about: string; createdAt: string; folder: string }

/** Everything that was studied here, the newest first. */
export async function listAll(root: string): Promise<Listed[]> {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  const studies = await Promise.all(entries.filter((entry) => entry.isDirectory() && idSchema.safeParse(entry.name).success).map(async ({ name }) => {
    const study = await readStudy(join(root, name));
    return study ? { id: name, kind: study.lab, about: study.source.label, createdAt: study.createdAt, folder: join(root, name) } : null;
  }));
  const analyses = (await listAnalyses(root)).map(({ id, pattern, createdAt, folder }) => ({ id, kind: "interface" as const, about: pattern, createdAt, folder }));
  return [...studies.filter((one) => one !== null), ...analyses].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export type Opened = { kind: "interface"; stored: StoredAnalysis } | { kind: "study"; stored: StoredStudy };

/** Opens anything by its id. "latest" is the newest, whatever it is about. */
export async function openAny(root: string, wanted: string): Promise<Opened> {
  const id = wanted === "latest" ? (await listAll(root))[0]?.id : wanted;
  if (id === undefined) throw new CloneLabError("There is nothing here yet.", "Start with: clonelab demo, or clonelab analyze <file or address>");
  if (idSchema.safeParse(id).success) {
    const folder = join(root, id);
    if ((await lstat(folder).catch(() => null))?.isSymbolicLink()) throw new CloneLabError(`${folder} is a link, so nothing was read through it.`, "Delete the link, then try again.");
    if (await stat(join(folder, "study.json")).catch(() => null)) {
      const study = await readStudy(folder);
      if (!study) throw new CloneLabError(`The files of "${id}" are damaged, or were written by another version.`, "Run the analysis again.");
      return { kind: "study", stored: { id, folder, study, lab: labOf(study.lab) } };
    }
    if (await stat(join(folder, "blueprint.json")).catch(() => null)) throw new CloneLabError(`"${id}" is a blueprint, and not a study.`, `Read ${join(folder, "BLUEPRINT.md")}, or start it: cd ${folder} && npm start`);
  }
  return { kind: "interface", stored: await openAnalysis(root, id) };
}

/** For what only makes sense on an interface: a gallery item, a component to compare. */
export async function openInterface(root: string, id: string): Promise<StoredAnalysis> {
  const opened = await openAny(root, id);
  if (opened.kind === "interface") return opened.stored;
  throw new CloneLabError(`"${opened.stored.id}" is a study of kind "${opened.stored.study.lab}". This command only takes an interface.`, "Run clonelab list to see the others.");
}

export interface CodeOnDisk {
  /** Every script of the folder, as it is now. */
  files: Record<string, string>;
  /** True when all of it is word for word what CloneLab writes today. Only then may it run outside a browser. */
  untouched: boolean;
  missing: string[];
}

/** The code of a study as it is on the disk. `untouched` is worked out again here: nothing written in the folder is believed. */
export async function readCode({ folder, study, lab }: StoredStudy, kinds = /\.(?:ts|js|html|css|json)$/): Promise<CodeOnDisk> {
  const expected = new Map(lab.write(study.spec).filter(({ path }) => kinds.test(path)).map(({ path, content }) => [path, content]));
  const entries = await readdir(join(folder, "code"), { withFileTypes: true, recursive: true }).catch(() => []);
  const found = entries.filter((entry) => entry.isFile() && kinds.test(entry.name)).map((entry) => join(entry.parentPath, entry.name).slice(join(folder, "code").length + 1).replaceAll("\\", "/")).filter((path) => !path.split("/").includes("node_modules"));
  if (found.length > 200) throw new CloneLabError("There are too many files next to the generated code to run it.", "Move your project elsewhere, and keep this folder for the study.");
  const files: Record<string, string> = {};
  for (const path of new Set([...expected.keys(), ...found])) {
    const text = await readOwn(folder, `code/${path}`);
    if (text !== null) files[path] = text;
  }
  const missing = [...expected.keys()].filter((path) => !Object.hasOwn(files, path));
  return { files, missing, untouched: !missing.length && Object.keys(files).every((path) => files[path] === expected.get(path)) };
}

/** What the last run gave, unless a file changed since: a score belongs to the code that earned it. */
export async function lastScore(stored: StoredStudy): Promise<VerifyResult | null> {
  try {
    const { result, code } = JSON.parse(await readOwn(stored.folder, "verify.json") ?? "") as { result: unknown; code: string };
    return code === hashOfCode(await readCode(stored)) ? verifySchema.parse(result) : null;
  } catch {
    return null;
  }
}

export const hashOfCode = ({ files }: CodeOnDisk) => sha256(JSON.stringify(Object.entries(files).sort(([a], [b]) => a.localeCompare(b))));
export const saveScore = (folder: string, result: VerifyResult, code: string) => writeInside(folder, "verify.json", `${JSON.stringify({ result, code }, null, 2)}\n`);
export type { Ledger };
