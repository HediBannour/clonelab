# CloneLab

**One HAR file in. OpenAPI spec, typed client and mock server out.**

Use a web app with the Network tab of your browser open, save the recording as a HAR file, and give it to CloneLab. It works out how the API behaves, writes original MIT code, runs it and scores it. All on your computer. [中文](README.zh-CN.md)

[![A recording of the network goes in. A backend that answers comes out, with a score of 100 out of 100.](docs/media/api.gif)](https://clonelab.sillageresearch.com/labs/api)

```bash
npx clonelab-agents analyze product.har
```

| You get | What it is |
| --- | --- |
| `openapi.json` | The contract, in OpenAPI 3.1 |
| `client.ts` | A typed client, with retries, pages and streams |
| `server.ts` | A mock server with invented data in memory: `node server.ts` |
| `contract.test.ts` | Tests that try any server the way the original was used |
| `evidence.md` | What was seen, what was worked out, and what nobody knows yet |

Tokens, names and messages are dropped while the recording is read. They reach neither the report nor the code. No recording at hand? `npx clonelab-agents demo api` studies an invented one.

To let your agent do it, connect Claude Code, Claude Desktop, Cursor and Codex once, with `npx clonelab-agents setup`. Then ask, in your own words:

> Use CloneLab to study ~/Downloads/product.har, and give me a typed client and a backend for my tests.

You can also add it from the agent itself:

| In | Do this |
| --- | --- |
| Claude Code | `/plugin install clonelab --marketplace HediBannour/clonelab` |
| Codex | `codex plugin marketplace add HediBannour/clonelab`, then `codex plugin add clonelab@clonelab` |
| Cursor, VS Code | [<img src="https://cursor.com/deeplink/mcp-install-dark.svg" alt="Add to Cursor" height="28">](https://cursor.com/install-mcp?name=clonelab&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImNsb25lbGFiLWFnZW50cyIsIm1jcCJdfQ%3D%3D) [<img src="https://img.shields.io/badge/VS_Code-Install_Server-0098FF?style=flat-square&logo=visualstudiocode&logoColor=white" alt="Install in VS Code" height="28">](https://vscode.dev/redirect/mcp/install?name=clonelab&config=%7B%22type%22%3A%22stdio%22%2C%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22clonelab-agents%22%2C%22mcp%22%5D%7D) |

## Not only APIs

**Rebuild any software from the outside. Get clean MIT code.**

Show your agent a page, a conversation with another agent, a game or a sound. CloneLab works out how it behaves, writes original code, runs it, and scores it.

![Four things are shown to CloneLab, and four programs come out: a game, a backend, an agent and a design system.](docs/media/clonelab.gif)

Every product in this picture is invented, and everything on the screen is real output. The [whole film](docs/media/clonelab.mp4) lasts a minute. You can use the same six programs [on the site](https://clonelab.sillageresearch.com).

```bash
npx clonelab-agents demo all     # see it work: no network, no key, nothing to install
npx clonelab-agents setup        # connect your agents
```

The package is called `clonelab-agents`. If you install it with `npm install -g clonelab-agents`, the command is `clonelab`.

## What you can show, and what you get

| You show | You get | How it is checked |
| --- | --- | --- |
| **An interface**: a public page, a screenshot, a screen recording | The component in 8 formats, its curve, its tokens | It is used with a pointer and a keyboard, and measured |
| **An API**: a HAR file, saved from the Network tab of your browser | A typed client, OpenAPI 3.1, a backend that answers, contract tests | Every route is called, then called wrongly |
| **An agent**: a conversation with its tool calls, or a list of MCP tools | A harness with approvals, limits, retries and saved runs, an API with live events, a console | A model that behaves badly on purpose tries to get past it |
| **A platform game**: a recording where the view stands still, or the path of the character | A new game with the same jump, its own level, drawings and sounds | A stopwatch on each jump, and a robot that has to finish the level |
| **Sounds of an interface**: a recording | Web Audio code without any audio file, and a page to tune each sound | Each sound is played, then measured again |
| **A design system**: a stylesheet, or a page | One file of twenty values, and all that follows: two themes, sixteen components, CSS, Tailwind CSS 4, React Native and design tokens | Every pair of colours is measured in both themes |

One command takes all of them. It recognises what you give it:

```bash
npx clonelab-agents analyze https://example.com
npx clonelab-agents analyze product.har
npx clonelab-agents analyze conversation.jsonl
npx clonelab-agents analyze jump.mp4 --as game
```

| | | |
| --- | --- | --- |
| [![The backend of an API, tried route by route](docs/media/api.png)](https://clonelab.sillageresearch.com/labs/api) | [![An agent that waits for an answer before it changes a file](docs/media/agent.png)](https://clonelab.sillageresearch.com/labs/agent) | [![A small character jumps over the roofs of a town at night](docs/media/game.png)](https://clonelab.sillageresearch.com/labs/game) |
| [![Six sounds, drawn as scores](docs/media/sound.png)](https://clonelab.sillageresearch.com/labs/sound) | [![One screen, half in the light theme and half in the dark one](docs/media/system.png)](https://clonelab.sillageresearch.com/labs/system) | [![An agent asks before it calls the API](docs/media/product.png)](https://clonelab.sillageresearch.com/labs/product) |

## It says how it knows

A study keeps its evidence, sentence by sentence. This is a part of `evidence.md` for the API above:

| | What we say | Test |
| --- | --- | --- |
| Seen | listProjects is read in parts: cursor asks for the next one, taken from next_cursor, limit says how many. | proved by "Pages" |
| Seen | A call that creates something carries idempotency-key, so sending it twice counts once. | proved by "Sent twice" |
| Seen | The server says how much is left before it refuses (x-ratelimit-limit, x-ratelimit-remaining). | no test covers it |
| Worked out | approveRun answers { id, project_id, status, steps, created_at }. | proved by "Shapes" |
| Not known | Which routes exist that nobody called? | Go through every screen of the product once. |

- **Seen, worked out, assumed, not known.** Each sentence says which, and what it rests on. What is not known comes with the way to find out.
- **`verify` runs the code**, cut from the network, and writes the result next to each sentence. The score has four parts of 25 points, and says what to fix first. A part where nothing could be tried gives no point: the others count for more.
- **A score belongs to the code that earned it.** Change a file, and it has to be earned again.

## Put it together

```bash
npx clonelab-agents blueprint --name "My product"
```

It takes the studies you made and writes one folder that starts with `npm start`, with nothing to install. The routes of the API become tools of the agent, and the agent asks a person before it changes anything. `BLUEPRINT.md` says what is connected, what is left for you, in which order to build, and what nobody knows yet.

It is a solid start and not a finished product: no accounts, no payments, and data in memory.

## Interfaces, in detail

![A pill navigation moves. Its position is measured frame by frame, and the spring is rebuilt from the dots.](docs/demo.gif)

The dots are positions read frame by frame in the browser. The line is the spring that CloneLab rebuilt from them: stiffness 422 and damping 30.2, for 420 and 30 in the code.

| You show | CloneLab measures |
| --- | --- |
| A public page | At 1440 and 390 px wide: sections, columns, spacing, type, colours and contrast. Hover, focus, and what menus, tabs and accordions open. What the scroll does. CSS transitions and keyframes |
| A screenshot | Palette, contrast, blocks, columns, spacing, corner radius |
| A screen recording | What moves and when: anticipation, enter, hold, overshoot, settle, exit. Stagger, symmetry, a `cubic-bezier` and a spring with the error of each, a storyboard of stills |

`preview` lets you shape the curve by hand, at 0.25× if you like, and copy the code in every format. `match` says whether an open-source component already does this, and under which licence. Sometimes the best answer is to write nothing.

### Formats and licences

| Format | What it is | Licence |
| --- | --- | --- |
| `react-tailwind` | React and Tailwind CSS 4, no animation library | MIT |
| `css` | One HTML file, no dependency | MIT |
| `motion` | React and Tailwind CSS 4 with [Motion](https://motion.dev) | MIT |
| `vue`, `svelte` | One single-file component | MIT |
| `single-file-html` | A demo page to send to someone. It refuses every network request | MIT |
| `tokens-json` | Colours, sizes and curves in the format of the W3C community group, and as CSS variables | MIT |
| `gsap` | React and Tailwind CSS 4 with [GSAP](https://gsap.com) | The code is MIT. **GSAP is not**: it has its own free licence, the [standard "no charge" licence](https://gsap.com/community/standard-license/) |

The GSAP licence allows commercial use at no cost. It does not allow GSAP inside a no-code tool that competes with Webflow. If you are not sure, pick any other format: none of them depends on GSAP. Nothing else that CloneLab writes uses it.

## Commands

```bash
npx clonelab-agents setup                       # connect your agents (--dry-run, --remove)
npx clonelab-agents doctor                      # check Node.js, browser and ffmpeg
npx clonelab-agents demo [ui|api|agent|game|sound|system|all]
npx clonelab-agents analyze <address or file>   # study anything
npx clonelab-agents evidence latest             # what is certain, and what is not
npx clonelab-agents verify latest               # run it, score it, say what to change
npx clonelab-agents preview latest              # use it next to its score and its evidence
npx clonelab-agents blueprint                   # put your studies in one product
npx clonelab-agents match latest                # is there an open-source component like it?
npx clonelab-agents generate latest --target vue
npx clonelab-agents card latest                 # a picture to share, drawn from the numbers
npx clonelab-agents publish latest              # optional, anonymised, asks first
```

`npx clonelab-agents --help` lists every option. Every command takes `--json`. `verify --min 90` makes it fail in CI.

Everything is kept in `.clonelab`, in your project:

```
.clonelab/api-orchard-c84770/
  report.md            what it is and how it behaves
  evidence.md          every sentence, what it rests on, and its proof
  study.json           the specification that the code is made from
  verify.json          the last score
  code/                the program, with its own README and tests
```

## What it needs

- **Node.js 22.13 or later.** The programs it writes run as they are with 22.18 or later.
- **Chrome, Edge or Chromium** for the full reading of a page, and for most of `verify`. Without one, CloneLab reads the HTML and CSS only and says so.
- **ffmpeg** for videos, and for sounds that are not WAV.

`npx clonelab-agents doctor` tells you what is there and what is missing. Nothing is installed behind your back.

## Connect an agent by hand

`setup` shows every change before it makes it, keeps a dated copy of each file, and `--remove` takes it back. To do it yourself, any MCP client that can start a local program works. The command is `npx`, the arguments are `-y clonelab-agents mcp`.

```bash
claude mcp add --scope user clonelab -- npx -y clonelab-agents mcp
```

```json
{ "mcpServers": { "clonelab": { "command": "npx", "args": ["-y", "clonelab-agents", "mcp"] } } }
```

```toml
# ~/.codex/config.toml
[mcp_servers.clonelab]
command = "npx"
args = ["-y", "clonelab-agents", "mcp"]
```

[`plugins/clonelab`](plugins/clonelab) holds the plugin for Claude Code and Codex: the same server, and a skill that tells the agent how to use it.

On Windows the command is `cmd` and the arguments start with `/c npx`. `setup` writes that by itself. Chat websites cannot start a program on your computer, so ChatGPT in a browser cannot use CloneLab. ChatGPT for desktop reads the Codex settings.

Tools: `clonelab_analyze_url`, `clonelab_analyze_image`, `clonelab_analyze_video`, `clonelab_analyze_file`, `clonelab_evidence`, `clonelab_verify`, `clonelab_blueprint`, `clonelab_match`, `clonelab_generate_code`, `clonelab_list_local`, `clonelab_doctor`, `clonelab_publish`.

## Clean-room

CloneLab looks at behaviour from the outside and writes new code from its notes. It does not keep or reuse source code, instructions, text, logos, images or audio. It does not go around a login, a CAPTCHA or a paywall: it stops and says so. Every program it writes says `clean-room reconstruction`.

- **Your files stay private.** Tokens, names and messages in a recording are dropped while it is read. They reach neither the report nor the code. There is no telemetry.
- **On a page**, it points, presses Tab, and opens menus, tabs and accordions, then closes them. While it does, the browser refuses everything that would send something or leave the page. `--no-interact` presses nothing.

That is a way of working, not legal advice. Read the [disclaimer](DISCLAIMER.md) and the [security policy](SECURITY.md).

## Limits, honestly

- **It only knows what you showed.** Rules hidden on a server, screens you never opened and a private data model stay unknown.
- **The score judges what was written against what was measured.** 100 does not mean "identical to the original", and it does not compare pictures.
- **Interfaces** start from one of 14 patterns. They are not pixel copies, on purpose. Movement that JavaScript draws frame by frame has to be recorded.
- **APIs**: the backend keeps invented examples in memory. WebSocket messages are described and not rebuilt.
- **Agents**: the harness asks, but it does not lock in a command that you allow. Use a container for work you do not watch.
- **Games**: platform games seen from the side, with one character.
- **Sounds**: short sounds of an interface. Not voices, not music.
- **Design systems**: the theme you show is measured, the other one is worked out. React Native gets the tokens, not the screens.
- **Not yet**: native apps, 3D games, whole sites in one go, workflows. [ROADMAP.md](ROADMAP.md) says why, and what would make each of them solid.

## Work on CloneLab

```bash
pnpm install
pnpm dev        # the site, on http://localhost:4321
pnpm verify     # types, lint, tests, build, browser check, privacy audit
```

To try the command line from the source: `pnpm --filter clonelab-agents build`, then `node packages/cli/dist/cli.js --help`.

| Folder | What it is |
| --- | --- |
| `packages/core` | The labs: reading, evidence, specification, generators, judges |
| `packages/core/kits` | The small programs that studies are made of: backend, harness, game, sounds, design system |
| `packages/cli` | The `clonelab` command, published on npm as `clonelab-agents` |
| `packages/mcp` | The local MCP server, included in the command |
| `plugins/clonelab` | The plugin for Claude Code and Codex: the server, and a skill |
| `packages/cloudflare-api` | Optional gallery: a Worker and a D1 database |
| `apps/dashboard` | The website, a folder of static files |

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how a lab works and how to add one. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to help. [docs/DEPLOY.md](docs/DEPLOY.md) explains how to put it online on free plans.

The addresses and names live in one file, [`clonelab.config.json`](clonelab.config.json):

| Setting | Use | Empty means |
| --- | --- | --- |
| `siteUrl` | Canonical address, sitemap, share links | |
| `libraryUrl` | The library that this project belongs to, in the footer of the site | No link |
| `githubRepo` | `account/name`, for the star counter and links | The site shows Star, without a number |
| `npmPackageName` | The name in every command | |
| `apiBaseUrl` | Address of the gallery | Official examples only, `publish` writes a file |
| `catalogUrl` | Address of an `llms.txt` that lists your own components, read by `match` | `match` uses its built-in list only |
| `xAccount` | Your X account, without `@`, in the footer of the site | No link |
| `contactEmail` | The address to write to, in the footer of the site. `pnpm audit:privacy` accepts no other | No link |
| `otherRepos` | Other projects of the same author, as `account/name`. `pnpm audit:privacy` accepts these addresses in the texts | No other address is accepted |

## Contact

[@BannourHedi on X](https://x.com/BannourHedi), or [hello@sillageresearch.com](mailto:hello@sillageresearch.com).

## From the same author

- [Movepedia](https://github.com/HediBannour/movepedia): 2,000 exercises in 3D, free to use in your app.
- [Sillage Research](https://github.com/HediBannour/sillage-research): free React components, WebGL effects and 100 SaaS sites to copy.

## Licence and thanks

[MIT](LICENSE), for CloneLab and for the code it writes. The `gsap` format uses [GSAP](https://gsap.com/community/standard-license/), which is free to use under its own licence, not MIT. See [Formats and licences](#formats-and-licences). The site uses the fonts Mona Sans and Commit Mono, under the SIL Open Font License.

Reading [REA](https://github.com/morluto/rea) convinced us that a tool like this one should keep its evidence. No code of it is used here.

Not affiliated with Anthropic, OpenAI, Cursor, or the makers of anything you study.
