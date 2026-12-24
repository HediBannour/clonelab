/** Films an invented character as grey pictures. The movement comes from the formulas here, and from nothing of the generated game. */
export interface Truth { height: number; riseMs: number; fallMs: number; run: number; short: number }
export interface Film { fps?: number; size?: number; truth?: Partial<Truth>; /** Things that move and are not the character. */ others?: boolean; /** The view follows the character. */ scrolls?: boolean; jumps?: boolean }

export const TRUTH: Truth = { height: 2.4, riseMs: 340, fallMs: 260, run: 6.5, short: 0.4 };
const [WIDTH, HEIGHT, GROUND, SECONDS] = [640, 360, 290, 7];

export function film({ fps = 60, size = 40, truth: changes = {}, others = true, scrolls = false, jumps: jumping = true }: Film = {}) {
  const { height, riseMs, fallMs, run, short } = { ...TRUTH, ...changes };
  const [rise, fall] = [riseMs / 1000, fallMs / 1000];
  const jumps = jumping ? [{ at: 0.9, share: 1 }, { at: 2.6, share: 1 }, { at: 4.1, share: short }, { at: 5.4, share: 1 }] : [];
  const runs = [{ from: 0.5, to: 1.9, way: 1 }, { from: 2.3, to: 3.7, way: -1 }, { from: 5, to: 6.2, way: 1 }];
  let chance = 5;
  const random = () => { chance = (chance * 16_807) % 2_147_483_647; return chance / 2_147_483_647; };
  const stone = (x: number, y: number) => (y > GROUND ? 60 + (((x >> 5) + (y >> 5)) % 2) * 30 : 150 + (y >> 3) + ((x * 7 + y * 3) % 61 === 0 ? 30 : 0));
  let x = 90;
  const frames = Array.from({ length: Math.round(fps * SECONDS) }, (_, f) => {
    const t = f / fps;
    for (const { from, to, way } of runs) if (t >= from && t < to + 0.08) x += ((way * run * size) / fps) * Math.min(1, (t - from) / 0.1) * (t < to ? 1 : 1 - (t - to) / 0.08);
    const view = scrolls ? Math.round(t * 90) : 0;
    const frame = new Uint8Array(WIDTH * HEIGHT);
    for (let y = 0, p = 0; y < HEIGHT; y++) for (let i = 0; i < WIDTH; i++, p++) frame[p] = stone(i + view, y);
    const box = (left: number, top: number, right: number, bottom: number, value: number) => {
      for (let y = Math.max(0, Math.floor(top)); y < Math.min(HEIGHT, Math.ceil(bottom)); y++) for (let i = Math.max(0, Math.floor(left)); i < Math.min(WIDTH, Math.ceil(right)); i++) {
        const share = Math.min(1, y + 1 - top, bottom - y) * Math.min(1, i + 1 - left, right - i);
        frame[y * WIDTH + i] = (frame[y * WIDTH + i] ?? 0) * (1 - share) + value * share;
      }
    };
    let [up, tall] = [0, 1];
    for (const { at, share } of jumps) {
      const [since, r, d] = [t - at, rise * Math.sqrt(share), fall * Math.sqrt(share)];
      if (since >= 0 && since < r) up = height * share * (1 - ((r - since) / r) ** 2);
      else if (since >= r && since < r + d) up = height * share * (1 - ((since - r) / d) ** 2);
      if (since >= 0 && since < 0.1) tall = 1 + 0.12 * (1 - since / 0.1);
      if (since >= r + d && since < r + d + 0.14) tall = 1 - 0.2 * (1 - (since - r - d) / 0.14);
    }
    if (others) { box(((t * 40) % 700) - 80, 30, (t * 40) % 700, 52, 215); box(500, 120 + Math.sin(t * 5) * 9, 512, 132 + Math.sin(t * 5) * 9, 250); }
    const [feet, wide] = [GROUND - up * size, (size * 0.62) / Math.sqrt(tall)];
    box(x - wide / 2, feet - size * tall, x + wide / 2, feet, 25);
    box(x - wide / 2 + 5, feet - size * tall + 6, x + wide / 2 - 5, feet - size * tall + 15, 220);
    for (let p = 0; p < frame.length; p += 3) frame[p] = Math.max(0, Math.min(255, (frame[p] ?? 0) + (random() - 0.5) * 6));
    return frame;
  });
  return { frames, width: WIDTH, height: HEIGHT, fps, scale: 1 };
}
