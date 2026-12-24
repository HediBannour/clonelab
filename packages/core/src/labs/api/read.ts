import { Notebook, places } from "../../evidence.ts";
import { camel, pascal, plural, type Reading, singular } from "../lab.ts";
import { fieldName, formatOf, isDataKey, isObject, type Schema, schemaText, Shape, word } from "../shape.ts";
import { type Exchange, purposeOf } from "./har.ts";
import { type ApiSpec, apiSpecSchema, type Operation, type Page, type Resource, type Stream } from "./spec.ts";

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const SAFE_SEGMENT = /^[A-Za-z0-9_.~:@!,-]{1,60}$/;
const FIXED = /^(?:v\d+(?:\.\d+)?(?:alpha\d*|beta\d*)?|api|rest|me|self|current|latest|search|graphql|rpc|public|private|internal|new|all)$/i;
const ID_KEY = /^(?:_?id|uid|uuid|key|slug|handle|login|username|number|sha|code|name|cursor)$|(?:Id|ID|_id|Slug|_slug|Key|Uuid|_uuid|Number)$/;

/** An address, a number or a code: something that names one thing among many. */
export function isIdentifier(segment: string): boolean {
  if (/^\d+$/.test(segment) || formatOf(segment) !== null || segment.includes("@")) return true;
  if (/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(segment) || /^[0-9a-f]{12,}$/i.test(segment)) return true;
  if (/^[a-z]{2,10}_[A-Za-z0-9]{6,}$/.test(segment)) return true;
  return segment.length >= 16 && /\d/.test(segment) && /[A-Za-z]/.test(segment);
}

/** Every value of a message with the place where it stands. Lists do not add a step: "items.id". */
function* walk(value: unknown, at = "", depth = 0): Generator<{ at: string; key: string; value: string }> {
  if (depth > 6) return;
  if (Array.isArray(value)) { for (const item of value.slice(0, 200)) yield* walk(item, at, depth + 1); return; }
  if (!isRecord(value)) return;
  for (const [key, child] of Object.entries(value)) {
    if (isDataKey(key)) { yield* walk(child, at, depth + 1); continue; }
    const here = at ? `${at}.${key}` : key;
    if (typeof child === "string" || typeof child === "number") yield { at: here, key, value: String(child) };
    else yield* walk(child, here, depth + 1);
  }
}

const isPlace = (at: string) => at === "" || (at.split(".").length <= 4 && at.split(".").every((part) => /^[A-Za-z_$@][\w$:@-]{0,79}$/.test(part)));
const lookup = (value: unknown, at: string): unknown => (at ? at.split(".").reduce<unknown>((inside, key) => (isRecord(inside) && Object.hasOwn(inside, key) ? inside[key] : undefined), value) : value);

interface Call extends Exchange { template: string; values: { name: string; value: string }[] }

/** Turns /v1/projects/prj_8x2/runs into /v1/projects/{projectId}/runs. */
function templates(exchanges: Exchange[]): Call[] {
  const known = new Set<string>();
  for (const { body, sent } of exchanges) for (const source of [body, sent]) for (const { key, value } of walk(source)) if (ID_KEY.test(key) && value.length > 1) known.add(value);
  const decodeSegment = (segment: string) => { try { return decodeURIComponent(segment); } catch { return segment; } };

  const calls = exchanges.map((one): Call => {
    const values: Call["values"] = [];
    let before = "";
    const parts = one.path.split("/").filter(Boolean).slice(0, 24).map((raw) => {
      const [, stem = raw, verb = ""] = /^(.+)(:[a-zA-Z]+)$/.exec(raw) ?? [];
      const segment = decodeSegment(stem);
      const itself = isRecord(one.body) && [one.body, ...Object.values(one.body).filter(isRecord)].some((object) => Object.entries(object).some(([key, value]) => ID_KEY.test(key) && String(value) === segment));
      const varies = isIdentifier(segment) || !SAFE_SEGMENT.test(segment) || (before !== "" && !FIXED.test(segment) && (known.has(segment) || itself));
      if (!varies) { before = segment; return raw; }
      const base = camel(singular(before)).replace(/^[^a-z]+/, "") || "item";
      let name = `${base}Id`;
      for (let n = 2; values.some((value) => value.name === name); n++) name = `${base}Id${n}`;
      values.push({ name, value: segment });
      return `{${name}}${verb}`;
    });
    return { ...one, template: `/${parts.join("/")}`, values };
  });

  // Several names in the same place, with the same kind of answer, are one route with a parameter.
  const groups = new Map<string, { call: Call; index: number; segment: string }[]>();
  for (const call of calls) {
    const parts = call.template.split("/");
    parts.forEach((segment, index) => {
      const previous = parts[index - 1] ?? "";
      if (!segment || segment.startsWith("{") || FIXED.test(segment) || !/[^s]s$/i.test(previous) || previous.startsWith("{")) return;
      const key = `${call.method} ${parts.map((part, i) => (i === index ? "*" : part)).join("/")}`;
      groups.set(key, [...(groups.get(key) ?? []), { call, index, segment }]);
    });
  }
  for (const group of groups.values()) {
    if (new Set(group.map(({ segment }) => segment)).size < 3) continue;
    const looks = new Set(group.map(({ call }) => (isRecord(call.body) ? Object.keys(call.body).sort().join() : String(call.status))));
    if (looks.size > 1) continue;
    for (const { call, index, segment } of group) {
      const parts = call.template.split("/");
      if (parts[index] !== segment) continue;
      const name = `${camel(singular(parts[index - 1] ?? "item"))}Id`;
      if (call.values.some((value) => value.name === name)) continue;
      parts[index] = `{${name}}`;
      call.template = parts.join("/");
      call.values.push({ name, value: segment });
    }
  }
  return calls;
}

/** The host with the most structured answers is the product. Its neighbours under the same domain belong to it. */
function pickHosts(exchanges: Exchange[], wanted?: string): Set<string> {
  const score = new Map<string, number>();
  for (const one of exchanges) score.set(one.host, (score.get(one.host) ?? 0) + (typeof one.body === "object" || one.events ? 3 : 1));
  const [main = ""] = [...score].sort((a, b) => b[1] - a[1])[0] ?? [];
  const chosen = wanted ?? main;
  const family = (host: string) => (/^[\d.:[\]]+$/.test(host) ? host : host.replace(/:\d+$/, "").split(".").slice(-2).join("."));
  return new Set([...score.keys()].filter((host) => host === chosen || (!wanted && family(host) === family(chosen))));
}

const listIn = (body: unknown): { at: string; items: Json[] } | null => {
  if (Array.isArray(body)) return body.every(isRecord) ? { at: "", items: body } : null;
  if (!isRecord(body)) return null;
  const found = Object.entries(body).flatMap(([key, value]) => {
    if (isDataKey(key)) return [];
    if (Array.isArray(value)) return value.every(isRecord) ? [{ at: key, items: value as Json[] }] : [];
    if (!isRecord(value)) return [];
    return Object.entries(value).flatMap(([inner, list]) => (Array.isArray(list) && !isDataKey(inner) && list.every(isRecord) ? [{ at: `${key}.${inner}`, items: list as Json[] }] : []));
  });
  // The object of a single thing can hold a list as well. A thing has an id of its own, a list has not.
  if ("id" in body && !("object" in body && body.object === "list")) return null;
  return found.sort((a, b) => b.items.length - a.items.length)[0] ?? null;
};

const KEYS = ["id", "_id", "uuid", "uid", "slug", "key", "number", "handle", "login", "name"];
function objectIn(body: unknown, value?: string): { at: string; object: Json; key: string } | null {
  if (!isRecord(body)) return null;
  const places = [["", body] as const, ...Object.entries(body).flatMap(([key, child]) => (isRecord(child) && !isDataKey(key) ? [[key, child] as const] : []))];
  for (const [at, object] of value === undefined ? [] : places) {
    const key = Object.keys(object).find((name) => ID_KEY.test(name) && String(object[name]) === value);
    if (key) return { at, object, key };
  }
  for (const [at, object] of places) {
    const key = KEYS.slice(0, 4).find((name) => typeof object[name] === "string" || typeof object[name] === "number");
    if (key) return { at, object, key };
  }
  return null;
}

const CURSOR = /^(?:cursor|after|before|starting_?after|page_?token|next_?token|next_?cursor|continuation(?:_?token)?)$/i;
const NUMBER = /^(?:page|p|page_?(?:number|index))$/i;
const OFFSET = /^(?:offset|skip|start|from)$/i;
const SIZE = /^(?:limit|per_?page|page_?size|size|count|take|first|max_?results)$/i;
const NEXT = /^(?:next|next_?cursor|cursor|end_?cursor|next_?page(?:_?token)?|next_?token|continuation(?:_?token)?)$/i;
const MORE = /^(?:has_?more|has_?next(?:_?page)?|more)$/i;
const TOTAL = /^(?:total(?:_?(?:count|items|results))?|count)$/i;

function placeNamed(body: unknown, name: RegExp, avoid: string): string | null {
  if (!isRecord(body)) return null;
  for (const [key, value] of Object.entries(body)) if (name.test(key) && key !== avoid && !isRecord(value) && !Array.isArray(value)) return key;
  for (const [key, value] of Object.entries(body)) {
    if (!isRecord(value) || isDataKey(key)) continue;
    const inner = Object.keys(value).find((one) => name.test(one) && !isRecord(value[one]) && !Array.isArray(value[one]));
    if (inner) return `${key}.${inner}`;
  }
  return null;
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
const queryValue = (value: string): unknown => (/^-?\d{1,15}$/.test(value) ? Number(value) : /^-?\d+\.\d+$/.test(value) ? Number(value) : /^(?:true|false)$/.test(value) ? value === "true" : value);

function readPage(calls: Call[], at: string): { page: Page | null; followed: number[]; hint: string | null } {
  const lists = calls.flatMap((call) => { const found = listIn(call.body); return found ? [{ call, ...found }] : []; });
  const names = [...new Set(calls.flatMap(({ query }) => query.map(([name]) => name)))].filter((name) => fieldName.safeParse(name).success);
  const has = (test: RegExp) => names.find((name) => test.test(name)) ?? null;
  const place = (test: RegExp) => lists.map(({ call }) => placeNamed(call.body, test, at)).find((one) => one !== null) ?? null;
  const next = place(NEXT);
  const more = place(MORE);
  const size = has(SIZE);
  const cursor = has(CURSOR);
  const ask = cursor ?? has(NUMBER) ?? has(OFFSET);
  const asked = calls.flatMap(({ query }) => query.filter(([name]) => name === size).map(([, value]) => Number(value))).filter((value) => Number.isInteger(value) && value > 0);
  const largest = Math.min(10_000, Math.max(1, ...asked, ...lists.map(({ items }) => items.length)));
  if (!ask) return { page: null, followed: [], hint: next ?? more };
  const given = new Map<string, number>();
  const followed: number[] = [];
  for (const { call, items } of lists) {
    const value = call.query.find(([name]) => name === ask)?.[1];
    if (value !== undefined && given.has(value)) followed.push(given.get(value) ?? 0, call.n);
    if (next) given.set(String(lookup(call.body, next)), call.n);
    for (const key of KEYS) if (items.at(-1)?.[key] !== undefined && !next) given.set(String(items.at(-1)?.[key]), call.n);
  }
  return { page: { style: cursor ? "cursor" : NUMBER.test(ask) ? "page" : "offset", ask, size, next: cursor ? next : null, more, total: place(TOTAL), largest }, followed: [...new Set(followed)], hint: null };
}

function readStream(calls: Call[]): Stream | null {
  const runs = calls.flatMap(({ events }) => (events?.length ? [events] : []));
  if (!runs.length) return null;
  const all = runs.flat();
  const field = ["type", "event", "kind", "object"].find((name) => all.some(({ data }) => isRecord(data) && word.safeParse(data[name]).success)) ?? null;
  const lined = all.some(({ name }) => name !== null);
  const nameOf = ({ name, data }: (typeof all)[number]) => {
    const said = name ?? (field && isRecord(data) ? data[field] : null);
    return typeof said === "string" && word.safeParse(said).success && !isIdentifier(said) ? said : "message";
  };
  const shapes = new Map<string, { shape: Shape; line: boolean; seen: number }>();
  const order = new Map<string, [string, string]>();
  for (const run of runs) {
    let last = "";
    for (const event of run) {
      if (event.done) continue;
      const name = nameOf(event);
      if (shapes.size >= 40 && !shapes.has(name)) continue;
      const entry = shapes.get(name) ?? { shape: new Shape(), line: event.name !== null, seen: 0 };
      entry.shape.add(event.data);
      entry.seen++;
      shapes.set(name, entry);
      order.set(`${last}>${name}`, [last, name]);
      last = name;
    }
    if (last) order.set(`${last}>`, [last, ""]);
  }
  if (!shapes.size) return null;
  return {
    field: lined ? null : field,
    events: [...shapes].map(([name, { shape, line, seen }]) => ({ name, line, schema: shape.schema(), seen })),
    order: [...order.values()].slice(0, 200),
    doneMark: all.some(({ done }) => done),
    ids: all.some(({ id }) => id),
  };
}

const typeOf = ({ events, body, type }: Exchange): Operation["answers"][number]["type"] =>
  events ? "text/event-stream" : typeof body === "object" && body !== null ? "application/json" : body === undefined || body === "" ? "none" : /^text\//.test(type) || typeof body === "string" ? "text/plain" : "application/octet-stream";

/** Nothing here, not this way, never written. */
const ABSENT = new Set([404, 405, 501]);

/** Reads the calls of one product and writes down how its interface works. No value of a call is kept. */
export function readApi(exchanges: readonly Exchange[], options: { host?: string; label: string; broken?: number }): Reading<ApiSpec> | null {
  const notes = new Notebook();
  const sorted = [...exchanges].sort((a, b) => a.startedMs - b.startedMs || a.n - b.n);
  const purposes = new Map(sorted.map((one) => [one, purposeOf(one)]));
  const candidates = sorted.filter((one) => purposes.get(one) === "api");
  if (!candidates.length) return null;
  const hosts = pickHosts(candidates, options.host);
  const mine = candidates.filter(({ host }) => hosts.has(host));
  const calls = templates(mine.filter(({ frames }) => !frames));
  const sockets = templates(mine.filter(({ frames }) => frames));
  if (!calls.length && !sockets.length) return null;
  const count = (purpose: string) => [...purposes.values()].filter((one) => one === purpose).length;
  const elsewhere = candidates.length - mine.length;

  // GraphQL sends everything to one address. The name of the operation is what tells the calls apart.
  const graphql = (call: Call) => (call.method === "POST" && isRecord(call.sent) && typeof call.sent.query === "string" && word.safeParse(call.sent.operationName).success ? String(call.sent.operationName) : null);
  const groups = new Map<string, Call[]>();
  for (const call of calls) {
    const key = `${call.method} ${call.template} ${graphql(call) ?? ""}`;
    groups.set(key, [...(groups.get(key) ?? []), call]);
  }
  // An address that only ever says "not found" or "not this way" is not a route: somebody tried it, and nothing was there.
  const absent = [...groups].filter(([, group]) => group.every(({ status }) => ABSENT.has(status)));
  if (absent.length < groups.size) for (const [key, group] of absent) {
    const [{ method, template }] = group as [Call];
    const said = [...new Set(group.map(({ status }) => status))].join(", ");
    groups.delete(key);
    notes.claim(`There is no route at ${method} ${template}, or nothing was found there.`, notes.saw(`${group.length} ${group.length === 1 ? "call" : "calls"}, and never another answer than ${said}`, places("call", group.map(({ n }) => n))), { basis: "worked out" });
    notes.ask(`Does ${method} ${template} exist? It only answered ${said}, so it was not rebuilt.`, "Record it again with something that exists. If it is a mistake of the page, there is nothing to do.");
  }
  const paths = new Set([...groups.values()].flat().map(({ template }) => template));

  // --- Sign-in
  const bearer = calls.filter(({ requestHeaders }) => /^(?:bearer|token)\s/i.test(requestHeaders.get("authorization") ?? ""));
  const basic = calls.filter(({ requestHeaders }) => /^basic\s/i.test(requestHeaders.get("authorization") ?? ""));
  const keyHeader = ["x-api-key", "api-key", "x-auth-token", "x-access-token"].find((name) => calls.some(({ requestHeaders }) => requestHeaders.has(name))) ?? null;
  const cookies = calls.filter(({ requestHeaders }) => /sess|auth|token|sid|jwt|login/i.test((requestHeaders.get("cookie") ?? "").replace(/=[^;]*/g, "")));
  const refusals = calls.filter(({ status }) => status === 401);
  const withKey = keyHeader ? calls.filter(({ requestHeaders }) => requestHeaders.has(keyHeader)) : [];
  const [authKind, carriers, authHeader] = bearer.length ? ["bearer", bearer, "authorization"] as const : basic.length ? ["basic", basic, "authorization"] as const : keyHeader ? ["key", withKey, keyHeader] as const : cookies.length ? ["cookie", cookies, "cookie"] as const : [refusals.length || !calls.some(({ requestHeaders }) => requestHeaders.has("cookie") || requestHeaders.has("authorization")) ? "unknown" : "none", [] as Call[], null] as const;
  const signed = new Set<Call>(carriers);
  if (carriers.length) notes.claim(`Calls are signed with ${authKind === "cookie" ? "a session cookie" : authKind === "key" ? `a key in the header ${authHeader ?? ""}` : `the ${authKind} scheme in the authorization header`}.`, notes.saw(`${carriers.length} of ${calls.length} calls carry it. Its value was not kept.`, places("call", carriers.map(({ n }) => n))), { check: "Sign-in" });
  else notes.ask("How do people sign in?", "Browsers remove cookies and authorization headers when they save a recording. Choose the export that includes sensitive data, on your own account, and keep that file to yourself.");

  // --- Routes
  const ids = new Set<string>();
  const nameFor = (wanted: string) => { let name = wanted.slice(0, 70); for (let n = 2; ids.has(name); n++) name = `${wanted.slice(0, 70)}${n}`; ids.add(name); return name; };
  const resources = new Map<string, { path: string; shapes: Json[]; keys: string[]; ids: string[]; name: string; seen: number[] }>();
  const names = new Set<string>();
  const resourceAt = (path: string) => {
    const known = resources.get(path);
    if (known) return known;
    const literal = path.split("/").filter((part) => part && !part.startsWith("{"));
    const base = camel(literal.at(-1) ?? "items").replace(/^[^a-z]+/, "") || "items";
    let name = base;
    if (names.has(name)) name = `${camel(singular(literal.at(-2) ?? "other"))}${pascal(base)}`;
    for (let n = 2; names.has(name); n++) name = `${base}${n}`;
    names.add(name);
    const fresh = { path, shapes: [], keys: [], ids: [], name, seen: [] };
    resources.set(path, fresh);
    return fresh;
  };

  const operations = [...groups.values()].slice(0, 300).map((group): Operation => {
    const [first] = group as [Call];
    const { method, template } = first;
    const query = graphql(first);
    const good = group.filter(({ status }) => status >= 200 && status < 300);
    const parts = template.split("/").filter(Boolean);
    const last = parts.at(-1) ?? "";
    const onItem = /^\{[^}]+\}$/.test(last);
    const collection = `/${parts.slice(0, onItem ? -1 : undefined).join("/")}`;
    const stream = readStream(group);
    const lists = good.flatMap(({ body, n }) => { const found = listIn(body); return found ? [{ ...found, n }] : []; });
    const objects = good.flatMap(({ body, values, n }) => { const found = objectIn(body, onItem ? values.at(-1)?.value : undefined); return found ? [{ ...found, n }] : []; });
    const hasItems = [...paths].some((path) => path.startsWith(`${collection}/{`));
    const kind: Operation["kind"] = stream ? "stream" : query ? "graphql"
      : method === "GET" || method === "HEAD" ? (!onItem && lists.length ? "list" : "read")
      : method === "DELETE" ? "delete" : method === "PUT" ? "replace" : method === "PATCH" ? "update"
      : !onItem && /s$/i.test(last) && objects.length && (hasItems || good.some(({ status }) => status === 201) || group.length > 0) ? "create" : "action";

    // --- The things it works on
    let resource: ReturnType<typeof resourceAt> | null = null;
    if (!query && (kind === "list" || kind === "create" || (onItem && ["read", "update", "replace", "delete"].includes(kind)))) {
      const seen = kind === "list" ? lists.flatMap(({ items, n }) => items.map((object) => ({ object, n }))) : objects;
      if (seen.length || kind === "delete" || kind === "list") {
        resource = resourceAt(collection);
        for (const { object, n } of seen) {
          resource.shapes.push(object);
          resource.seen.push(n);
          const key = KEYS.find((name) => typeof object[name] === "string" || typeof object[name] === "number");
          if (key) { resource.keys.push(key); resource.ids.push(String(object[key])); }
        }
        // The key is the field that stands in the address, when both were seen together.
        if (onItem) for (const { key } of objects) resource.keys.push(key, key, key);
      }
    }
    const at = kind === "list" ? lists[0]?.at ?? "" : objects[0]?.at ?? "";
    const { page, followed, hint } = kind === "list" ? readPage(good, at) : { page: null, followed: [], hint: null };

    const noun = pascal(parts.filter((part) => !part.startsWith("{") && !FIXED.test(part)).at(-1)?.replace(/:.*$/, "") ?? parts.at(-1)?.replace(/[{}]/g, "") ?? "Root") || "Root";
    const owner = pascal(singular(parts.filter((part) => !part.startsWith("{") && !FIXED.test(part)).at(-2) ?? ""));
    const verb = /:([a-zA-Z]+)$/.exec(last)?.[1];
    const wanted = query ? camel(query) : verb ? `${camel(verb)}${singular(noun)}`
      : { list: `list${noun}`, read: `get${onItem ? singular(noun) : noun}`, create: `create${singular(noun)}`, update: `update${singular(noun)}`, replace: `replace${singular(noun)}`, delete: `delete${singular(noun)}`, action: `${camel(noun)}${owner}`, stream: `stream${owner}${noun}`, graphql: "" }[kind];
    const id = nameFor(/^[a-z][A-Za-z0-9]*$/.test(wanted) ? wanted : `call${pascal(wanted) || "Root"}`);

    // --- What goes in
    const queryNames = [...new Set(group.flatMap((call) => call.query.map(([name]) => name)))].filter((name) => fieldName.safeParse(name).success && !isDataKey(name)).slice(0, 40);
    const bodies = group.filter(({ sent, status }) => isRecord(sent) && status < 400).map(({ sent }) => sent as Json);
    const sentAll = bodies.length ? bodies : group.flatMap(({ sent }) => (isRecord(sent) ? [sent] : []));
    const requestType = group.map((call) => call.requestType).find(Boolean) ?? "";
    const form = requestType === "application/x-www-form-urlencoded" || requestType === "multipart/form-data";
    // The text of a GraphQL query belongs to whoever wrote it. Only the variables are described.
    const bodySchema = sentAll.reduce<Shape>((shape, sent) => shape.add(query ? { operationName: sent.operationName, variables: sent.variables ?? {} } : form ? Object.fromEntries(Object.entries(sent).map(([name, value]) => [name, typeof value === "string" ? queryValue(value) : value])) : sent), new Shape()).schema();

    const answers = [...new Set(group.map(({ status }) => status))].sort((a, b) => a - b).slice(0, 12).map((status): Operation["answers"][number] => {
      const same = group.filter((call) => call.status === status);
      const type = typeOf(same.find(({ body, events }) => body !== undefined || events) ?? (same[0] as Call));
      return { status: status || 200, type, schema: type === "application/json" ? same.reduce<Shape>((shape, { body }) => (typeof body === "object" ? shape.add(body) : shape), new Shape()).schema() : null, seen: same.length };
    });

    const route = `${method} ${template}${query ? ` (${query})` : ""}`;
    const seen = notes.saw(`${group.length} ${group.length === 1 ? "call" : "calls"}: ${answers.map(({ status, seen: n }) => `${status} ×${n}`).join(", ")}`, places("call", group.map(({ n }) => n)));
    const does = { list: `lists ${resource?.name ?? noun}`, read: "reads one", create: "creates one", update: "changes a part of one", replace: "replaces one", delete: "deletes one", action: "does something", stream: "sends events until it is done", graphql: "is one GraphQL operation" }[kind];
    notes.claim(`${route} ${does}, and answers ${answers.map(({ status }) => status).join(", ")}.`, seen, { check: "Routes" });
    const main = answers.find(({ status, schema }) => status < 300 && schema);
    if (main?.schema) notes.claim(`${id} answers ${schemaText(main.schema)}.`, notes.saw(`Shape of ${main.seen} ${main.seen === 1 ? "answer" : "answers"}`, places("call", good.map(({ n }) => n))), { check: "Shapes", basis: main.seen > 1 ? "seen" : "worked out" });
    if (!group.some(({ status }) => status < 400)) notes.ask(`What does ${id} answer when it works? It was only refused (${answers.map(({ status }) => status).join(", ")}).`, `Record ${route} once more, with a call that is accepted.`);
    if (page) {
      const how = `${id} is read in parts: ${page.ask} asks for the next one${page.next ? `, taken from ${page.next}` : ""}${page.size ? `, ${page.size} says how many` : ""}.`;
      notes.claim(how, notes.saw(followed.length ? "The value given by one answer was sent in the next call" : `The parameter ${page.ask} was sent`, places("call", followed.length ? followed : group.map(({ n }) => n))), { basis: followed.length ? "seen" : "worked out", check: "Pages" });
    } else if (hint) notes.ask(`${id} says that there is more (${hint}), but nobody asked for it. What is the name of the parameter?`, "Record again, and scroll or press Next until a second part is loaded.");
    if (stream) notes.claim(`${id} sends ${stream.events.map(({ name }) => name).join(", ")}${stream.doneMark ? ", then [DONE]" : ""}.`, notes.saw(`${stream.events.reduce((sum, event) => sum + event.seen, 0)} events in ${group.length === 1 ? "one stream" : `${group.length} streams`}, in ${stream.order.length} different steps`, places("call", group.map(({ n }) => n))), { check: "Streams" });

    return {
      id, method: method as Operation["method"], path: template, kind, graphql: query,
      params: [
        ...first.values.map(({ name }) => ({ name, in: "path" as const, required: true, seen: group.length, schema: group.reduce<Shape>((shape, call) => shape.add(queryValue(call.values.find((one) => one.name === name)?.value ?? "")), new Shape()).schema() })),
        ...queryNames.map((name) => {
          const values = group.flatMap((call) => call.query.filter(([one]) => one === name).map(([, value]) => queryValue(value)));
          return { name, in: "query" as const, required: false, seen: values.length, schema: values.reduce<Shape>((shape, value) => shape.add(value, name), new Shape()).schema() };
        }),
      ].map((param) => ({ ...param, schema: param.schema.type === undefined ? { type: "string" as const } : param.schema })),
      body: sentAll.length ? { type: form ? requestType : "application/json", schema: bodySchema } : null,
      answers, resource: resource?.name ?? null, at: isPlace(at) ? at : "", page, stream,
      signedIn: group.some((call) => signed.has(call)),
      calls: group.length,
      typicalMs: Math.round(median(group.map(({ tookMs }) => tookMs))),
    };
  });
  const operationOf = new Map([...groups.values()].slice(0, 300).flatMap((group, i) => group.map((call) => [call, operations[i] as Operation] as const)));

  // --- What one answer gives to the next call
  const links = new Map<string, ApiSpec["links"][number] & { at: number[] }>();
  const given = new Map<string, { call: Call; at: string }>();
  for (const call of calls) {
    const to = operationOf.get(call);
    const used = [
      ...call.values,
      ...[...walk(call.sent)].filter(({ key, value }) => ID_KEY.test(key) && isIdentifier(value)).map(({ at, value }) => ({ name: at, value })),
      ...call.query.filter(([name, value]) => isIdentifier(value) && name !== to?.page?.ask && ID_KEY.test(name)).map(([name, value]) => ({ name, value })),
    ];
    for (const { name, value } of used) {
      const origin = given.get(value);
      const from = origin && operationOf.get(origin.call);
      if (!origin || !from || !to || from.id === to.id || !isPlace(origin.at) || !fieldName.safeParse(name).success) continue;
      const key = `${from.id} ${origin.at} ${to.id} ${name}`;
      const link = links.get(key) ?? { from: from.id, field: origin.at, to: to.id, param: name, seen: 0, at: [] };
      link.seen++;
      link.at.push(origin.call.n, call.n);
      links.set(key, link);
    }
    // The first answer that shows a value is the one that made it known.
    if (call.status < 400) for (const { at, key, value } of walk(call.body)) if (ID_KEY.test(key) && value.length > 1 && !given.has(value)) given.set(value, { call, at });
  }
  for (const { from, field, to, param, at } of links.values()) notes.claim(`${field} of ${from} becomes ${param} of ${to}.`, notes.saw("The same value in an answer, then in a later call", places("call", at)), { check: "Links" });

  // --- Work that goes on after the answer
  const jobs: ApiSpec["jobs"] = [];
  for (const [call, operation] of operationOf) {
    if (operation.kind !== "read" || operation.method !== "GET" || jobs.some(({ watch }) => watch === operation.id)) continue;
    const group = calls.filter((one) => operationOf.get(one) === operation && isRecord(one.body));
    const field = [...walk(call.body)].find(({ key, value }) => /^(?:status|state|phase|stage)$/i.test(key) && word.safeParse(value).success)?.at;
    if (!field || !isPlace(field)) continue;
    const runs = Map.groupBy(group, ({ path }) => path);
    const order = new Map<string, [string, string]>();
    const gaps: number[] = [];
    const at: number[] = [];
    const states: string[] = [];
    for (const run of runs.values()) {
      let before: { state: string; call: Call } | null = null;
      for (const one of run) {
        const state = lookup(one.body, field);
        if (typeof state !== "string" || !word.safeParse(state).success) continue;
        if (!states.includes(state)) states.push(state);
        if (before) {
          gaps.push(one.startedMs - before.call.startedMs);
          if (before.state !== state) { order.set(`${before.state}>${state}`, [before.state, state]); at.push(before.call.n, one.n); }
        }
        before = { state, call: one };
      }
    }
    if (!order.size) continue;
    const start = [...links.values()].find(({ to, from }) => to === operation.id && ["create", "action"].includes(operations.find(({ id }) => id === from)?.kind ?? ""))?.from ?? null;
    const everyMs = Math.round(Math.min(600_000, median(gaps)));
    jobs.push({ start, watch: operation.id, field, states: states.slice(0, 16), order: [...order.values()], everyMs });
    notes.claim(`${start ? `${start} starts work that` : "Work"} is followed with ${operation.id}: ${[...order.values()].map(([a, b]) => `${a} → ${b}`).join(", ")}.`, notes.saw(`${field} changed between two calls, about every ${everyMs} ms`, places("call", at)), { check: "Jobs" });
  }

  // --- Mistakes
  const failed = calls.filter(({ status, body }) => status >= 400 && isRecord(body));
  const errorShape = failed.reduce<Shape>((shape, { body }) => shape.add(body), new Shape());
  const errorBody = failed.map(({ body }) => body)[0];
  const statuses = [...new Set(calls.map(({ status }) => status).filter((status) => status >= 400))].sort((a, b) => a - b);
  const errors: ApiSpec["errors"] = {
    schema: failed.length ? errorShape.schema() : null,
    message: placeNamed(errorBody, /^(?:message|detail|title|error_?description|msg|description)$/i, "") ?? (isRecord(errorBody) && typeof errorBody.error === "string" ? "error" : null),
    code: placeNamed(errorBody, /^(?:code|type|reason|error_?code)$/i, ""),
    statuses,
  };
  if (errors.schema) notes.claim(`Errors look like ${schemaText(errors.schema, 2)}.`, notes.saw(`${failed.length} refused ${failed.length === 1 ? "call" : "calls"}: ${statuses.join(", ")}`, places("call", failed.map(({ n }) => n))), { check: "Errors", basis: failed.length > 1 ? "seen" : "worked out" });
  else {
    notes.assume("Errors look like { error: { code, message } }.", "Errors");
    notes.ask("What does a refused call look like?", "Record a call that fails: an address that does not exist, or a form with a missing field.");
  }

  // --- Headers with a meaning
  const responseHeaders = new Set(calls.flatMap(({ headers }) => [...headers.keys()]));
  const limits = [...responseHeaders].filter((name) => /^(?:x-)?rate-?limit|^retry-after$/.test(name)).slice(0, 12);
  const requestHeader = (test: RegExp) => calls.flatMap(({ requestHeaders }) => [...requestHeaders.keys()]).find((name) => test.test(name)) ?? null;
  const headers = { limits, idempotency: requestHeader(/^(?:x-)?idempotency-key$/), etag: responseHeaders.has("etag"), csrf: requestHeader(/^x-(?:csrf|xsrf)-token$/) };
  const carrying = (name: string) => calls.filter((call) => call.headers.has(name) || call.requestHeaders.has(name)).map(({ n }) => n);
  if (limits.length) notes.claim(`The server says how much is left before it refuses (${limits.join(", ")}).`, notes.saw("Headers of the answers", places("call", carrying(limits[0] ?? ""))));
  else notes.ask("How many calls are allowed?", "No answer said it. Read the public documentation of the product.");
  if (headers.idempotency) notes.claim(`A call that creates something carries ${headers.idempotency}, so sending it twice counts once.`, notes.saw("Header of the calls", places("call", carrying(headers.idempotency))), { check: "Sent twice" });

  // The same things can be reached by two roads. They are one resource when an id seen on one was seen on the other.
  const merged = new Map<string, string>();
  const kept: (Omit<ReturnType<typeof resourceAt>, "path"> & { paths: string[]; word: string })[] = [];
  for (const { path, ...one } of [...resources.values()].sort((a, b) => a.path.length - b.path.length)) {
    const own = path.split("/").at(-1) ?? "";
    const known = new Set(one.ids);
    const same = kept.find(({ word, ids: others }) => word === own && (others.some((id) => known.has(id)) || !known.size));
    if (!same) { kept.push({ ...one, paths: [path], word: own }); continue; }
    merged.set(one.name, same.name);
    for (const [n, list] of [[one.keys, same.keys], [one.ids, same.ids]] as const) list.push(...n);
    same.seen.push(...one.seen);
    same.shapes.push(...one.shapes);
    same.paths.push(path);
  }
  for (const operation of operations) if (operation.resource) operation.resource = merged.get(operation.resource) ?? operation.resource;
  // The plain name goes to whoever is left once the doubles are gone.
  const plain = new Map(kept.map(({ name, word }) => [name, camel(word).replace(/^[^a-z]+/, "") || "items"]));
  for (const one of kept) {
    const wanted = plain.get(one.name) ?? one.name;
    if (wanted === one.name || kept.some(({ name }) => name === wanted)) continue;
    for (const operation of operations) if (operation.resource === one.name) operation.resource = wanted;
    one.name = wanted;
  }
  const found = kept.slice(0, 80).map(({ name, paths: where, shapes, keys, ids: all, seen }): Resource => {
    const shape = shapes.reduce((sum, object) => sum.add(object), new Shape());
    const often = Map.groupBy(keys, (key) => key);
    const key = [...often].sort((a, b) => b[1].length - a[1].length)[0]?.[0] ?? "id";
    const prefix = all.map((id) => /^([a-z]{2,10}_)[A-Za-z0-9]+$/.exec(id)?.[1] ?? "").reduce((a, b) => (a === b ? a : ""), /^([a-z]{2,10}_)/.exec(all[0] ?? "")?.[1] ?? "");
    const style = all.length && all.every((id) => /^\d+$/.test(id)) ? "number" as const : all.length && all.every((id) => formatOf(id) === "uuid") ? "uuid" as const : "text" as const;
    const schema: Schema = shape.count ? shape.schema() : { type: "object", properties: { [key]: { type: "string" } }, required: [key] };
    if (seen.length) notes.claim(`${pascal(singular(name))} is known by its ${key}${prefix ? `, which starts with ${prefix}` : ""}.`, notes.saw(`${all.length} examples`, places("call", seen)), { check: "Links", basis: "worked out" });
    return { name, type: pascal(singular(name)) || "Item", paths: where.slice(0, 12), key, ids: { style, prefix: style === "text" ? prefix : "" }, schema: isObject(schema) ? schema : { type: "object", properties: { [key]: { type: "string" } }, required: [key] } };
  });

  const socketSpecs = [...Map.groupBy(sockets, ({ template }) => template)].slice(0, 20).map(([path, group]) => {
    const kinds = (out: boolean) => [...new Set(group.flatMap(({ frames }) => (frames ?? []).filter((frame) => frame.out === out).map(({ data }) => (isRecord(data) ? ["type", "event", "op", "kind"].map((name) => data[name]).find((value) => word.safeParse(value).success) : null)).filter((value): value is string => typeof value === "string" && !isIdentifier(value))))].slice(0, 40);
    const messages = group.reduce((sum, { frames }) => sum + (frames?.length ?? 0), 0);
    notes.claim(`${path} is a WebSocket with ${messages} messages.`, notes.saw("Messages of the recording", places("call", group.map(({ n }) => n))));
    return { path, sent: kinds(true), received: kinds(false), messages };
  });
  if (socketSpecs.length) notes.ask("What do the WebSocket messages mean?", "They are listed in the report, but the backend that is written does not speak WebSocket yet.");

  const once = operations.filter(({ calls: n }) => n === 1).length;
  if (once) notes.ask(`${once} of ${operations.length} routes were called only once. Which of their fields can be missing?`, "Record the same screens again with other data: an empty list, another account, a finished job.");
  notes.ask("Which routes exist that nobody called?", "Only what was used while recording is here. Go through every screen of the product once.");

  const routes = (name: string) => operations.filter(({ resource }) => resource === name).length;
  const [busiest] = [...found].sort((a, b) => routes(b.name) - routes(a.name));
  const spec: ApiSpec = {
    title: `${(busiest ? pascal(plural(singular(busiest.name))) : "Recorded").replace(/([a-z0-9])([A-Z])/g, "$1 $2").slice(0, 40)} API`,
    auth: { kind: authKind, header: authHeader },
    operations, resources: found,
    links: [...links.values()].slice(0, 200).map(({ at: _at, ...link }) => link),
    jobs: jobs.slice(0, 20), errors, headers, sockets: socketSpecs,
    counts: { calls: exchanges.length, kept: mine.length, files: count("file"), others: count("other") + elsewhere, measuring: count("measuring") },
  };
  const warnings = [
    ...(options.broken ? [`${options.broken} entries of the file could not be read.`] : []),
    ...(elsewhere ? [`${elsewhere} calls went to another service and were left out. Use --host to choose one.`] : []),
    ...(groups.size > 300 ? ["Only the first 300 routes were kept."] : []),
  ];
  return { spec: apiSpecSchema.parse(spec), findings: notes.close(), label: options.label, warnings };
}
