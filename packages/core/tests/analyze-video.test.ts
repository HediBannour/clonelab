import { spawnSync } from "node:child_process";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { NAMED_EASINGS, analysisSchema, bezierAt, specFromAnalysis } from "../src/index.ts";
import { analyzeVideo, createFolder, ffmpegVersion } from "../src/node/index.ts";
import { play, render } from "./helpers/synthetic.ts";

const hasFfmpeg = (await ffmpegVersion()) !== null;
let root: string;
const folderFor = (id: string) => createFolder(root, id);

/** Encodes a clip the way a screen recorder would: lossy H.264 or VP9, 4:2:0. */
function encode(path: string, clip: ReturnType<typeof render>, codec: string[]) {
  const { width, height, fps, frames } = clip;
  const done = spawnSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "gray", "-s", `${width}x${height}`, "-r", String(fps), "-i", "pipe:0", ...codec, "-pix_fmt", "yuv420p", path], { input: Buffer.concat(frames) });
  if (done.status !== 0) throw new Error(done.stderr.toString());
}

const cubic = (t: number) => bezierAt(NAMED_EASINGS["ease-out-cubic"]!, t);
const clip = () => render([0, 1, 2].map((i) => ({ at: (s: number) => { const p = play(s, 0.3 + i * 0.1, 0.5, cubic); return { x: 80 + i * 170, y: 220 - 80 * p, width: 120, height: 80, opacity: p }; } })), { width: 640, height: 360, seconds: 1.4 });

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "clonelab-video-"));
  if (!hasFfmpeg) return;
  const source = clip();
  encode(join(root, "cards.mp4"), source, ["-c:v", "libx264", "-crf", "23", "-preset", "veryfast"]);
  encode(join(root, "cards.webm"), source, ["-c:v", "libvpx-vp9", "-crf", "33", "-b:v", "0", "-deadline", "realtime", "-cpu-used", "8"]);
});
afterAll(() => rm(root, { recursive: true, force: true }));
afterEach(() => vi.unstubAllEnvs());

describe.skipIf(!hasFfmpeg)("with ffmpeg", () => {
  it.each(["cards.mp4", "cards.webm"])("reads three staggered cards from a compressed %s", async (name) => {
    const { analysis, sheet } = await analyzeVideo(join(root, name), folderFor);
    expect(analysisSchema.parse(analysis)).toEqual(analysis);
    expect(analysis.mode).toBe("full");
    const { tracks, staggerMs, phases, storyboard } = analysis.motion;
    expect(tracks).toHaveLength(3);
    expect(Math.abs(staggerMs! - 100)).toBeLessThan(20);
    expect(phases.map((p) => p.name)).toEqual(["hold", "enter", "settle", "hold"]);
    for (const [i, track] of tracks.entries()) {
      expect(track.kind).toBe("translate");
      expect(Math.abs(track.from.y - 80)).toBeLessThan(12);
      expect(Math.abs(track.endMs - track.startMs - 500)).toBeLessThan(100);
      // Same position as the real movement at every moment, which matters more than the name of the curve.
      const { bezier } = track.easing;
      expect(bezier).toBeDefined();
      for (let t = 0; t <= 1; t += 0.05) {
        const seen = (300 + i * 100 + t * 500 - track.startMs) / (track.endMs - track.startMs);
        expect(Math.abs(bezierAt(bezier!, Math.min(1, Math.max(0, seen))) - cubic(t))).toBeLessThan(0.05);
      }
    }
    expect(analysis.pattern).toMatchObject({ id: "reveal", confidence: "high" });
    const stills = await readdir(join(root, analysis.id, "frames"));
    expect(stills).toHaveLength(storyboard.length + 1);
    expect(sheet).toContain("sheet.jpg");

    const spec = specFromAnalysis(analysis);
    expect(spec).toMatchObject({ pattern: "reveal", items: 3 });
    expect(spec.motion.staggerMs).toBe(staggerMs);
  });

  it("refuses a file that only pretends to be a video", async () => {
    // A playlist could point ffmpeg at any other file: its content is checked first.
    const list = join(root, "list.mp4");
    await writeFile(list, "ffconcat version 1.0\nfile /etc/hostname\n");
    await expect(analyzeVideo(list, folderFor)).rejects.toThrow("not a video");
    const broken = join(root, "broken.mp4");
    await writeFile(broken, Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypisom"), Buffer.alloc(40)]));
    await expect(analyzeVideo(broken, folderFor)).rejects.toThrow("could not read");
    await expect(analyzeVideo(join(root, "absent.mp4"), folderFor)).rejects.toThrow("no file");
  });

  it("still reads size and length from an MP4 when ffmpeg is missing", async () => {
    vi.stubEnv("CLONELAB_NO_FFMPEG", "1");
    const { analysis } = await analyzeVideo(join(root, "cards.mp4"), folderFor);
    expect(analysis.mode).toBe("degraded");
    expect(analysis.source).toMatchObject({ width: 640, height: 360 });
    expect(Math.abs(analysis.motion.totalMs - 1417)).toBeLessThan(40);
    expect(analysis.warnings[0]).toContain("ffmpeg is not installed");
    await expect(analyzeVideo(join(root, "cards.webm"), folderFor)).rejects.toThrow("needs ffmpeg");
  });
});
