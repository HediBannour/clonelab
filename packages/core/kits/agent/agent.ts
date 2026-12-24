/** Only here so that the other files can be checked on their own. The real file is written from a study. */
import type { Model, Options } from "./harness.ts";
import type { Workspace } from "./workspace.ts";

export const NAME = "Agent";
export const createAgent = ({ model }: { model: Model; workspace: Workspace }): Options => ({ model, tools: [], system: "" });
