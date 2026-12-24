import type { Call } from "./har.ts";

export const X = "https://api.example.com";
export const item = (id: unknown, more = {}) => ({ id, title: "A thing", done: false, ...more });
/** Small invented products, each with habits of its own. */
export const VARIANTS: Record<string, Call[]> = {
  "numbers as ids, pages by number, a key in a header": [1, 2, 3].map((page): Call => ({ url: `${X}/api/items?page=${page}&per_page=2`, headers: { "x-api-key": "k-secret-1" }, answer: page === 3 ? { items: [item(5)], total: 5 } : { items: [item(page * 2 - 1), item(page * 2)], total: 5 } })).concat([
    { url: `${X}/api/items/3`, headers: { "x-api-key": "k-secret-1" }, answer: item(3) },
    { url: `${X}/api/items/4`, headers: { "x-api-key": "k-secret-1" }, answer: item(4) },
    { url: `${X}/api/items`, method: "POST", body: { title: "New" }, status: 201, headers: { "x-api-key": "k-secret-1" }, answer: item(6, { title: "New" }) },
    { url: `${X}/api/items/6`, method: "DELETE", status: 204, headers: { "x-api-key": "k-secret-1" } },
  ]),
  "uuids, a bare list, offsets, a cookie": [
    { url: `${X}/notes?offset=0&limit=2`, headers: { cookie: "sid=secretcookie" }, answer: [item("7d444840-9dc0-4d1b-9f9a-5cf2b1d0a001"), item("7d444840-9dc0-4d1b-9f9a-5cf2b1d0a002")] },
    { url: `${X}/notes?offset=2&limit=2`, headers: { cookie: "sid=secretcookie" }, answer: [item("7d444840-9dc0-4d1b-9f9a-5cf2b1d0a003")] },
    { url: `${X}/notes/7d444840-9dc0-4d1b-9f9a-5cf2b1d0a001`, headers: { cookie: "sid=secretcookie" }, answer: item("7d444840-9dc0-4d1b-9f9a-5cf2b1d0a001") },
    { url: `${X}/notes/7d444840-9dc0-4d1b-9f9a-5cf2b1d0a002`, method: "PUT", body: { title: "B", done: true }, headers: { cookie: "sid=secretcookie" }, answer: item("7d444840-9dc0-4d1b-9f9a-5cf2b1d0a002", { title: "B", done: true }) },
  ],
  "GraphQL": [
    { url: `${X}/graphql`, method: "POST", body: { operationName: "Boards", query: "query Boards { boards { id name } }", variables: {} }, headers: { authorization: "Bearer abc.def" }, answer: { data: { boards: [{ id: "b1", name: "One" }, { id: "b2", name: "Two" }] } } },
    { url: `${X}/graphql`, method: "POST", body: { operationName: "AddCard", query: "mutation AddCard($t: String!) { add(t: $t) { id } }", variables: { t: "Buy milk" } }, headers: { authorization: "Bearer abc.def" }, answer: { data: { add: { id: "c9" } } } },
  ],
  "a form, basic sign-in": [
    { url: `${X}/v1/charges`, method: "POST", form: { amount: "500", currency: "eur" }, headers: { authorization: `Basic ${btoa("sk:secret")}` }, status: 200, answer: { id: "ch_8dk2l1mm", amount: 500, currency: "eur" } },
    { url: `${X}/v1/charges/ch_8dk2l1mm`, headers: { authorization: `Basic ${btoa("sk:secret")}` }, answer: { id: "ch_8dk2l1mm", amount: 500, currency: "eur" } },
  ],
  "a stream of tokens that ends with [DONE]": [
    { url: `${X}/v1/chat`, method: "POST", body: { prompt: "Hello", stream: true }, headers: { authorization: "Bearer abc" }, events: `${["He", "llo"].map((delta) => `data: ${JSON.stringify({ type: "delta", delta })}\n\n`).join("")}data: ${JSON.stringify({ type: "stop", reason: "end" })}\n\ndata: [DONE]\n\n` },
    { url: `${X}/v1/models`, headers: { authorization: "Bearer abc" }, answer: { models: [{ name: "small" }, { name: "large" }] } },
  ],
  "no sign-in, a refusal": [
    { url: `${X}/weather?city=Oslo`, answer: { city: "Oslo", celsius: -3.5, wind: null } },
    { url: `${X}/weather?city=Nowhere`, status: 404, answer: { status: 404, title: "Unknown city" } },
  ],
};
