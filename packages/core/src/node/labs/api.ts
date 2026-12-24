import { lookup } from "node:dns/promises";
import { runContract } from "../../../kits/api/contract.ts";
import { apiLab } from "../../labs/api/index.ts";
import { demoHar } from "../../labs/api/demo.ts";
import { readHar } from "../../labs/api/har.ts";
import { readApi } from "../../labs/api/read.ts";
import { apiSpecSchema } from "../../labs/api/spec.ts";
import { clientNames, exampleIds } from "../../labs/api/write.ts";
import { checksOf, type Finding, findingsSchema, type Rule } from "../../labs/judge.ts";
import { KITS } from "../../labs/kits.ts";
import { toResult } from "../../score.ts";
import { CloneLabError } from "../errors.ts";
import { isPrivateAddress } from "../net.ts";
import type { NodeLab } from "./lab.ts";
import { runProgram } from "./run.ts";

const CONTRACT: Rule[] = [
  { name: "Routes", outOf: 9, fix: "Answer each call with the status and the type that were seen. The table is in report.md.", none: "No route could be tried" },
  { name: "Shapes", outOf: 9, fix: "Send every required field, with its type. The shapes are in shapes.ts.", none: "No answer has a body" },
  { name: "Links", outOf: 4, fix: "An id that one call gives must work in the next one.", none: "No call uses the answer of another" },
  { name: "Life", outOf: 3, fix: "What is created can be read again, and what is deleted is gone.", none: "Nothing is created" },
];
const BEHAVIOUR: Rule[] = [
  { name: "Pages", outOf: 7, fix: "Give the next part from the cursor, and say when it is the last.", none: "No list comes in parts" },
  { name: "Jobs", outOf: 7, fix: "Go through the states in the order that was seen, up to one that ends.", none: "No work goes on after an answer" },
  { name: "Streams", outOf: 7, fix: "Send the events in an order that was seen, and close the stream.", none: "Nothing is streamed" },
  { name: "Sent twice", outOf: 4, fix: "Keep the first answer for each key, and give it again.", none: "No key for repeated calls was seen" },
];
const REFUSALS: Rule[] = [
  { name: "Sign-in", outOf: 9, fix: "Answer 401 without a good credential, on every route that needs one.", none: "No sign-in was seen" },
  { name: "Bad input", outOf: 8, fix: "Check the body before you use it, and answer 400 or 422 with a body that says why.", none: "No route takes a body" },
  { name: "Errors", outOf: 4, fix: "Give every refusal the same shape.", none: "No refusal could be tried" },
  { name: "Too much", outOf: 4, fix: "Put a limit on the size of a body, and answer 413.", none: "No route takes a body, or the server is yours" },
];
const CLIENT: Rule[] = [
  { name: "Calls", outOf: 9, fix: "Send the address, the credential and the body as the contract says.", none: "There is no client" },
  { name: "Reads to the end", outOf: 6, fix: "Follow every part of a list, and put the pieces of a stream back together.", none: "No list in parts and no stream" },
  { name: "Tries again", outOf: 4, fix: "Try again after 429 and 503, and never repeat a call that writes without a key.", none: "There is no client" },
  { name: "Clear errors", outOf: 3, fix: "Turn a refusal into an error with its status and its body.", none: "There is no client" },
  { name: "Stops", outOf: 3, fix: "Pass the signal to fetch, and give up after a time limit.", none: "There is no client" },
];

/** The contract creates, changes and deletes. It is for a server on this computer, never for one that people use. */
async function onlyLocal(url: URL): Promise<void> {
  const hosts = await lookup(url.hostname.replace(/^\[|\]$/g, ""), { all: true }).catch(() => []);
  if (!/^https?:$/.test(url.protocol) || !hosts.length || !hosts.every(({ address }) => isPrivateAddress(address))) {
    throw new CloneLabError(`${url.host} is not on this computer or its network. This creates and deletes things, so it only runs on a server of your own.`, "Example: clonelab verify latest --against http://localhost:3000");
  }
}

export const nodeApiLab: NodeLab = {
  id: "api",
  lab: apiLab,
  takes: "a HAR file, saved from the Network tab of a browser",

  read({ json, name }, { host }) {
    const har = readHar(json);
    if (!har) return null;
    const reading = readApi(har.exchanges, { label: name, broken: har.broken, ...(host && { host }) });
    if (!reading) throw new CloneLabError(host ? `There is no call to an API of ${host} in this recording.` : "There is no call to an API in this recording.", "Open the Network tab first, use the product, then save the HAR with its content.");
    return reading;
  },

  async verify({ id, study }, { files, untouched, missing }, { against, token = "demo" }) {
    const spec = apiSpecSchema.parse(study.spec);
    if (missing.includes("client.ts") || (missing.includes("api.ts") && !against)) throw new CloneLabError(`${missing.join(" and ")} cannot be found, so there is nothing to run.`, `Write it again: clonelab generate ${id}`);
    const ids = exampleIds(spec);
    const findings: Finding[] = [];
    if (against) {
      await onlyLocal(against);
      const base = against.href.replace(/\/+$/, "");
      await fetch(base, { redirect: "manual", signal: AbortSignal.timeout(8000) }).then((answer) => answer.body?.cancel(), (error: Error) => {
        throw new CloneLabError(`${against.host} does not answer: ${(error.cause as Error | undefined)?.message || error.message}`, "Start your server first.");
      });
      findings.push(...await runContract(spec, {
        baseUrl: base, token, ids,
        send: (request) => fetch(request, { redirect: "manual", signal: AbortSignal.timeout(15_000) }),
      }));
    }
    const scripts = Object.fromEntries(Object.entries(files).filter(([path]) => path.endsWith(".ts") && !path.endsWith(".test.ts") && path !== "server.ts"));
    // Our own copies judge. The ones in the folder may have been changed.
    const modules = {
      ...scripts, ...(against && !scripts["api.ts"] && { "api.ts": "export const createBackend = undefined;" }),
      "judge/judge.ts": KITS["api/judge.ts"].source, "judge/contract.ts": KITS["api/contract.ts"].source, "judge/schema.ts": KITS["api/schema.ts"].source,
      "judge/api.ts": 'export * from "../api.ts";', "judge/client.ts": 'export * from "../client.ts";',
    };
    const { result } = await runProgram({ modules, entry: "judge/judge.ts", input: { contract: spec, ids, walks: clientNames(spec).walks, clientOnly: Boolean(against) } }, { untouched });
    findings.push(...findingsSchema.parse(result));
    return toResult({ id, file: against ? against.host : "api.ts", comparedWith: "source" }, [
      { id: "contract", label: "Contract", checks: checksOf(findings, CONTRACT) },
      { id: "behaviour", label: "Behaviour", checks: checksOf(findings, BEHAVIOUR) },
      { id: "refusals", label: "Refusals", checks: checksOf(findings, REFUSALS) },
      { id: "client", label: "Client", checks: checksOf(findings, CLIENT) },
    ]);
  },

  demo: () => { const text = JSON.stringify(demoHar()); return { name: "orchard.har", path: null, text, bytes: new TextEncoder().encode(text), json: JSON.parse(text) as unknown }; },
};
