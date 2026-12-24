import { defineLab } from "../lab.ts";
import { agentFacts, agentReport } from "./report.ts";
import { agentSpecSchema } from "./spec.ts";
import { writeAgent } from "./write.ts";

export const agentLab = defineLab({
  id: "agent", title: "Agent", schema: agentSpecSchema, write: writeAgent, report: agentReport, facts: agentFacts, start: "node server.ts", page: "demo.html",
});
