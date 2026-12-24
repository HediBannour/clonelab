import { bezierCss } from "./easing.ts";
import { type Findings, Notebook } from "./evidence.ts";
import { describeTrack } from "./report.ts";
import type { Analysis, ComponentSpec, Curve } from "./schema.ts";
import { DEFAULT_MOTION } from "./spec.ts";
import { many } from "./table.ts";

const n = (value: number) => Math.round(value);
const where = ({ source }: Analysis) => `${source.type === "url" ? "the page" : source.type === "video" ? "the recording" : "the picture"}, ${n(source.width)} × ${n(source.height)} px`;

function shape(curve: Curve): string {
  const { best, bezier, spring } = curve;
  if (best === "spring") return `a spring of stiffness ${spring.value.stiffness} and damping ${spring.value.damping}, ${(spring.error * 100).toFixed(1)} % off`;
  if (best === "bezier") return `${bezierCss(bezier.value)}, ${(bezier.error * 100).toFixed(1)} % off`;
  return "neither a spring nor a cubic-bezier, so its own points are used";
}

/** The ledger of a page, a picture or a recording of an interface, from the same numbers as its report. */
export function findingsOfAnalysis(analysis: Analysis, spec: ComponentSpec): Findings {
  const book = new Notebook();
  const { sections, tokens, motion, states, graph, accessibility, source, pattern, mode } = analysis;
  const whole = where(analysis);

  const layout = sections.length ? book.saw(`${many(sections.length, "section")}: ${sections.slice(0, 12).map(({ kind, columns }) => (columns > 1 ? `${kind} in ${columns} columns` : kind)).join(", ")}`, whole) : null;
  if (layout) {
    book.claim(`The page is made of ${sections.slice(0, 12).map(({ kind }) => kind).join(", ")}, in this order`, layout, { check: "Proportions of the original" });
    book.claim("It holds on a phone, a tablet and a desktop", layout, { basis: "worked out", check: "Fits every width" });
  }
  book.claim(`It behaves like a ${pattern.id.replace(/-/g, " ")}, with ${pattern.confidence} confidence. ${pattern.reason}`, [layout ?? book.saw(`${many(motion.tracks.length, "moving part")}, ${many(states.length, "state")}`, whole)], { basis: "worked out" });
  if (pattern.confidence === "low") book.ask("What is this component for?", "Look at the picture, then name the pattern: clonelab generate <id> --pattern <name>");

  const colours = tokens.colors.map((colour) => ({ ...colour, id: book.saw(`${colour.hex} covers ${(colour.share * 100).toFixed(colour.share < 0.1 ? 1 : 0)} %`, whole) }));
  const roles = colours.filter(({ role }) => ["background", "surface", "text", "accent"].includes(role));
  if (roles.length) book.claim(`Colours by role: ${roles.map(({ role, hex }) => `${role} ${hex}`).join(", ")}`, roles.map(({ id }) => id), { basis: "worked out", check: "Tokens in use" });
  else book.assume("The colours are the defaults of CloneLab");
  const text = tokens.colors.find(({ role }) => role === "text");
  if (text && text.hex.toLowerCase() !== spec.tokens.text.toLowerCase()) book.claim(`The text goes from ${text.hex} to ${spec.tokens.text}, to stay readable`, colours.filter(({ role }) => role === "text").map(({ id }) => id), { basis: "worked out", check: "Contrast" });

  for (const curve of motion.curves) {
    const track = motion.tracks.find(({ id }) => id === curve.of);
    const at = curve.source === "frames" ? `the recording, from ${n(curve.startMs)} to ${n(curve.startMs + curve.durationMs)} ms` : curve.source === "transition" ? "a CSS transition of the page" : curve.source === "keyframes" ? "CSS keyframes, while they played" : "the code of the component";
    const seen = book.saw(track ? `${curve.of} moves: ${describeTrack(track)}` : `${curve.of} moves`, at);
    book.claim(`${curve.role === "exit" ? "Leaving" : "Entering"} takes ${n(curve.durationMs)} ms`, seen, { basis: curve.source === "frames" ? "worked out" : "seen", check: curve.role === "exit" ? "Way back" : "Duration" });
    if (curve.trusted) book.claim(`${curve.role === "exit" ? "Leaving" : "Entering"} follows ${shape(curve)}`, seen, { basis: "worked out", check: curve.role === "exit" ? "Way back" : "Curve" });
    else book.ask(`Which curve does ${curve.of} follow?`, "Record it again at 60 frames per second, closer, with nothing else moving");
  }
  if (motion.staggerMs) book.claim(`Parts start ${n(motion.staggerMs)} ms one after the other`, motion.tracks.slice(0, 6).map((track) => book.saw(`${track.id} starts at ${n(track.startMs)} ms`, "the recording")), { basis: "worked out" });
  if (!motion.curves.length) {
    book.assume(`Movement takes ${DEFAULT_MOTION.durationMs} ms on ${bezierCss(DEFAULT_MOTION.bezier)}: these are defaults of CloneLab`);
    book.ask("How does it move?", source.type === "url" ? "Record the screen while you use it, then: clonelab analyze-video <recording>" : "Study the page itself, or a recording of the screen");
  }

  for (const state of states.slice(0, 24)) {
    const seen = book.saw(`${state.target} on ${state.trigger}: ${state.changes.map(({ property, from, to }) => `${property} from ${from} to ${to}`).join(", ")}`, whole);
    book.claim(`${state.target} answers ${state.trigger} by changing ${state.changes.map(({ property }) => property).join(", ")}`, seen, { check: "States" });
  }
  for (const opened of graph?.opened ?? []) {
    const seen = book.saw(`${opened.target} shows ${opened.shows}, ${n(opened.width)} × ${n(opened.height)} px, ${opened.side}`, "the page, after a press");
    book.claim(`${opened.target} opens ${opened.shows} and ${opened.closes === "stays open" ? "it stays open" : `closes with ${opened.closes}`}`, seen, opened.closes === "stays open" ? {} : { check: "Way back" });
  }
  if (!states.length && source.type !== "url") book.ask("What happens under the pointer, or with the keyboard?", "Study the page itself: clonelab analyze-url <address>");
  if (accessibility) {
    const failing = accessibility.contrast.pairs.filter(({ passes }) => !passes);
    if (failing.length) book.claim(`The original has ${many(failing.length, "text")} that ${failing.length === 1 ? "is" : "are"} hard to read. The rebuilt version must not`, book.saw(`${accessibility.contrast.passAA} of ${accessibility.contrast.checked} texts reach AA`, whole), { check: "Contrast" });
    book.claim(accessibility.reducedMotion.result === "ignored" ? "The original ignores people who ask for less motion. The rebuilt version must not" : "It respects people who ask for less motion", book.saw(`Less motion: ${accessibility.reducedMotion.result}`, whole), { check: "Less motion" });
  } else book.assume("It can be used with a keyboard, has names for a screen reader and respects less motion", "Names");
  if (mode === "degraded") book.ask("What did the missing tool hide?", "Run clonelab doctor, then study it again");
  return book.close();
}
