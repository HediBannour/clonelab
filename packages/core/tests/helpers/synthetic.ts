export { render, type Shape } from "../../src/node/demo.ts";

/** Progress of an animation that starts at `delay` and lasts `duration` seconds. */
export const play = (seconds: number, delay: number, duration: number, ease: (t: number) => number) => ease(Math.min(1, Math.max(0, (seconds - delay) / duration)));
