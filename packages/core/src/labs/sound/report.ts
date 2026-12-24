import { many, table } from "../../table.ts";
import { noteName } from "./read.ts";
import type { SoundSpec } from "./spec.ts";

export function soundReport({ title, sounds, counts }: SoundSpec): string {
  return [
    `# ${title}`, "",
    "> Clean-room reconstruction. Notes, lengths and loudness were measured. No sample of the recording was kept.", "",
    `${many(sounds.length, "sound")} in ${counts.seconds} seconds of recording${counts.skipped ? `, ${counts.skipped} left out` : ""}.`, "",
    ...table(["Name", "In the recording", "Notes", "Breath", "Starts in", "Mostly over after", "Recipe is away by"], sounds.map(({ name, from, to, heard, away }) => [
      name, `${from.toFixed(2)} to ${to.toFixed(2)} s`, heard.notes.slice(0, 6).map((one) => `${noteName(one.to)}${Math.abs(Math.log2(one.from / one.to)) > 0.05 ? ` from ${noteName(one.from)}` : ""}`).join(", "), `${Math.round(heard.breath * 100)}%`, `${heard.attackMs} ms`, `${Math.round(heard.bodyMs)} ms`, `${away} dB`,
    ])),
    "The last column compares what was heard with what the recipe gives, in 20 bands from low to high. For scale: a breath is never the same twice, and two plays of one are already about 2 decibels apart.", "",
    "A tune that people know a product by can be protected, like a logo. Change its notes before you use it.", "",
  ].join("\n");
}

export const soundFacts = ({ sounds }: SoundSpec): string[] => [
  `${many(sounds.length, "sound")}: ${sounds.map(({ name }) => name).join(", ")}`,
  `Made of ${many(sounds.reduce((sum, { heard }) => sum + heard.notes.length, 0), "note")}${sounds.some(({ heard }) => heard.breath > 0.02) ? " and breath" : ""}`,
  `On average ${(sounds.reduce((sum, { away }) => sum + away, 0) / sounds.length).toFixed(1)} decibels away from the recording`,
];
