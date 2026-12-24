import type { ComponentSpec, TunedFile } from "@clonelab/core";
import type { Tune } from "@clonelab/core/light";
import { useEffect, useState } from "react";
import type { Stack } from "./site.ts";

/** The generators are heavy, so they are only fetched by someone who changes a curve. */
const core = () => import("./gallery-core.ts");

export const tunedFiles = async (spec: ComponentSpec, tune: Tune, stack: Stack): Promise<TunedFile[]> => (await core()).tuneCode(spec, tune, stack);
export const tunedSpec = async (spec: ComponentSpec, tune: Tune): Promise<ComponentSpec> => (await core()).tuneSpec(spec, tune);

/** The code with the curve that is being shaped, or null while there is none. */
export function useTuned(spec: ComponentSpec, tune: Tune | null, stack: Stack): TunedFile[] | null {
  const [found, setFound] = useState<{ stack: Stack; files: TunedFile[] } | null>(null);
  useEffect(() => {
    if (!tune) return;
    let current = true;
    const timer = setTimeout(() => void tunedFiles(spec, tune, stack).then((files) => { if (current) setFound({ stack, files }); }, () => undefined), 90);
    return () => { current = false; clearTimeout(timer); };
  }, [spec, tune, stack]);
  return tune && found?.stack === stack ? found.files : null;
}
