import { wav } from "../../../kits/sound/synth.ts";

/** Six sounds of an invented interface, "Pebble". The formulas here know nothing of the recipes that are written later. */
const RATE = 48_000;
const TURN = 2 * Math.PI;
const struck = (t: number, at: number, rise: number, fade: number) => (t < at ? 0 : Math.min(1, (t - at) / rise) * Math.exp(-Math.max(0, t - at - rise) / fade));

export function demoSounds(): Uint8Array<ArrayBuffer> {
  let chance = 77;
  let slow = 0;
  const hiss = () => { chance = (chance * 16_807) % 2_147_483_647; return chance / 1_073_741_823.5 - 1; };
  const sounds: { long: number; at: (t: number) => number }[] = [
    { long: 0.05, at: (t) => 0.5 * Math.sin(TURN * 1740 * t) * struck(t, 0, 0.0006, 0.0045) },
    { long: 0.22, at: (t) => { const k = Math.min(t, 0.09); const turn = ((420 * 0.09) / Math.log(1.75)) * (1.75 ** (k / 0.09) - 1) + Math.max(0, t - 0.09) * 735; return 0.38 * Math.sin(TURN * turn) * struck(t, 0, 0.005, 0.05); } },
    { long: 1, at: (t) => 0.26 * Math.sin(TURN * 587.3 * t) * struck(t, 0, 0.003, 0.13) + 0.26 * Math.sin(TURN * 880 * t) * struck(t, 0.11, 0.003, 0.17) + 0.05 * Math.sin(TURN * 1760 * t) * struck(t, 0.11, 0.003, 0.07) },
    { long: 0.26, at: (t) => 0.34 * Math.sin(TURN * 196 * t) * (t < 0.2 ? Math.min(1, t / 0.006) : Math.max(0, 1 - (t - 0.2) / 0.03)) + 0.12 * Math.sin(TURN * 588 * t) * struck(t, 0, 0.004, 0.08) },
    { long: 0.42, at: (t) => { slow += 0.22 * (hiss() - slow); return slow * 0.6 * struck(t, 0, 0.09, 0.07); } },
    { long: 0.95, at: (t) => 0.3 * Math.sin(TURN * 698.5 * t) * struck(t, 0, 0.002, 0.18) + 0.12 * Math.sin(TURN * 1928 * t) * struck(t, 0, 0.001, 0.07) + 0.05 * Math.sin(TURN * 3772 * t) * struck(t, 0, 0.001, 0.025) },
  ];
  const parts = sounds.map(({ long, at }) => { slow = 0; return Float32Array.from({ length: Math.round((long + 0.35) * RATE) }, (_, i) => (i / RATE < long ? at(i / RATE) * Math.min(1, (long - i / RATE) / 0.005) : 0)); });
  const all = new Float32Array(parts.reduce((sum, { length }) => sum + length, Math.round(RATE * 0.2)));
  let place = Math.round(RATE * 0.2);
  for (const part of parts) { all.set(part, place); place += part.length; }
  return wav(all, RATE);
}
