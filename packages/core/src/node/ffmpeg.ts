import { execFile, spawn } from "node:child_process";
import { open } from "node:fs/promises";
import { promisify } from "node:util";
import { CloneLabError } from "./errors.ts";
import type { Bitmap, ImageFormat } from "./image.ts";
import type { Clip } from "./track.ts";

const run = promisify(execFile);
const INSTALL = "Install it with: brew install ffmpeg (macOS), sudo apt install ffmpeg (Debian, Ubuntu), winget install ffmpeg (Windows).";

export interface VideoInfo { width: number; height: number; fps: number; durationMs: number; codec: string }

/** Only local files, never a playlist that could point elsewhere. */
const INPUT = ["-hide_banner", "-loglevel", "error", "-nostdin", "-protocol_whitelist", "file,pipe"];

export async function ffmpegVersion(): Promise<string | null> {
  if (process.env.CLONELAB_NO_FFMPEG) return null;
  try {
    const [{ stdout }] = await Promise.all([run("ffmpeg", ["-version"], { timeout: 10_000 }), run("ffprobe", ["-version"], { timeout: 10_000 })]);
    return /version (\S+)/.exec(stdout)?.[1] ?? "unknown";
  } catch {
    return null;
  }
}

export type VideoFormat = "mov,mp4,m4a,3gp,3g2,mj2" | "matroska,webm" | "gif" | "avi";

/** Trusts the first bytes, not the file name. The format is then forced, so ffmpeg does not guess either. */
export function sniffVideo(bytes: Uint8Array): VideoFormat | null {
  const text = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (/^(?:ftyp|moov|mdat|free|skip|wide)$/.test(text(4, 8))) return "mov,mp4,m4a,3gp,3g2,mj2";
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return "matroska,webm";
  if (text(0, 4) === "GIF8") return "gif";
  if (text(0, 4) === "RIFF" && text(8, 11) === "AVI") return "avi";
  return null;
}

export type AudioFormat = "wav" | "mp3" | "ogg" | "flac" | "m4a";
/** Sound files, by their first bytes. */
export function sniffAudio(bytes: Uint8Array): AudioFormat | null {
  const text = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (text(0, 4) === "RIFF" && text(8, 12) === "WAVE") return "wav";
  if (text(0, 4) === "OggS") return "ogg";
  if (text(0, 4) === "fLaC") return "flac";
  if (text(4, 8) === "ftyp" && /^M4[AB]/.test(text(8, 11))) return "m4a";
  if (text(0, 3) === "ID3" || (bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0 && ((bytes[1] ?? 0) & 0x06) !== 0)) return "mp3";
  return null;
}

/** The sound of a file as one channel at 48 kHz, whatever it was. */
export async function readAudio(path: string, format: AudioFormat | VideoFormat, maxSeconds: number): Promise<Float32Array> {
  const kind = format === "m4a" ? "mov" : format === "wav" || format === "mp3" || format === "ogg" || format === "flac" ? format : demuxer(format);
  try {
    const { stdout } = await run("ffmpeg", [...INPUT, "-f", kind, "-i", path, "-vn", "-t", String(maxSeconds), "-ac", "1", "-ar", "48000", "-f", "f32le", "pipe:1"], { timeout: 60_000, encoding: "buffer", maxBuffer: (maxSeconds + 1) * 48_000 * 4 });
    // A copy, because numbers of four bytes have to start at a multiple of four.
    return new Float32Array(new Uint8Array(stdout.subarray(0, stdout.length - (stdout.length % 4))).buffer);
  } catch {
    throw new CloneLabError("ffmpeg found no sound in this file.", "Check that the recording has sound, or save it as WAV.");
  }
}

const demuxer = (format: VideoFormat) => (format.startsWith("mov") ? "mov" : format.startsWith("matroska") ? "matroska" : format);

export async function probeVideo(path: string, format: VideoFormat): Promise<VideoInfo> {
  let parsed: { streams?: Record<string, string | number>[]; format?: { duration?: string } };
  try {
    const { stdout } = await run("ffprobe", [
      ...INPUT.filter((flag) => flag !== "-nostdin"), "-f", demuxer(format), "-select_streams", "v:0",
      "-show_entries", "stream=width,height,avg_frame_rate,r_frame_rate,duration,codec_name:format=duration", "-of", "json", path,
    ], { timeout: 30_000 });
    parsed = JSON.parse(stdout) as typeof parsed;
  } catch {
    throw new CloneLabError("ffmpeg could not read this video.", "Record the animation again as MP4 or WebM.");
  }
  const stream = parsed.streams?.[0];
  if (!stream) throw new CloneLabError("This file has no picture track.", "Record the screen again as MP4 or WebM.");
  const rate = (value: unknown) => {
    const [a = 0, b = 1] = String(value ?? "").split("/").map(Number);
    return b ? a / b : 0;
  };
  const fps = rate(stream.avg_frame_rate) || rate(stream.r_frame_rate) || 30;
  const seconds = Number(stream.duration) || Number(parsed.format?.duration) || 0;
  return { width: Number(stream.width) || 0, height: Number(stream.height) || 0, fps, durationMs: Math.round(seconds * 1000), codec: String(stream.codec_name ?? "") };
}

const MEMORY = 180_000_000;

/** Decodes small grey frames into memory: enough to follow edges, light enough for a laptop. */
export async function readFrames(path: string, format: VideoFormat, info: VideoInfo, maxSeconds: number): Promise<Clip> {
  const fps = Math.min(60, Math.max(5, Math.round(info.fps * 1000) / 1000));
  const seconds = Math.min(maxSeconds, Math.max(0.1, info.durationMs / 1000 || maxSeconds));
  const ratio = info.height / Math.max(1, info.width);
  const affordable = Math.floor(Math.sqrt(MEMORY / (seconds * fps) / Math.max(0.05, ratio)));
  const width = Math.max(16, Math.min(info.width, 640, affordable) & ~1);
  const height = Math.max(16, Math.round(width * ratio) & ~1);
  const size = width * height;

  const child = spawn("ffmpeg", [
    ...INPUT, "-f", demuxer(format), "-i", path, "-an", "-t", String(seconds),
    "-vf", `fps=${fps},scale=${width}:${height}:flags=area,format=gray`, "-f", "rawvideo", "pipe:1",
  ], { stdio: ["ignore", "pipe", "pipe"], timeout: 120_000 });
  const frames: Uint8Array[] = [];
  let pending: Buffer = Buffer.alloc(0);
  let problem = "";
  child.stderr.on("data", (chunk: Buffer) => { problem = (problem + chunk.toString()).slice(-500); });
  for await (const chunk of child.stdout as AsyncIterable<Buffer>) {
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
    while (pending.length >= size) {
      frames.push(new Uint8Array(pending.subarray(0, size)));
      pending = pending.subarray(size);
    }
    if (frames.length * size > MEMORY * 1.2) child.kill();
  }
  if (!frames.length) throw new CloneLabError("ffmpeg could not decode this video.", problem.split("\n")[0]);
  return { frames, width, height, fps, scale: info.width / width };
}

/**
 * Saves stills at the given times, plus one contact sheet an agent can look at in one go. ffmpeg reads "%d" in the
 * path of a picture as a number to fill in, so it works from inside the folder and never sees the name of it.
 */
export async function saveStills(path: string, format: VideoFormat, timesMs: number[], folder: string): Promise<{ frames: string[]; sheet: string }> {
  await Promise.all(timesMs.map((ms, i) =>
    run("ffmpeg", [
      ...INPUT, "-y", "-ss", (ms / 1000).toFixed(3), "-f", demuxer(format), "-i", path, "-frames:v", "1",
      "-vf", "scale='min(960,iw)':-2", "-q:v", "4", `${String(i + 1).padStart(2, "0")}.jpg`,
    ], { timeout: 30_000, cwd: folder })));
  const columns = timesMs.length <= 4 ? 2 : timesMs.length <= 6 ? 3 : 4;
  const rows = Math.ceil(timesMs.length / columns);
  await run("ffmpeg", [...INPUT, "-y", "-framerate", "1", "-i", "%02d.jpg", "-vf", `scale=420:-2,tile=${columns}x${rows}:padding=8:color=0x202024`, "-frames:v", "1", "-q:v", "5", "sheet.jpg"], { timeout: 30_000, cwd: folder });
  return { frames: timesMs.map((_, i) => `frames/${String(i + 1).padStart(2, "0")}.jpg`), sheet: `${folder}/sheet.jpg` };
}

export async function decodeWithFfmpeg(path: string, format: ImageFormat): Promise<Bitmap> {
  const name = format.toUpperCase();
  if (!(await ffmpegVersion())) throw new CloneLabError(`${name} images need ffmpeg, which is not installed.`, `Save the picture as PNG or JPEG. Or: ${INSTALL}`);
  try {
    const { stdout: size } = await run("ffprobe", ["-v", "error", "-protocol_whitelist", "file,pipe", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0:s=x", path], { timeout: 20_000 });
    const [width = 0, height = 0] = size.trim().split("x").map(Number);
    if (!width || !height || width * height > 60_000_000) throw new Error("size");
    const { stdout } = await run("ffmpeg", [...INPUT, "-i", path, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgba", "pipe:1"], { encoding: "buffer", maxBuffer: width * height * 4 + 1024, timeout: 30_000 });
    return { width, height, data: new Uint8Array(stdout) };
  } catch {
    throw new CloneLabError(`This ${name} image could not be read.`, "Save it as PNG or JPEG.");
  }
}

/**
 * Without ffmpeg the pixels are out of reach, but an MP4 or MOV file still says how large it is and
 * how long it lasts.
 */
export async function readMp4Header(path: string): Promise<Pick<VideoInfo, "width" | "height" | "durationMs"> | null> {
  const file = await open(path, "r");
  try {
    const { size } = await file.stat();
    const header = Buffer.alloc(16);
    for (let offset = 0; offset + 8 < size;) {
      await file.read(header, 0, 16, offset);
      let length = header.readUInt32BE(0);
      const type = header.toString("latin1", 4, 8);
      if (length === 1) length = Number(header.readBigUInt64BE(8));
      if (length === 0) length = size - offset;
      if (length < 8) return null;
      if (type === "moov" && length < 30_000_000) {
        const moov = Buffer.alloc(Math.min(length, size - offset));
        await file.read(moov, 0, moov.length, offset);
        return parseMoov(moov);
      }
      offset += length;
    }
    return null;
  } finally {
    await file.close();
  }
}

function parseMoov(moov: Buffer): Pick<VideoInfo, "width" | "height" | "durationMs"> | null {
  const mvhd = moov.indexOf("mvhd", 0, "latin1");
  if (mvhd < 0 || mvhd + 36 > moov.length) return null;
  const long = moov[mvhd + 4] === 1;
  const scale = moov.readUInt32BE(mvhd + (long ? 24 : 16));
  const duration = long ? Number(moov.readBigUInt64BE(mvhd + 28)) : moov.readUInt32BE(mvhd + 20);
  let width = 0;
  let height = 0;
  for (let at = moov.indexOf("tkhd", 0, "latin1"); at >= 0; at = moov.indexOf("tkhd", at + 4, "latin1")) {
    const end = at + 4 + (moov[at + 4] === 1 ? 88 : 76);
    if (end + 8 > moov.length) break;
    width = Math.max(width, moov.readUInt32BE(end) / 65536);
    height = Math.max(height, moov.readUInt32BE(end + 4) / 65536);
  }
  return scale ? { width: Math.round(width), height: Math.round(height), durationMs: Math.round((duration / scale) * 1000) } : null;
}

export { INSTALL as FFMPEG_INSTALL };
