import { describeMotion } from "./describe.ts";
import { accessibilityNotes } from "./report.ts";
import type { Analysis, ComponentSpec } from "./schema.ts";

const n = Math.round;
const count = <T>(values: readonly T[]) => [...values.reduce((map, value) => map.set(value, (map.get(value) ?? 0) + 1), new Map<T, number>())].map(([value, times]) => (times > 1 ? `${value} ×${times}` : String(value))).join(", ");

/**
 * The analysis on one screen, for an agent: same headings every time, a heading only when there is something under
 * it. Everything else is in analysis.md, next to it, for when a detail matters.
 */
export function renderBrief(a: Analysis, spec: ComponentSpec): string {
  const { tokens: t, motion: m, graph, accessibility } = a;
  const curve = m.curves[0];
  const [, phone] = graph?.viewports ?? [];
  const states = new Map<string, Set<string>>();
  for (const { trigger, changes } of a.states) {
    const known = states.get(trigger) ?? states.set(trigger, new Set()).get(trigger);
    for (const { property } of changes) known?.add(property);
  }
  const access = accessibility && accessibilityNotes(accessibility);

  const groups: [string, (string | false | null | undefined | 0)[]][] = [
    ["Read this first", a.warnings],
    ["Motion", [
      curve && `Measured: ${n(curve.durationMs)} ms${curve.overshoot > 0.015 ? `, ${(curve.overshoot * 100).toFixed(1)} % past the end` : ""}, ${curve.trusted ? `${curve[curve.best === "spring" ? "spring" : "bezier"].confidence} confidence` : "a rough reading"}`,
      `Written in the code: ${describeMotion(spec)}`,
      curve && `Phases: ${curve.phases.map((phase) => `${phase.name} ${n(phase.startMs - curve.startMs)} to ${n(phase.endMs - curve.startMs)} ms`).join(", ")}`,
      m.staggerMs && `Stagger: ${n(m.staggerMs)} ms between parts`,
      m.symmetry && `Leaving: ${n(m.symmetry.exitMs)} ms, ${m.symmetry.timing === "same" ? "like entering" : m.symmetry.timing}, ${m.symmetry.curve} curve`,
      m.transitions.length > 0 && `${m.transitions.length} CSS movements: ${count(m.transitions.map(({ trigger }) => trigger))}`,
    ]],
    ["Look", [
      t.colors.length > 0 && `Colours: ${t.colors.slice(0, 6).map(({ hex, role }) => `${role} ${hex}`).join(", ")}`,
      t.typography.length > 0 && `Type: ${t.typography.slice(0, 3).map((f) => `${f.family} ${f.size} px, weight ${f.weight}`).join("; ")}`,
      t.radii.length > 0 && `Radii: ${t.radii.slice(0, 6).join(", ")} px`,
      t.spacing.length > 0 && `Spacing: ${t.spacing.slice(0, 8).join(", ")} px`,
      t.breakpoints.length > 0 && `Breakpoints: ${t.breakpoints.slice(0, 6).join(", ")} px`,
    ]],
    ["Structure", [
      a.sections.length > 0 && `Sections: ${a.sections.slice(0, 14).map((s) => `${s.kind}${s.columns > 1 ? ` (${s.columns} columns)` : ""}`).join(", ")}`,
      phone && `On a phone: ${Math.max(1, ...phone.sections.map((s) => s.columns))} column(s) at most${phone.overflow > 0 ? `, and it slides sideways by ${n(phone.overflow)} px` : ""}`,
    ]],
    ["States", [
      ...[...states].map(([trigger, changes]) => `${trigger}: changes ${[...changes].join(", ")}`),
      ...(graph?.opened ?? []).slice(0, 6).map((o) => `${o.target} opens a ${o.shows} ${o.side === "over" ? "on top" : o.side}, ${n(o.width)} × ${n(o.height)} px, closes with ${o.closes === "stays open" ? "nothing we tried" : o.closes}`),
      graph?.scroll && graph.scroll.effects.length > 0 && `Scroll: ${count(graph.scroll.effects.map(({ effect }) => effect))}`,
    ]],
    ["Do not carry over", access?.problems.slice(0, 5) ?? []],
  ];
  return [
    `Analysis ${a.id}`,
    `${a.notice}. Values are measured, curves are estimated.`,
    "",
    `Mode: ${a.mode}`,
    `Pattern: ${a.pattern.id}, ${a.pattern.confidence} confidence. ${a.pattern.reason}`,
    ...(spec.pattern === a.pattern.id ? [] : [`Pattern in use: ${spec.pattern}`]),
    ...groups.flatMap(([title, lines]) => {
      const kept = lines.filter((line): line is string => Boolean(line));
      return kept.length ? ["", `## ${title}`, ...kept.map((line) => `- ${line}`)] : [];
    }),
  ].join("\n");
}
