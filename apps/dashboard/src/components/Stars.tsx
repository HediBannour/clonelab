import { useEffect, useState } from "react";
import { site } from "../site.ts";
import { StarIcon } from "./icons.tsx";

const KEY = `clonelab:stars:${site.githubRepo}`;
const HALF_HOUR = 30 * 60 * 1000;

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

/** Shows a number only when GitHub gave one. Without a repository in the settings, it says Star and nothing else. */
export function Stars() {
  const [stars, setStars] = useState<number | null>(null);
  const [told, setTold] = useState(false);
  useEffect(() => {
    if (site.githubRepo) countStars().then(setStars, () => undefined);
  }, []);
  // 1.2K and not 1,234: the smallest phones have no room for more.
  const label = stars === null ? "Star" : new Intl.NumberFormat("en", { notation: "compact" }).format(stars);
  if (!site.githubRepo) {
    return <button type="button" className="button" onClick={() => setTold(true)}><StarIcon /><span aria-live="polite">{told ? "Repository coming soon" : <><span className="wide">GitHub </span>Star</>}</span></button>;
  }
  return <a className="button" href={`https://github.com/${site.githubRepo}`} aria-label={stars === null ? "Star CloneLab on GitHub" : `${stars.toLocaleString("en")} stars on GitHub`}><StarIcon /><span className="wide">GitHub</span> {label}</a>;
}
