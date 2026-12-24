import { cuesOf, type Heard, listen } from "../../../kits/sound/listen.ts";
import { Notebook } from "../../evidence.ts";
import { many } from "../../table.ts";
import type { Reading } from "../lab.ts";
import { fitRecipe } from "./fit.ts";
import { type OneSound, type SoundSpec, soundSpecSchema } from "./spec.ts";

const [MOST, LONGEST, STRANGE] = [12, 4, 9];
const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
/** 440 → "A4". */
export const noteName = (hertz: number): string => { const n = Math.round(69 + 12 * Math.log2(hertz / 440)); return `${NAMES[((n % 12) + 12) % 12] ?? ""}${Math.floor(n / 12) - 1}`; };
const round = (value: number, digits = 1) => Number(value.toFixed(digits));

/** A word for what it is like. Nobody can hear what it is for. */
function character({ tracks, breath, bodyMs }: Heard): string {
  const [first] = tracks;
  if (!first || breath > 0.55) return bodyMs < 25 ? "tick" : "breath";
  const starts = new Set(tracks.filter(({ energy }) => energy > first.energy * 0.05).map(({ at }) => Math.round(at / 40)));
  if (starts.size >= 2) return "chime";
  if (bodyMs < 22) return "tick";
  const slide = Math.log2(first.to / first.from);
  if (Math.abs(slide) > 0.1) return slide > 0 ? "rise" : "drop";
  if (first.holdMs > 40) return "beep";
  return first.to < 230 ? "thud" : "bell";
}

export function readSounds(samples: Float32Array, rate: number, { label, warnings = [] }: { label: string; warnings?: string[] }): Reading<SoundSpec> | null {
  const cues = cuesOf(samples, rate);
  if (!cues.length) return null;
  const notes = new Notebook();
  const sounds: OneSound[] = [];
  const taken = new Map<string, number>();
  const said = [...warnings];
  let skipped = Math.max(0, cues.length - MOST);
  for (const cue of cues.slice(0, MOST)) {
    const [from, until] = [Math.max(0, cue.from - Math.round(rate * 0.001)), Math.min(samples.length, cue.to + Math.round(rate * 0.012))];
    const to = Math.min(until, from + LONGEST * rate);
    const heard = listen(samples.slice(from, to), rate);
    const where = `the recording, ${(from / rate).toFixed(2)} to ${(to / rate).toFixed(2)} s`;
    const { layers, away } = heard.tracks.length || heard.air.length ? fitRecipe(heard, rate) : { layers: [], away: Infinity };
    if (away > STRANGE || !layers.length) { skipped++; said.push(`The sound at ${(from / rate).toFixed(2)} s is not made of a few notes and breath, so it was left out. A voice, music or a recording of a room is not something to write a recipe for.`); continue; }
    const word = character(heard);
    const count = (taken.get(word) ?? 0) + 1;
    taken.set(word, count);
    const name = count > 1 ? `${word}${count}` : word;
    const saw = notes.saw(`"${name}": ${many(heard.tracks.length, "note")}${heard.breath > 0.02 ? ` and ${Math.round(heard.breath * 100)}% breath` : ""}, most of it over after ${Math.round(heard.bodyMs)} ms`, where);
    if (heard.tracks.length) notes.claim(`"${name}" is made of ${heard.tracks.slice(0, 5).map(({ from: a, to: b, at }) => `${noteName(b)} (${Math.round(b)} Hz)${Math.abs(Math.log2(a / b)) > 0.05 ? ` sliding from ${Math.round(a)} Hz` : ""}${at > 20 ? ` after ${Math.round(at)} ms` : ""}`).join(", ")}${heard.tracks.length > 5 ? ` and ${heard.tracks.length - 5} more` : ""}.`, saw, { basis: "worked out", check: "Notes" });
    if (heard.breath > 0.02) notes.claim(`${Math.round(heard.breath * 100)}% of "${name}" is breath, a noise without a note.`, saw, { basis: "worked out", check: "Breath" });
    notes.claim(`"${name}" starts in ${round(heard.attackMs)} ms, and most of it is over after ${Math.round(heard.bodyMs)} ms.`, saw, { basis: "worked out", check: "Length" });
    if (away > 4.5 + heard.breath * 3) notes.ask(`What else is in "${name}"?`, "Something is not explained by notes and breath: an echo, a voice that trembles, or a very fast change. Listen to both, then add it by hand.");
    if (until - from > LONGEST * rate) said.push(`"${name}" goes on for more than ${LONGEST} seconds. Only its beginning was read.`);
    sounds.push({
      name, from: round(from / rate, 3), to: round(to / rate, 3), ms: round(heard.ms),
      heard: { peak: round(heard.peak, 3), attackMs: round(heard.attackMs), bodyMs: round(heard.bodyMs), breath: round(heard.breath, 3), picture: heard.picture, notes: heard.tracks.map((one) => ({ at: round(one.at), from: round(one.from), to: round(one.to), holdMs: round(one.holdMs), decayMs: round(Math.min(20_000, one.decayMs)), level: round(Math.min(1, one.level), 4) })) },
      layers: layers.map((layer) => ({ ...layer, at: round(layer.at), attackMs: round(layer.attackMs), holdMs: round(layer.holdMs), decayMs: round(layer.decayMs), level: round(layer.level, 4), ...(layer.kind === "tone" ? { from: round(layer.from), to: round(layer.to), glideMs: round(layer.glideMs) } : { low: Math.round(layer.low), high: Math.round(layer.high) }) })),
      away: round(Math.min(60, away)),
    });
  }
  if (!sounds.length) return null;
  notes.assume("Nothing plays before somebody touched the page, and nothing plays in a tab that nobody sees.", "Before a touch");
  notes.assume("The same sound twice within 45 ms is played once.", "Not too often");
  notes.assume("Each play is up to 1.2% higher or lower, so a sound that comes often does not tire.");
  notes.ask("What does each sound mean?", "A recording does not say. Rename them in recipes.ts after what they are for: sent, failed, opened.");
  if (cues.length > MOST) said.push(`The recording holds ${cues.length} sounds. The first ${MOST} were read.`);
  if (sounds.some(({ heard }) => new Set(heard.notes.map(({ at }) => Math.round(at / 50))).size >= 3)) said.push("One of these is a little tune. A tune that people know a product by can be protected, like a logo. Change its notes before you use it.");
  const spec: SoundSpec = { title: "Sound board", sounds, counts: { rate, seconds: round(samples.length / rate, 2), skipped } };
  return { spec: soundSpecSchema.parse(spec), findings: notes.close(), label, warnings: said };
}
