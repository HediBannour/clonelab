import { many, table } from "../../table.ts";
import { type Schema, schemaText } from "../shape.ts";
import { mainRoad, walkStream } from "./write.ts";
import type { ApiSpec, Operation } from "./spec.ts";

const SIGN_IN: Record<ApiSpec["auth"]["kind"], string> = {
  bearer: "a bearer token", basic: "a name and a password (Basic)", key: "a key", cookie: "a session cookie", none: "no sign-in was seen", unknown: "none was seen, or it was cleaned out of the recording",
};
const oneLine = (schema: Schema | null | undefined) => { const text = schema ? schemaText(schema) : ""; return text.length > 160 ? `${text.slice(0, 159)}…` : text; };

/** Two letters or more, without what Mermaid reads as an instruction. */
const node = (state: string) => state.replace(/[^A-Za-z0-9]+/g, "_").replace(/^(?=\d)/, "s") || "state";

const page = ({ style, ask, size, next, more, total, largest }: NonNullable<Operation["page"]>) =>
  `by ${style}, asked with \`${ask}\`${size ? ` and \`${size}\`` : ""}, ${largest} at most${next ? `. The next one is in \`${next}\`` : ""}${more ? `, \`${more}\` says if there is more` : ""}${total ? `, \`${total}\` is the total` : ""}`;

export function apiReport(spec: ApiSpec): string {
  const { title, auth, operations, resources, links, jobs, errors, headers, sockets, counts } = spec;
  const streams = operations.flatMap((operation) => (operation.stream ? [{ operation, stream: operation.stream }] : []));
  const paged = operations.flatMap((operation) => (operation.page ? [{ operation, how: operation.page }] : []));
  return [
    `# ${title}`, "",
    "> Clean-room reconstruction. Addresses, shapes and order were read from a recording. No value, no credential and no text of the original was kept.", "",
    `- ${many(operations.length, "route")}, ${many(resources.length, "kind")} of things, ${many(counts.kept, "call")} read out of ${counts.calls}`,
    `- Sign-in: ${SIGN_IN[auth.kind]}${auth.header ? `, in the header \`${auth.header}\`` : ""}`,
    ...(headers.idempotency ? [`- A call can be repeated safely with \`${headers.idempotency}\``] : []),
    ...(headers.limits.length ? [`- It says its limits in ${headers.limits.map((name) => `\`${name}\``).join(", ")}`] : []),
    ...(headers.csrf ? [`- Calls that write carry \`${headers.csrf}\``] : []), "",
    "## Routes", "",
    ...table(["Name", "Call", "Kind", "Answers", "Sign-in", "Seen", "Typical time"], operations.map((one) => [
      one.id, `${one.method} ${one.path}${one.graphql ? ` (${one.graphql})` : ""}`, one.kind, one.answers.map(({ status }) => status).join(", "), one.signedIn ? "yes" : "no", one.calls, `${Math.round(one.typicalMs)} ms`,
    ])),
    ...(resources.length ? ["## Things", "", ...table(["Name", "Found at", "Its id", "Fields"], resources.map(({ type, paths, key, ids, schema }) => [type, paths.join(", "), `${key}: ${ids.prefix ? `"${ids.prefix}" and ` : ""}${ids.style}`, oneLine(schema)]))] : []),
    ...(paged.length ? ["## Lists in parts", "", ...paged.map(({ operation, how }) => `- ${operation.id}: ${page(how)}.`), ""] : []),
    ...(links.length ? ["## What leads to what", "", ...links.map(({ from, field, to, param, seen }) => `- \`${field}\` of ${from} becomes \`${param}\` of ${to}, ${many(seen, "time")}.`), ""] : []),
    ...jobs.flatMap((job) => ["## Work that goes on", "", `${job.start ? `${job.start} starts it. ` : ""}${job.watch} is asked every ${Math.round(job.everyMs)} ms, and \`${job.field}\` says where it is.`, "",
      "```mermaid", "stateDiagram-v2", ...job.order.map(([from, to]) => `  ${node(from)} --> ${node(to)}`), "```", "", `The generated backend goes through: ${mainRoad(job).join(", ")}.`, ""]),
    ...streams.flatMap(({ operation, stream }) => [`## Stream: ${operation.id}`, "", ...table(["Event", "Seen", "Data"], stream.events.map(({ name, seen, schema }) => [name, seen, oneLine(schema)])),
      `Order, with every step that was seen: ${walkStream(stream.order).join(" → ")}.${stream.ids ? " Events have ids, so a reader can come back where it was." : ""}`, ""]),
    ...(sockets.length ? ["## Sockets", "", "They are described here and not rebuilt.", "", ...table(["Address", "Sent", "Received", "Messages"], sockets.map(({ path, sent, received, messages }) => [path, sent.join(", "), received.join(", "), messages]))] : []),
    "## Refusals", "",
    errors.statuses.length ? `Seen: ${errors.statuses.join(", ")}. ${errors.schema ? `Shape: \`${oneLine(errors.schema)}\`` : "They had no body that could be read."}` : "No refusal was seen, so the generated ones are ours.", "",
  ].join("\n");
}

export const apiFacts = ({ operations, resources, auth, jobs, counts }: ApiSpec): string[] => [
  `${many(operations.length, "route")} from ${many(counts.kept, "call")}${counts.files + counts.others + counts.measuring ? `, ${counts.files + counts.others + counts.measuring} others put aside` : ""}`,
  ...(resources.length ? [`Things: ${resources.slice(0, 8).map(({ type }) => type).join(", ")}${resources.length > 8 ? ` and ${resources.length - 8} more` : ""}`] : []),
  `Sign-in: ${SIGN_IN[auth.kind]}`,
  ...operations.filter(({ stream }) => stream).map(({ id, stream }) => `Stream: ${id}, ${many(stream?.events.length ?? 0, "kind")} of events`),
  ...jobs.map((job) => `Job: ${mainRoad(job).join(" → ")}`),
];
