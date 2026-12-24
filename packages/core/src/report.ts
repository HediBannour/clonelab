import { bezierCss } from "./easing.ts";
import { pointsAt } from "./physics.ts";
import type { Accessibility, Analysis, Curve, EasingEstimate, ScrollEffect, StateGraph, Track } from "./schema.ts";

const row = (cells: (string | number)[]) => `| ${cells.join(" | ")} |`;
const table = (head: string[], rows: (string | number)[][]) => (rows.length ? [row(head), row(head.map(() => "---")), ...rows.map(row)].join("\n") : "");
const n = (value: number) => Math.round(value);
const percent = (value: number) => `${(value * 100).toFixed(value < 0.1 ? 1 : 0)} %`;

export function describeEasing(easing: EasingEstimate): string {
  if (easing.type === "spring" && easing.spring) {
    return `spring, stiffness ${easing.spring.stiffness}, damping ${easing.spring.damping}, overshoot ${percent(easing.overshoot)}`;
  }
  if (easing.type === "linear") return "linear";
  return easing.nearest === "custom" ? easing.css : `${easing.css}, close to ${easing.nearest}`;
}

const describeOffset = (from: Track["from"]) =>
  [
    from.y ? `${Math.abs(n(from.y))} px ${from.y > 0 ? "up" : "down"}` : "",
    from.x ? `${Math.abs(n(from.x))} px ${from.x > 0 ? "left" : "right"}` : "",
    from.scale !== 1 ? `scale ${from.scale.toFixed(2)} to 1` : "",
    from.opacity !== 1 ? `opacity ${from.opacity.toFixed(1)} to 1` : "",
  ].filter(Boolean);

export function describeTrack({ kind, from }: Track): string {
  const parts = describeOffset(from);
  return parts.length ? parts.join(", ") : kind === "complex" ? "several changes at once" : kind;
}

/** A spring written as linear() can hold a hundred points: nobody reads them in a table. */
const shortEasing = (css: string) => (css.length > 80 ? `linear() with ${css.split(",").length} points` : `\`${css}\``);

const SOURCES: Record<Curve["source"], string> = { frames: "read frame by frame", transition: "CSS transition", keyframes: "CSS keyframes, read while they play", written: "written in the code" };

/** One movement: a drawing for people, the same numbers for agents. */
export function describeCurve(curve: Curve, picture = true): string[] {
  const { of, bezier, spring, best, points } = curve;
  const { stiffness, damping, mass } = spring.value;
  return [
    `### ${of}, ${curve.role === "exit" ? "leaving" : "entering"} in ${n(curve.durationMs)} ms`,
    "",
    ...(picture ? [`![Progress and speed of ${of}](curves/${of}.svg)`, ""] : []),
    `- Source: ${SOURCES[curve.source]}${curve.trusted ? "" : ". A rough reading: do not trust the curve"}`,
    ...(curve.from && describeOffset(curve.from).length ? [`- Movement: ${describeOffset(curve.from).join(", ")}`] : []),
    `- Phases: ${curve.phases.map((phase) => `${phase.name} ${n(phase.startMs)} to ${n(phase.endMs)} ms`).join(", ")}`,
    `- Speed: ${curve.peakSpeed}× the average at its highest, after ${n(curve.peakAtMs)} ms${curve.overshoot > 0.015 ? `. Overshoot: ${percent(curve.overshoot)}` : ""}`,
    `- As a cubic-bezier: \`${bezierCss(bezier.value)}\`, error ${percent(bezier.error)}, ${bezier.confidence} confidence${best === "bezier" ? ". Use this one" : ""}`,
    `- As a spring: stiffness ${stiffness}, damping ${damping}, mass ${mass}, error ${percent(spring.error)}, ${spring.confidence} confidence${best === "spring" ? ". Use this one" : ""}`,
    ...(best === "points" ? ["- Neither is close enough: the generated code follows the measured points instead."] : []),
    `- Progress every 10 % of the time: ${Array.from({ length: 11 }, (_, i) => Number(pointsAt(points, i / 10).toFixed(2))).join(", ")}`,
  ];
}

function describeScroll({ target, effect, from, to, speed, changes, native }: ScrollEffect): string {
  const range = `${from} to ${to} % of the scroll`;
  const how = native ? ", with CSS scroll-driven animation" : "";
  if (effect === "sticky") return `${target} stays in place, ${range}`;
  if (effect === "fixed") return `${target} is always there`;
  if (effect === "parallax") return `${target} moves at ${speed}× the speed of the page, ${range}${how}`;
  if (effect === "reveal") return `${target} appears once (${changes.join(", ")}), ${range}`;
  return `${target} follows the scroll (${changes.join(", ")}), ${range}${how}`;
}

function describeGraph({ viewports, opened, edges, scroll }: StateGraph): string[] {
  const out: string[] = [];
  const [desktop, mobile] = viewports;
  if (desktop && mobile) {
    out.push("", "## Two sizes", "", table(
      ["Window", "Page height", "Sections", "Most columns", "Slides sideways"],
      viewports.map((v) => [`${v.name}, ${n(v.width)} × ${n(v.height)}`, `${n(v.scrollHeight)} px`, v.sections.length, Math.max(1, ...v.sections.map((s) => s.columns)), v.overflow > 0 ? `yes, by ${n(v.overflow)} px` : "no"]),
    ));
  }
  if (opened.length) {
    const time = (target: string, end: "to" | "from") => {
      const id = `${target.replace(" ", "-")}-open`;
      return `${n(edges.find((edge) => edge[end] === id)?.durationMs ?? 0)} ms`;
    };
    out.push("", "## What opens", "", table(
      ["Control", "Shows", "Where", "Size", "Opens in", "Closes with", "Closes in"],
      opened.map((o) => [o.target, o.shows, o.side, `${n(o.width)} × ${n(o.height)}`, time(o.target, "to"), o.closes, o.closes === "stays open" ? "" : time(o.target, "from")]),
    ));
  }
  if (scroll?.effects.length) out.push("", "## Scroll", "", `${n(scroll.distance)} px, read at 0, 25, 50, 75 and 100 %.`, "", ...scroll.effects.map((effect) => `- ${describeScroll(effect)}`));
  return out;
}

/** What is wrong comes first. Passing checks fit on one line each. */
export function accessibilityNotes({ contrast, targets, keyboard, names, structure, reducedMotion }: Accessibility): { problems: string[]; facts: string[] } {
  const failing = contrast.pairs.filter((pair) => !pair.passes);
  const problems = [
    ...failing.slice(0, 5).map((pair) => `Text \`${pair.foreground}\` on \`${pair.background}\` has a contrast of ${pair.ratio}:1. It needs ${pair.large ? "3" : "4.5"}:1.`),
    targets.tooSmall ? `${targets.tooSmall} of ${targets.checked} controls are smaller than 24 px on ${targets.viewport}. The smallest is ${n(targets.smallest[0]?.width ?? 0)} × ${n(targets.smallest[0]?.height ?? 0)} px.` : "",
    keyboard.trapped ? "The focus gets stuck: Tab no longer moves it." : "",
    keyboard.reached > keyboard.visibleFocus ? `${keyboard.reached - keyboard.visibleFocus} of ${keyboard.reached} controls do not visibly change when the keyboard reaches them.` : "",
    keyboard.unreachable ? `${keyboard.unreachable} element(s) react to a click but cannot be reached with a keyboard.` : "",
    keyboard.jumps ? `The focus goes back up the page ${keyboard.jumps} time(s).` : "",
    names.missing ? `${names.missing} of ${names.controls} controls have no name for a screen reader.` : "",
    names.imagesWithoutAlt ? `${names.imagesWithoutAlt} of ${names.images} images have no alt attribute.` : "",
    structure.lang ? "" : "The page does not say its language.",
    structure.headings && !structure.h1 ? "There is no main heading (h1)." : "",
    structure.skippedLevels ? `${structure.skippedLevels} heading level(s) are skipped.` : "",
    reducedMotion.result === "ignored" ? "Nothing changes for people who ask for less motion." : "",
  ].filter(Boolean);
  const facts = [
    contrast.checked ? `Contrast: ${contrast.passAA} of ${contrast.checked} texts reach AA, ${contrast.passAAA} reach AAA${contrast.unknown ? `. ${contrast.unknown} lie on a picture and were not judged` : ""}.` : "",
    targets.checked ? `Touch targets on ${targets.viewport}: ${targets.comfortable} of 44 px or more, ${targets.acceptable} from 24 to 44 px, ${targets.tooSmall} smaller.` : "",
    keyboard.pressed ? `Keyboard: ${keyboard.reached} controls reached in ${keyboard.pressed} presses of Tab, ${keyboard.visibleFocus} with a visible focus.` : "",
    `Less motion: ${reducedMotion.result === "nothing moves" ? "nothing moves" : `${reducedMotion.movingBefore} moving parts, ${reducedMotion.movingAfter} once less motion is asked for`}.`,
  ].filter(Boolean);
  return { problems, facts };
}

/** The human-readable twin of analysis.json. */
export function renderReport(a: Analysis): string {
  const { tokens: t, motion: m } = a;
  const out: string[] = [
    `# Analysis ${a.id}`,
    "",
    `> ${a.notice}. Structure, tokens and timing were measured. No text, source code, logo or image was copied. Values marked "estimated" are fits, not facts.`,
    "",
    `- Source: ${a.source.type}, ${n(a.source.width)} × ${n(a.source.height)} px`,
    `- Mode: ${a.mode}`,
    `- Closest pattern: ${a.pattern.id} (${a.pattern.confidence} confidence). ${a.pattern.reason}`,
  ];
  if (a.warnings.length) out.push("", "## Read this first", "", ...a.warnings.map((w) => `- ${w}`));

  if (a.sections.length) {
    out.push("", "## Anatomy", "", table(
      ["#", "Kind", "Element", "Position", "Size", "Layout", "Items", "Align"],
      a.sections.map((s, i) => [
        i + 1, s.kind, s.role ? `${s.tag} (${s.role})` : s.tag, `${n(s.rect.x)}, ${n(s.rect.y)}`, `${n(s.rect.width)} × ${n(s.rect.height)}`,
        s.columns > 1 ? `${s.layout}, ${s.columns} columns` : s.layout, s.items, s.align,
      ]),
    ));
  }

  if (t.colors.length) {
    out.push("", "## Tokens (estimated)", "", table(["Colour", "Area", "Role"], t.colors.map((c) => [`\`${c.hex}\``, percent(c.share), c.role])));
  }
  if (t.contrast.length) {
    out.push("", table(["Text", "On", "Contrast", "WCAG"], t.contrast.map((c) => [`\`${c.foreground}\``, `\`${c.background}\``, `${c.ratio}:1`, c.level])));
  }
  if (t.typography.length) {
    out.push("", table(["Font", "Size", "Weight", "Line height", "Tracking"], t.typography.map((f) => [f.family, `${f.size} px`, f.weight, f.lineHeight, `${f.letterSpacing} px`])));
  }
  const scales = [
    t.spacing.length && `- Spacing: ${t.spacing.join(", ")} px`,
    t.radii.length && `- Radii: ${t.radii.join(", ")} px`,
    t.borders.length && `- Borders: ${t.borders.join("; ")}`,
    t.shadows.length && `- Shadows: ${t.shadows.join("; ")}`,
    t.breakpoints.length && `- Breakpoints: ${t.breakpoints.join(", ")} px`,
  ].filter((line): line is string => Boolean(line));
  if (scales.length) out.push("", ...scales);

  if (a.states.length) {
    out.push("", "## States", "", table(["Element", "Trigger", "What changes"], a.states.map((s) => [s.target, s.trigger, s.changes.map((c) => `${c.property}: ${c.from} to ${c.to}`).join("; ")])));
  }

  if (a.graph) out.push(...describeGraph(a.graph));
  if (a.accessibility) {
    const { problems, facts } = accessibilityNotes(a.accessibility);
    out.push("", "## Accessibility of the original", "", "Automatic checks find some problems, never all of them. Do not carry these over.", "", ...problems.map((line) => `- To avoid: ${line}`), ...facts.map((line) => `- ${line}`));
  }

  if (m.transitions.length || m.tracks.length) out.push("", "## Motion (estimated)");
  if (m.transitions.length) {
    out.push("", table(["Trigger", "Properties", "Duration", "Delay", "Easing", "Used"], m.transitions.map((x) => [x.trigger, x.properties.join(", "), `${n(x.durationMs)} ms`, `${n(x.delayMs)} ms`, shortEasing(x.easing), `${x.count}×`])));
  }
  if (m.phases.length) out.push("", `Phases: ${m.phases.map((p) => `${p.name} ${n(p.startMs)} to ${n(p.endMs)} ms`).join(", ")}.`);
  if (m.staggerMs) out.push("", `Stagger: ${n(m.staggerMs)} ms between parts.`);
  if (m.symmetry) out.push("", `Coming and going: ${n(m.symmetry.enterMs)} ms in, ${n(m.symmetry.exitMs)} ms out. ${m.symmetry.timing === "same" ? "Same timing" : `The ${m.symmetry.timing}`}, ${m.symmetry.curve} curve.`);
  if (m.tracks.length) {
    out.push("", table(
      ["Track", "Movement", "Start", "Duration", "Easing", "Fit error", "Confidence"],
      m.tracks.map((x) => [x.id, describeTrack(x), `${n(x.startMs)} ms`, `${n(x.endMs - x.startMs)} ms`, describeEasing(x.easing), percent(x.easing.error), x.easing.confidence]),
    ));
  }
  if (m.curves.length) out.push("", "## Curves (estimated)", "", ...m.curves.flatMap((curve) => [...describeCurve(curve), ""]));
  if (m.storyboard.length) {
    out.push("", "## Storyboard", "", ...m.storyboard.map((f) => `- ${n(f.timeMs)} ms, ${f.phase}: ${f.note}${f.frame ? ` ([frame](${f.frame}))` : ""}`));
  }
  return `${out.filter((line, i) => !(line === "" && out[i - 1] === "")).join("\n").trim()}\n`;
}
