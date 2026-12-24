import { generateCode, specSchema, withRemote } from "../gallery-core.ts";

// Runs in a sandboxed frame without an origin. The parent sends settings, never code:
// they are validated again here, and the page is built from them.
const build = (event: MessageEvent) => {
  if (event.source !== parent) return;
  const spec = specSchema.safeParse((event.data as { spec?: unknown } | null)?.spec);
  const html = spec.success ? generateCode(spec.data, "css").files[0]?.content : undefined;
  // The curve editor talks to this frame as well. Its messages are not settings, so the wait goes on.
  if (!spec.success || !html) return;
  removeEventListener("message", build);
  document.open();
  document.write(withRemote(html, spec.data));
  document.close();
};
addEventListener("message", build);
parent.postMessage("ready", "*");
