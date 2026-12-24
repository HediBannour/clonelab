import { TARGET_INFO } from "@clonelab/core/light";
import type { Stack } from "../site.ts";

/** The generated code is always MIT. The library it imports may not be, and GSAP is not. */
export function Licence({ stack, needs = false }: { stack: Stack; needs?: boolean }) {
  const { licence, needs: said } = TARGET_INFO[stack];
  return (
    <>
      {needs && `${said} `}
      {licence.name === "MIT" ? "MIT, 100 % open source." : <>{licence.note} <a href={licence.url} target="_blank" rel="noopener noreferrer">Read the GSAP licence</a></>}
    </>
  );
}
