import { mkdir, open, stat } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { assignRoles, contrastPairs } from "../color.ts";
import { detectPattern } from "../detect.ts";
import { describeTrack } from "../report.ts";
import type { Analysis, MotionAnalysis, Phase, StoryboardFrame } from "../schema.ts";
import { CLEAN_ROOM_NOTICE } from "../defaults.ts";
import { emptyMotion, emptyTokens, SCHEMA_VERSION } from "../schema.ts";
import { CloneLabError } from "./errors.ts";
import { FFMPEG_INSTALL, ffmpegVersion, probeVideo, readFrames, readMp4Header, saveStills, sniffVideo } from "./ffmpeg.ts";
import { loadImage, paletteOf } from "./image.ts";
import { newId } from "./store.ts";
import { type MotionTracks, trackMotion } from "./track.ts";

const MAX_FILE = 500_000_000;
const MAX_SECONDS = 20;

const NOTES: Record<Phase["name"], string> = {
  anticipation: "Moves back before it goes.",
  enter: "Movement starts.",
  hold: "Nothing moves.",
  overshoot: "Past its destination.",
  settle: "Comes to rest.",
  exit: "Starts to leave.",
};

/** The moments worth looking at: where each phase begins, the fast part of a movement, and the end. */
export function pickMoments({ phases, totalMs }: Pick<MotionTracks, "phases" | "totalMs">, frameMs: number): Omit<StoryboardFrame, "frame">[] {
  const moments: Omit<StoryboardFrame, "frame">[] = [];
  const last = Math.max(0, totalMs - frameMs);
  phases.forEach(({ name, startMs, endMs }, i) => {
    const travels = name === "enter" || name === "exit";
    moments.push({ timeMs: name === "hold" || name === "overshoot" ? (startMs + endMs) / 2 : startMs, phase: name, note: NOTES[name] });
    if (travels) moments.push({ timeMs: startMs + (endMs - startMs) * 0.35, phase: name, note: "On its way." });
    if (name !== "hold" && (phases[i + 1]?.name ?? "hold") === "hold") moments.push({ timeMs: endMs, phase: name, note: "Movement ends." });
  });
  const spaced: typeof moments = [];
  for (const moment of moments.map((m) => ({ ...m, timeMs: Math.round(Math.min(last, m.timeMs)) })).sort((a, b) => a.timeMs - b.timeMs)) {
    if (moment.timeMs - (spaced.at(-1)?.timeMs ?? -Infinity) >= frameMs * 1.5) spaced.push(moment);
  }
  const step = Math.max(1, spaced.length / 8);
  return spaced.filter((_, i) => Math.floor(i / step) !== Math.floor((i - 1) / step)).slice(0, 8);
}

/** `folder` receives the stills. The rest of the analysis is returned. */
export async function analyzeVideo(input: string, folderFor: (id: string) => Promise<string>): Promise<{ analysis: Analysis; sheet: string | null }> {
  const path = resolve(input);
  const info = await stat(path).catch(() => null);
  if (!info?.isFile()) throw new CloneLabError(`There is no file at ${input}.`, "Give the full path. Something pasted in a chat has no path: save it first.");
  if (info.size > MAX_FILE) throw new CloneLabError("This video is larger than 500 MB.", "Cut it down to the animation itself.");
  const head = new Uint8Array(16);
  const file = await open(path, "r");
  await file.read(head, 0, 16, 0).finally(() => file.close());
  const format = sniffVideo(head);
  if (!format) throw new CloneLabError("This file is not a video CloneLab can read.", "Use an MP4, MOV, WebM, MKV, AVI or GIF file.");

  const name = basename(path);
  const id = newId("video", name);
  const base = {
    schemaVersion: SCHEMA_VERSION,
    id,
    createdAt: new Date().toISOString(),
    notice: CLEAN_ROOM_NOTICE,
    sections: [],
    states: [],
    graph: null,
    accessibility: null,
  } as const;

  if (!(await ffmpegVersion())) {
    const header = format.startsWith("mov") ? await readMp4Header(path).catch(() => null) : null;
    if (!header) throw new CloneLabError("Reading this video needs ffmpeg, which is not installed.", FFMPEG_INSTALL);
    const motion: MotionAnalysis = { ...emptyMotion(), totalMs: header.durationMs };
    return {
      sheet: null,
      analysis: {
        ...base,
        sections: [],
        states: [],
        source: { type: "video", label: name.slice(0, 200), location: path, width: header.width, height: header.height },
        mode: "degraded",
        warnings: ["ffmpeg is not installed, so only the size and the length were read. Movement, easing and stills are missing.", FFMPEG_INSTALL],
        tokens: emptyTokens(),
        motion,
        pattern: { id: "reveal", confidence: "low", reason: "The movement could not be read without ffmpeg." },
      },
    };
  }

  const video = await probeVideo(path, format);
  const clip = await readFrames(path, format, video, MAX_SECONDS);
  const reading = trackMotion(clip);
  const moments = pickMoments(reading, 1000 / clip.fps);
  const stills = join(await folderFor(id), "frames");
  await mkdir(stills, { recursive: true });
  const { frames, sheet } = await saveStills(path, format, moments.map((m) => m.timeMs), stills);

  const colors = assignRoles(paletteOf((await loadImage(join(stills, `${String(frames.length).padStart(2, "0")}.jpg`))).bitmap));
  const storyboard = moments.map((moment, i) => {
    const moving = reading.tracks.filter((track) => moment.timeMs >= track.startMs && moment.timeMs < track.endMs);
    const note = moving.length ? `${moment.note} In motion: ${moving.map((track) => `${track.id} (${describeTrack(track)})`).join(", ")}`.slice(0, 200) : moment.note;
    return { ...moment, note, frame: frames[i] };
  });
  const motion: MotionAnalysis = { ...emptyMotion(), ...reading, storyboard };
  const tokens = { ...emptyTokens(), colors, contrast: contrastPairs(colors) };
  const warnings = [
    ...(video.durationMs > MAX_SECONDS * 1000 ? [`Only the first ${MAX_SECONDS} seconds were read. Cut the video to the animation for a better reading.`] : []),
    ...(video.fps < 29 ? [`This video has ${Math.round(video.fps)} frames per second. Record at 60 to read easing curves reliably.`] : []),
    ...(reading.tracks.length ? [] : ["Nothing was seen moving. Record closer to the animation, with a plain background if you can."]),
    ...(reading.tracks.some((track) => track.kind === "complex") ? ["Some parts overlap or change shape. Their curve is a rough estimate: look at the stills."] : []),
  ];
  return {
    sheet,
    analysis: {
      ...base,
      sections: [],
      states: [],
      source: { type: "video", label: name.slice(0, 200), location: path, width: video.width, height: video.height },
      mode: "full",
      warnings,
      tokens,
      motion,
      pattern: detectPattern("video", { sections: [], tokens, states: [], motion, frame: video }),
    },
  };
}
