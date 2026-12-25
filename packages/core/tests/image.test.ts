import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import jpeg from "jpeg-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { analysisSchema, assignRoles, contrastLevel, contrastRatio, emptyTokens, mergeColors, parseColor, specFromAnalysis, toHex, tokensFromAnalysis } from "../src/index.ts";
import { analyzeImage, decodeImage, readImage, sniffImage } from "../src/node/index.ts";
import { draw, pageShapes, toPng } from "./helpers/draw.ts";

let dir: string;
beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), "clonelab-image-")); });
afterAll(() => rm(dir, { recursive: true, force: true }));

describe("colour", () => {
  it("parses what browsers return", () => {
    expect(parseColor("rgb(255, 122, 69)")).toEqual({ r: 255, g: 122, b: 69, a: 1 });
    expect(parseColor("rgba(0, 0, 0, 0.5)")?.a).toBe(0.5);
    expect(parseColor("rgb(10 20 30 / 40%)")?.a).toBeCloseTo(0.4);
    expect(parseColor("#fff")).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(toHex(parseColor("oklch(1 0 0)")!)).toBe("#ffffff");
    expect(toHex(parseColor("color(srgb 1 0 0)")!)).toBe("#ff0000");
    expect(parseColor("url(x)")).toBeNull();
  });

  it("computes WCAG contrast without rounding up", () => {
    const black = { r: 0, g: 0, b: 0 };
    expect(contrastRatio(black, { r: 255, g: 255, b: 255 })).toBe(21);
    expect(contrastRatio(parseColor("#767676")!, parseColor("#ffffff")!)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(parseColor("#777777")!, parseColor("#ffffff")!)).toBeLessThan(4.5);
    expect([2.9, 3, 4.5, 7].map(contrastLevel)).toEqual(["fail", "AA-large", "AA", "AAA"]);
  });

  it("merges look-alikes and names the jobs", () => {
    const merged = mergeColors([{ rgb: { r: 10, g: 10, b: 12 }, weight: 900 }, { rgb: { r: 12, g: 11, b: 12 }, weight: 30 }, { rgb: { r: 245, g: 245, b: 247 }, weight: 50 }, { rgb: { r: 255, g: 90, b: 40 }, weight: 20 }]);
    expect(merged).toHaveLength(3);
    expect(assignRoles(merged).map((c) => c.role)).toEqual(["background", "text", "accent"]);
  });
});

describe("readImage", () => {
  // The stems of letters as a screen with coloured pixels shows them: black in the middle, orange and blue on the sides.
  it("does not take the coloured edges of letters for colours, and keeps thin coloured lines", () => {
    const stems = Array.from({ length: 60 }, (_, i) => i * 6 + 20).flatMap((x) => [
      { x, y: 40, width: 1, height: 20, color: "#e0bc8f" }, { x: x + 1, y: 40, width: 1, height: 20, color: "#101010" }, { x: x + 2, y: 40, width: 1, height: 20, color: "#a1cee4" },
    ]);
    const links = Array.from({ length: 60 }, (_, i) => ({ x: i * 6 + 20, y: 100, width: 2, height: 20, color: "#1450e0" }));
    const colors = readImage(draw(400, 200, "#eeeeee", [...stems, ...links])).tokens.colors.map((c) => c.hex);
    const tinted = colors.filter((hex) => { const { r, g, b } = parseColor(hex)!; return Math.max(r, g, b) - Math.min(r, g, b) > 24; });
    expect(tinted).toEqual(["#1450e0"]);
    expect(colors).toContain("#101010");
  });

  it("keeps the grey of a secondary text and forgets the blends around letters", () => {
    // Beside each stem, every pixel is a different mix of the letter and the ground, as in a real picture.
    let seed = 11;
    const mix = (from: number, to: number) => { seed = (seed * 48271) % 2147483647; const v = Math.round(from + (to - from) * (0.1 + 0.8 * (seed / 2147483647))); return toHex({ r: v, g: v, b: v }); };
    const letters = (y: number, core: string, level: number) => Array.from({ length: 80 }, (_, i) => i * 4 + 20).flatMap((x) => [
      { x: x + 1, y, width: 1, height: 14, color: core }, ...Array.from({ length: 14 }, (_, k) => ({ x, y: y + k, width: 1, height: 1, color: mix(5, level) })),
    ]);
    const { tokens } = readImage(draw(400, 200, "#050505", [...letters(40, "#f5f5f7", 245), ...letters(90, "#8e8e93", 142)]));
    expect(tokens.colors.map((c) => c.hex).sort()).toEqual(["#050505", "#8e8e93", "#f5f5f7"]);
  });

  it.each([[1, 1], [2, 2]])("finds the structure of a page drawn at %s×", (density, factor) => {
    const { tokens, sections, factor: used } = readImage(draw(1000 * density, 600 * density, "#101418", pageShapes(density)));
    expect(used).toBe(factor);
    expect(sections.map((s) => s.kind)).toEqual(["nav", "hero", "grid"]);
    expect(sections[1]!.align).toBe("center");
    expect(sections[2]).toMatchObject({ columns: 3, items: 3, layout: "grid" });
    expect(Math.abs(sections[2]!.gap / density - 28)).toBeLessThanOrEqual(1);
    expect(tokens.radii.some((r) => Math.abs(r / density - 18) <= 1)).toBe(true);
    const roles = Object.fromEntries(tokens.colors.map((c) => [c.role, c.hex]));
    expect(roles).toMatchObject({ background: "#101418", surface: "#1c2229", text: "#f0f2f5", accent: "#ff7a45" });
  });

  it("steps inside a single card on a plain ground", () => {
    const { tokens, sections } = readImage(draw(600, 400, "#f4f4f2", [
      { x: 100, y: 60, width: 400, height: 280, color: "#ffffff", radius: 24 },
      { x: 130, y: 90, width: 180, height: 22, color: "#202020" },
      { x: 130, y: 160, width: 340, height: 14, color: "#808080" },
      { x: 130, y: 270, width: 110, height: 40, color: "#2255ee", radius: 8 },
    ]));
    expect(tokens.radii.some((r) => Math.abs(r - 24) <= 1)).toBe(true);
    expect(sections.length).toBe(3);
    expect(sections.every((s) => s.rect.x >= 100 && s.rect.x + s.rect.width <= 500)).toBe(true);
  });

  it("copes with an empty picture", () => {
    expect(readImage(draw(50, 50, "#336699", [])).sections).toEqual([]);
  });
});

describe("analyzeImage", () => {
  it("returns a valid analysis and an accessible spec", async () => {
    const path = join(dir, "My Shot.png");
    await writeFile(path, toPng(draw(1000, 600, "#101418", pageShapes())));
    const analysis = await analyzeImage(path);
    expect(analysisSchema.parse(analysis)).toEqual(analysis);
    expect(analysis.id).toMatch(/^image-my-shot-[0-9a-f]{6}$/);
    const spec = specFromAnalysis(analysis);
    expect(spec.pattern).toBe("layout");
    expect(spec.sections.map((s) => s.kind)).toEqual(["nav", "hero", "grid"]);
    const on = (a: string, b: string) => contrastRatio(parseColor(a)!, parseColor(b)!);
    expect(on(spec.tokens.text, spec.tokens.surface)).toBeGreaterThanOrEqual(4.5);
    expect(on(spec.tokens.muted, spec.tokens.raised)).toBeGreaterThanOrEqual(4.5);
    expect(on(spec.tokens.accentText, spec.tokens.accent)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps every text readable, whatever the colours of the picture", () => {
    const steps = ["00", "44", "99", "dd", "ff"];
    const every = steps.flatMap((r) => steps.flatMap((g) => steps.map((b) => `#${r}${g}${b}`)));
    const on = (a: string, b: string) => contrastRatio(parseColor(a)!, parseColor(b)!);
    const unreadable: string[] = [];
    for (const background of every) for (const accent of every) {
      const color = (hex: string, role: "background" | "accent") => ({ hex, role, share: 0.5 });
      const made = tokensFromAnalysis({ tokens: { ...emptyTokens(), colors: [color(background, "background"), color(accent, "accent")] } });
      const pairs = [[made.accentText, made.accent], ...[made.text, made.muted].flatMap((ink) => [made.background, made.surface, made.raised].map((ground) => [ink, ground] as const))] as const;
      if (on(made.accent, made.background) < 3 || pairs.some(([ink, ground]) => on(ink, ground) < 4.5)) unreadable.push(`${background} ${accent}`);
    }
    expect(unreadable).toEqual([]);
  });

  it("reads JPEG, and trusts the content rather than the name", async () => {
    const { width, height, data } = draw(300, 200, "#101418", pageShapes(0.3).map((s) => ({ ...s, x: Math.round(s.x), y: Math.round(s.y), width: Math.round(s.width), height: Math.round(s.height) })));
    const bytes = jpeg.encode({ width, height, data: Buffer.from(data) }, 90).data;
    expect(sniffImage(bytes)).toBe("jpeg");
    const path = join(dir, "wrong-name.png");
    await writeFile(path, bytes);
    expect((await analyzeImage(path)).source).toMatchObject({ width: 300, height: 200 });
  });

  it("refuses what it cannot read, with a reason", async () => {
    await expect(analyzeImage(join(dir, "absent.png"))).rejects.toThrow("no file");
    const text = join(dir, "text.png");
    await writeFile(text, "hello");
    await expect(analyzeImage(text)).rejects.toThrow("not an image");
    const cut = join(dir, "cut.png");
    await writeFile(cut, toPng(draw(60, 60, "#101418", [])).subarray(0, 60));
    await expect(analyzeImage(cut)).rejects.toThrow("damaged");
    // A header that announces 100 000 × 100 000 pixels is refused before anything is decoded.
    const bomb = toPng(draw(10, 10, "#101418", []));
    bomb.writeUInt32BE(100_000, 16);
    bomb.writeUInt32BE(100_000, 20);
    await expect(decodeImage(bomb)).rejects.toThrow("too large");
  });

  it("refuses a PNG that lies about its size, and reads an honest interlaced one", async () => {
    const chunk = (name: string, body: Buffer) => {
      const out = Buffer.alloc(body.length + 12);
      out.writeUInt32BE(body.length, 0);
      out.write(name, 4, "latin1");
      body.copy(out, 8);
      out.writeUInt32BE(crc32(out.subarray(4, body.length + 8)), body.length + 8);
      return out;
    };
    const header = (width: number, height: number, interlaced: number) => {
      const body = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 8, 2, 0, 0, interlaced]);
      body.writeUInt32BE(width, 0);
      body.writeUInt32BE(height, 4);
      return chunk("IHDR", body);
    };
    const png = (...chunks: Buffer[]) => Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), ...chunks, chunk("IEND", Buffer.alloc(0))]);
    const zeros = chunk("IDAT", deflateSync(Buffer.alloc(80_000_000)));
    const before = process.memoryUsage().arrayBuffers;
    // One pixel that unpacks to 80 MB, and a small picture followed by a second, much larger header.
    await expect(decodeImage(png(header(1, 1, 1), zeros))).rejects.toThrow("damaged");
    await expect(decodeImage(png(header(1, 1, 0), header(5000, 5000, 0), zeros))).rejects.toThrow("damaged");
    expect(process.memoryUsage().arrayBuffers - before).toBeLessThan(40_000_000);

    // 3 × 1 pixels in Adam7 order: pass 1 holds the first pixel, pass 4 the third one, pass 6 the second one.
    const rows = Buffer.from([0, 255, 0, 0, 0, 0, 0, 255, 0, 0, 255, 0]);
    const { width, height, data } = await decodeImage(png(header(3, 1, 1), chunk("IDAT", deflateSync(rows))));
    expect([width, height, ...data]).toEqual([3, 1, 255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255]);
  });
});
