import { open, stat } from "node:fs/promises";
import { basename, extname, resolve } from "node:path";
import type { LabId } from "../../labs/lab.ts";
import { idSchema, type VerifyResult } from "../../schema.ts";
import type { UrlOptions } from "../analyze-url.ts";
import { CloneLabError } from "../errors.ts";
import { readLedger, settleLedger } from "../ledger.ts";
import { analyze, expandHome, type Request } from "../studio.ts";
import { hashOfCode, openAny, openInterface, readCode, saveScore, saveStudy, type StoredStudy, type StudyOutcome } from "../study.ts";
import { verifyAnalysis } from "../verify.ts";
import { nodeAgentLab } from "./agent.ts";
import { nodeApiLab } from "./api.ts";
import { nodeGameLab } from "./game.ts";
import type { Given, NodeLab, ReadOptions, VerifyOptions } from "./lab.ts";
import { nodeSoundLab } from "./sound.ts";
import { nodeSystemLab, systemFromAnalysis } from "./system.ts";

export type { Given, NodeLab, ReadOptions, VerifyOptions } from "./lab.ts";

/** In the order in which they are asked whether they know a file. */
export const NODE_LABS: readonly NodeLab[] = [nodeApiLab, nodeAgentLab, nodeGameLab, nodeSoundLab, nodeSystemLab];

const LARGEST = 200_000_000;
const PICTURES = new Set([".png", ".jpg", ".jpeg"]);
const RECORDINGS = new Set([".mp4", ".mov", ".webm", ".mkv", ".avi", ".m4v", ".gif"]);

export type Kind = { kind: "url" } | { kind: "image" } | { kind: "video" } | { kind: "lab" };

/** What somebody gives: an address, a picture, a recording, or a file for one of the labs. */
export function kindOf(input: string, exists: boolean): Kind {
  if (/^https?:\/\//i.test(input)) return { kind: "url" };
  const type = extname(input).toLowerCase();
  if (PICTURES.has(type)) return { kind: "image" };
  if (RECORDINGS.has(type)) return { kind: "video" };
  if (!exists && /^(?:localhost|[\w-]+(?:\.[\w-]+)*\.[a-z]{2,})(?::\d+)?(?:[/?#]|$)/i.test(input)) return { kind: "url" };
  return { kind: "lab" };
}

async function give(path: string): Promise<Given> {
  const file = await open(path, "r").catch(() => null);
  if (!file) throw new CloneLabError(`${path} cannot be opened.`, "Check the path.");
  try {
    const found = await file.stat();
    if (!found.isFile()) throw new CloneLabError(`${path} is not a file.`);
    if (found.size > LARGEST) throw new CloneLabError(`${path} is ${Math.round(found.size / 1e6)} MB. ${LARGEST / 1e6} MB is the most that can be read.`, "Record a shorter use of the product.");
    const bytes = await file.readFile();
    const start = bytes.subarray(0, 4096);
    const text = start.includes(0) ? null : bytes.toString("utf8").replace(/^\uFEFF/, "");
    let json: unknown;
    if (text !== null && /^\s*[[{]/.test(text)) try { json = JSON.parse(text); } catch { json = undefined; }
    return { name: basename(path), path, bytes, text, json };
  } finally {
    await file.close();
  }
}

const takes = (labs: readonly NodeLab[]) => labs.map(({ lab, takes: what }) => `${lab.title}: ${what}`).join("\n");

export interface FileOptions extends ReadOptions { /** Which lab, when the file could be for several. */ as?: LabId }

/** Reads a file with the lab that knows it, and writes everything down. */
export async function studyFile(path: string, root: string, { as, ...options }: FileOptions = {}): Promise<StudyOutcome> {
  const given = await give(path);
  const labs = as ? NODE_LABS.filter(({ id }) => id === as) : NODE_LABS;
  for (const { lab, read } of labs) {
    const reading = await read(given, options);
    if (reading) return saveStudy(root, lab, reading, path);
  }
  throw new CloneLabError(`${given.name} is not something CloneLab can study${as ? ` as "${as}"` : ""}.`, `It takes a page, a picture, a recording, or:\n${takes(labs)}`);
}

/** The design system behind an interface: from an address, a picture or a recording, or from the id of a study of one. */
export async function studySystem(from: Request | string, root: string): Promise<StudyOutcome> {
  const { analysis } = typeof from === "string" ? await openInterface(root, from) : await analyze(from, root);
  const outcome = await saveStudy(root, nodeSystemLab.lab, systemFromAnalysis(analysis), analysis.source.location);
  return outcome;
}

/** Studies whatever is given with one of the labs. For a design system it can also be an address, a picture, a recording, or the id of a study. */
export async function studyAny(input: string, root: string, options: FileOptions = {}, page: UrlOptions = {}): Promise<StudyOutcome> {
  const path = resolve(expandHome(input));
  if (options.as === "system") {
    const { kind } = kindOf(input, await stat(path).then(() => true, () => false));
    if (kind === "url") return studySystem({ kind, input, options: page }, root);
    if (kind !== "lab") return studySystem({ kind, input }, root);
    if (!extname(input) && (idSchema.safeParse(input).success || input === "latest")) return studySystem(input, root);
  }
  return studyFile(path, root, options);
}

export async function studyDemo(id: LabId, root: string): Promise<StudyOutcome> {
  const found = NODE_LABS.find((one) => one.id === id);
  if (!found) throw new CloneLabError(`There is no demo called "${id}".`, `Choose from ui, ${NODE_LABS.map((one) => one.id).join(", ")}.`);
  const reading = await found.read(found.demo(), {});
  if (!reading) throw new Error("A demo has to be readable by its own lab");
  return saveStudy(root, found.lab, reading);
}

export interface Verified { id: string; folder: string; result: VerifyResult; about: string }

export async function verifyStudy(stored: StoredStudy, options: VerifyOptions = {}): Promise<Verified> {
  const lab = NODE_LABS.find(({ id }) => id === stored.study.lab);
  if (!lab) throw new CloneLabError(`Nothing can judge a study of kind "${stored.study.lab}" yet.`);
  if (options.against && lab.id !== "api") throw new CloneLabError("Only a study of an API can be tried on another server.");
  const code = await readCode(stored);
  const result = await lab.verify(stored, code, options);
  // What another server does proves nothing about the code of this study.
  if (!options.against) {
    await saveScore(stored.folder, result, hashOfCode(code));
    const opened = await readLedger(stored.folder);
    if (opened) await settleLedger(stored.folder, opened.ledger, result);
  }
  return { id: stored.id, folder: stored.folder, result, about: lab.lab.title };
}

/** Judges anything that was studied here: an interface in a browser, the rest in the way of its lab. */
export async function verifyAny(root: string, id: string, options: VerifyOptions = {}): Promise<Verified> {
  const opened = await openAny(root, id);
  if (opened.kind === "study") return verifyStudy(opened.stored, options);
  if (options.against) throw new CloneLabError("Only a study of an API can be tried on another server.");
  const { result, stored } = await verifyAnalysis(root, opened.stored.id);
  return { id: stored.id, folder: stored.folder, result, about: "Interface" };
}
