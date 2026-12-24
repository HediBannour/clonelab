import { defineLab } from "../lab.ts";
import { soundFacts, soundReport } from "./report.ts";
import { soundSpecSchema } from "./spec.ts";
import { writeSounds } from "./write.ts";

export const soundLab = defineLab({
  id: "sound", title: "Sound", schema: soundSpecSchema, write: writeSounds, report: soundReport, facts: soundFacts, start: "node export.ts", page: "sounds.html",
});
