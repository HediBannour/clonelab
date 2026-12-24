import { CARD, cardSvg, type ComponentSpec, type Tune } from "@clonelab/core/light";
import mona from "@fontsource-variable/mona-sans/files/mona-sans-latin-wdth-normal.woff2?url";
import { useState } from "react";
import { tunedSpec } from "../tuned.ts";
import { ImageIcon } from "./icons.tsx";

const asData = (blob: Blob) => new Promise<string>((done, failed) => {
  const reader = new FileReader();
  reader.onload = () => done(String(reader.result));
  reader.onerror = () => failed(new Error("The typeface could not be read."));
  reader.readAsDataURL(blob);
});

/** Draws the card in this browser. Nothing is sent, and it is made from the numbers only, so no screenshot can be in it. */
async function draw(title: string, spec: ComponentSpec, score: number | null): Promise<Blob> {
  // A drawing cannot use the typefaces of the page. It has to carry its own.
  const face = await asData(await (await fetch(mona)).blob());
  const css = `@font-face { font-family: Card; src: url(${face}) format("woff2"); font-weight: 200 900; font-stretch: 75% 125%; }`;
  const image = new Image();
  image.src = `data:image/svg+xml,${encodeURIComponent(cardSvg({ title, spec, score, font: "Card, sans-serif", css }))}`;
  await image.decode();
  const canvas = Object.assign(document.createElement("canvas"), CARD);
  canvas.getContext("2d")?.drawImage(image, 0, 0);
  return new Promise((done, failed) => canvas.toBlob((blob) => { if (blob) done(blob); else failed(new Error("The card could not be drawn.")); }, "image/png"));
}

interface Props { title: string; name: string; spec: ComponentSpec; score: number | null; tune: Tune | null }

/** A picture for a post. Its score belongs to the code as it was checked, so another curve has none. */
export function SaveCard({ title, name, spec, score, tune }: Props) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  const save = async () => {
    try {
      const link = document.createElement("a");
      link.href = URL.createObjectURL(await draw(title, tune ? await tunedSpec(spec, tune) : spec, tune ? null : score));
      link.download = `clonelab-${name}.png`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
      setState("done");
    } catch {
      setState("failed");
    }
    setTimeout(() => setState("idle"), 1800);
  };
  return <button type="button" className="button" onClick={() => void save()}><ImageIcon /><span aria-live="polite">{state === "idle" ? "Save card" : state === "done" ? "Saved" : "Could not save"}</span></button>;
}
