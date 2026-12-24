import { apart, type Heard, listen, type Track } from "../../../kits/sound/listen.ts";
import { type Layer, render, type Tone } from "../../../kits/sound/synth.ts";

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const octaves = (a: number, b: number) => Math.abs(Math.log2(a / b));

/** The same note in another hearing of the sound. */
export function sameNote(tone: Pick<Tone, "at" | "from" | "to">, tracks: readonly Track[]): Track | undefined {
  return tracks.filter((track) => octaves(track.to, tone.to) < 0.12 && Math.abs(track.at - tone.at) < 45).sort((a, b) => octaves(a.to, tone.to) + Math.abs(a.at - tone.at) / 400 - octaves(b.to, tone.to) - Math.abs(b.at - tone.at) / 400)[0];
}

const start = ({ tracks, air }: Heard): Layer[] => [
  ...tracks.map(({ at, from, to, glideMs, attackMs, holdMs, decayMs, level }): Layer => ({ kind: "tone", at, from, to, glideMs, attackMs, holdMs, decayMs, level })),
  ...air.map((one): Layer => ({ kind: "breath", ...one })),
];

export interface Fitted { layers: Layer[]; /** Decibels between the picture of the sound and the picture of the recipe. */ away: number }

/** Writes a recipe, plays it, listens to it in the same way as to the original, and corrects what is off. */
export function fitRecipe(heard: Heard, rate: number): Fitted {
  let layers = start(heard);
  let best: Fitted = { layers, away: Infinity };
  for (let round = 0; round < 7; round++) {
    const again = listen(render({ ms: heard.ms, layers }, rate), rate);
    const away = apart(heard.picture, again.picture) + Math.abs(20 * Math.log10(Math.max(1e-4, again.peak) / Math.max(1e-4, heard.peak))) * 0.1;
    const better = best.away - away;
    if (better > 0) best = { layers, away };
    if (away < 0.4 || (round > 1 && better < 0.08)) break;
    let breaths = 0;
    layers = layers.map((layer): Layer => {
      if (layer.kind === "breath") {
        const which = breaths++;
        // It may be cut in another number of bands the second time. Then nothing can be compared.
        const [was, is] = heard.air.length === again.air.length ? [heard.air[which], again.air[which]] : [];
        if (!was || !is) return layer;
        return { ...layer, at: Math.max(0, layer.at + (was.at - is.at) * 0.6), attackMs: clamp(layer.attackMs + (was.attackMs - is.attackMs) * 0.6, 0.5, 400), holdMs: Math.max(0, layer.holdMs + (was.holdMs - is.holdMs) * 0.6), decayMs: clamp(layer.decayMs * clamp(was.decayMs / is.decayMs, 0.6, 1.6), 4, 15_000), low: clamp(layer.low * clamp(was.low / is.low, 0.7, 1.4), 40, 16_000), high: clamp(layer.high * clamp(was.high / is.high, 0.7, 1.4), 60, 20_000), level: clamp(layer.level * clamp(was.level / is.level, 0.4, 2.5), 0.0005, 1) };
      }
      const was = sameNote(layer, heard.tracks);
      const is = sameNote(layer, again.tracks);
      if (!was || !is) return layer;
      const slides = was.glideMs > 0 && is.glideMs > 0;
      return { ...layer, at: Math.max(0, layer.at + (was.at - is.at) * 0.6), attackMs: clamp(layer.attackMs + (was.attackMs - is.attackMs) * 0.6, 0.5, 400), holdMs: Math.max(0, layer.holdMs + (was.holdMs - is.holdMs) * 0.6), decayMs: clamp(layer.decayMs * clamp(was.decayMs / is.decayMs, 0.6, 1.6), 4, 15_000), level: clamp(layer.level * clamp(was.level / is.level, 0.4, 2.5), 0.0005, 1),
        ...(slides && { from: layer.from * clamp(was.from / is.from, 0.85, 1.18), to: layer.to * clamp(was.to / is.to, 0.85, 1.18) }) };
    });
  }
  return best;
}
