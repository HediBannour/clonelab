import { describe, expect, it } from "vitest";
import { EXAMPLES, TARGETS, containsSensitive, generateCode, sanitizeForPublish, sanitizeText } from "../src/index.ts";

// Built from pieces, so that this file does not look like a leak to a secret scanner.
const fake = (...parts: string[]) => parts.join("");
const JWT = fake("eyJ", "hbGciOiJIUzI1NiJ9", ".", "eyJzdWIiOiIxMjM0In0", ".", "c2lnbmF0dXJlLXZhbHVl");

describe("sanitizeText", () => {
  it.each([
    ["Linux path", fake("see /ho", "me/ada/work/shot.png now"), "local-path"],
    ["macOS path", fake("/Us", "ers/ada/Desktop/a b.png"), "local-path"],
    ["Windows path", fake("C:\\Us", "ers\\ada\\shot.png"), "local-path"],
    ["escaped Windows path", fake("C:\\\\Us", "ers\\\\ada\\\\shot.png"), "local-path"],
    ["network share", "\\\\server\\share\\shot.png", "local-path"],
    ["home shortcut", "~/work/shot.png", "local-path"],
    ["file address", fake("file:/", "//tmp/shot.png"), "local-path"],
    ["email", "write to ada.l+x@mail.example.org today", "email"],
    ["bearer header", fake("Authorization: Bea", "rer abcdefghijklmnop1234"), "secret"],
    ["JWT", `x ${JWT} y`, "secret"],
    ["OpenAI-like key", fake("sk", "-proj-abcdefghijklmnop1234"), "secret"],
    ["GitHub token", fake("gh", "p_abcdefghijklmnopqrstuvwxyz0123456789"), "secret"],
    ["AWS key", fake("AK", "IAABCDEFGHIJKLMNOP"), "secret"],
    ["assigned secret", fake("api_", "key = 'abcdef123456ghijkl'"), "secret"],
    ["private key", fake("-----BEGIN RSA PRIV", "ATE KEY-----\nabc\n-----END RSA PRIV", "ATE KEY-----"), "private-key"],
    ["IP address", "host 192.168.1.20 up", "ip-address"],
    ["address with password", "https://ada:hunter22@files.client.test/x", "url"],
    ["link", "https://private.client.test/path?session=1", "url"],
  ])("removes a %s", (_name, input, kind) => {
    const { text, found } = sanitizeText(input);
    expect(found.has(kind as never)).toBe(true);
    expect(text).toContain("[");
    for (const leak of ["ada", "hunter22", "abcdefghij", "192.168", "session=1", "share"]) expect(text).not.toContain(leak);
    // A second pass finds nothing: the replacements are clean themselves.
    expect(sanitizeText(text).found.size).toBe(0);
  });

  it("leaves design data and generated code alone", () => {
    for (const text of ["cubic-bezier(0.16, 1, 0.3, 1)", "@media (min-width: 640px)", "linear(0, 0.5 20%, 1)", "rgba(255, 255, 255, 0.1)", "version 1.2.3", "gsap@3.15.1", "http://www.w3.org/2000/svg", "https://gsap.com/community/standard-license/", "1/2 of the width"]) {
      expect(sanitizeText(text)).toEqual({ text, found: new Map() });
    }
    expect(sanitizeText("https://gsap.com/community/standard-license/?from=ada").found.has("url")).toBe(true);
    for (const { spec } of EXAMPLES) for (const target of TARGETS) expect(containsSensitive(generateCode(spec, target).files)).toBe(false);
  });
});

describe("sanitizeForPublish", () => {
  it("drops sensitive fields whole, at any depth, and says what it did", () => {
    const input = { title: "ok", headers: { a: 1 }, nested: [{ Cookie: "a=b", "x-api-key": "zzz", accessToken: "q", deep: { location: "/x", keep: 3 } }], tokens: { colors: ["#ffffff"] } };
    const { value, removed } = sanitizeForPublish(input);
    expect(value).toEqual({ title: "ok", nested: [{ deep: { keep: 3 } }], tokens: { colors: ["#ffffff"] } });
    expect(removed.map((r) => r.at)).toEqual(["headers", "nested[0].Cookie", "nested[0].x-api-key", "nested[0].accessToken", "nested[0].deep.location"]);
    expect(input.headers).toEqual({ a: 1 });
  });

  it("cleans keys, survives cycles and does not touch the prototype", () => {
    const loop: Record<string, unknown> = { "ada@example.org": 1 };
    loop.self = loop;
    const { value } = sanitizeForPublish(loop);
    expect(Object.keys(value)).toEqual(["[removed email]", "self"]);
    sanitizeForPublish(JSON.parse('{"__proto__": {"polluted": true}}'));
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});
