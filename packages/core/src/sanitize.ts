/**
 * Removes anything that could identify a person or a machine before a result leaves it.
 * Works on plain data, so the CLI and the public API run exactly the same rules.
 */
export type RemovalKind =
  | "local-path"
  | "email"
  | "secret"
  | "private-key"
  | "ip-address"
  | "url"
  | "sensitive-field";

export interface Removal { kind: RemovalKind; at: string; count: number }
export interface Sanitized<T> { value: T; removed: Removal[] }

/** Field names that are dropped whole, whatever they contain. */
const SENSITIVE_FIELD =
  /^(?:set-?cookies?|cookies?|(?:proxy-)?authorization|(?:x-)?(?:api|access|secret|private|client)[-_]?(?:key|token|secret)s?|(?:(?:access|refresh|id|session|csrf|xsrf|auth|bearer)[-_]?)?tokens?|pass(?:word|wd|phrase)?|secrets?|credentials?|headers?|session(?:[-_]?id)?|local[-_]?storage|cwd|home(?:[-_]?dir)?|user(?:[-_]?name)?|host(?:[-_]?name)?|location|absolute[-_]?path|file[-_]?path|referer|referrer|x-forwarded-for)$/i;

/** Fields whose name looks sensitive but that only carry design data here. */
const SAFE_FIELD = new Set(["tokens"]);

interface Rule { kind: RemovalKind; pattern: RegExp; replacement: string }

const RULES: Rule[] = [
  { kind: "private-key", pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, replacement: "[removed key]" },
  {
    kind: "secret",
    pattern: new RegExp(
      [
        String.raw`\bsk-[A-Za-z0-9_-]{16,}`,
        String.raw`\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{10,}`,
        String.raw`\bgh[pousr]_[A-Za-z0-9]{20,}`,
        String.raw`\bgithub_pat_[A-Za-z0-9_]{20,}`,
        String.raw`\bglpat-[A-Za-z0-9_-]{16,}`,
        String.raw`\bnpm_[A-Za-z0-9]{30,}`,
        String.raw`\bxox[abeoprs]-[A-Za-z0-9-]{10,}`,
        String.raw`\b(?:AKIA|ASIA)[A-Z0-9]{16}\b`,
        String.raw`\bAIza[A-Za-z0-9_-]{30,}`,
        String.raw`\bya29\.[A-Za-z0-9_-]{20,}`,
        String.raw`\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{5,}`,
      ].join("|"),
      "g",
    ),
    replacement: "[removed secret]",
  },
  { kind: "secret", pattern: /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/-]{12,}=*/g, replacement: "$1 [removed secret]" },
  {
    kind: "secret",
    pattern: /\b((?:api|access|secret|private|client|auth|session)[-_ ]?(?:key|token|secret|id)|password|passwd|token|secret)(["']?\s*[:=]\s*["']?)(?!\[removed)[A-Za-z0-9._~+/-]{12,}=*/gi,
    replacement: "$1$2[removed secret]",
  },
  { kind: "url", pattern: /\b[a-z][a-z0-9+.-]*:\/\/[^\s/@:"'<>]+:[^\s/@"'<>]+@/gi, replacement: "https://" },
  { kind: "local-path", pattern: /\bfile:\/\/[^\s"'<>)]+/gi, replacement: "[local path]" },
  { kind: "local-path", pattern: /(?<![\w.])(?:\/(?:home|Users|root|var|tmp|private|mnt|media|opt|srv|etc|Volumes|workspace|data)\/[^\s"'<>()`,;]+|~\/[^\s"'<>()`,;]+)/g, replacement: "[local path]" },
  { kind: "local-path", pattern: /\b[A-Za-z]:\\{1,2}(?:[^\s"'<>|\\]+\\{1,2})*[^\s"'<>|\\]*/g, replacement: "[local path]" },
  { kind: "local-path", pattern: /\\\\[A-Za-z0-9._-]+\\[^\s"'<>|]+/g, replacement: "[local path]" },
  { kind: "email", pattern: /(?<![\w.+-])[\w.+-]{1,64}@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,24}\b/g, replacement: "[removed email]" },
  { kind: "ip-address", pattern: /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])/g, replacement: "[removed address]" },
];

/** Addresses a published file may contain: standards and licence texts, nothing about the person. */
const ALLOWED_URL = /^https?:\/\/(?:www\.w3\.org\/|opensource\.org\/licenses?\/|gsap\.com\/community\/standard-license\/?$|example\.(?:com|org|net)(?:\/|$))/i;
const URL_PATTERN = /\bhttps?:\/\/[^\s"'<>`)\]]+/gi;

export function sanitizeText(input: string): { text: string; found: Map<RemovalKind, number> } {
  const found = new Map<RemovalKind, number>();
  const note = (kind: RemovalKind) => found.set(kind, (found.get(kind) ?? 0) + 1);
  let text = input;
  for (const { kind, pattern, replacement } of RULES) {
    text = text.replace(pattern, (...args: unknown[]) => {
      note(kind);
      return replacement.replace(/\$(\d)/g, (_, group: string) => String(args[Number(group)] ?? ""));
    });
  }
  text = text.replace(URL_PATTERN, (url) => {
    if (ALLOWED_URL.test(url)) return url;
    note("url");
    return "[removed link]";
  });
  return { text, found };
}

/** Deep copy of `input` with sensitive fields dropped and sensitive text replaced. */
export function sanitizeForPublish<T>(input: T): Sanitized<T> {
  const removed: Removal[] = [];
  const seen = new WeakSet<object>();

  const visit = (value: unknown, at: string): unknown => {
    if (typeof value === "string") {
      const { text, found } = sanitizeText(value);
      for (const [kind, count] of found) removed.push({ kind, at, count });
      return text;
    }
    if (value === null || typeof value !== "object") return typeof value === "function" || typeof value === "symbol" ? undefined : value;
    if (seen.has(value)) return undefined;
    seen.add(value);
    if (Array.isArray(value)) return value.map((item, i) => visit(item, `${at}[${i}]`));
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
      if (key === "__proto__") continue;
      const path = at ? `${at}.${key}` : key;
      if (SENSITIVE_FIELD.test(key) && !SAFE_FIELD.has(key)) {
        if (child !== undefined && child !== null && child !== "") removed.push({ kind: "sensitive-field", at: path, count: 1 });
        continue;
      }
      // A key can carry a path or an email just as well as a value can.
      const { text: safeKey, found } = sanitizeText(key);
      for (const [kind, count] of found) removed.push({ kind, at, count });
      out[safeKey] = visit(child, path);
    }
    return out;
  };

  return { value: visit(input, "") as T, removed };
}

/** True when a second pass would still find something. The API refuses such a payload. */
export function containsSensitive(input: unknown): boolean {
  return sanitizeForPublish(input).removed.length > 0;
}
