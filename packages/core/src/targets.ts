import type { Target } from "./schema.ts";

export interface Licence { name: string; url: string; note: string }

const MIT: Licence = { name: "MIT", url: "https://opensource.org/license/mit", note: "MIT, 100 % open source." };

/**
 * One place for what can be generated and under which terms. The generated code is always original and MIT.
 * GSAP is the exception to know about: the code imports a library that has its own licence.
 */
export const TARGET_INFO: Record<Target, { label: string; needs: string; licence: Licence }> = {
  css: { label: "CSS", needs: "One HTML file, nothing to install.", licence: MIT },
  "react-tailwind": { label: "React + Tailwind", needs: "Needs React and Tailwind CSS 4.", licence: MIT },
  motion: { label: "Motion", needs: "Needs React, Tailwind CSS 4 and motion.", licence: MIT },
  gsap: {
    label: "GSAP",
    needs: "Needs React, Tailwind CSS 4, gsap and @gsap/react.",
    licence: {
      name: "GSAP standard licence",
      url: "https://gsap.com/community/standard-license/",
      note: "The generated code is MIT. GSAP itself is not: it is free, commercial use included, under its own standard licence.",
    },
  },
  vue: { label: "Vue", needs: "Needs Vue 3.5 or later.", licence: MIT },
  svelte: { label: "Svelte", needs: "Needs Svelte 5.29 or later.", licence: MIT },
  "single-file-html": { label: "Demo page", needs: "One HTML file with replay, slow motion and the curve. Open it with a double click.", licence: MIT },
  "tokens-json": { label: "Design tokens", needs: "W3C Design Tokens format, plus the same values as CSS variables.", licence: MIT },
};
