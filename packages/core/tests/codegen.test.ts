import { Script } from "node:vm";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { compile } from "svelte/compiler";
import ts from "typescript";
import { compileScript, compileStyle, parse } from "vue/compiler-sfc";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { DEFAULT_MOTION, DEFAULT_TOKENS, EXAMPLES, HEADER_LINES, PATTERNS, TARGET_INFO, TARGETS, buildPrompt, defaultName, generateCode, patternIdSchema, specSchema, type ComponentSpec, type Target } from "../src/index.ts";

const here = dirname(fileURLToPath(import.meta.url));
const spring = { stiffness: 420, damping: 30, mass: 1 };
/** A shape that neither a cubic-bezier nor a spring can follow: it stops half way. */
const points = [0, 0.2, 0.45, 0.5, 0.5, 0.5, 0.55, 0.8, 1];
const REACT: readonly Target[] = ["react-tailwind", "motion", "gsap"];

/** Every pattern with a bezier, a spring and measured points, plus the shapes that change the markup. */
const specs: ComponentSpec[] = patternIdSchema.options.flatMap((pattern) => {
  const base: ComponentSpec = { pattern, name: defaultName(pattern), tokens: DEFAULT_TOKENS, motion: DEFAULT_MOTION, sections: [], items: 3 };
  return [base, { ...base, name: `${base.name}Spring`, items: 1, motion: { ...DEFAULT_MOTION, spring } }, { ...base, name: `${base.name}Points`, items: 6, motion: { ...DEFAULT_MOTION, points } }];
});
specs.push({
  ...specs[0]!,
  pattern: "layout",
  name: "EverySection",
  sections: (["nav", "hero", "grid", "split", "list", "form", "media", "text", "footer", "block", "nav", "hero"] as const).map((kind, i) => ({ kind, columns: (i % 6) + 1, items: i, align: (["start", "center", "end"] as const)[i % 3]! })),
});

function typecheck(files: Map<string, string>): string[] {
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    lib: ["lib.es2023.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
    strict: true,
    noUncheckedIndexedAccess: true,
    noUnusedLocals: true,
    noUnusedParameters: true,
    verbatimModuleSyntax: true,
    skipLibCheck: true,
    noEmit: true,
    types: [],
  };
  const host = ts.createCompilerHost(options);
  const { getSourceFile, fileExists, readFile } = host;
  host.fileExists = (path) => files.has(path) || fileExists(path);
  host.readFile = (path) => files.get(path) ?? readFile(path);
  host.getSourceFile = (path, version, ...rest) => {
    const text = files.get(path);
    return text === undefined ? getSourceFile(path, version, ...rest) : ts.createSourceFile(path, text, version);
  };
  const program = ts.createProgram([...files.keys()], options, host);
  return ts.getPreEmitDiagnostics(program).map((d) => `${d.file?.fileName.split("/").pop()}:${d.file && d.start !== undefined ? d.file.getLineAndCharacterOfPosition(d.start).line + 1 : 0} ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`);
}

const one = (spec: ComponentSpec, target: Target) => generateCode(spec, target).files[0]!.content;

describe("generateCode", () => {
  it("writes React code that compiles in strict mode, for every pattern and stack", () => {
    const files = new Map<string, string>();
    for (const spec of specs) {
      for (const target of REACT) {
        for (const file of generateCode(spec, target).files) files.set(join(here, "..", "virtual", target, file.path), file.content);
      }
    }
    expect(files.size).toBe(specs.length * 3);
    // One deliberately wrong file proves that the check can fail: a bad prop and an unused import.
    files.set(join(here, "..", "virtual", "Broken.tsx"), 'import { useState } from "react";\nexport const A = () => <button type="nope" />;\n');
    const problems = typecheck(files);
    expect(problems.filter((line) => line.startsWith("Broken.tsx"))).toHaveLength(2);
    expect(problems.filter((line) => !line.startsWith("Broken.tsx"))).toEqual([]);
  });

  it("writes Vue components that compile without an error or a warning", () => {
    for (const spec of specs) {
      const { descriptor, errors } = parse(one(spec, "vue"), { filename: `${spec.name}.vue` });
      expect(errors, spec.name).toEqual([]);
      const warnings: string[] = [];
      if (descriptor.scriptSetup) {
        const { content } = compileScript(descriptor, { id: "test", inlineTemplate: true, templateOptions: { compilerOptions: { onWarn: (warning) => warnings.push(warning.message) } } });
        expect(content).toContain("export default");
      }
      for (const style of descriptor.styles) expect(compileStyle({ source: style.content, filename: `${spec.name}.vue`, id: "data-v-test", scoped: true }).errors).toEqual([]);
      expect(warnings, spec.name).toEqual([]);
    }
    // The check can fail.
    expect(parse("<template><div></template>").errors).not.toEqual([]);
  });

  it("writes Svelte components that compile without a warning, accessibility included", () => {
    for (const spec of specs) {
      const { warnings } = compile(one(spec, "svelte"), { filename: `${spec.name}.svelte`, generate: "client" });
      expect(warnings.map((warning) => `${spec.name}: ${warning.code} ${warning.message.split("\n")[0]}`)).toEqual([]);
    }
    expect(compile("<div onclick={() => {}}>x</div>", {}).warnings).not.toEqual([]);
  });

  it("writes tokens in the W3C community format, and the same values as variables", () => {
    const color = z.strictObject({ $value: z.strictObject({ colorSpace: z.literal("srgb"), components: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1), z.number().min(0).max(1)]), alpha: z.number().min(0).max(1).optional(), hex: z.string().regex(/^#[0-9a-f]{6}$/) }), $description: z.string() });
    const time = z.strictObject({ value: z.number().int().min(0), unit: z.literal("ms") });
    const transition = z.strictObject({ $type: z.literal("transition"), $value: z.strictObject({ duration: time, delay: time, timingFunction: z.tuple([z.number().min(0).max(1), z.number(), z.number().min(0).max(1), z.number()]) }), $extensions: z.record(z.string(), z.unknown()).optional() });
    const format = z.strictObject({
      $description: z.string(),
      color: z.object({ $type: z.literal("color") }).catchall(color),
      size: z.object({ $type: z.literal("dimension") }).catchall(z.strictObject({ $value: z.strictObject({ value: z.number(), unit: z.literal("px") }) })),
      motion: z.strictObject({ enter: transition, exit: transition, stagger: z.strictObject({ $type: z.literal("duration"), $value: time }) }),
    });
    for (const spec of specs) {
      const [json, css] = generateCode(spec, "tokens-json").files;
      const tokens = format.parse(JSON.parse(json!.content));
      expect(json!.path).toMatch(/^[a-z-]+\.tokens\.json$/);
      expect(css!.content).toContain(`--accent: ${spec.tokens.accent};`);
      expect(css!.content).toContain(`--duration: ${tokens.motion.enter.$value.duration.value}ms;`);
      // The format has no spring. The real numbers have to be somewhere all the same.
      if (spec.motion.spring) expect(tokens.motion.enter.$extensions).toMatchObject({ clonelab: { spring } });
    }
  });

  it("writes a demo page that asks the browser to refuse every request", () => {
    for (const spec of specs) {
      const page = one(spec, "single-file-html");
      for (const rule of ["default-src 'none'", "form-action 'none'", "base-uri 'none'"]) expect(page).toContain(rule);
      // The rule has to come before anything it applies to.
      expect(page.indexOf("Content-Security-Policy")).toBeLessThan(page.indexOf("<style>"));
      expect(page).not.toMatch(/<(?:link|img|iframe|object|embed)\b|<form[^>]* action=|\b(?:src|href)="(?!#)|@import|url\((?!"data:image\/svg\+xml|%23)|fetch\(|XMLHttpRequest|WebSocket|sendBeacon|import\(/);
    }
  });

  it("puts the curve of the analysis in every stack", () => {
    const base = specs.find((spec) => spec.pattern === "segmented-control")!;
    const from = (motion: Partial<ComponentSpec["motion"]>, target: Target) => one({ ...base, motion: { ...base.motion, bezier: [0.31, 0.02, 0.17, 1.4], durationMs: 437, ...motion } }, target);
    for (const target of ["css", "react-tailwind", "vue", "svelte", "single-file-html"] as const) {
      expect(from({}, target)).toMatch(/cubic-bezier\(0\.31, ?0\.02, ?0\.17, ?1\.4\)/);
      expect(from({ spring }, target)).toMatch(/linear\(0/);
      expect(from({ points }, target).replaceAll(" ", "")).toContain(`linear(${points.join(",")})`);
    }
    expect(from({}, "motion")).toMatch(/duration: 0\.437, ease: \[0\.31, 0\.02, 0\.17, 1\.4\]/);
    expect(from({ spring }, "motion")).toContain('type: "spring", stiffness: 420, damping: 30, mass: 1');
    expect(from({}, "gsap")).toContain('"0.31,0.02,0.17,1.4"');
    expect(from({ spring }, "gsap")).toContain("stiffness 420, damping 30, mass 1");
    for (const target of ["motion", "gsap"] as const) expect(from({ points }, target)).toContain(`[${points.join(", ")}]`);
  });

  it("says which licence goes with what, in the file and next to it", () => {
    for (const target of TARGETS) {
      const code = generateCode(specs[0]!, target);
      expect(code.licence).toEqual(TARGET_INFO[target].licence);
      expect(code.licence.name === "MIT").toBe(target !== "gsap");
      expect(code.files.some((file) => file.content.includes("https://gsap.com/community/standard-license/"))).toBe(target === "gsap");
      expect(code.notes.join(" ").includes("standard licence")).toBe(target === "gsap");
    }
  });

  it.each(specs.flatMap((spec) => TARGETS.map((target) => [spec.name, target, spec] as const)))("%s in %s keeps its promises", (_name, target, spec) => {
    for (const { content: code, language } of generateCode(spec, target).files) {
      for (const line of HEADER_LINES) expect(code).toContain(line);
      // A hole in a template shows up as one of these next to a unit, a quote or a dash.
      expect(code).not.toMatch(/\[(?:undefined|NaN)|["#-](?:undefined|NaN)|(?:undefined|NaN)(?:px|ms|deg|%)|\[object|__LINK__|\$\{spec/);
      expect(code.replaceAll("http://www.w3.org/2000/svg", "").replaceAll("https://gsap.com/community/standard-license/", "")).not.toMatch(/https?:\/\//);
      if (target !== "tokens-json") expect(code).toMatch(/prefers-reduced-motion|useReducedMotion|motion-reduce:|^(?![\s\S]*(?:animate|transition))/);
      if (language === "html") {
        expect(code).toMatch(/^<!doctype html>/);
        // Compiles the scripts without running them.
        for (const [, script] of code.matchAll(/<script>([\s\S]*?)<\/script>/g)) expect(() => new Script(script!)).not.toThrow();
      }
      if (language === "tsx") {
        expect(code.startsWith('"use client";')).toBe(true);
        expect(code).toContain(`export function ${spec.name}(`);
        const other = target === "motion" ? /gsap/ : target === "gsap" ? /motion\/react/ : /gsap|motion\/react/;
        expect(code).not.toMatch(other);
      }
    }
  });

  it("refuses values that could break out of the template", () => {
    const base = specs[0]!;
    const attack = '#fff"><script>alert(1)</script>';
    expect(() => generateCode({ ...base, tokens: { ...base.tokens, background: attack } }, "css")).toThrow();
    expect(() => generateCode({ ...base, tokens: { ...base.tokens, border: "rgba(0,0,0,1);}</style><script>" } }, "css")).toThrow();
    expect(() => generateCode({ ...base, name: "A(){alert(1)}" }, "motion")).toThrow();
    expect(() => generateCode({ ...base, motion: { ...base.motion, durationMs: Number.NaN } }, "css")).toThrow();
  });
});

describe("official examples", () => {
  it("are twelve valid specs with a complete breakdown", () => {
    expect(EXAMPLES).toHaveLength(12);
    expect(new Set(EXAMPLES.map((e) => e.slug)).size).toBe(12);
    for (const example of EXAMPLES) {
      expect(specSchema.parse(example.spec)).toEqual(example.spec);
      expect(PATTERNS[example.slug]).toBeDefined();
      for (const text of Object.values(example.breakdown)) expect(text.length).toBeGreaterThan(10);
      // Each probe points at something the CSS version really contains.
      const last = example.probe.selector.split(" ").at(-1)!.replace(/:.*$/, "").replace(/^\./, "");
      expect(generateCode(example.spec, "css").files[0]!.content).toContain(last);
    }
  });

  it("have a prompt that carries the measurements and the clean-room rule", () => {
    for (const example of EXAMPLES) {
      const prompt = buildPrompt(example.title, example.spec, example.breakdown, "motion");
      expect(prompt).toContain("clean-room reconstruction");
      expect(prompt).toContain("prefers-reduced-motion");
      expect(prompt).toContain(example.breakdown.trigger);
      expect(prompt).toContain(example.spec.motion.spring ? "stiffness" : "cubic-bezier");
    }
  });
});
