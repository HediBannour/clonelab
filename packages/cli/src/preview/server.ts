import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { cardSvg, type ComponentSpec, curveOfSpec, PATTERNS, renderReport, type Target, TARGET_INFO, TARGETS, generateCode, tuneCode, tuneOf, tuneSchema, tuneSpec, type Tune, withRemote } from "@clonelab/core";
import { lastVerify, openAnalysis } from "@clonelab/core/node";
import { COMMAND } from "../meta.ts";
import { type Answer, BadRequest, FRAME_POLICY, listen, type Preview } from "./listen.ts";
import { PAGE, SCRIPT, STYLE } from "./page.ts";

/** What stands in the files now. They are read at each request, so changes made by hand or by an agent show up at once. */
async function filesOf(folder: string, spec: ComponentSpec, target: Target): Promise<Record<string, string>> {
  const files = generateCode(spec, target).files.map(async ({ path, content }): Promise<[string, string]> => [path, await readFile(join(folder, "code", target, path), "utf8").catch(() => content)]);
  return Object.fromEntries(await Promise.all(files));
}

/** The code of every stack, with the movement chosen in the editor when there is one. */
async function codeOf(folder: string, spec: ComponentSpec, tune: Tune | null) {
  return Promise.all(TARGETS.map(async (target) => {
    const files = tuneCode(spec, tune, target, await filesOf(folder, spec, target));
    return { target, files: files.map(({ path, content, changed, missed }) => ({ path: join("code", target, path), text: content, changed, missed })) };
  }));
}

/** The settings of the editor come back in the address. They are checked like any outside data. */
function tuneFrom(query: URLSearchParams): Tune | null {
  const text = query.get("tune");
  if (text === null) return null;
  if (text.length > 400) throw new BadRequest("These settings are too long.");
  try {
    return tuneSchema.parse(JSON.parse(text));
  } catch {
    throw new BadRequest("These settings are not a movement.");
  }
}

export async function startPreview(root: string, id: string, port = 0): Promise<Preview> {
  await openAnalysis(root, id);

  const answer = async (path: string, query: URLSearchParams): Promise<Answer | null> => {
    if (path === "/") return { type: "text/html", body: PAGE };
    if (path === "/app.css") return { type: "text/css", body: STYLE };
    if (path === "/app.js") return { type: "text/javascript", body: SCRIPT };
    if (!["/version", "/frame", "/data.json", "/code.json", "/card.svg", "/reference.jpg"].includes(path)) return null;

    const stored = await openAnalysis(root, id);
    const { folder, analysis, spec } = stored;
    const { title } = PATTERNS[spec.pattern];
    const json = (value: unknown): Answer => ({ type: "application/json", body: JSON.stringify(value) });
    if (path === "/frame") return { type: "text/html", body: withRemote(Object.values(await filesOf(folder, spec, "css"))[0] ?? "", spec), policy: FRAME_POLICY };
    if (path === "/code.json") return json(await codeOf(folder, spec, tuneFrom(query)));
    if (path === "/reference.jpg") {
      const image = await readFile(join(folder, analysis.source.type === "video" ? join("frames", "sheet.jpg") : "reference.jpg")).catch(() => null);
      return image && { type: "image/jpeg", body: image };
    }
    const verified = await lastVerify(stored);
    if (path === "/card.svg") {
      const tune = tuneFrom(query);
      // The score belongs to the files as they are. It says nothing about another curve.
      return { type: "image/svg+xml", body: cardSvg({ title, spec: tune ? tuneSpec(spec, tune) : spec, score: tune ? null : verified?.score ?? null }) };
    }

    const code = await codeOf(folder, spec, null);
    const version = createHash("sha256").update(JSON.stringify([code, spec, verified?.score])).digest("hex").slice(0, 16);
    if (path === "/version") return { type: "text/plain", body: version };
    const picture = await readFile(join(folder, analysis.source.type === "video" ? join("frames", "sheet.jpg") : "reference.jpg")).then(() => true, () => false);
    const { points, durationMs } = curveOfSpec(spec);
    return json({
      title,
      id: analysis.id,
      command: COMMAND,
      notice: analysis.notice,
      version,
      score: verified?.score ?? null,
      editor: { original: { points, durationMs }, start: tuneOf(spec), exact: spec.motion.points === null },
      tabs: [
        ...code.map(({ target, files }) => ({ target, label: TARGET_INFO[target].label, needs: TARGET_INFO[target].needs, licence: TARGET_INFO[target].licence, files })),
        { label: "Breakdown", files: [{ path: "analysis.md", text: renderReport(analysis), changed: [], missed: 0 }] },
        ...(picture ? [{ label: "Reference", image: "/reference.jpg" }] : []),
      ],
    });
  };

  return listen(port, answer);
}
