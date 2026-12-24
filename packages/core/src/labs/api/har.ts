import * as z from "zod";

/** One call of a recording, in memory only. Its values are read to understand the interface and are never saved. */
export interface Exchange {
  /** Position in the recording, from 1. This is what the evidence points to. */
  n: number;
  startedMs: number;
  tookMs: number;
  method: string;
  host: string;
  path: string;
  query: [string, string][];
  requestHeaders: Map<string, string>;
  requestType: string;
  /** Parsed body, or undefined when there was none that can be read. */
  sent: unknown;
  status: number;
  headers: Map<string, string>;
  type: string;
  body: unknown;
  /** The lines of a text/event-stream or of newline-delimited JSON. */
  events: StreamEvent[] | null;
  frames: { out: boolean; data: unknown }[] | null;
  resource: string;
  sizeSent: number;
}
export interface StreamEvent { name: string | null; id: boolean; data: unknown; done: boolean }

const text = z.string().catch("");
const number = z.number().finite().catch(0);
const pairs = z.array(z.object({ name: text, value: text })).catch([]);
const entrySchema = z.object({
  startedDateTime: text,
  time: number,
  _resourceType: z.string().optional().catch(undefined),
  _webSocketMessages: z.array(z.object({ type: text, data: text })).optional().catch(undefined),
  request: z.object({
    method: text, url: text, headers: pairs,
    postData: z.object({ mimeType: text, text: text, params: pairs.optional() }).partial().optional().catch(undefined),
  }),
  response: z.object({
    status: number, headers: pairs,
    content: z.object({ mimeType: text, text: z.string().optional().catch(undefined), encoding: z.string().optional().catch(undefined) }).catch({ mimeType: "" }),
  }),
});
const harSchema = z.object({ log: z.object({ entries: z.array(z.unknown()).min(1).max(50_000) }) });

const json = (value: string): unknown => { try { return JSON.parse(value) as unknown; } catch { return undefined; } };
const plainType = (value: string) => (value.split(";")[0] ?? "").trim().toLowerCase();
const isJson = (type: string) => /(?:^|[/+])json$/.test(type) || type === "text/json";
const LONGEST = 5_000_000;

function decode({ text: body, encoding }: { text?: string | undefined; encoding?: string | undefined }): string | null {
  if (body === undefined || body.length > LONGEST) return null;
  if (encoding !== "base64") return body;
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(body), (letter) => letter.charCodeAt(0)));
  } catch {
    return null;
  }
}

/** Splits a stream into its events, in either of the two usual ways of writing one. */
export function readEvents(body: string, type: string): StreamEvent[] | null {
  if (type === "text/event-stream") {
    return body.replace(/\r\n?/g, "\n").split(/\n\n+/).slice(0, 20_000).flatMap((block): StreamEvent[] => {
      let name: string | null = null;
      let id = false;
      const data: string[] = [];
      for (const line of block.split("\n")) {
        const [, field = "", value = ""] = /^(event|data|id):? ?(.*)$/s.exec(line) ?? [];
        if (field === "event") name = value;
        if (field === "id") id = true;
        if (field === "data") data.push(value);
      }
      if (!data.length) return [];
      const whole = data.join("\n");
      return [{ name, id, data: json(whole) ?? whole, done: whole === "[DONE]" }];
    });
  }
  if (/ndjson|jsonl|jsonlines|json-seq/.test(type)) {
    return body.split("\n").slice(0, 20_000).flatMap((line) => { const data = json(line); return data === undefined ? [] : [{ name: null, id: false, data, done: false }]; });
  }
  return null;
}

const bodyOf = (type: string, value: string | null, params: { name: string; value: string }[] | undefined): unknown => {
  if (type === "application/x-www-form-urlencoded" || type === "multipart/form-data") return Object.fromEntries(params?.length ? params.map(({ name, value: one }) => [name, one]) : [...new URLSearchParams(type === "multipart/form-data" ? "" : value ?? "")]);
  if (!value) return undefined;
  return json(value) ?? (isJson(type) ? undefined : value);
};

/** Reads a HAR file, the format in which browsers save their network panel. Entries that make no sense are counted and left out. */
export function readHar(source: unknown): { exchanges: Exchange[]; broken: number } | null {
  const har = harSchema.safeParse(source);
  if (!har.success) return null;
  let broken = 0;
  const exchanges = har.data.log.entries.flatMap((raw, i): Exchange[] => {
    const entry = entrySchema.safeParse(raw);
    const address = entry.success && URL.canParse(entry.data.request.url) ? new URL(entry.data.request.url) : null;
    if (!entry.success || !address || !/^(?:https?|wss?):$/.test(address.protocol)) { broken++; return []; }
    const { request, response, startedDateTime, time, _resourceType, _webSocketMessages } = entry.data;
    const type = plainType(response.content.mimeType || (response.headers.find(({ name }) => name.toLowerCase() === "content-type")?.value ?? ""));
    const headers = (list: { name: string; value: string }[]) => new Map(list.map(({ name, value }) => [name.toLowerCase(), value]));
    const requestHeaders = headers(request.headers);
    const requestType = plainType(request.postData?.mimeType ?? requestHeaders.get("content-type") ?? "");
    const received = decode(response.content);
    const events = received ? readEvents(received, type) : null;
    return [{
      n: i + 1,
      startedMs: Date.parse(startedDateTime) || 0,
      tookMs: Math.max(0, time),
      method: request.method.toUpperCase(),
      host: address.host,
      path: address.pathname,
      query: [...address.searchParams].slice(0, 100),
      requestHeaders,
      requestType,
      sent: bodyOf(requestType, request.postData?.text ?? null, request.postData?.params),
      status: response.status,
      headers: headers(response.headers),
      type,
      body: events || !received ? undefined : isJson(type) || /^\s*[[{]/.test(received) ? json(received) : received,
      events,
      frames: _webSocketMessages?.map(({ type: way, data }) => ({ out: way === "send", data: json(data) ?? data })) ?? null,
      resource: _resourceType ?? "",
      sizeSent: request.postData?.text?.length ?? 0,
    }];
  });
  return { exchanges, broken };
}

const FILE = /\.(?:js|mjs|css|map|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|mp4|webm|mp3|wasm|html?)$/i;
const FILE_TYPE = /^(?:text\/(?:html|css|javascript)|application\/(?:javascript|x-javascript|wasm|font-\w+)|image\/|font\/|video\/|audio\/)/;
/** Addresses that only report what people do. They say nothing about the product. */
const MEASURING = /(?:^|[/._-])(?:analytics|telemetry|beacon|collect|pixel|rum|sentry|envelope|gtag|csp-report|cdn-cgi)(?:[/._-]|$)/i;
const PERHAPS = /(?:^|[/._-])(?:metrics|track(?:ing)?|events?|logs?|logging|heartbeat|ping|stats)(?:[/._-]|$)/i;

export type Purpose = "api" | "file" | "measuring" | "other";
export function purposeOf(one: Exchange): Purpose {
  if (one.frames) return "api";
  if (one.method === "OPTIONS" || !/^(?:GET|POST|PUT|PATCH|DELETE|HEAD)$/.test(one.method)) return "other";
  if (one.events) return "api";
  const structured = typeof one.body === "object" && one.body !== null;
  if (!structured && (FILE.test(one.path) || FILE_TYPE.test(one.type) || /^(?:document|stylesheet|script|image|font|media|manifest)$/.test(one.resource))) return "file";
  if (MEASURING.test(`${one.host}${one.path}`) || (one.method === "POST" && !structured && one.status < 300 && PERHAPS.test(one.path))) return "measuring";
  if (structured || typeof one.sent === "object" || /^(?:xhr|fetch|eventsource)$/.test(one.resource) || isJson(one.type)) return one.status === 0 ? "other" : "api";
  return "other";
}
