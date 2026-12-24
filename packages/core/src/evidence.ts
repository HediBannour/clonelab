import * as z from "zod";
import { CLEAN_ROOM_NOTICE } from "./defaults.ts";
import { idSchema, type VerifyResult } from "./schema.ts";

/**
 * The ledger of a study: what was observed, what is said because of it, what nobody knows yet, and what was proved
 * by running the result. A sentence without an observation behind it can only be an assumption, and is written so.
 */
export const observationSchema = z.object({
  id: z.string().regex(/^o\d{1,4}$/),
  what: z.string().min(1).max(300),
  /** Where to look to see it again: "calls 12, 14 and 20", "frames 12 to 48", "desktop, 1440 px". */
  where: z.string().min(1).max(200),
});

export const claimSchema = z.object({
  id: z.string().regex(/^c\d{1,4}$/),
  says: z.string().min(1).max(400),
  /** seen: read as it is. worked out: calculated or deduced from what was seen. assumed: a default nobody observed. */
  basis: z.enum(["seen", "worked out", "assumed"]),
  from: z.array(z.string().regex(/^o\d{1,4}$/)).max(24),
  /** The check of `clonelab verify` that puts this claim to the test. */
  check: z.string().max(80).nullable(),
  proof: z.object({ result: z.enum(["holds", "partly", "fails", "not judged"]), detail: z.string().max(400) }).nullable(),
});

export const unknownSchema = z.object({
  id: z.string().regex(/^u\d{1,4}$/),
  question: z.string().min(1).max(300),
  /** What to show CloneLab, or what to ask, to find out. */
  find: z.string().min(1).max(300),
});

export const ledgerSchema = z.object({
  version: z.literal(1),
  study: idSchema,
  subject: z.string().max(40),
  notice: z.literal(CLEAN_ROOM_NOTICE),
  observations: z.array(observationSchema).max(2000),
  claims: z.array(claimSchema).max(2000),
  unknowns: z.array(unknownSchema).max(200),
  /** When the claims were last put to the test. */
  verifiedAt: z.iso.datetime().nullable(),
  /** SHA-256 of the observations, claims and unknowns. It shows an accidental change. It is not a signature. */
  seal: z.string().regex(/^[0-9a-f]{64}$/),
}).refine(({ observations, claims }) => {
  const known = new Set(observations.map(({ id }) => id));
  return claims.every(({ basis, from }) => from.every((id) => known.has(id)) && (basis === "assumed" || from.length > 0));
}, "A claim must cite observations of the same ledger, or be an assumption");

export type Observation = z.infer<typeof observationSchema>;
export type Claim = z.infer<typeof claimSchema>;
export type Unknown = z.infer<typeof unknownSchema>;
export type Ledger = z.infer<typeof ledgerSchema>;
export type Findings = Pick<Ledger, "observations" | "claims" | "unknowns">;

const short = (text: string, longest: number) => (text.length > longest ? `${text.slice(0, longest - 1)}…` : text);

/** Where a lab writes down what it sees while it reads. */
export class Notebook {
  readonly #observations: Observation[] = [];
  readonly #claims: Claim[] = [];
  readonly #unknowns: Unknown[] = [];

  saw(what: string, where: string): string {
    const known = this.#observations.find((one) => one.what === what && one.where === where);
    if (known) return known.id;
    const id = `o${this.#observations.length + 1}`;
    this.#observations.push({ id, what: short(what, 300), where: short(where, 200) });
    return id;
  }

  /** `from` empty makes it an assumption, whatever the caller says. */
  claim(says: string, from: string | readonly string[], options: { basis?: "seen" | "worked out"; check?: string } = {}): void {
    const sources = [...new Set(typeof from === "string" ? [from] : from)].slice(0, 24);
    this.#claims.push({ id: `c${this.#claims.length + 1}`, says: short(says, 400), basis: sources.length ? options.basis ?? "seen" : "assumed", from: sources, check: options.check ?? null, proof: null });
  }

  assume(says: string, check?: string): void {
    this.claim(says, [], check === undefined ? {} : { check });
  }

  ask(question: string, find: string): void {
    this.#unknowns.push({ id: `u${this.#unknowns.length + 1}`, question: short(question, 300), find: short(find, 300) });
  }

  close(): Findings {
    return { observations: [...this.#observations], claims: [...this.#claims], unknowns: [...this.#unknowns] };
  }
}

/** "calls 3, 5 and 9", and "calls 3, 5, 9 and 12 more" when there are many. */
export function places(word: string, numbers: readonly number[], most = 5): string {
  const all = [...new Set(numbers)].sort((a, b) => a - b);
  if (all.length === 1) return `${word} ${all[0]}`;
  const shown = all.slice(0, most);
  const rest = all.length - shown.length;
  return rest ? `${word}s ${shown.join(", ")} and ${rest} more` : `${word}s ${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`;
}

/** Writes in the ledger what a run of `clonelab verify` proved. Claims that no check covers keep an empty proof. */
export function settle(ledger: Ledger, result: Pick<VerifyResult, "categories">, at: string): Ledger {
  const checks = new Map(result.categories.flatMap((category) => category.checks).map((check) => [check.name, check]));
  const words = { pass: "holds", partly: "partly", fail: "fails", skipped: "not judged" } as const;
  return {
    ...ledger,
    verifiedAt: at,
    claims: ledger.claims.map((claim) => {
      const check = claim.check === null ? undefined : checks.get(claim.check);
      return { ...claim, proof: check ? { result: words[check.status], detail: check.detail } : null };
    }),
  };
}

export interface Tally { seen: number; workedOut: number; assumed: number; unknown: number; proved: number; failed: number; testable: number }

export function tally({ claims, unknowns }: Pick<Ledger, "claims" | "unknowns">): Tally {
  const count = (test: (claim: Claim) => boolean) => claims.filter(test).length;
  return {
    seen: count(({ basis }) => basis === "seen"),
    workedOut: count(({ basis }) => basis === "worked out"),
    assumed: count(({ basis }) => basis === "assumed"),
    unknown: unknowns.length,
    proved: count(({ proof }) => proof?.result === "holds"),
    failed: count(({ proof }) => proof?.result === "fails" || proof?.result === "partly"),
    testable: count(({ check }) => check !== null),
  };
}

const PROOF = { holds: "proved", partly: "partly proved", fails: "failed", "not judged": "not judged" } as const;
const proofOf = ({ check, proof }: Claim) => (proof ? `${PROOF[proof.result]} by "${check ?? ""}"` : check ? `not tested yet ("${check}")` : "no test covers it");

export function tallyText(ledger: Pick<Ledger, "claims" | "unknowns" | "verifiedAt">): string {
  const { seen, workedOut, assumed, unknown, proved, failed, testable } = tally(ledger);
  const said = `${seen} seen, ${workedOut} worked out, ${assumed} assumed, ${unknown} unknown`;
  return ledger.verifiedAt ? `${said}. Tested: ${proved} of ${testable} hold${failed ? `, ${failed} do not` : ""}.` : `${said}. Nothing was tested yet.`;
}

export function renderLedger(ledger: Ledger): string {
  const sources = new Map(ledger.observations.map((one) => [one.id, one]));
  const cell = (text: string) => text.replace(/\|/g, "\\|");
  const group = (title: string, note: string, basis: Claim["basis"]) => {
    const claims = ledger.claims.filter((claim) => claim.basis === basis);
    if (!claims.length) return [];
    return [`## ${title}`, "", note, "", "| | What we say | Because | Test |", "| --- | --- | --- | --- |",
      ...claims.map((claim) => `| ${claim.id} | ${cell(claim.says)} | ${claim.from.length ? claim.from.join(", ") : "nobody observed it"} | ${cell(proofOf(claim))} |`), ""];
  };
  return [
    `# Evidence for ${ledger.study}`, "",
    `${ledger.subject}, ${ledger.notice}. ${tallyText(ledger)}`, "",
    ...group("Seen", "Read as it is in what was shown.", "seen"),
    ...group("Worked out", "Calculated or deduced from what was seen. It can be wrong.", "worked out"),
    ...group("Assumed", "Sensible defaults. Nobody observed them, so change them freely.", "assumed"),
    ...(ledger.unknowns.length ? ["## Not known", "", "| | Question | How to find out |", "| --- | --- | --- |", ...ledger.unknowns.map(({ id, question, find }) => `| ${id} | ${cell(question)} | ${cell(find)} |`), ""] : []),
    ...(sources.size ? ["## Observations", "", "| | What | Where |", "| --- | --- | --- |", ...ledger.observations.map(({ id, what, where }) => `| ${id} | ${cell(what)} | ${cell(where)} |`), ""] : []),
  ].join("\n");
}
