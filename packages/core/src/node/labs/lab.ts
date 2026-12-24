import type { Lab, LabId, Reading } from "../../labs/lab.ts";
import type { VerifyResult } from "../../schema.ts";
import type { CodeOnDisk, StoredStudy } from "../study.ts";

/** A file somebody wants to study. */
export interface Given {
  name: string;
  /** Where it is, for a program that has to open it itself. Null for a demo. */
  path: string | null;
  bytes: Uint8Array;
  /** The file as text, or null when it is not text. */
  text: string | null;
  /** The file as JSON, or undefined when it is not. */
  json: unknown;
}

export interface ReadOptions { /** Only this host of a recording of the network. */ host?: string }
export interface VerifyOptions { /** A server of your own, on this computer, in place of the generated one. */ against?: URL; token?: string }

/** The part of a lab that touches this computer: it reads files, and runs what was written. */
export interface NodeLab {
  id: LabId;
  lab: Lab;
  /** What to give it, for a person: "a HAR file, saved from the Network tab of a browser". */
  takes: string;
  /** Null when this is not something it knows. */
  read(given: Given, options: ReadOptions): Promise<Reading<unknown> | null> | Reading<unknown> | null;
  verify(stored: StoredStudy, code: CodeOnDisk, options: VerifyOptions): Promise<VerifyResult>;
  /** Something invented to study, so anybody can see it work without a file of their own. */
  demo(): Given;
}
