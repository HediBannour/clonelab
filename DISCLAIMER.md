# Disclaimer

CloneLab is a tool for learning from software that you may use, and for writing your own. This page says what it does not do for you. It is not legal advice.

## What is yours to check

- **Your right to look.** Study what you own, what is public, or what you have permission to study. The terms of a service can forbid recording it, testing it, or building something that competes with it.
- **Other people's rights.** Original code can still infringe a trademark, a patent, a design right, a database right or a trade secret. Look and feel can be protected in some countries. A tune, a name, a logo or a colour can identify a brand.
- **Other people's data.** A recording of the network or a conversation with an agent can hold personal data, even if CloneLab drops it while reading. Make recordings with your own account, keep them private, and delete them when you are done.
- **What you ship.** The programs are starting points. Read them, test them, and add what your product needs: accounts, permissions, storage, backups, privacy.

## What clean-room means here

CloneLab observes behaviour and writes a specification. Its generators only see the specification. They never see source code, text, instructions, images or audio of what was studied.

In law, clean-room work also depends on people: who looked, who wrote, and what they knew before. A tool cannot do that part for you. If it matters for your company, ask a lawyer before you start.

## What a score means

A score out of 100 compares what was written to what was measured, on this computer, at that moment. It is not a certificate of security, of accessibility, or of likeness to the original.

## Money

CloneLab is free and calls no paid service. One file of the agent harness, `claude.ts`, can call a model with your own key, and only when you start it with `--live`. That is billed to your account by its provider.

## Licences

CloneLab and the code it writes are under the [MIT licence](LICENSE), without warranty of any kind. Some outputs use other people's libraries, under their own licences:

| Where | Library | Licence |
| --- | --- | --- |
| Format `gsap` | GSAP | [Standard "no charge" licence](https://gsap.com/community/standard-license/). It is not MIT |
| Format `motion` | Motion | MIT |
| Formats `react-tailwind`, `vue`, `svelte` | React, Tailwind CSS, Vue, Svelte | MIT |
| `claude.ts` in an agent harness, if you use it | The SDK of Anthropic | Apache 2.0. The service it calls has its own terms |

Names of products are used only to say what CloneLab works with. They belong to their owners, who have no part in this project.
