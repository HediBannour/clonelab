import { defineLab } from "../lab.ts";
import { apiFacts, apiReport } from "./report.ts";
import { apiSpecSchema } from "./spec.ts";
import { writeApi } from "./write.ts";

export const apiLab = defineLab({
  id: "api", title: "API", schema: apiSpecSchema, write: writeApi, report: apiReport, facts: apiFacts, start: "node server.ts", page: "explorer.html",
});
