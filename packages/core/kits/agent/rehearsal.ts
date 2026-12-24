/** Only here so that the other files can be checked on their own. The real file is written from a study. */
import type { Model } from "./harness.ts";
import { scripted } from "./scripted.ts";

export const FILES: Record<string, string> = {};
export const rehearsal = (): Model => scripted([]);
