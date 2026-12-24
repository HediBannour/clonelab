import { CARD } from "./card.ts";
import { escapeXml } from "./curve-svg.ts";
import type { Tally } from "./evidence.ts";
import { agentSpecSchema } from "./labs/agent/spec.ts";
import { apiSpecSchema } from "./labs/api/spec.ts";
import { gameSpecSchema } from "./labs/game/spec.ts";
import type { LabId } from "./labs/lab.ts";
import { soundSpecSchema } from "./labs/sound/spec.ts";
import { systemSpecSchema } from "./labs/system/spec.ts";
import type { VerifyResult } from "./schema.ts";
import { many } from "./table.ts";

const TITLE: Record<LabId, string> = { api: "An API, rebuilt", agent: "An agent, rebuilt", game: "A game, rebuilt", sound: "Sounds, rebuilt", system: "A design system, rebuilt" };

/** What a study holds, in numbers only. No name, address or word of the source goes on a picture that people share. */
export function countsOf(lab: LabId, spec: unknown): string {
  switch (lab) {
    case "api": { const { operations, resources, jobs } = apiSpecSchema.parse(spec); const streams = operations.filter(({ stream }) => stream).length; return [many(operations.length, "route"), many(resources.length, "kind of thing", "kinds of things"), ...(streams ? [many(streams, "live stream")] : []), ...(jobs.length ? [many(jobs.length, "job")] : [])].join(", "); }
    case "agent": { const { tools, limits } = agentSpecSchema.parse(spec); const asks = tools.filter(({ effect }) => effect !== "read").length; return `${many(tools.length, "tool")}, ${asks} of them ask first, ${limits.steps} turns at most`; }
    case "game": gameSpecSchema.parse(spec); return "A jump and a run, measured and playable";
    case "sound": { const { sounds } = soundSpecSchema.parse(spec); return `${many(sounds.length, "sound")}, no audio file`; }
    case "system": systemSpecSchema.parse(spec); return "Twenty values, two themes, eighteen parts";
  }
}

export interface StudyCard { lab: LabId; counts: string; result: VerifyResult | null; tally: Tally | null; font?: string }

/** The picture people share about a study: what was judged, check by check, and how much of it was really seen. */
export function studyCardSvg({ lab, counts, result, tally, font = "ui-sans-serif, system-ui, 'Segoe UI', sans-serif" }: StudyCard): string {
  const { width, height } = CARD;
  const side = 80;
  const right = width - side;
  const words = (x: number, y: number, size: number, text: string, extra = "") => `<text x="${x}" y="${y}" font-size="${size}" ${extra}>${escapeXml(text)}</text>`;
  const muted = 'fill="#8e8e93"';
  const from = 420;
  const rows = (result?.categories ?? []).map(({ label, score, checks }, i) => {
    const y = 300 + i * 88;
    const judged = checks.filter(({ status }) => status !== "skipped");
    const all = judged.reduce((sum, { outOf }) => sum + outOf, 0) || 1;
    const room = right - 120 - from - (judged.length - 1) * 6;
    let x = from;
    const bars = judged.map(({ points, outOf }) => {
      const wide = (outOf / all) * room;
      const bar = `<rect x="${x.toFixed(1)}" y="${y - 26}" width="${wide.toFixed(1)}" height="34" rx="5" fill="#ffffff" fill-opacity="0.09"/><rect x="${x.toFixed(1)}" y="${y - 26}" width="${(wide * Math.min(1, points / (outOf || 1))).toFixed(1)}" height="34" rx="5" fill="#f5f5f7"/>`;
      x += wide + 6;
      return bar;
    }).join("");
    return `${words(side, y, 30, label, 'font-weight="600"')}${bars}${words(right, y, 30, score === null ? "nothing to try" : `${score}/25`, `${muted} text-anchor="end"`)}`;
  });
  const parts = tally ? ([["Seen", tally.seen, 1], ["Worked out", tally.workedOut, 0.55], ["Assumed", tally.assumed, 0.28], ["Not known", tally.unknown, 0.12]] as const).filter(([, count]) => count > 0) : [];
  const sum = parts.reduce((all, [, count]) => all + count, 0) || 1;
  let at = side;
  const shares = parts.map(([, count, light]) => { const wide = (count / sum) * (width - side * 2 - (parts.length - 1) * 6); const bar = `<rect x="${at.toFixed(1)}" y="700" width="${wide.toFixed(1)}" height="12" rx="4" fill="#f5f5f7" fill-opacity="${light}"/>`; at += wide + 6; return bar; });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${escapeXml(font)}" fill="#f5f5f7" role="img" aria-label="${escapeXml(`${TITLE[lab]}, by CloneLab`)}">
<rect width="${width}" height="${height}" fill="#050505"/>
${words(side, 128, 76, TITLE[lab], 'font-weight="600" letter-spacing="-2.4"')}
${words(side, 182, 28, counts, muted)}
${result ? `<text x="${right}" y="128" font-size="76" font-weight="600" letter-spacing="-2.4" text-anchor="end">${result.score}<tspan font-size="34" font-weight="400" letter-spacing="0" fill="#8e8e93" dx="8">/100</tspan></text>
${words(right, 182, 28, "clonelab verify", `${muted} text-anchor="end"`)}` : words(side, 420, 34, "Not judged yet: clonelab verify", muted)}
${rows.join("\n")}
${shares.join("")}
${parts.map(([label, count, light], i) => `<rect x="${side + i * 230}" y="757" width="14" height="14" rx="4" fill="#f5f5f7" fill-opacity="${light}"/>${words(side + i * 230 + 24, 772, 24, `${count} ${label.toLowerCase()}`)}`).join("\n")}
${tally ? words(side, 834, 22, `Every sentence says where it comes from. ${tally.proved} of ${tally.testable} hold when the code runs.`, muted) : ""}
${words(right, 834, 28, "Clean-Room · MIT", 'font-weight="600" text-anchor="end"')}
</svg>`;
}
