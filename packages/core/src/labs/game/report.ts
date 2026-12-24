import { many, table } from "../../table.ts";
import { describeFeel } from "./read.ts";
import { feelOf, type GameSpec } from "./spec.ts";

export function gameReport(spec: GameSpec): string {
  const { jump, run, squash, sized, counts } = spec;
  const feel = feelOf(spec);
  const row = (name: string, value: string, known: boolean, why = "") => [name, value, known ? "measured" : "ours", why];
  return [
    `# ${spec.title}`, "",
    "> Clean-room reconstruction. Only the movement was measured. The street, the drawing, the sounds and the code are original.", "",
    `${describeFeel(spec)} Read from ${many(jump.seen, "jump")} in ${counts.seconds.toFixed(1)} seconds, at ${Math.round(counts.perSecond)} pictures a second.${sized ? "" : " The size of the character was not given, so all lengths rest on a guess."}`, "",
    "Lengths are in heights of the character: 1 is as high as the character itself.", "",
    ...table(["What", "Value", "From", "In words"], [
      row("Jump height", `${feel.jumpHeight}`, true, "the highest point of a full jump"),
      row("Way up", `${feel.riseMs} ms`, true),
      row("Way down", `${feel.fallMs} ms`, true, feel.fallMs < feel.riseMs * 0.92 ? "it falls faster than it rises" : ""),
      row("Lowest jump", `${Math.round(feel.shortest * 100)}%`, jump.shortest !== null, "a tap, as a share of a full jump"),
      row("Fastest fall", `${feel.maxFall} a second`, jump.maxFall !== null),
      row("Run", `${feel.runSpeed} a second`, run !== null),
      row("To full speed", `${feel.startMs} ms`, typeof run?.startMs === "number"),
      row("To a stop", `${feel.stopMs} ms`, typeof run?.stopMs === "number"),
      row("Late press", `${feel.coyoteMs} ms`, false, "a jump still counts after an edge"),
      row("Early press", `${feel.earlyMs} ms`, false, "a press counts before the ground"),
      row("Squash", `${Math.round(feel.squash * 100)}%`, squash !== null, "how much it flattens when it lands"),
      row("Stretch", `${Math.round(feel.stretch * 100)}%`, squash !== null, "how much it grows when it leaves"),
    ]),
    "Buttons cannot be seen, so the late and the early press are values that are common in games that feel good. Try the original by hand, then change `feel.ts`.", "",
  ].join("\n");
}

export const gameFacts = (spec: GameSpec): string[] => {
  const { jumpHeight, riseMs, fallMs, runSpeed, shortest } = feelOf(spec);
  return [
    `Jump: ${jumpHeight} heights, ${riseMs} ms up, ${fallMs} ms down, from ${many(spec.jump.seen, "jump")}`,
    ...(spec.jump.shortest === null ? [] : [`A tap goes ${Math.round(shortest * 100)}% as high`]),
    spec.run ? `Run: ${runSpeed} heights a second` : "Run: not seen, so it has a usual value",
    describeFeel(spec),
    "A robot proves that the street can be finished",
  ];
};
