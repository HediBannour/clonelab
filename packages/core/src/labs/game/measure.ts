/** Where a character was, over time. `y` goes up. Lengths have any unit, as long as it is always the same. */
export interface Point { /** Seconds. */ t: number; x: number; y: number; /** Height of the character, when it is known. */ h: number | null }
export interface Arc { from: number; apex: number; to: number; height: number; riseMs: number; fallMs: number; maxFall: number | null; /** How far the points are from the curve, as a share of the height. */ error: number }
export interface Measured {
  arcs: Arc[];
  height: number; riseMs: number; fallMs: number; shortest: number | null; maxFall: number | null;
  run: { speed: number; startMs: number | null; stopMs: number | null } | null;
  squash: { land: number; leave: number } | null;
  unit: number; sized: boolean;
}

const median = (values: readonly number[]) => values.toSorted((a, b) => a - b)[values.length >> 1] ?? 0;
const part = (values: readonly number[], share: number) => values.toSorted((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * share))] ?? 0;
const at = <T>(list: readonly T[], i: number): T => list[i] as T;

/** Turns the picture the right way up: a character rests on the ground, and leaves it upwards. */
export function upright(points: readonly Point[]): Point[] {
  const ys = points.map(({ y }) => y);
  const middle = median(ys);
  const above = Math.max(...ys) - middle;
  const below = middle - Math.min(...ys);
  // Jumps go one way, and falling off something is rarer than jumping.
  return below > above ? points.map((point) => ({ ...point, y: -point.y })) : [...points];
}

interface Curve { top: number; peak: number; rise: number; fall: number; off: number }
/** y = peak − rise·(t − top)² on the way up and peak − fall·(t − top)² on the way down, by least squares, for one `top`. */
function fitAt(points: readonly Point[], top: number): Curve | null {
  const [up, down] = [{ n: 0, s: 0, q: 0, y: 0 }, { n: 0, s: 0, q: 0, y: 0 }];
  let total = 0;
  for (const { t, y } of points) {
    const d = (t - top) ** 2;
    const side = t <= top ? up : down;
    side.n++; side.s += d; side.q += d * d; side.y += y * d; total += y;
  }
  if (up.n < 3 || down.n < 2 || up.q === 0 || down.q === 0) return null;
  const peak = (total - (up.s * up.y) / up.q - (down.s * down.y) / down.q) / (points.length - up.s ** 2 / up.q - down.s ** 2 / down.q);
  const [rise, fall] = [(up.s * peak - up.y) / up.q, (down.s * peak - down.y) / down.q];
  if (!Number.isFinite(peak) || rise <= 0 || fall <= 0) return null;
  return { top, peak, rise, fall, off: points.reduce((sum, { t, y }) => sum + (peak - (t <= top ? rise : fall) * (t - top) ** 2 - y) ** 2, 0) };
}
/** The highest point of a slow jump is flat, and noise puts it anywhere. Both sides together say where it really is. */
function fit(points: readonly Point[]): Curve | null {
  let best: Curve | null = null;
  let [from, to] = [at(points, 0).t, at(points, points.length - 1).t];
  for (let round = 0; round < 3; round++) {
    const wide = (to - from) / 40;
    for (let i = 0; i <= 40; i++) { const one = fitAt(points, from + wide * i); if (one && (!best || one.off < best.off)) best = one; }
    if (!best) return null;
    [from, to] = [best.top - wide, best.top + wide];
  }
  return best;
}

function arcAt(points: readonly Point[], smooth: readonly number[], apex: number, noise: number): Arc | null {
  const still = noise * 1.5;
  // Down both sides of the top, for as long as it goes down.
  let from = apex;
  while (from > 0 && at(smooth, from - 1) < at(smooth, from) - (at(smooth, apex) - at(smooth, from) > still * 4 ? still : -still)) from--;
  let to = apex;
  while (to < points.length - 1 && at(smooth, to + 1) < at(smooth, to) - (at(smooth, apex) - at(smooth, to) > still * 4 ? still : -still)) to++;
  if (apex - from < 3 || to - apex < 3) return null;
  // Smoothing starts a jump one picture too early, on the ground, which is where its height is measured from.
  const ground = median(points.slice(Math.max(0, from - 1), from + 1).map(({ y }) => y));

  // The ground is reached between two pictures, and noise can add one more. Those points are not part of the fall.
  const pace = (i: number) => Math.abs(at(points, i).y - at(points, i - 1).y) / Math.max(1e-6, at(points, i).t - at(points, i - 1).t);
  while (to - apex > 4 && pace(to) < pace(to - 1) * 0.8) to--;
  while (apex - from > 4 && pace(from + 1) < pace(from + 2) * 0.8) from++;

  // A fall that stops getting faster has a limit. The gravity is read before it is reached.
  const falling = points.slice(apex + 1, to + 1);
  const speeds = falling.slice(1).map((point, i) => (at(falling, i).y - point.y) / Math.max(1e-6, point.t - at(falling, i).t));
  const last = speeds.slice(-4);
  const fastest = median(last);
  const early = speeds.slice(-8, -4);
  const limited = speeds.length >= 10 && early.length === 4 && last.every((speed) => Math.abs(speed - fastest) < fastest * 0.06) && median(early) > fastest * 0.93;
  const free = limited ? falling.filter((_, i) => (speeds[i] ?? Infinity) < fastest * 0.9) : falling;
  // The first and the last point can lie on the ground, before the jump or after it.
  const used = [...points.slice(from + 1, apex + 1), ...free];
  const curve = used.length < 6 ? null : fit(used);
  if (!curve) return null;
  const height = curve.peak - ground;
  if (height <= 0) return null;
  return { from, apex, to, height, riseMs: Math.sqrt(height / curve.rise) * 1000, fallMs: Math.sqrt(height / curve.fall) * 1000, maxFall: limited ? fastest : null, error: Math.sqrt(curve.off / used.length) / height };
}

export function findArcs(points: readonly Point[]): Arc[] {
  const jumps = points.slice(1).map((point, i) => Math.abs(point.y - at(points, i).y));
  const range = Math.max(...points.map(({ y }) => y)) - Math.min(...points.map(({ y }) => y));
  // Half of a recording is spent on the ground, where only the noise of the picture moves.
  const noise = Math.min(range * 0.01, median(jumps));
  // Noise makes small hills on the way. They are found on a smooth copy, and measured on the points as they are.
  const smooth = points.map((_, i) => { const near = points.slice(Math.max(0, i - 1), i + 2); return near.reduce((sum, { y }) => sum + y, 0) / near.length; });
  const arcs: Arc[] = [];
  for (let i = 1; i < points.length - 1; i++) {
    if (at(smooth, i) < at(smooth, i - 1) || at(smooth, i) <= at(smooth, i + 1)) continue;
    const arc = arcAt(points, smooth, i, noise);
    if (!arc || arc.height < range * 0.12 || arc.error > 0.06) continue;
    const before = arcs.at(-1);
    if (before && arc.from < before.to - 2) { if (arc.to - arc.from > before.to - before.from) arcs[arcs.length - 1] = arc; } else arcs.push(arc);
  }
  return arcs;
}

/** From standing to the top speed and back, read on the ground. */
function measureRun(points: readonly Point[], arcs: readonly Arc[], unit: number): Measured["run"] {
  const inAir = (i: number) => arcs.some(({ from, to }) => i > from && i < to);
  const span = 2;
  const speed = points.map((_, i) => { const [a, b] = [at(points, Math.max(0, i - span)), at(points, Math.min(points.length - 1, i + span))]; return Math.abs(b.x - a.x) / Math.max(1e-6, b.t - a.t); });
  const ground = speed.filter((_, i) => !inAir(i));
  const top = part(ground.filter((value) => value > part(ground, 0.98) * 0.5), 0.6);
  if (!(top > unit * 0.4)) return null;
  const starts: number[] = [];
  const stops: number[] = [];
  const cross = (i: number, level: number) => { const [a, b] = [at(speed, i - 1), at(speed, i)]; return at(points, i - 1).t + ((level - a) / (b - a || 1)) * (at(points, i).t - at(points, i - 1).t); };
  let low: number | null = null;
  let high: number | null = null;
  for (let i = 1; i < speed.length; i++) {
    const [a, b] = [at(speed, i - 1), at(speed, i)];
    if (inAir(i)) { low = high = null; continue; }
    if (a < top * 0.2 && b >= top * 0.2) low = cross(i, top * 0.2);
    if (a < top * 0.8 && b >= top * 0.8 && low !== null) { starts.push((cross(i, top * 0.8) - low) / 0.6); low = null; }
    if (a > top * 0.8 && b <= top * 0.8) high = cross(i, top * 0.8);
    if (a > top * 0.2 && b <= top * 0.2 && high !== null) { stops.push((cross(i, top * 0.2) - high) / 0.6); high = null; }
  }
  // Speeds are read over a few pictures, which makes a start look longer than it is.
  const blur = span * 2 * median(points.slice(1).map((point, i) => point.t - at(points, i).t));
  const clean = (values: number[]) => (values.length ? Math.max(0, Math.sqrt(Math.max(0, median(values) ** 2 - (blur * 0.9) ** 2))) * 1000 : null);
  return { speed: top / unit, startMs: clean(starts), stopMs: clean(stops) };
}

function measureSquash(points: readonly Point[], arcs: readonly Arc[], unit: number): Measured["squash"] {
  if (points.some(({ h }) => h === null)) return null;
  const heights = points.map(({ h }) => (h ?? unit) / unit);
  const near = (i: number, ms: number) => heights.filter((_, k) => k >= i && at(points, k).t <= at(points, i).t + ms / 1000);
  const land = arcs.map(({ to }) => 1 - Math.min(...near(to, 120)));
  const leave = arcs.map(({ from }) => Math.max(...near(from, 160)) - 1);
  const [a, b] = [median(land), median(leave)];
  // Less than a twentieth is as likely to be the edge of the picture as a drawing.
  return a < 0.05 && b < 0.05 ? null : { land: Math.min(0.7, Math.max(0, a)), leave: Math.min(0.7, Math.max(0, b)) };
}

/** Reads the feel of a character. Null when nothing in the path looks like a jump. */
export function measureFeel(given: readonly Point[]): Measured | null {
  if (given.length < 12) return null;
  const points = upright(given);
  const arcs = findArcs(points);
  const tallest = Math.max(0, ...arcs.map(({ height }) => height));
  // The half that lies closest to a clean curve speaks for all of them.
  const whole = arcs.filter(({ height }) => height > tallest * 0.93).sort((a, b) => a.error - b.error);
  const full = whole.slice(0, Math.ceil(whole.length / 2));
  if (!full.length) return null;
  const sizes = points.flatMap(({ h }) => (h === null || h <= 0 ? [] : [h]));
  const sized = sizes.length > points.length / 2;
  const height = median(full.map((arc) => arc.height));
  const unit = sized ? median(sizes) : height / 2.5;
  const lowest = Math.min(...arcs.map((arc) => arc.height)) / height;
  const limits = arcs.flatMap(({ maxFall }) => (maxFall === null ? [] : [maxFall]));
  return {
    arcs, unit, sized,
    height: height / unit, riseMs: median(full.map(({ riseMs }) => riseMs)), fallMs: median(full.map(({ fallMs }) => fallMs)),
    shortest: lowest < 0.88 ? lowest : null, maxFall: limits.length ? median(limits) / unit : null,
    run: measureRun(points, arcs, unit), squash: sized ? measureSquash(points, arcs, unit) : null,
  };
}
