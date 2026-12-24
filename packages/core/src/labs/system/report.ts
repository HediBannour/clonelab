import { makeSystem } from "../../../kits/system/make.ts";
import { many, table } from "../../table.ts";
import type { SystemSpec } from "./spec.ts";

/** The quick and the slow time follow from the usual one, so 18 of the 20 values can be measured. */
const measuredOf = ({ ours }: SystemSpec) => 18 - ours.length;

export function systemReport(spec: SystemSpec): string {
  const { title, seed, measured, ours, counts } = spec;
  const system = makeSystem(seed);
  const own = system[seed.scheme];
  const from = (field: string) => (ours.includes(field) ? "ours" : "measured");
  return [
    `# ${title}`, "",
    "> Clean-room reconstruction. Colours, sizes, distances and times were measured. No stylesheet, name, font or icon was copied.", "",
    `${many(counts.colours, "colour")} and ${many(counts.sizes, "size")} of text were seen${counts.unreadable ? `, and ${many(counts.unreadable, "pair")} of colours that are too close for text` : ""}. ${many(measuredOf(spec), "value")} of the seed ${measuredOf(spec) === 1 ? "is" : "are"} measured, 2 follow from another one, and ${ours.length} ${ours.length === 1 ? "is" : "are"} ours.`, "",
    ...table(["Colour", "Seen", "In the new system"], [["Background", measured.background, own.bg], ["Text", measured.text, own.text], ["Accent", measured.accent ?? "none", own.accent], ["Text on the accent", "", own["on-accent"]], ["Accent as text", "", own["accent-text"]]]),
    ...table(["Value", "Is", "From"], [
      ["Theme that was seen", seed.scheme, "measured"], ["Body text", `${seed.base} px`, from("base")], ["Step between sizes", String(seed.ratio), from("ratio")], ["Weight of headings", String(seed.headingWeight), from("headingWeight")],
      ["Lines of body text", String(seed.bodyLine), from("bodyLine")], ["Distances", `multiples of ${seed.unit} px`, from("unit")], ["Corners of controls", `${seed.radius} px`, from("radius")], ["Corners of cards", `${seed.cardRadius} px`, from("cardRadius")],
      ["A change takes", `${seed.baseMs} ms`, from("baseMs")], ["Curve", seed.ease.join(", "), from("ease")],
    ]),
    "The other theme, the states and the colours for good, late and wrong are worked out from the seed.", "",
  ].join("\n");
}

export const systemFacts = (spec: SystemSpec): string[] => {
  const { seed, counts } = spec;
  return [
    `${seed.scheme === "dark" ? "Dark" : "Light"}, accent ${seed.accent ?? "none"}, body text ${seed.base} px, steps of ${seed.ratio}`,
    `Distances in steps of ${seed.unit} px, corners of ${seed.radius} px, changes in ${seed.baseMs} ms`,
    `${measuredOf(spec)} of 20 values measured${counts.unreadable ? `. ${many(counts.unreadable, "pair")} of its colours ${counts.unreadable === 1 ? "is" : "are"} too close for text, and none is used that way here` : ""}`,
  ];
};
