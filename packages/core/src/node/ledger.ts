import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { CLEAN_ROOM_NOTICE } from "../defaults.ts";
import { type Findings, type Ledger, ledgerSchema, renderLedger, settle } from "../evidence.ts";
import type { Analysis, ComponentSpec, VerifyResult } from "../schema.ts";
import { findingsOfAnalysis } from "../ui-evidence.ts";
import { writeInside } from "./store.ts";

export const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/** The proofs are left out: a new run changes them, and changes nothing in what was observed. */
const sealOf = ({ observations, claims, unknowns }: Findings) => sha256(JSON.stringify([
  observations.map(({ id, what, where }) => [id, what, where]),
  claims.map(({ id, says, basis, from, check }) => [id, says, basis, from, check]),
  unknowns.map(({ id, question, find }) => [id, question, find]),
]));

export const closeLedger = (study: string, subject: string, findings: Findings): Ledger =>
  ledgerSchema.parse({ version: 1, study, subject, notice: CLEAN_ROOM_NOTICE, ...findings, verifiedAt: null, seal: sealOf(findings) });

export async function saveLedger(folder: string, ledger: Ledger): Promise<string[]> {
  await writeInside(folder, "evidence.json", `${JSON.stringify(ledgerSchema.parse(ledger), null, 2)}\n`);
  await writeInside(folder, "evidence.md", renderLedger(ledger));
  return ["evidence.md", "evidence.json"];
}

export interface OpenedLedger { ledger: Ledger; /** False when the file was changed since CloneLab wrote it. */ intact: boolean }

/** Null when there is none, or when it cannot be read as one. */
export async function readLedger(folder: string): Promise<OpenedLedger | null> {
  try {
    const ledger = ledgerSchema.parse(JSON.parse(await readFile(join(folder, "evidence.json"), "utf8")));
    return { ledger, intact: ledger.seal === sealOf(ledger) };
  } catch {
    return null;
  }
}

export const ledgerOfAnalysis = (analysis: Analysis, spec: ComponentSpec): Ledger => closeLedger(analysis.id, "Interface", findingsOfAnalysis(analysis, spec));

/** Writes what a run proved next to each claim. */
export async function settleLedger(folder: string, ledger: Ledger, result: VerifyResult): Promise<Ledger> {
  const settled = settle(ledger, result, new Date().toISOString());
  await saveLedger(folder, settled);
  return settled;
}
