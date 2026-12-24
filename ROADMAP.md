# Roadmap

A subject becomes a lab only when CloneLab can do six things with it: observe it, keep the evidence, write a specification, write original code, run that code, and score it. The last two decide. If we cannot check it, we do not ship it.

That is why this page exists: it says what is missing, and what would make it solid. There is no date.

## Works today

| | Observes | Writes | Checks |
| --- | --- | --- | --- |
| Interfaces and motion | Pages, screenshots, recordings | 8 formats | In a browser, with a pointer and a keyboard |
| APIs | HAR files | Client, backend, OpenAPI, contract tests | Every route, in the good way and in the wrong way |
| Agents | Conversations, lists of MCP tools | Harness, service, console | Models that behave badly on purpose |
| Games | Recordings and paths of platform games | A playable game | A stopwatch and a robot |
| Sounds | Recordings | Web Audio, WAV files | Played and measured again |
| Design systems | Stylesheets and pages | Tokens, components, two themes | Contrast, states and keyboard |
| Products | The studies above | One folder that starts | The agent works on the API, and has to ask |

## Next

**Connect the interface to the API.** `blueprint` joins the agent and the API, and leaves the interface to you. *Solid when* a list and a form of the interface show what the backend answers, in a browser, errors and waiting included.

**Whole sites.** `clonelab map`: visit the public pages of one site, slowly, respecting `robots.txt`, and say which pages share a layout and which were not seen. *Solid when* it finds every page of an invented site, and never leaves it, even when the site tries to make it.

**WebSocket in the backend.** The messages are already described in the report. *Solid when* the typed client and the backend replay a recorded exchange in the same order.

**GraphQL as tools.** An API made of GraphQL only is not turned into tools for the agent yet. *Solid when* the joint score works on it as it does on REST.

## Later

**Workflows and automations.** Read the runs of an automation, and write typed steps with retries, waiting and approvals. *Solid when* each step can fail once, at any point, and nothing is done twice. The harness of the agent lab already does this for tools, so it is the place to start.

**SwiftUI.** Tokens first, then the components of the design system. *Solid when* a Mac compiles them and compares pictures of them. Nothing was tried yet, so nothing is offered.

**React Native.** The tokens are written today, and checked for their types. Screens come next. *Solid when* they run in a simulator and are used by a robot.

**More kinds of games.** A view that follows the character, games seen from above, games without a jump. *Solid when* the numbers of an invented game are found again from its recording, as they are today for a jump.

**Shaders.** A recording shows the picture and not the formula, so a rebuild would be a guess. *Solid when* there is a small family of effects, such as noise, ripples and gradients, whose settings can be found again from the picture.

**More languages** for the client and the backend. *Solid when* they pass the same contract as the TypeScript ones.

## Not planned

- Going around a login, a CAPTCHA, a paywall or a protection of any kind.
- Reading or decompiling the code of a product. CloneLab looks from the outside.
- Pixel copies, or taking logos, texts, voices, music or pictures.
- An account, a cloud version, or telemetry.

## Have a say

Open an issue with something you could not study. Say what you showed, what you expected, and how one could check that the result is right. The last part is the one that moves things up this page.
