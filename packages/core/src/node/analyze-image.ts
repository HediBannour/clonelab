import { detectPattern } from "../detect.ts";
import type { Analysis } from "../schema.ts";
import { CLEAN_ROOM_NOTICE } from "../defaults.ts";
import { emptyMotion, SCHEMA_VERSION } from "../schema.ts";
import { loadImage, readImage } from "./image.ts";
import { newId } from "./store.ts";

export async function analyzeImage(input: string): Promise<Analysis> {
  const { bitmap, name, path } = await loadImage(input);
  const { tokens, sections } = readImage(bitmap);
  const motion = emptyMotion();
  return {
    schemaVersion: SCHEMA_VERSION,
    id: newId("image", name),
    createdAt: new Date().toISOString(),
    notice: CLEAN_ROOM_NOTICE,
    source: { type: "image", label: name.slice(0, 200), location: path, width: bitmap.width, height: bitmap.height },
    mode: "full",
    warnings: [
      "A picture has no states and no motion. Look at it for meaning, and use these measurements for colour, spacing and structure.",
      ...(sections.length ? [] : ["No separate blocks were found. A tighter crop around the component usually helps."]),
    ],
    sections,
    tokens,
    states: [],
    graph: null,
    accessibility: null,
    motion,
    pattern: detectPattern("image", { sections, tokens, states: [], motion }),
  };
}
