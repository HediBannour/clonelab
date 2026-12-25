import { useEffect, useRef, useState } from "react";
import { site } from "../site.ts";
import { StarIcon } from "./icons.tsx";

const REPO = `https://github.com/${site.githubRepo}`;
const KEY = `clonelab:stars:${site.githubRepo}`;
const VISITED = `clonelab:visited:${site.githubRepo}`;
const COPIED = "clonelab:copied";
const HALF_HOUR = 30 * 60 * 1000;
const SIX_SECONDS = 6000;

async function countStars(): Promise<number | null> {
  try {
    const known = JSON.parse(localStorage.getItem(KEY) ?? "null") as { at: number; stars: number } | null;
    if (known && Date.now() - known.at < HALF_HOUR && Number.isInteger(known.stars)) return known.stars;
  } catch {
    // Storage is off or was changed by hand: ask again.
  }
  const response = await fetch(`https://api.github.com/repos/${site.githubRepo}`, { headers: { accept: "application/vnd.github+json" } });
  const { stargazers_count: stars } = (response.ok ? await response.json() : {}) as { stargazers_count?: unknown };
  if (typeof stars !== "number") return null;
  try { localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), stars })); } catch { /* Counting still works without storage. */ }
  return stars;
}

/** The number is shown in two places, and GitHub is asked once. */
let counting: Promise<number | null> | undefined;
function useStars(): number | null {
  const [stars, setStars] = useState<number | null>(null);
  useEffect(() => {
    if (site.githubRepo) (counting ??= countStars()).then(setStars, () => undefined);
  }, []);
  return stars;
}

// 1.2K and not 1,234: the smallest phones have no room for more.
const short = (stars: number) => new Intl.NumberFormat("en", { notation: "compact" }).format(stars);
const inFull = (stars: number) => `${stars.toLocaleString("en")} ${stars === 1 ? "star" : "stars"}`;

/** Somebody who went to the repository has seen the button there. They are not asked again. */
const remember = () => { try { localStorage.setItem(VISITED, "1"); } catch { /* They may be asked once more. */ } };
const hasVisited = () => { try { return localStorage.getItem(VISITED) !== null; } catch { return false; } };

/** Shows a number only when GitHub gave one. Without a repository in the settings, it says Star and nothing else. */
export function Stars() {
  const stars = useStars();
  const [told, setTold] = useState(false);
  if (!site.githubRepo) {
    return <button type="button" className="button" onClick={() => setTold(true)}><StarIcon /><span aria-live="polite">{told ? "Repository coming soon" : <><span className="wide">GitHub </span>Star</>}</span></button>;
  }
  return <a className="button" href={REPO} onClick={remember} aria-label={stars === null ? "Star CloneLab on GitHub" : `${inFull(stars)} on GitHub`}><StarIcon /><span className="wide">GitHub</span> {stars === null ? "Star" : short(stars)}</a>;
}

/** One line above the footer. */
export function StarBand() {
  const stars = useStars();
  if (!site.githubRepo) return null;
  return (
    <aside className="band" aria-label="Support CloneLab">
      <p>CloneLab is free and open source. <span>If it saves you time, a star helps other people find it.</span></p>
      <a className="button" href={REPO} onClick={remember} aria-label={stars === null ? undefined : `Star on GitHub, ${inFull(stars)} so far`}><StarIcon />Star on GitHub{stars !== null && <span className="count">{short(stars)}</span>}</a>
    </aside>
  );
}

/** To call once code or a prompt is in the clipboard: that is when CloneLab has just been useful. */
export const tellCopied = () => dispatchEvent(new Event(COPIED));

/** Asks once per page, after a copy. It takes no focus, covers nothing for long, and waits while somebody points at it. */
export function StarNote() {
  const [shown, setShown] = useState(false);
  const asked = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const wait = () => clearTimeout(timer.current);
  const leaveSoon = () => { wait(); timer.current = setTimeout(() => setShown(false), SIX_SECONDS); };
  useEffect(() => {
    const ask = () => {
      if (asked.current || !site.githubRepo || hasVisited()) return;
      asked.current = true;
      setShown(true);
      timer.current = setTimeout(() => setShown(false), SIX_SECONDS);
    };
    addEventListener(COPIED, ask);
    return () => { removeEventListener(COPIED, ask); clearTimeout(timer.current); };
  }, []);
  // The button already says "Copied" to a screen reader. A new tab, so that a curve being shaped is not lost.
  return (
    <div className="note" role="status">
      {shown && <p onPointerEnter={wait} onPointerLeave={leaveSoon} onFocus={wait} onBlur={leaveSoon}><span aria-hidden="true">Copied — </span>if CloneLab helps, <a href={REPO} target="_blank" rel="noopener noreferrer" onClick={() => { remember(); setShown(false); }}>a star on GitHub</a> keeps it going</p>}
    </div>
  );
}
