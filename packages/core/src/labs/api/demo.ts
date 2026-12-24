/**
 * A recording of an invented product, "Orchard", where an agent does research and people approve what it does.
 * Everything in it was made up for CloneLab, down to the names. It also holds what a real recording holds and a
 * study must never keep: a credential, an email address, words that somebody wrote.
 */
type Json = Record<string, unknown>;
interface Call { method: string; path: string; body?: unknown; status?: number; answer?: unknown; events?: string; took?: number; after?: number; signed?: boolean; host?: string; type?: string; headers?: Json; resource?: string }

const pairs = (values: Json) => Object.entries(values).map(([name, value]) => ({ name, value: String(value) }));

export const DEMO_SECRETS = ["not-a-real-token-5151", "ada.lindqvist@example.com", "Ada Lindqvist", "Compare heat pumps", "tok_live_shouldneverappear", "Cold climate brief", "orchard.example"];

export function demoHar(): unknown {
  let clock = Date.UTC(2026, 10, 3, 9, 0, 0);
  const entries: unknown[] = [];
  const add = ({ method, path, body, status = 200, answer, events, took = 40, after = 300, signed = true, host = "api.orchard.example", type, headers = {}, resource = "fetch" }: Call) => {
    clock += after;
    const mimeType = type ?? (events === undefined ? "application/json; charset=utf-8" : "text/event-stream");
    entries.push({
      startedDateTime: new Date(clock).toISOString(), time: took, _resourceType: resource,
      request: {
        method, url: `https://${host}${path}`, httpVersion: "h2",
        headers: pairs({ accept: "application/json", ...(signed && { authorization: "Bearer not-a-real-token-5151" }), ...(body !== undefined && { "content-type": "application/json" }), ...headers }),
        ...(body !== undefined && { postData: { mimeType: "application/json", text: JSON.stringify(body) } }),
      },
      response: { status, headers: pairs({ "content-type": mimeType, "x-ratelimit-limit": 120, "x-ratelimit-remaining": 120 - entries.length }), content: { mimeType, ...(events === undefined ? answer !== undefined && { text: typeof answer === "string" ? answer : JSON.stringify(answer) } : { text: events }) } },
    });
  };
  const day = (n: number) => new Date(Date.UTC(2026, 9, n, 8, 30)).toISOString();
  const owner = { id: "usr_9kd02m", name: "Ada Lindqvist", email: "ada.lindqvist@example.com" };
  const project = (n: number, more: Json = {}): Json => ({ id: `prj_${["a81kz0", "b72ly1", "c63mx2", "d54nw3", "e45ov4", "f36pu5", "g27qt6"][n] ?? "z00000"}`, name: ["Cold climate brief", "Battery suppliers", "Tram timetable", "Garden plan", "School meals", "River levels", "Night trains"][n], status: n === 3 ? "archived" : "active", sources: 4 + n, owner_id: owner.id, created_at: day(n + 1), ...(n % 2 ? { note: "Ask Sam first" } : {}), ...more });
  const failure = (code: string, message: string) => ({ error: { code, message, request_id: "req_71hs0a" } });

  add({ method: "GET", path: "/", host: "app.orchard.example", type: "text/html", answer: "<!doctype html><title>Orchard</title>", resource: "document", signed: false });
  add({ method: "GET", path: "/assets/app.9f2c.js", host: "app.orchard.example", type: "text/javascript", answer: "/* not read */", resource: "script", signed: false });
  add({ method: "GET", path: "/v1/me", answer: { ...owner, plan: "team", seats: 5 } });
  add({ method: "GET", path: "/v1/projects?limit=3", answer: { data: [0, 1, 2].map((n) => project(n)), next_cursor: "prj_c63mx2", has_more: true } });
  add({ method: "GET", path: "/v1/projects?limit=3&cursor=prj_c63mx2", answer: { data: [3, 4, 5].map((n) => project(n)), next_cursor: "prj_f36pu5", has_more: true } });
  add({ method: "GET", path: "/v1/projects?limit=3&cursor=prj_f36pu5", answer: { data: [project(6)], next_cursor: null, has_more: false } });
  add({ method: "GET", path: "/v1/projects?limit=3&status=archived", answer: { data: [project(3)], next_cursor: null, has_more: false } });
  add({ method: "POST", path: "/collect", host: "stats.example", status: 204, body: { page: "projects" }, signed: false });
  add({ method: "GET", path: "/v1/projects/prj_a81kz0", answer: project(0) });
  add({ method: "GET", path: "/v1/projects/prj_b72ly1", answer: project(1) });
  add({ method: "POST", path: "/v1/projects", status: 201, body: { name: "Compare heat pumps", note: "For the north side" }, headers: { "idempotency-key": "tok_live_shouldneverappear" }, answer: project(0, { id: "prj_h18rs7", name: "Compare heat pumps", note: "For the north side", sources: 0 }) });
  add({ method: "POST", path: "/v1/projects", status: 422, body: { name: "" }, headers: { "idempotency-key": "k2" }, answer: failure("invalid_request", "name must not be empty") });
  add({ method: "PATCH", path: "/v1/projects/prj_h18rs7", body: { name: "Compare heat pumps, north" }, answer: project(0, { id: "prj_h18rs7", name: "Compare heat pumps, north", sources: 0 }) });

  // The agent works, says what it does while it does it, and stops to ask before it spends anything.
  const run = (id: string, status: string): Json => ({ id, project_id: "prj_h18rs7", status, steps: status === "queued" ? 0 : 6, created_at: day(20) });
  add({ method: "POST", path: "/v1/projects/prj_h18rs7/runs", status: 202, body: { goal: "Compare heat pumps", max_steps: 12 }, answer: run("run_4m0c8x", "queued"), took: 90 });
  add({ method: "GET", path: "/v1/runs/run_4m0c8x", answer: run("run_4m0c8x", "queued"), after: 1000 });
  add({ method: "GET", path: "/v1/runs/run_4m0c8x", answer: run("run_4m0c8x", "running"), after: 1000 });
  add({ method: "GET", path: "/v1/runs/run_4m0c8x", answer: run("run_4m0c8x", "waiting"), after: 1000 });
  add({ method: "GET", path: "/v1/runs/run_4m0c8x", answer: run("run_4m0c8x", "running"), after: 1000 });
  add({ method: "GET", path: "/v1/runs/run_4m0c8x", answer: run("run_4m0c8x", "completed"), after: 1000 });
  const said: [string, Json][] = [
    ["run.started", { run_id: "run_4m0c8x", max_steps: 12 }],
    ["text.delta", { text: "Reading " }], ["text.delta", { text: "the sources." }],
    ["tool.started", { call_id: "call_1", tool: "search_sources", effect: "read" }],
    ["tool.finished", { call_id: "call_1", ok: true, took_ms: 812 }],
    ["text.delta", { text: "Two of them need a purchase." }],
    ["approval.requested", { approval_id: "apr_77", tool: "buy_report", amount: 40 }],
    ["approval.decided", { approval_id: "apr_77", decision: "approved" }],
    ["tool.started", { call_id: "call_2", tool: "buy_report", effect: "write" }],
    ["tool.finished", { call_id: "call_2", ok: true, took_ms: 1440 }],
    ["text.delta", { text: "Done." }],
    ["run.completed", { run_id: "run_4m0c8x", steps: 6, tokens: 18240 }],
  ];
  add({ method: "GET", path: "/v1/runs/run_4m0c8x/events", events: said.map(([name, data], i) => `id: ${i}\nevent: ${name}\ndata: ${JSON.stringify(data)}\n\n`).join(""), took: 5200, resource: "eventsource" });
  add({ method: "POST", path: "/v1/runs/run_4m0c8x/approve", body: { approval_id: "apr_77", decision: "approved" }, answer: run("run_4m0c8x", "running") });
  add({ method: "GET", path: "/v1/projects/prj_zzzzz9", status: 404, answer: failure("not_found", "No such project") });
  add({ method: "GET", path: "/v1/me", status: 401, signed: false, answer: failure("not_signed_in", "Sign in first") });
  add({ method: "DELETE", path: "/v1/projects/prj_h18rs7", status: 204 });
  return { log: { version: "1.2", creator: { name: "CloneLab demo", version: "1" }, entries } };
}
