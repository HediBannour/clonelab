export interface Call { method?: string; url: string; body?: unknown; form?: Record<string, string>; status?: number; answer?: unknown; events?: string; headers?: Record<string, string>; answerHeaders?: Record<string, string>; type?: string; frames?: { type: string; data: string }[] }

const pairs = (values: Record<string, string>) => Object.entries(values).map(([name, value]) => ({ name, value }));

/** A recording of the network, the way a browser saves one. */
export const har = (calls: Call[]) => ({
  log: {
    version: "1.2", creator: { name: "test", version: "1" },
    entries: calls.map(({ method = "GET", url, body, form, status = 200, answer, events, headers = {}, answerHeaders = {}, type: said, frames }, i) => {
      const type = said ?? (events !== undefined ? "text/event-stream" : "application/json");
      const sent = form ? { mimeType: "application/x-www-form-urlencoded", text: new URLSearchParams(form).toString() } : body !== undefined ? { mimeType: "application/json", text: JSON.stringify(body) } : undefined;
      return {
        startedDateTime: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(), time: 30, _resourceType: frames ? "websocket" : "fetch",
        request: { method, url, headers: pairs({ ...(sent && { "content-type": sent.mimeType }), ...headers }), ...(sent && { postData: sent }) },
        response: { status, headers: pairs({ "content-type": type, ...answerHeaders }), content: { mimeType: type, ...(events !== undefined ? { text: events } : typeof answer === "string" ? { text: answer } : answer !== undefined && { text: JSON.stringify(answer) }) } },
        ...(frames && { _webSocketMessages: frames.map((one, n) => ({ ...one, time: n, opcode: 1 })) }),
      };
    }),
  },
});
