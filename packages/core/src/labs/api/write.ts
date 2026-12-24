import { bundle, inScript } from "../bundle.ts";
import { camel, comment, type LabFile, pascal, singular, tsHeader } from "../lab.ts";
import { KITS } from "../kits.ts";
import { isObject, type Schema, schemaToTs } from "../shape.ts";
import type { ApiSpec, Operation, Resource } from "./spec.ts";

const code = (value: unknown) => JSON.stringify(value).replace(/[\u2028\u2029]/g, (one) => `\\u${one.charCodeAt(0).toString(16)}`);
/** An object on one line when it is short, with bare names when they allow it. */
function literal(value: unknown, indent = "", named?: ReadonlyMap<unknown, string>): string {
  const own = named?.get(value);
  if (own) return own;
  if (Array.isArray(value)) return `[${value.map((item) => literal(item, indent, named)).join(", ")}]`;
  if (typeof value !== "object" || value === null) return code(value);
  const rows = Object.entries(value).filter(([, child]) => child !== undefined).map(([key, child]) => `${/^[A-Za-z_$][\w$]*$/.test(key) ? key : code(key)}: ${literal(child, `${indent}  `, named)}`);
  const line = `{ ${rows.join(", ")} }`;
  if (!rows.length) return "{}";
  return line.length + indent.length <= 110 && !line.includes("\n") ? line : `{\n${rows.map((row) => `${indent}  ${row},`).join("\n")}\n${indent}}`;
}

const goodAnswer = (operation: Operation) => operation.answers.find(({ status }) => status >= 200 && status < 300) ?? operation.answers[0];
const pathParams = (path: string) => [...path.matchAll(/\{(\w+)\}/g)].map(([, name = ""]) => name);

/** The names of the shapes. Two operations with the same answer share one. */
function nameShapes({ operations, resources, errors }: ApiSpec) {
  const shapes = new Map<string, { name: string; schema: Schema }>();
  let family = "";
  const taken = new Set<string>(["Schema", "Collection", "Problem", "Request", "Response", "Record", "Date", "Array", "Object", "String", "Number", "Boolean", "Promise", "Map", "Set", "Error", "Query", "CallOptions", "HttpOptions", "ApiError", "ServerEvent", "Client", "Contract"]);
  const add = (wanted: string, schema: Schema): string => {
    const key = family + JSON.stringify(schema);
    const known = shapes.get(key);
    if (known) return known.name;
    const base = /^[A-Z][A-Za-z0-9]*$/.test(wanted) ? wanted : `T${wanted.replace(/[^A-Za-z0-9]/g, "")}`;
    let name = base;
    for (let n = 2; taken.has(name); n++) name = `${base}${n}`;
    taken.add(name);
    shapes.set(key, { name, schema });
    return name;
  };
  const things = new Map(resources.map((resource) => [resource.name, add(resource.type, resource.schema)]));
  /** Parts of a bigger shape that are one of the things above: the items of a list. */
  const named = new Map<Schema, string>();
  const inputs = new Map<string, string>();
  const outputs = new Map<string, string>();
  const streams = new Map<string, Map<string, string>>();
  for (const operation of operations) {
    const title = pascal(operation.id);
    // What is sent, what comes back and what is streamed keep their own names, even when they look the same.
    family = "in";
    if (operation.body) inputs.set(operation.id, add(operation.kind === "create" ? `New${pascal(singular(operation.resource ?? title))}` : `${title}Input`, operation.body.schema));
    family = "";
    const answer = goodAnswer(operation);
    const thing = resources.find(({ name }) => name === operation.resource) ?? resources.find(({ schema }) => answer?.schema && sameFields(schema, answer.schema));
    const inside = answer?.schema && operation.at.split(".").reduce<Schema | undefined>((part, key) => (key ? part?.properties?.[key] : part), answer.schema);
    if (thing && operation.kind === "list" && inside?.items && isObject(inside.items)) named.set(inside.items, thing.type);
    // An answer that is the thing itself has its name.
    const itself = thing && answer?.schema && operation.kind !== "list" && sameFields(thing.schema, answer.schema);
    if (itself) outputs.set(operation.id, things.get(thing.name) ?? thing.type);
    else if (answer?.schema) outputs.set(operation.id, add(`${title}Answer`, answer.schema));
    family = "event";
    if (operation.stream) streams.set(operation.id, new Map(operation.stream.events.map((event) => [event.name, add(`${pascal(event.name) || "Message"}Event`, event.schema)])));
  }
  family = "error";
  const problem = errors.schema ? add("Failure", errors.schema) : null;
  for (const [part, type] of named) named.set(part, [...things.values()].find((name) => name === type) ?? type);
  return { all: [...shapes.values()], things, inputs, outputs, streams, problem, named };
}
type Shapes = ReturnType<typeof nameShapes>;

/** A walk that takes every step that was seen at least once, then goes to the end. */
export function walkStream(order: readonly (readonly [string, string])[], longest = 40): string[] {
  const used = new Map<string, number>();
  const out: string[] = [];
  const next = (from: string) => order.filter(([a, b]) => a === from && b !== "");
  const closes = (from: string) => order.some(([a, b]) => a === from && b === "");
  // How far each name is from the end, so the walk always knows its way out.
  const far = new Map<string, number>();
  for (let round = 0; round <= order.length; round++) for (const [a, b] of order) {
    const through = b === "" ? 0 : far.get(b);
    if (through !== undefined && through + 1 < (far.get(a) ?? Infinity)) far.set(a, through + 1);
  }
  let at = "";
  while (out.length < longest) {
    const fresh = next(at).filter(([a, b]) => !used.has(`${a}>${b}`));
    const [step] = fresh.length ? fresh : next(at).filter(([, b]) => (far.get(b) ?? Infinity) < (far.get(at) ?? Infinity));
    if (!fresh.length && closes(at) && at !== "") break;
    if (!step) break;
    used.set(`${step[0]}>${step[1]}`, 1);
    at = step[1];
    out.push(at);
  }
  while (at !== "" && !closes(at) && out.length < longest * 2) {
    const step = next(at).sort((a, b) => (far.get(a[1]) ?? Infinity) - (far.get(b[1]) ?? Infinity))[0];
    if (!step) break;
    at = step[1];
    out.push(at);
  }
  return out;
}

/** The road of a job, from the state it starts in to one where it ends, through every step that was seen. */
export function mainRoad(job: ApiSpec["jobs"][number]): string[] {
  const start = job.states.find((state) => !job.order.some(([, to]) => to === state)) ?? job.states[0] ?? "";
  const ends = job.states.filter((state) => !job.order.some(([from]) => from === state)).map((state): [string, string] => [state, ""]);
  return walkStream([["", start], ...job.order, ...ends]);
}

const newIdOf = ({ ids }: Resource): ((n: number) => string | number) => (ids.style === "number" ? (n) => 1000 + n : ids.style === "uuid" ? (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}` : (n) => `${ids.prefix}${String(n).padStart(6, "0")}`);
const newIdCode = ({ ids }: Resource) => (ids.style === "number" ? "(n) => 1000 + n" : ids.style === "uuid" ? "(n) => `00000000-0000-4000-8000-${String(n).padStart(12, \"0\")}`" : `(n) => ${ids.prefix ? `${code(ids.prefix)} + ` : ""}String(n).padStart(6, "0")`);

/** Ids that the generated backend knows from the start, for the things that no list shows. */
export function exampleIds({ operations, resources }: ApiSpec): Record<string, string> {
  return Object.fromEntries(operations.flatMap(({ path }) => pathParams(path).flatMap((name) => {
    const prefix = path.slice(0, path.indexOf(`{${name}}`) - 1);
    const resource = resources.find(({ paths }) => paths.includes(prefix));
    return resource ? [[name, String(newIdOf(resource)(1))]] : [];
  })));
}

function backend(spec: ApiSpec, shapes: Shapes): string {
  const { operations, resources, auth, jobs, errors, headers } = spec;
  const variable = new Map(resources.map(({ name }) => [name, `${name}Store`]));
  const used = new Set<string>(resources.length ? ["Collection", "createApi"] : ["createApi"]);
  const helpers = new Set<string>();
  const paces = jobs.length > 0 || operations.some(({ stream }) => stream);

  const stores = resources.map((resource) => {
    const job = jobs.find(({ watch, field }) => operations.some((one) => one.id === watch && one.resource === resource.name && (field === (one.at ? `${one.at}.${field.split(".").at(-1) ?? ""}` : field))));
    const many = Math.min(40, Math.max(5, ...operations.filter(({ kind, resource: name }) => kind === "list" && name === resource.name).map(({ page }) => (page ? Math.min(12, page.largest) + 3 : 5))));
    const stages = job ? `, stages: { field: ${code(job.field.split(".").at(-1))}, path: ${literal(mainRoad(job))}, everyMs: ${Math.max(1, job.everyMs)} * pace }` : "";
    return `  const ${variable.get(resource.name) ?? ""} = new Collection({ schema: shapes.${shapes.things.get(resource.name) ?? ""}, key: ${code(resource.key)}, newId: ${newIdCode(resource)}, examples: ${many}${stages} });`;
  });

  /** The owner in the address, when a thing belongs to another one: /projects/{projectId}/runs. */
  const scopeOf = (path: string, own: boolean) => { const names = pathParams(path); const owner = own ? names.at(-2) : names.at(-1); return owner ? `params.${owner}` : null; };
  const wrap = (operation: Operation, value: string, more: Record<string, string> = {}): string => {
    const answer = shapes.outputs.get(operation.id);
    if (!answer) return value;
    const whole = !operation.at && !Object.keys(more).length && operation.kind !== "list";
    if (whole && goodAnswer(operation)?.schema && isObject(goodAnswer(operation)?.schema ?? {})) return value;
    if (operation.kind === "list" && !operation.at) return value;
    helpers.add("fill"); helpers.add("sample");
    return `fill(sample(shapes.${answer}), { ${Object.entries({ [operation.at]: value, ...more }).map(([place, one]) => `${/^[A-Za-z_$][\w$]*$/.test(place) ? place : code(place)}: ${one}`).join(", ")} })`;
  };

  const handlerOf = (operation: Operation): string => {
    const store = operation.resource ? variable.get(operation.resource) : undefined;
    const answer = goodAnswer(operation);
    const names = pathParams(operation.path);
    const last = names.at(-1);
    const empty = answer?.type === "none";
    const scope = scopeOf(operation.path, !["list", "create"].includes(operation.kind));
    const tail = scope ? `, ${scope}` : "";
    if (operation.stream) {
      used.add("events"); helpers.add("sample");
      const { stream } = operation;
      const names = shapes.streams.get(operation.id) ?? new Map<string, string>();
      const run = walkStream(stream.order);
      const list = run.map((name) => code(name)).join(", ");
      const setup = [`everyMs: ${Math.max(1, Math.round(Math.min(400, operation.typicalMs / Math.max(1, run.length))))} * pace`, ...(stream.events.some(({ line }) => line) ? [] : ["named: false"]), ...(stream.ids ? [] : ["ids: false"]), ...(stream.doneMark ? ['done: "[DONE]"'] : [])].join(", ");
      const pick = `{ ${[...names].map(([name, shape]) => `${/^[A-Za-z_$][\w$]*$/.test(name) ? name : code(name)}: shapes.${shape}`).join(", ")} }`;
      const data = stream.field ? `{ ...(sample(kinds[name], i) as object), ${/^[A-Za-z_$][\w$]*$/.test(stream.field) ? stream.field : code(stream.field)}: name }` : "sample(kinds[name], i)";
      return `({ request }) => {
        const kinds = ${pick};
        // Every step that was seen, once or more. Replace it with what really happens.
        const run = [${list}] as const;
        return events(run.map((name, i) => ({ name, data: ${data} })), request, { ${setup} });
      }`;
    }
    const nothing = (value: string) => (empty ? `{ ${value}; }` : value);
    if (store) switch (operation.kind) {
      case "list": {
        const items = `${store}.list(${scope ?? ""})`;
        if (!operation.page) return `(${scope ? "{ params }" : ""}) => ${wrap(operation, items)}`;
        used.add("page");
        const { page } = operation;
        const key = resources.find(({ name }) => name === operation.resource)?.key ?? "id";
        const settings = literal({ style: page.style, ask: page.ask, ...(page.size && { size: page.size }), largest: page.largest, key });
        const more = { ...(page.next && { [page.next]: "part.next" }), ...(page.more && { [page.more]: "part.more" }), ...(page.total && { [page.total]: "part.total" }) };
        return `({ ${scope ? "params, " : ""}query }) => {
        const part = page(${items}, query, ${settings});
        return ${wrap(operation, "part.items", more)};
      }`;
      }
      case "create": return `({ body${scope ? ", params" : ""} }) => ${nothing(wrap(operation, `${store}.add(body${tail})`))}`;
      case "read": return `({ params }) => ${wrap(operation, `${store}.get(params.${last ?? ""}${tail})`)}`;
      case "update": case "replace": return `({ params, body }) => ${nothing(wrap(operation, `${store}.change(params.${last ?? ""}, body${tail})`))}`;
      case "delete": return `({ params }) => ${empty ? `{ ${store}.remove(params.${last ?? ""}${tail}); }` : `{ ${store}.remove(params.${last ?? ""}${tail}); return ${shapes.outputs.has(operation.id) ? (helpers.add("sample"), `sample(shapes.${shapes.outputs.get(operation.id) ?? ""})`) : "{}"}; }`}`;
      default:
    }
    // Something done to a thing: the thing has to exist.
    const owner = last && resources.find(({ paths }) => paths.includes(operation.path.slice(0, operation.path.indexOf(`{${last}}`) - 1)));
    const made = answer?.schema && [owner, ...resources].find((one) => one && isObject(answer.schema ?? {}) && sameFields(one.schema, answer.schema ?? {}));
    if (shapes.outputs.has(operation.id)) helpers.add("sample");
    const value = empty || !answer ? null : owner && made && made.name === owner.name ? `${variable.get(owner.name) ?? ""}.get(params.${last})`
      : made && operation.method === "POST" ? `${variable.get(made.name) ?? ""}.add(body)`
      : shapes.outputs.has(operation.id) ? `sample(shapes.${shapes.outputs.get(operation.id) ?? ""})` : answer.type === "text/plain" ? 'new Response("Example text.", { headers: { "content-type": "text/plain; charset=utf-8" } })' : null;
    const guard = owner ? `${variable.get(owner.name) ?? ""}.get(params.${last});` : "";
    const needs = [...(guard || value?.includes("params.") ? ["params"] : []), ...(value?.includes("(body)") ? ["body"] : [])];
    const args = needs.length ? `({ ${needs.join(", ")} })` : "()";
    if (guard && value && !value.startsWith(guard.slice(0, -1))) return `${args} => { ${guard} return ${value}; }`;
    return value ? `${args} => ${value}` : `${args} => {${guard ? ` ${guard} ` : ""}}`;
  };

  const optionsOf = (operation: Operation) => {
    const status = goodAnswer(operation)?.status ?? 200;
    const query = operation.params.filter((param) => param.in === "query" && !(operation.page && [operation.page.ask, operation.page.size].includes(param.name)) && Object.keys(param.schema).some((key) => key !== "type") );
    return [
      ...(operation.signedIn && auth.header ? ["signedIn: true"] : []),
      ...(status !== 200 && !(status === 204 && goodAnswer(operation)?.type === "none") ? [`status: ${status}`] : goodAnswer(operation)?.type === "none" && status === 200 ? ["status: 200"] : []),
      ...(operation.body && !operation.graphql ? [`body: shapes.${shapes.inputs.get(operation.id) ?? ""}`] : []),
      ...(query.length ? [`query: ${literal(Object.fromEntries(query.map(({ name, schema }) => [name, schema])))}`] : []),
    ];
  };

  const plain = operations.filter(({ graphql }) => !graphql).map((operation) => `    // ${comment(operation.id)}\n    ${code(`${operation.method} ${operation.path}`)}: { ${[...optionsOf(operation), `handle: ${handlerOf(operation)}`].join(", ")} },`);
  const graph = [...Map.groupBy(operations.filter(({ graphql }) => graphql), ({ method, path }) => `${method} ${path}`)].map(([route, group]) => {
    helpers.add("sample"); used.add("Problem");
    return `    ${code(route)}: {${group.some(({ signedIn }) => signedIn) && auth.header ? " signedIn: true," : ""} handle: ({ body }) => {
      // One address, many operations: the name in the body says which.
      const answers = { ${group.map((one) => `${code(one.graphql)}: ${shapes.outputs.has(one.id) ? `shapes.${shapes.outputs.get(one.id) ?? ""}` : "{}"}`).join(", ")} };
      const name = String(body.operationName);
      if (!Object.hasOwn(answers, name)) throw new Problem(400, "unknown_operation", "There is no operation with this name.");
      return sample(answers[name as keyof typeof answers]);
    } },`;
  });

  const scheme = { bearer: ', scheme: "Bearer"', basic: ', scheme: "Basic"', key: "", cookie: "", none: "", unknown: "" }[auth.kind];
  const who = { bearer: "credential === token", key: "credential === token", basic: "credential === btoa(`demo:${token}`)", cookie: "credential.split(/; */).includes(`session=${token}`)", none: "true", unknown: "true" }[auth.kind];
  const problem = shapes.problem ? (() => {
    helpers.add("fill"); helpers.add("sample");
    const places = { ...(errors.message !== null && { [errors.message]: "message" }), ...(errors.code !== null && errors.code !== errors.message && { [errors.code]: "code" }) };
    const statusField = Object.entries(errors.schema?.properties ?? {}).find(([name, child]) => /^status(?:_?code)?$/i.test(name) && child.type === "integer")?.[0];
    return `\n    problem: (${statusField ? "status" : "_status"}, code, message) => fill(sample(shapes.${shapes.problem}), { ${Object.entries({ ...places, ...(statusField && { [statusField]: "status" }) }).map(([place, one]) => `${code(place)}: ${one}`).join(", ")} }),`;
  })() : "";

  const body = `export interface BackendOptions {
  /** The credential that is accepted. Replace \`who\` below with your own check. */
  token?: string;${paces ? "\n  /** 1 is the speed that was measured. A test uses less. */\n  pace?: number;" : ""}
}

/** The whole API as one function: Request in, Response out. */
export function createBackend({ token = "demo"${paces ? ", pace = 1" : ""} }: BackendOptions = {}): (request: Request) => Promise<Response> {
${stores.length ? `  // Invented examples, kept in memory. Replace each one with a table of your database.\n${stores.join("\n")}\n\n` : ""}  return createApi({${auth.header ? `\n    signIn: { header: ${code(auth.header)}${scheme} },\n    who: (credential) => (${who} ? "you" : null),` : ""}${problem}${headers.idempotency ? `\n    idempotency: ${code(headers.idempotency)},` : ""}
    routes: {
${[...plain, ...graph].join("\n").replace(/^/gm, "  ").replace(/^ {2}$/gm, "").replace(/^ {10}(?=\S| {2,}\S)/gm, "        ").replace(/^ {8}\} \},$/gm, "      } },")}
    },
  });
}
`;
  const imports = [
    `import { ${[...used].sort((a, b) => a.localeCompare(b)).join(", ")} } from "./runtime.ts";`,
    ...(helpers.size ? [`import { ${[...helpers].sort().join(", ")} } from "./schema.ts";`] : []),
    'import * as shapes from "./shapes.ts";',
  ];
  return `${tsHeader(`${spec.title}: a working backend, with ${operations.length} routes. It imports nothing outside this folder.`)}${imports.join("\n")}\n\n${body}${auth.header ? "" : "\n"}`.replace(/\n+$/, "\n");
}

function shapesFile(spec: ApiSpec, shapes: Shapes): string {
  return `${tsHeader("The shape of every message, as JSON Schema. Worked out from examples: a field that was always there is required.")}import type { Schema } from "./schema.ts";\n\n${shapes.all.map(({ name, schema }) => `export const ${name} = ${literal(schema, "", shapes.named)} as const satisfies Schema;`).join("\n\n")}\n`;
}

/** The methods that go through every part of a list, and those that wait for a job, by the operation they repeat. */
export function clientNames({ operations, resources, jobs }: ApiSpec): { walks: Record<string, string>; waits: Record<string, string> } {
  const taken = new Set(operations.map(({ id }) => id));
  const free = (wanted: string) => { let name = wanted; for (let n = 2; taken.has(name); n++) name = `${wanted}${n}`; taken.add(name); return name; };
  const walked = operations.filter(({ kind, page, resource, params }) => kind === "list" && page && /^[A-Za-z_$][\w$]*$/.test(page.ask) && resources.some(({ name }) => name === resource) && params.some((param) => param.in === "query"));
  return {
    walks: Object.fromEntries(walked.map(({ id }) => [id, free(`every${pascal(singular(id.replace(/^list/, "")))}`)])),
    waits: Object.fromEntries(operations.filter(({ id }) => jobs.some(({ watch }) => watch === id)).map(({ id, resource }) => [id, free(`waitFor${pascal(singular(resource ?? id))}`)])),
  };
}

function client(spec: ApiSpec, shapes: Shapes): string {
  const { operations, auth, headers, resources, jobs } = spec;
  const typeRows = shapes.all.filter(({ name }) => name !== shapes.problem).map(({ name, schema }) => (isObject(schema) && !Array.isArray(schema.type) && schemaToTs(schema).startsWith("{") ? `export interface ${name} ${schemaToTs(schema, "", shapes.named)}` : `export type ${name} = ${schemaToTs(schema, "", shapes.named)};`));
  const argument = (operation: Operation) => {
    const path = operation.params.filter((param) => param.in === "path");
    const query = operation.params.filter((param) => param.in === "query");
    const args = [
      ...path.map(({ name, schema }) => `${name}: ${schemaToTs(schema)}`),
      ...(operation.body ? [`body: ${shapes.inputs.get(operation.id) ?? "unknown"}`] : []),
      ...(query.length ? [`query: { ${query.map(({ name, schema }) => `${/^[A-Za-z_$][\w$]*$/.test(name) ? name : code(name)}?: ${schemaToTs(schema)}`).join("; ")} } = {}`] : []),
      "options: CallOptions = {}",
    ];
    const sent = [...(path.length ? [`params: { ${path.map(({ name }) => name).join(", ")} }`] : []), ...(query.length ? ["query"] : []), ...(operation.body ? ["body", ...(operation.body.type === "application/x-www-form-urlencoded" ? ["form: true"] : [])] : [])];
    return { args, sent: sent.length ? `{ ${sent.join(", ")} }` : "{}", query: query.length > 0 };
  };
  const names = clientNames(spec);
  const methods = operations.flatMap((operation) => {
    const { args, sent, query } = argument(operation);
    const answer = goodAnswer(operation);
    // A refusal is never what a call gives back: it becomes an error. What a good answer holds was not seen.
    const type = answer && answer.status >= 400 ? "unknown" : shapes.outputs.get(operation.id) ?? (answer?.type === "none" ? "void" : answer?.type === "text/plain" ? "string" : "unknown");
    const about = `    /** ${operation.method} ${comment(operation.path)}${operation.graphql ? `, ${operation.graphql}` : ""} */`;
    if (operation.stream) {
      const events = [...(shapes.streams.get(operation.id) ?? new Map<string, string>()).values()];
      return [`${about}\n    ${operation.id}: (${args.join(", ")}) => http.events<${[...new Set(events)].join(" | ") || "unknown"}>(${code(operation.method)}, ${code(operation.path)}, ${sent}, options),`];
    }
    const rows = [`${about}\n    ${operation.id}: (${args.join(", ")}) => http.call<${type}>(${code(operation.method)}, ${code(operation.path)}, ${sent}, options),`];
    const resource = resources.find(({ name }) => name === operation.resource);
    const every = names.walks[operation.id];
    if (every && operation.page && resource && query) {
      const { page } = operation;
      const reach = (place: string | null) => (place ? place.split(".").reduce((path, key) => `${path}?.${/^[A-Za-z_$][\w$]*$/.test(key) ? key : `[${code(key)}]`}`, "part").replace("part?.", "part.") : null);
      const items = operation.at ? reach(operation.at) ?? "part" : "part";
      const last = `items.at(-1)?.${resource.key}`;
      const next = page.next ? reach(page.next) : page.style === "cursor" ? last : page.style === "page" ? `Number(${page.ask} ?? 1) + 1` : `Number(${page.ask} ?? 0) + items.length`;
      const more = page.more ? `!${reach(page.more) ?? "part"}` : page.next ? "!next" : `items.length < ${page.size ? `Number(query.${page.size} ?? ${page.largest})` : page.largest}`;
      const askType = operation.params.find(({ name }) => name === page.ask)?.schema ?? {};
      const cast = schemaToTs(askType) === "number" ? "Number(next)" : "String(next)";
      const bare = page.ask;
      rows.push(`    /** Every ${singular(resource.name)}, part after part. */\n    async *${every}(${args.join(", ")}) {
      for (let ${bare} = query.${bare}; ; ) {
        const part = await http.call<${type}>(${code(operation.method)}, ${code(operation.path)}, ${sent.replace("query", `query: { ...query, ${bare} }`)}, options);
        const items = ${items} ?? [];
        yield* items;
        const next = ${next ?? "null"};
        if (${more} || !items.length || next === undefined || next === null) return;
        ${bare} = ${cast};
      }
    },`);
    }
    const job = jobs.find(({ watch }) => watch === operation.id);
    if (job) {
      const ends = job.states.filter((state) => !job.order.some(([from]) => from === state));
      const place = job.field.split(".").map((key) => (/^[A-Za-z_$][\w$]*$/.test(key) ? key : `[${code(key)}]`)).join(".");
      rows.push(`    /** Asks again until it ends: ${ends.join(" or ")}. */\n    async ${names.waits[operation.id] ?? ""}(${args.join(", ")}): Promise<${type}> {
      for (;;) {
        const now = await http.call<${type}>(${code(operation.method)}, ${code(operation.path)}, ${sent}, options);
        if (${literal(ends)}.includes(String(now.${place}))) return now;
        await new Promise((resolve, reject) => { setTimeout(resolve, ${Math.max(50, job.everyMs)}); options.signal?.addEventListener("abort", () => { reject(options.signal?.reason as Error); }, { once: true }); });
      }
    },`);
    }
    return rows;
  });
  const prefix = { bearer: "Bearer ", basic: "Basic ", key: "", cookie: "session=", none: "", unknown: "" }[auth.kind];
  const setup = `{ ${[...(auth.header ? [`auth: { header: ${code(auth.header)}, prefix: ${code(prefix)}${auth.kind === "basic" ? ", encoded: true" : ""} }`] : []), ...(headers.idempotency ? [`idempotency: ${code(headers.idempotency)}`] : [])].join(", ")} }`.replace("{  }", "{}");
  return `${tsHeader(`${spec.title}: a typed client. It imports nothing outside this folder.`)}import { type CallOptions, createHttp, type HttpOptions } from "./http.ts";

export { ApiError } from "./http.ts";

${typeRows.join("\n\n")}

export type Client = ReturnType<typeof createClient>;

export function createClient(options: HttpOptions) {
  const http = createHttp(options, ${setup});
  return {
${methods.join("\n\n")}
  };
}
`;
}

const withRefs = (value: unknown, named: ReadonlyMap<unknown, string>): unknown => {
  const own = named.get(value);
  if (own) return { $ref: `#/components/schemas/${own}` };
  if (Array.isArray(value)) return value.map((item) => withRefs(item, named));
  return typeof value === "object" && value !== null ? Object.fromEntries(Object.entries(value).map(([key, child]) => [key, withRefs(child, named)])) : value;
};

/** OpenAPI 3.1, which uses JSON Schema as it is. */
export function openApi(spec: ApiSpec, shapes: Shapes = nameShapes(spec)): unknown {
  const ref = (name: string | undefined) => (name ? { $ref: `#/components/schemas/${name}` } : {});
  const scheme = { bearer: { type: "http", scheme: "bearer" }, basic: { type: "http", scheme: "basic" }, key: { type: "apiKey", in: "header", name: spec.auth.header ?? "x-api-key" }, cookie: { type: "apiKey", in: "cookie", name: "session" }, none: null, unknown: null }[spec.auth.kind];
  const paths: Record<string, Record<string, unknown>> = {};
  // OpenAPI allows one operation for a method and a path, so GraphQL operations become one, with their names in the text.
  for (const [route, group] of Map.groupBy(spec.operations, ({ method, path }) => `${method} ${path}`)) {
    const [operation] = group as [Operation];
    const [, path = "/"] = route.split(" ");
    const one = group.length === 1;
    (paths[path] ??= {})[operation.method.toLowerCase()] = {
      operationId: one ? operation.id : camel(`graphql ${path}`),
      ...(!one && { description: `GraphQL operations that were seen: ${group.map(({ graphql }) => graphql).join(", ")}.` }),
      ...(operation.resource && { tags: [operation.resource] }),
      ...(operation.params.length && { parameters: operation.params.map(({ name, in: where, schema, required }) => ({ name, in: where, ...(where === "path" || required ? { required: true } : {}), schema })) }),
      ...(operation.body && { requestBody: { required: true, content: { [operation.body.type]: { schema: one ? ref(shapes.inputs.get(operation.id)) : { type: "object" } } } } }),
      ...(scheme && operation.signedIn && { security: [{ signIn: [] }] }),
      responses: Object.fromEntries(operation.answers.map((answer) => [String(answer.status), {
        description: `Seen ${answer.seen} ${answer.seen === 1 ? "time" : "times"}.`,
        ...(answer.type !== "none" && { content: { [answer.type]: answer.type === "application/json" ? { schema: !one ? { type: "object" } : answer === goodAnswer(operation) ? ref(shapes.outputs.get(operation.id)) : answer.schema ?? {} } : answer.type === "text/event-stream" ? { schema: { type: "string" }, "x-events": Object.fromEntries((operation.stream?.events ?? []).map((event) => [event.name, ref(shapes.streams.get(operation.id)?.get(event.name))])), "x-order": operation.stream?.order } : { schema: { type: "string" } } } }),
      }])),
    };
  }
  return {
    openapi: "3.1.0",
    info: { title: spec.title, version: "0.1.0", description: "Clean-room reconstruction, generated by CloneLab from observed behaviour. Original code, MIT.", license: { name: "MIT", identifier: "MIT" } },
    servers: [{ url: "http://127.0.0.1:8787", description: "The generated backend, on your computer" }],
    paths,
    components: { schemas: Object.fromEntries(shapes.all.map(({ name, schema }) => [name, withRefs(schema, shapes.named)])), ...(scheme && { securitySchemes: { signIn: scheme } }) },
  };
}

const contractTest = (spec: ApiSpec) => `${tsHeader("Run it with: node --test contract.test.ts", "On a server of your own: BASE_URL=http://127.0.0.1:3000 TOKEN=… node --test contract.test.ts")}import assert from "node:assert/strict";
import { test } from "node:test";
import { type Contract, runContract } from "./contract.ts";
import spec from "./spec.json" with { type: "json" };

const { BASE_URL, TOKEN = "demo" } = process.env;
// Without an address, the generated backend is tried in memory. Delete this line once you have your own.
const send = BASE_URL ? (request: Request) => fetch(request) : (await import("./api.ts")).createBackend({ token: TOKEN${spec.jobs.length || spec.operations.some(({ stream }) => stream) ? ", pace: 0.01" : ""} });

const findings = await runContract(spec as unknown as Contract, { send, baseUrl: BASE_URL ?? "http://localhost", token: TOKEN, ids: ${literal(exampleIds(spec))} });
for (const { check, about, ok, detail } of findings) test(\`\${check}: \${about}\`, () => { assert.ok(ok, detail); });
`;

const readme = (spec: ApiSpec) => `# ${spec.title}

A clean-room reconstruction by CloneLab: original code, MIT. Behaviour was studied, no source was copied.

**Try it now:** open \`explorer.html\`. The backend runs in the page, and every route can be tried by hand.

| File | What it is |
| --- | --- |
| \`api.ts\` | The backend: ${spec.operations.length} routes, with invented examples in memory |
| \`server.ts\` | Starts it on this computer: \`node server.ts\` |
| \`client.ts\` | A typed client, with retries, pages and streams |
| \`shapes.ts\` | Every message, as JSON Schema |
| \`openapi.json\` | The same contract in OpenAPI 3.1 |
| \`contract.test.ts\` | Tries any server the way the original was used: \`node --test contract.test.ts\` |
| \`runtime.ts\`, \`http.ts\`, \`schema.ts\`, \`contract.ts\` | The small toolkit behind them. Nothing to install |

Node.js 22.18 or later runs these files as they are. In a TypeScript project, turn on \`allowImportingTsExtensions\`.

## From here to your product

1. Start the server and connect your interface to it with \`client.ts\`.
2. Replace each \`Collection\` in \`api.ts\` with your database, one at a time.
3. Run \`contract.test.ts\` after each step. It does not know how the server is made, only how it must answer.
`;

/** An answer is the thing itself when it has all of its fields. */
const sameFields = (a: Schema, b: Schema) => {
  const names = Object.keys(b.properties ?? {});
  return names.length > 1 && (a.required ?? []).every((name) => names.includes(name)) && names.every((name) => Object.hasOwn(a.properties ?? {}, name));
};

/** The backend without its types, for a page that carries it inside. These two files only use the few forms that are taken out here. */
export function backendModules(spec: ApiSpec, shapes: Shapes = nameShapes(spec)): Record<"api.ts" | "shapes.ts" | "schema.ts" | "runtime.ts" | "contract.ts", string> {
  const kit = (name: "schema" | "runtime" | "contract") => KITS[`api/${name}.ts`].js;
  return {
    "schema.ts": kit("schema"), "runtime.ts": kit("runtime"), "contract.ts": kit("contract"),
    "api.ts": backend(spec, shapes).replace(/export interface BackendOptions \{[\s\S]*?\n\}\n/, "").replace("}: BackendOptions = {}): (request: Request) => Promise<Response> {", "} = {}) {")
      .replace('import * as shapes from "./shapes.ts";', 'import { shapes } from "./shapes.ts";').replace(/\] as const;$/gm, "];").replace("answers[name as keyof typeof answers]", "answers[name]").replace(/\(sample\(kinds\[name\], i\) as object\)/g, "sample(kinds[name], i)"),
    "shapes.ts": `${shapesFile(spec, shapes).replace(/^import type .*$/m, "").replace(/^export const /gm, "const ").replace(/ as const satisfies Schema;$/gm, ";")}\nexport const shapes = { ${shapes.all.map(({ name }) => name).join(", ")} };\n`,
  };
}

/** What the judge, the explorer and the bridge need to know of a specification. */
export const contractOf = ({ auth, operations, resources, links, jobs, errors, headers }: ApiSpec) => ({ auth, operations, resources: resources.map(({ name, paths, key }) => ({ name, paths, key })), links, jobs, errors, headers });

/** The backend and its contract inside one page: it opens from a disk, without a server. */
export function explorerPage(spec: ApiSpec, shapes: Shapes = nameShapes(spec)): string {
  const script = bundle({
    ...backendModules(spec, shapes), "explorer.ts": KITS["api/explorer.ts"].js,
    "main.ts": `import { createBackend } from "./api.ts";
import { explore } from "./explorer.ts";
globalThis.explorer = explore(document, { title: ${code(spec.title)}, ids: ${code(exampleIds(spec))}, backend: (pace) => createBackend({ pace }), contract: ${code(contractOf(spec))} });`,
  }, "main.ts");
  return KITS["api/explorer.html"].source.replace("<title>API explorer</title>", () => `<title>${spec.title}</title>`).replace("<!-- script -->", () => `<script>\n(() => {\n${inScript(script)}\n})();\n</script>`);
}

export function writeApi(spec: ApiSpec): LabFile[] {
  const shapes = nameShapes(spec);
  const kit = (name: "schema" | "runtime" | "server" | "http" | "contract"): LabFile => ({ path: `${name}.ts`, language: "ts", content: KITS[`api/${name}.ts`].source });
  return [
    { path: "README.md", language: "markdown", content: readme(spec) },
    { path: "explorer.html", language: "html", content: explorerPage(spec, shapes) },
    { path: "api.ts", language: "ts", content: backend(spec, shapes) },
    { path: "client.ts", language: "ts", content: client(spec, shapes) },
    { path: "shapes.ts", language: "ts", content: shapesFile(spec, shapes) },
    { path: "openapi.json", language: "json", content: `${JSON.stringify(openApi(spec, shapes), null, 2)}\n` },
    { path: "contract.test.ts", language: "ts", content: contractTest(spec) },
    { path: "spec.json", language: "json", content: `${JSON.stringify(spec, null, 2)}\n` },
    kit("server"), kit("runtime"), kit("http"), kit("schema"), kit("contract"),
  ];
}
