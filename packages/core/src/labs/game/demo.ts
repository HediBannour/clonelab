/**
 * The path of an invented character, "Pip", as a game would write it down 60 times a second. It is drawn with formulas
 * that have nothing to do with the generated game, so reading it back and playing it are a real test.
 */
const PIP = { size: 40, height: 2.8, rise: 0.36, fall: 0.27, short: 0.42, run: 7.5, start: 0.1, stop: 0.08, squash: 0.22, stretch: 0.12 };

export function demoTrace(): string {
  const { size, height, rise, fall, short, run, start, stop, squash, stretch } = PIP;
  const jumps = [{ at: 0.9, share: 1 }, { at: 2.6, share: 1 }, { at: 4.1, share: short }, { at: 5.6, share: 1 }].map(({ at, share }) => ({ at, high: height * share, up: rise * Math.sqrt(share), down: fall * Math.sqrt(share) }));
  const runs = [{ from: 0.5, to: 1.9, way: 1 }, { from: 2.3, to: 3.7, way: -1 }, { from: 5.2, to: 6.6, way: 1 }];
  const ramp = (t: number) => Math.min(1, Math.max(0, t));
  let [x, chance] = [4, 11];
  const wobble = () => { chance = (chance * 16_807) % 2_147_483_647; return (chance / 2_147_483_647 - 0.5) * 0.5; };
  const trace = Array.from({ length: 60 * 7.4 }, (_, i) => {
    const t = i / 60;
    // Up to speed in a straight line, and down again.
    for (const { from, to, way } of runs) x += way * run * (t < to ? ramp((t - from) / start) : ramp(1 - (t - to) / stop)) * (t >= from && t <= to + stop ? 1 / 60 : 0);
    let [up, tall] = [0, 1];
    for (const { at, high, up: rising, down } of jumps) {
      const since = t - at;
      if (since >= 0 && since < rising) up = high * (1 - ((rising - since) / rising) ** 2);
      else if (since >= rising && since < rising + down) up = high * (1 - ((since - rising) / down) ** 2);
      if (since >= 0 && since < 0.12) tall = 1 + stretch * (1 - since / 0.12);
      const after = since - rising - down;
      if (after >= 0 && after < 0.16) tall = 1 - squash * (high / height) ** 0.5 * (1 - after / 0.16);
    }
    return { t: Number(t.toFixed(4)), x: Number((80 + x * size + wobble()).toFixed(2)), y: Number((420 - up * size + wobble()).toFixed(2)), h: Number((size * tall + wobble()).toFixed(2)) };
  });
  return `${JSON.stringify({ about: "The feet and the height of Pip, in pixels. Pip was invented for CloneLab.", trace })}\n`;
}
