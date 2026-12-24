import * as z from "zod";

/** The part of JSON Schema (2020-12, as used by OpenAPI 3.1) that a few examples can tell. */
export interface Schema {
  type?: "object" | "array" | "string" | "integer" | "number" | "boolean" | "null" | ("object" | "array" | "string" | "integer" | "number" | "boolean" | "null")[];
  properties?: Record<string, Schema>;
  required?: string[];
  additionalProperties?: Schema;
  items?: Schema;
  enum?: string[];
  format?: (typeof FORMATS)[number];
}
const FORMATS = ["date-time", "date", "uuid", "uri", "email"] as const;

const typeName = z.enum(["object", "array", "string", "integer", "number", "boolean", "null"]);
/** Field names are kept, because an interface is made of them. They are checked, because they end up in code. */
export const fieldName = z.string().regex(/^[A-Za-z_$@][\w$.:@[\]-]{0,79}$/).refine((name) => name !== "__proto__" && name !== "constructor" && name !== "prototype", "Reserved name");
export const word = z.string().regex(/^[A-Za-z][A-Za-z0-9_.:-]{0,47}$/);

const level = (deeper: z.ZodType<Schema>): z.ZodType<Schema> => z.strictObject({
  type: z.union([typeName, z.array(typeName).min(1).max(7)]).optional(),
  properties: z.record(fieldName, deeper).optional(),
  required: z.array(fieldName).max(400).optional(),
  additionalProperties: deeper.optional(),
  items: deeper.optional(),
  enum: z.array(word).max(24).optional(),
  format: z.enum(FORMATS).optional(),
}) as z.ZodType<Schema>;

const DEPTH = 12;
/** Written out to a fixed depth: a specification that comes from a file cannot make the reader go round forever. */
export const schemaSchema: z.ZodType<Schema> = Array.from({ length: DEPTH + 1 }).reduce<z.ZodType<Schema>>((deeper) => level(deeper), z.strictObject({ type: typeName.optional() }) as z.ZodType<Schema>);

const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function formatOf(text: string): (typeof FORMATS)[number] | null {
  if (DATE_TIME.test(text)) return "date-time";
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return "date";
  if (UUID.test(text)) return "uuid";
  if (/^https?:\/\/\S+$/.test(text)) return "uri";
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) return "email";
  return null;
}

/** Fields whose words are part of the interface ("queued", "admin"), and not something a person wrote. */
const CHOICE = /(?:^|_|[a-z])(?:status|state|type|kind|role|level|mode|priority|currency|unit|visibility|sort|order|object|event|phase|stage|method|severity|interval|period|direction|format|reason|scope|effect|decision)$/i;
const SEEMS_DATA = /^\d|[@/\s%+=]|^[0-9a-f]{12,}$|^[A-Za-z]{2,10}_[A-Za-z0-9]{8,}$/i;
/** True for a key that is itself a value: an id, an address, a date. */
export const isDataKey = (key: string) => SEEMS_DATA.test(key) || UUID.test(key) || !fieldName.safeParse(key).success;

/** Adds up examples of one place in a message, and forgets their values. Only the shape can come out again. */
export class Shape {
  #count = 0;
  #nulls = 0;
  #flags = 0;
  #integers = 0;
  #numbers = 0;
  #texts = 0;
  #formats = new Map<string, number>();
  #words: Set<string> | null = new Set();
  #objects = 0;
  #fields = new Map<string, Shape>();
  #dataKeys: Shape | null = null;
  #lists = 0;
  #items: Shape | null = null;

  get count(): number { return this.#count; }

  add(value: unknown, name = "", depth = 0): this {
    this.#count++;
    if (value === null) this.#nulls++;
    else if (typeof value === "boolean") this.#flags++;
    else if (typeof value === "number") { if (Number.isInteger(value)) this.#integers++; else this.#numbers++; }
    else if (typeof value === "string") this.#addText(value, name);
    else if (Array.isArray(value)) {
      this.#lists++;
      if (depth < DEPTH) for (const item of value.slice(0, 200)) (this.#items ??= new Shape()).add(item, name, depth + 1);
    } else if (typeof value === "object") {
      this.#objects++;
      if (depth < DEPTH) for (const [key, child] of Object.entries(value).slice(0, 400)) this.#field(key).add(child, key, depth + 1);
    }
    return this;
  }

  #field(key: string): Shape {
    if (isDataKey(key)) return (this.#dataKeys ??= new Shape());
    let shape = this.#fields.get(key);
    if (!shape && this.#fields.size >= 400) return (this.#dataKeys ??= new Shape());
    if (!shape) this.#fields.set(key, (shape = new Shape()));
    return shape;
  }

  #addText(text: string, name: string): void {
    this.#texts++;
    const format = formatOf(text);
    if (format) this.#formats.set(format, (this.#formats.get(format) ?? 0) + 1);
    if (!this.#words) return;
    if (!CHOICE.test(name) || !word.safeParse(text).success || SEEMS_DATA.test(text) || (text.length > 14 && /\d/.test(text))) this.#words = null;
    else if (this.#words.add(text).size > 16) this.#words = null;
  }

  schema(): Schema {
    const kinds: NonNullable<Exclude<Schema["type"], unknown[]>>[] = [];
    if (this.#objects) kinds.push("object");
    if (this.#lists) kinds.push("array");
    if (this.#texts) kinds.push("string");
    if (this.#numbers) kinds.push("number");
    else if (this.#integers) kinds.push("integer");
    if (this.#flags) kinds.push("boolean");
    if (this.#nulls) kinds.push("null");
    const [only] = kinds;
    const out: Schema = kinds.length > 1 ? { type: kinds } : only ? { type: only } : {};
    if (this.#objects) {
      const names = [...this.#fields.keys()];
      const required = names.filter((name) => (this.#fields.get(name)?.count ?? 0) >= this.#objects);
      out.properties = Object.fromEntries([...this.#fields].map(([name, shape]) => [name, shape.schema()]));
      if (required.length) out.required = required;
      if (this.#dataKeys) out.additionalProperties = this.#dataKeys.schema();
    }
    if (this.#lists) out.items = this.#items?.schema() ?? {};
    if (this.#texts) {
      const [[format, times] = ["", 0]] = [...this.#formats];
      if (this.#formats.size === 1 && times === this.#texts) out.format = format as (typeof FORMATS)[number];
      // One word seen once is an example. Two different words, or the same one again, are a choice.
      else if (this.#words?.size && (this.#words.size > 1 || this.#texts > 2)) out.enum = [...this.#words].sort();
    }
    return out;
  }
}

export const shapeOf = (values: readonly unknown[], name = ""): Schema => values.reduce<Shape>((shape, value) => shape.add(value, name), new Shape()).schema();

const typesOf = ({ type }: Schema) => (type === undefined ? [] : Array.isArray(type) ? type : [type]);
export const isObject = (schema: Schema) => typesOf(schema).includes("object");
export const isList = (schema: Schema) => typesOf(schema).includes("array");

/** One line for a report: "{ id, name, status: active | archived, owner? }". */
export function schemaText(schema: Schema, depth = 1): string {
  const types = typesOf(schema);
  const words = types.map((type) => {
    if (type === "object") {
      const names = Object.keys(schema.properties ?? {});
      if (!names.length) return schema.additionalProperties ? "{ [key] }" : "{}";
      if (depth <= 0) return "{…}";
      const required = new Set(schema.required);
      const shown = names.slice(0, 12).map((name) => {
        const child = schema.properties?.[name] ?? {};
        const inside = child.enum ? `: ${child.enum.slice(0, 5).join(" | ")}` : isObject(child) || isList(child) ? `: ${schemaText(child, depth - 1)}` : "";
        return `${name}${required.has(name) ? "" : "?"}${inside}`;
      });
      return `{ ${shown.join(", ")}${names.length > 12 ? `, ${names.length - 12} more` : ""} }`;
    }
    if (type === "array") return `${schemaText(schema.items ?? {}, depth)}[]`;
    if (type === "string") return schema.enum ? schema.enum.join(" | ") : schema.format ?? "text";
    return type === "boolean" ? "yes or no" : type;
  });
  return words.join(" or ") || "anything";
}

/** The TypeScript type of a schema, as source code. `named` holds the parts that have a type of their own. */
export function schemaToTs(schema: Schema, indent = "", named?: ReadonlyMap<Schema, string>): string {
  const own = named?.get(schema);
  if (own) return own;
  const types = typesOf(schema);
  if (!types.length) return "unknown";
  return types.map((type) => {
    switch (type) {
      case "object": {
        const required = new Set(schema.required);
        const inner = `${indent}  `;
        const rows = Object.entries(schema.properties ?? {}).map(([name, child]) => `${inner}${/^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name)}${required.has(name) ? "" : "?"}: ${schemaToTs(child, inner, named)};`);
        const rest = schema.additionalProperties;
        if (!rows.length) return `Record<string, ${rest ? schemaToTs(rest, indent, named) : "unknown"}>`;
        return `{\n${rows.join("\n")}${rest ? `\n${inner}[key: string]: unknown;` : ""}\n${indent}}`;
      }
      case "array": {
        const item = schemaToTs(schema.items ?? {}, indent, named);
        return /[|&]/.test(item.replace(/\{[\s\S]*\}/g, "")) ? `(${item})[]` : `${item}[]`;
      }
      case "string": return schema.enum ? schema.enum.map((one) => JSON.stringify(one)).join(" | ") : "string";
      case "integer": case "number": return "number";
      default: return type;
    }
  }).filter((one, i, all) => all.indexOf(one) === i).join(" | ");
}
