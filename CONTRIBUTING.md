# Contributing

Thank you for helping. Small, focused changes are the easiest to accept.

## Set up

You need Node.js 22.19 or later, pnpm, Chrome (or Edge, or Chromium) and ffmpeg.

```bash
pnpm install
pnpm verify
```

`pnpm verify` runs everything and writes `STATUS.json`. While you work, run one part:

```bash
pnpm typecheck
pnpm lint
pnpm vitest run packages/core/tests/easing.test.ts
pnpm build && pnpm check:site
```

## Rules

1. **Clean-room.** Never paste code, text, logos, icons or images from someone else's product, in code, tests or fixtures. Describe the behaviour and write it yourself. Test pages, recordings, conversations and sounds are made by the tests.
2. **Nothing personal.** No local path, email, key or real account name, except the contact in `clonelab.config.json`. `pnpm audit:privacy` checks this.
3. **Prove it.** A fix comes with a test that fails without it. A measurement comes with a known truth to compare to.
4. **Honest output.** When CloneLab is not sure, it says so. Do not hide a limit to make a result look better.
5. **Few dependencies.** Explain why a new one is worth it, and check its licence.

## Add a pattern

1. Add its name to `patternIdSchema` in `packages/core/src/schema.ts`.
2. Write `packages/core/src/codegen/<name>.ts` with its stacks. Start from a close one.
3. Register it in `packages/core/src/codegen/index.ts`, and teach `detect.ts` when to suggest it.
4. The tests in `codegen.test.ts` then cover it: valid code, reduced motion, keyboard, no unsafe value.

Animate `transform`, `opacity` or `clip-path`. If the layout has to move, say why in a comment.

## Add a lab

Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Start with the check: how can a machine tell that the result is right? Ideas without a check are welcome too, in [ROADMAP.md](ROADMAP.md).

## Change a kit

The programs in `packages/core/kits` are ordinary TypeScript. After a change:

```bash
pnpm --filter @clonelab/core embed          # put them in the generators
pnpm --filter @clonelab/dashboard scores    # judge the examples again
node apps/dashboard/scripts/film/film.mjs   # only if it can be seen: make the pictures of docs/media again
```

## Pull requests

Explain what changes for the person using CloneLab, and how you checked it. By contributing, you agree that your work is under the MIT licence.
