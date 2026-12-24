import { defineLab } from "../lab.ts";
import { systemFacts, systemReport } from "./report.ts";
import { systemSpecSchema } from "./spec.ts";
import { writeSystem } from "./write.ts";

export const systemLab = defineLab({
  id: "system", title: "Design system", schema: systemSpecSchema, write: writeSystem, report: systemReport, facts: systemFacts, start: "node build.ts", page: "system.html",
});
