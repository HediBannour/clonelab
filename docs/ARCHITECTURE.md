# How it is built

## One path for every subject

```
what you show ──► observations ──► evidence ──► specification ──► original code ──► run it ──► score
   a file           measured,       claims,        checked JSON,      written from      cut from    4 × 25
   a page           nothing kept    each with      no text of         the JSON and      the         points
                    but numbers     its reasons    the original       nothing else      network
```

The specification is the wall of the clean room. A generator is a function from that JSON to files. It has no access to what was studied, so nothing of the original can pass by accident. The tests plant secrets, prompts and names in the inputs, then look for them in everything that was written.

## The parts

| Where | What it does | May touch |
| --- | --- | --- |
| `packages/core/src/labs/<lab>` | Reads, specifies, writes. Pure functions | Nothing |
| `packages/core/src/node/labs` | Opens files, runs the code, judges it | Disk, browser, ffmpeg |
| `packages/core/kits/<lab>` | Real TypeScript programs that a study is made of, tested on their own | What the program needs |
| `packages/core/src/evidence.ts` | The ledger: observations, claims, unknowns, proofs | Nothing |
| `packages/core/src/blueprint.ts` | Joins studies in one product | Nothing |
| `packages/cli`, `packages/mcp` | Two doors to the same functions | The terminal, the agent |

Interfaces came first and keep their own path in `packages/core/src` (`schema.ts`, `codegen`, `node/analyze-*.ts`). They share the ledger, the score and the folder with the labs.

## Kits

A study of an API and a study of another API need the same small server. That part is not made of strings: it lives in `packages/core/kits`, as files that the compiler and the tests see. `pnpm --filter @clonelab/core embed` puts them in `src/labs/kits.ts`, which the generators copy next to what they write. Never edit `kits.ts` by hand. `pnpm typecheck` fails when it is out of date.

`kits/<lab>/judge.ts` is the program that scores the others. It runs in the same page as the code, or in Node.js when the code is word for word what CloneLab writes today.

## Evidence

`evidence.json` holds observations (`o1`), claims (`c1`) and unknowns (`u1`). A claim says what it rests on: seen, worked out, or assumed. It can name the check that would prove it. After `verify`, the result of that check is written next to it, with a hash, so an edited ledger is noticed.

A claim without an observation becomes an assumption, whatever the lab says of it.

## Where the code runs

`verify` runs programs that a file on disk could have changed. So:

- in a browser of its own, where every request is refused and the only proxy does not exist;
- in Node.js only when every file is word for word what CloneLab would write from the specification. This is worked out again each time, and nothing in the folder is believed.

## Adding a lab

1. Start with the check. Write down how a machine can tell that the result is right. If you cannot, it belongs in [ROADMAP.md](../ROADMAP.md).
2. Invent an example, with a truth you know. It becomes `demo.ts`, and the first test: the reader has to find that truth again.
3. Write `spec.ts` with zod. Every text field is a closed list or a pattern. Free text never goes through.
4. Write `read.ts`. Give each claim its observations, and ask for what is missing.
5. Write the kit as a real program, then `write.ts`. The same specification always gives the same files.
6. Write `kits/<lab>/judge.ts` with four parts of 25 points. Then break the code on purpose, in the tests, and see the judge name what broke.
7. Add it to `LABS` and `NODE_LABS`. The command line, the MCP server, the blueprint and the site follow. Its page needs words in `apps/dashboard/src/labs.ts`.
