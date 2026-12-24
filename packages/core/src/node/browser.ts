import { existsSync } from "node:fs";
import type { Browser, BrowserType, LaunchOptions } from "playwright-core";

export interface OpenBrowser { browser: Browser; label: string; /** False when this computer does not let the browser isolate pages from the system. */ sandboxed: boolean }
export interface NoBrowser { browser: null; reason: string; hint: string }

const ARGS = [
  // Letters smoothed in colour would add colours that the page does not have.
  "--disable-lcd-text",
  // WebRTC talks to any address over UDP and ignores the proxy, which is where private addresses are refused.
  // The option was renamed: current versions read the first one, older ones the second one.
  "--webrtc-ip-handling-policy=disable_non_proxied_udp",
  "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
];

/**
 * For pages that must not reach anything. Requests are refused in the page as well, but WebRTC does not make requests:
 * it only obeys the proxy, and nothing answers at this one.
 */
export const CUT_OFF: LaunchOptions = { proxy: { server: "http://127.0.0.1:1" } };

/** Closes a browser when the work is done, or after a while whatever the page does. Only this browser, and only once. */
export function closing(browser: Browser | null, budgetMs: number): { late: () => boolean; close: () => Promise<void> } {
  let late = false;
  let closed: Promise<void> | null = null;
  // The second caller waits for the first one: the folder of the browser is only gone at the end.
  const close = () => (closed ??= browser?.close().catch(() => undefined) ?? Promise.resolve());
  const clock = setTimeout(() => { late = true; void close(); }, budgetMs);
  return { late: () => late, close: () => { clearTimeout(clock); return close(); } };
}

async function loadPlaywright(): Promise<{ chromium: BrowserType; version: string } | null> {
  try {
    const module = await import("playwright-core");
    const chromium = module.chromium ?? (module as unknown as { default: { chromium: BrowserType } }).default.chromium;
    return { chromium, version: "1.66.1" };
  } catch {
    return null;
  }
}

/** The browsers this program started and has not closed yet, or is still starting. Never those of anybody else. */
const started = new Set<Promise<Browser>>();
export async function closeBrowsers(): Promise<void> {
  await Promise.all([...started].map((launch) => launch.then((browser) => browser.close()).catch(() => undefined)));
}

/** Uses a browser that is already on the machine. Nothing is ever downloaded without being asked for. */
export async function openBrowser(options: LaunchOptions = {}, env: NodeJS.ProcessEnv = process.env): Promise<OpenBrowser | NoBrowser> {
  if (env.CLONELAB_NO_BROWSER) return { browser: null, reason: "The browser is turned off by CLONELAB_NO_BROWSER.", hint: "Unset CLONELAB_NO_BROWSER to turn it on again." };
  const playwright = await loadPlaywright();
  if (!playwright) return { browser: null, reason: "Playwright is not installed.", hint: "npm install playwright-core" };
  const { chromium, version } = playwright;

  const custom = env.CLONELAB_BROWSER_PATH;
  const candidates: { label: string; options: LaunchOptions }[] = custom
    ? [{ label: "CLONELAB_BROWSER_PATH", options: { executablePath: custom } }]
    : [
        ...(existsSync(chromium.executablePath()) ? [{ label: "Playwright Chromium", options: {} }] : []),
        { label: "Google Chrome", options: { channel: "chrome" } },
        { label: "Microsoft Edge", options: { channel: "msedge" } },
      ];

  // Playwright turns the sandbox of the browser off unless asked. Unknown pages are opened here, so it is asked for.
  // Some containers do not allow it: only then is the browser started without, and doctor says so.
  for (const sandboxed of [true, false]) {
    for (const candidate of candidates) {
      try {
        const launch = chromium.launch({ headless: true, timeout: 20_000, chromiumSandbox: sandboxed, args: ARGS, ...options, ...candidate.options });
        started.add(launch);
        const browser = await launch.catch((error: unknown) => { started.delete(launch); throw error; });
        browser.once("disconnected", () => started.delete(launch));
        return { browser, label: `${candidate.label} ${browser.version()}`, sandboxed };
      } catch {
        // Not installed, or not usable: try the next one.
      }
    }
  }
  return {
    browser: null,
    reason: custom ? "The browser at CLONELAB_BROWSER_PATH did not start." : "No Chrome, Edge or Chromium was found.",
    hint: `Install Google Chrome, or run: npx playwright-core@${version} install chromium`,
  };
}
