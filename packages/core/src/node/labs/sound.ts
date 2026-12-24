import { demoSounds } from "../../labs/sound/demo.ts";
import { soundLab } from "../../labs/sound/index.ts";
import { readSounds } from "../../labs/sound/read.ts";
import { soundSpecSchema } from "../../labs/sound/spec.ts";
import { readWav } from "../../labs/sound/wave.ts";
import { checksOf, findingsSchema, type Rule } from "../../labs/judge.ts";
import { KITS } from "../../labs/kits.ts";
import { toResult } from "../../score.ts";
import { CloneLabError } from "../errors.ts";
import { FFMPEG_INSTALL, ffmpegVersion, readAudio, sniffAudio, sniffVideo } from "../ffmpeg.ts";
import type { NodeLab } from "./lab.ts";
import { runProgram } from "./run.ts";

const NOTES: Rule[] = [
  { name: "Notes", outOf: 14, fix: "Put the pitch of the note back in recipes.ts. Half a semitone is already heard.", none: "No sound has a note" },
  { name: "Slides", outOf: 4, fix: "Put \"from\" and \"glideMs\" back: a note that slides says something else than one that stays.", none: "No note slides" },
  { name: "Breath", outOf: 7, fix: "Bring back the breath layers, or take some of them away.", none: "Nothing could be tried" },
];
const SHAPE: Rule[] = [
  { name: "Start", outOf: 8, fix: "Put attackMs back. A few milliseconds make the difference between a click and a breath.", none: "Nothing could be tried" },
  { name: "Fade", outOf: 10, fix: "Put holdMs and decayMs back.", none: "No sound has a note" },
  { name: "Length", outOf: 7, fix: "Put the lengths of the strongest layers back.", none: "Nothing could be tried" },
];
const LIKE: Rule[] = [
  { name: "Likeness", outOf: 18, fix: "Compare the layers with \"heard\" in spec.json, and change the one that is the most off.", none: "Nothing could be tried" },
  { name: "Loudness", outOf: 7, fix: "Put the levels back. The sounds of one interface should be about equally loud.", none: "Nothing could be tried" },
];
const MANNERS: Rule[] = [
  { name: "No clicks", outOf: 4, fix: "Start and end in silence: a short attack, and a short fade at the end.", none: "Nothing could be tried" },
  { name: "No crackle", outOf: 3, fix: "Lower the levels until the peak is under 1.", none: "Nothing could be tried" },
  { name: "Limiter", outOf: 2, fix: "Send everything through a compressor, so several sounds at once do not crackle.", none: "Nothing could be tried" },
  { name: "Before a touch", outOf: 4, fix: "Play nothing before the first click or key press, and nothing late.", none: "Nothing could be tried" },
  { name: "Mute", outOf: 5, fix: "Give people a mute that is obeyed.", none: "Nothing could be tried" },
  { name: "Not too often", outOf: 4, fix: "Drop the same sound when it comes again at once, and limit how many play together.", none: "Nothing could be tried" },
  { name: "Same each time", outOf: 3, fix: "Keep chance out of synth.ts. Small changes belong in the player.", none: "Nothing could be tried" },
];
const NEEDED = ["recipes.ts", "synth.ts", "player.ts"];
const LONGEST = 60;

export const nodeSoundLab: NodeLab = {
  id: "sound",
  lab: soundLab,
  takes: "a recording of the sounds of an interface: WAV, or MP3, OGG, FLAC, M4A and the sound of a video with ffmpeg (--as sound)",

  async read({ text, bytes, name, path }) {
    if (text !== null) return null;
    const plain = readWav(bytes);
    const format = plain ? null : sniffAudio(bytes) ?? sniffVideo(bytes);
    if (!plain && !format) return null;
    if (!plain && (path === null || !await ffmpegVersion())) throw new CloneLabError("ffmpeg is needed to read this kind of file, and it is not installed.", `Save the sounds as WAV, or install ffmpeg. ${FFMPEG_INSTALL}`);
    const { samples, rate } = plain ?? { samples: await readAudio(path ?? "", format ?? "wav", LONGEST), rate: 48_000 };
    const reading = readSounds(samples.subarray(0, LONGEST * rate), rate, { label: name, warnings: samples.length > LONGEST * rate ? [`Only the first ${LONGEST} seconds were read.`] : [] });
    if (!reading) throw new CloneLabError("No short sound was found in this recording.", "Record the sounds one by one, with half a second of silence between them, and nothing else playing. Voices, music and rooms cannot be written as a recipe.");
    return reading;
  },

  async verify({ id, study }, { files, untouched, missing }) {
    const spec = soundSpecSchema.parse(study.spec);
    const needed = NEEDED.filter((path) => missing.includes(path));
    if (needed.length) throw new CloneLabError(`${needed.join(" and ")} cannot be found, so there is nothing to play.`, `Write it again: clonelab generate ${id}`);
    const theirs = Object.fromEntries(NEEDED.map((path) => [`judge/${path}`, `export * from "../${path}";`]));
    // Our own ears. The recipes and the player that they listen to are the ones in the folder.
    const modules = { ...Object.fromEntries(NEEDED.map((path) => [path, files[path] ?? ""])), ...theirs, "judge/judge.ts": KITS["sound/judge.ts"].source, "judge/listen.ts": KITS["sound/listen.ts"].source };
    const input = { sounds: spec.sounds.map(({ name, heard }) => ({ name, ...heard })) };
    const { result } = await runProgram({ modules, entry: "judge/judge.ts", input }, { untouched });
    const findings = findingsSchema.parse(result);
    return toResult({ id, file: "recipes.ts", comparedWith: "source" }, [
      { id: "notes", label: "Notes", checks: checksOf(findings, NOTES) },
      { id: "shape", label: "Shape", checks: checksOf(findings, SHAPE) },
      { id: "likeness", label: "Likeness", checks: checksOf(findings, LIKE) },
      { id: "manners", label: "Manners", checks: checksOf(findings, MANNERS) },
    ]);
  },

  demo: () => ({ name: "pebble.wav", path: null, text: null, bytes: demoSounds(), json: undefined }),
};
