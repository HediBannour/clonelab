import * as z from "zod";
import { fieldName, schemaSchema, word } from "../shape.ts";

/** A name that ends up in code. */
export const identifier = z.string().regex(/^[a-z][A-Za-z0-9]{0,79}$/);
const typeName = z.string().regex(/^[A-Z][A-Za-z0-9]{0,79}$/);
const headerName = z.string().regex(/^[a-z][a-z0-9-]{0,60}$/);
/** Literal parts and {parameters}. Nothing that could leave the string it is written in. */
export const pathTemplate = z.string().max(400).regex(/^(?:\/(?:[A-Za-z0-9_.~:@!,-]+|\{[a-z][A-Za-z0-9]{0,60}\}(?::[a-zA-Z]+)?))+$|^\/$/);
const status = z.number().int().min(100).max(599);
const times = z.number().int().min(0).max(1_000_000);
/** Where something is in a message: "", "data", "page.items". */
const place = z.string().max(200).regex(/^(?:[A-Za-z_$@][\w$:@-]{0,79}(?:\.[A-Za-z_$@][\w$:@-]{0,79}){0,3})?$/);

export const pageSchema = z.object({
  style: z.enum(["cursor", "page", "offset"]),
  /** The query parameter that asks for the next part. */
  ask: fieldName,
  /** The one that says how many. */
  size: fieldName.nullable(),
  /** Where the next cursor is in the answer. */
  next: place.nullable(),
  /** Where the answer says that there is more. */
  more: place.nullable(),
  total: place.nullable(),
  /** The largest number of items in one answer. */
  largest: z.number().int().min(1).max(10_000),
});

export const eventSchema = z.object({ name: word, /** True when the name is in the `event:` line, false when it is a field of the data. */ line: z.boolean(), schema: schemaSchema, seen: times });

export const streamSchema = z.object({
  /** The field of the data that names the event, when there is no `event:` line. */
  field: fieldName.nullable(),
  events: z.array(eventSchema).min(1).max(40),
  /** What followed what. "" is the start and the end. */
  order: z.array(z.tuple([z.union([word, z.literal("")]), z.union([word, z.literal("")])])).max(200),
  /** The last line is the text [DONE] and not data. */
  doneMark: z.boolean(),
  ids: z.boolean(),
});

export const operationSchema = z.object({
  id: identifier,
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"]),
  path: pathTemplate,
  kind: z.enum(["list", "read", "create", "update", "replace", "delete", "action", "stream", "graphql"]),
  params: z.array(z.object({ name: fieldName, in: z.enum(["path", "query"]), schema: schemaSchema, required: z.boolean(), seen: times })).max(60),
  body: z.object({ type: z.enum(["application/json", "application/x-www-form-urlencoded", "multipart/form-data"]), schema: schemaSchema }).nullable(),
  answers: z.array(z.object({ status, type: z.enum(["application/json", "text/event-stream", "text/plain", "none", "application/octet-stream"]), schema: schemaSchema.nullable(), seen: times })).min(1).max(12),
  /** Name of the operation inside the body, for GraphQL, where every call has the same address. */
  graphql: word.nullable(),
  /** Name of the resource in `resources`. */
  resource: identifier.nullable(),
  /** Where the object, or the list, is in a good answer. */
  at: place,
  page: pageSchema.nullable(),
  stream: streamSchema.nullable(),
  /** Needs a sign-in, as far as was seen. */
  signedIn: z.boolean(),
  calls: times,
  typicalMs: z.number().min(0).max(3_600_000),
});

export const apiSpecSchema = z.object({
  title: z.string().regex(/^[A-Z][A-Za-z0-9 ]{1,48}$/),
  auth: z.object({
    kind: z.enum(["bearer", "basic", "key", "cookie", "none", "unknown"]),
    header: headerName.nullable(),
  }),
  operations: z.array(operationSchema).min(1).max(300),
  resources: z.array(z.object({
    name: identifier,
    type: typeName,
    /** Where its objects are found, one level below: /v1/runs and /v1/projects/{projectId}/runs can hold the same things. */
    paths: z.array(pathTemplate).min(1).max(12),
    key: fieldName,
    /** How its ids look: "prj_" and letters, a number, a uuid. */
    ids: z.object({ style: z.enum(["number", "uuid", "text"]), prefix: z.string().regex(/^(?:[a-z]{2,10}_)?$/) }),
    schema: schemaSchema,
  })).max(80),
  /** An answer whose value was used in a later call. */
  links: z.array(z.object({ from: identifier, field: place, to: identifier, param: fieldName, seen: times })).max(200),
  /** Work that goes on after the answer, and is asked about until it ends. */
  jobs: z.array(z.object({ start: identifier.nullable(), watch: identifier, field: place, states: z.array(word).min(2).max(16), order: z.array(z.tuple([word, word])).max(60), everyMs: z.number().min(0).max(600_000) })).max(20),
  errors: z.object({ schema: schemaSchema.nullable(), /** Where the words for a person are. */ message: place.nullable(), code: place.nullable(), statuses: z.array(status).max(40) }),
  headers: z.object({ limits: z.array(headerName).max(12), idempotency: headerName.nullable(), etag: z.boolean(), csrf: headerName.nullable() }),
  sockets: z.array(z.object({ path: pathTemplate, sent: z.array(word).max(40), received: z.array(word).max(40), messages: times })).max(20),
  /** What the recording held, and what was put aside. */
  counts: z.object({ calls: times, kept: times, files: times, others: times, measuring: times }),
});

export type ApiSpec = z.infer<typeof apiSpecSchema>;
export type Operation = z.infer<typeof operationSchema>;
export type Resource = ApiSpec["resources"][number];
export type Page = z.infer<typeof pageSchema>;
export type Stream = z.infer<typeof streamSchema>;
