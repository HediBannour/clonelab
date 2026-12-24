import { homedir } from "node:os";
import { join } from "node:path";
import type { Analysis, ComponentSpec } from "../schema.ts";
import { specFromAnalysis } from "../spec.ts";
import { analyzeImage } from "./analyze-image.ts";
import { analyzeUrl, type UrlOptions } from "./analyze-url.ts";
import { analyzeVideo } from "./analyze-video.ts";
import { ledgerOfAnalysis, saveLedger } from "./ledger.ts";
import { createFolder, saveAnalysis } from "./store.ts";

export interface Outcome {
  id: string;
  folder: string;
  files: string[];
  analysis: Analysis;
  spec: ComponentSpec;
  /** A picture worth looking at next to the numbers: the page, or the stills of a video. */
  picture: string | null;
}

export type Request =
  | { kind: "url"; input: string; options?: UrlOptions }
  | { kind: "image"; input: string }
  | { kind: "video"; input: string };

export const expandHome = (path: string) => (path === "~" || /^~[/\\]/.test(path) ? join(homedir(), path.slice(1)) : path);

/** Analyses, saves everything in its own folder, and writes starter code. The CLI and the MCP server both use this. */
export async function analyze(request: Request, root: string): Promise<Outcome> {
  const folderFor = (id: string) => createFolder(root, id);
  let analysis: Analysis;
  let picture: string | null = null;
  if (request.kind === "url") ({ analysis, reference: picture } = await analyzeUrl(request.input, folderFor, request.options));
  else if (request.kind === "video") ({ analysis, sheet: picture } = await analyzeVideo(expandHome(request.input), folderFor));
  else analysis = await analyzeImage(expandHome(request.input));

  const spec = specFromAnalysis(analysis);
  const folder = await folderFor(analysis.id);
  const files = [...await saveAnalysis(folder, analysis, spec), ...await saveLedger(folder, ledgerOfAnalysis(analysis, spec))];
  return { id: analysis.id, folder, files, analysis, spec, picture };
}
