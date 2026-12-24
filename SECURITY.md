# Security and clean-room policy

## Report a vulnerability

Use **Report a vulnerability** in the Security tab of the repository. Please do not open a public issue for it. Say what an attacker gains and how to reproduce it. Only the latest version is supported.

## What clean-room means here

CloneLab observes software from the outside and writes new code from those observations.

It measures structure, sizes, colours, states, timing and curves of an interface; routes, types and order of the calls of an API; tools, turns and approvals of an agent; the path of a jump; the notes of a sound; the values of a stylesheet.

It never:

- keeps or outputs the source code, text, instructions, logos, icons, images or audio of what it studies;
- signs in, submits a form, or presses a control that could do something;
- goes around a login, a CAPTCHA, a paywall or a refusal from the server. It stops and says why.

Pictures of the page, `reference.jpg` and `reference-mobile.jpg`, stay in the local folder so that you and your agent can look at them. They are never published, never drawn on a card, and must not be reused.

### What it presses

To know what a menu, a tab or an accordion does, CloneLab has to open it. It presses at most six controls per page, and only those that say they open something here (`aria-expanded`, `aria-haspopup`, `role="tab"`, `<summary>`). It leaves alone links, submit buttons, and any control whose words announce an action, in several languages.

From the first of these tries until the window closes, the browser refuses every request that is not a plain reading, every change of page, every new window and every WebSocket message. The report says how many were refused. `--no-interact`, or `interact: false` for an agent, presses nothing at all.

You remain responsible for what you analyse and what you ship. Trademarks, patents, design rights, database rights and the terms of a site can apply even to original code. This document is not legal advice.

### What it drops while it reads

A recording of the network holds your session. A conversation with an agent holds its instructions, your files and sometimes keys. CloneLab reads them on your computer and keeps the shape only: names of fields, types, statuses, the number and the order of steps. Values, addresses of hosts, texts, prompts and descriptions of tools are dropped before anything is written. The report shows the name of the file you gave, and nothing else from outside its shape.

Names of routes and fields are kept, because the code needs them. If a name is itself a secret, do not record it.

The recording itself is never copied into `.clonelab`. It stays where you put it, with everything in it. Delete it when you are done.

## What stays on your computer

Everything, unless you run `clonelab publish`. There is no telemetry.

`publish` only takes interfaces. It shows the exact content first and asks. It sends the pattern, the settings, colours, section sizes and movements. It never sends the address, file names, pictures, typefaces or your code. The list of fields is closed, and a sanitizer removes paths, emails, keys and addresses from what is left. An agent has to call the tool twice. The first call only returns the content and a code. The second call needs that code, and the code stops working as soon as the content changes.

## How it protects you

| Risk | Protection |
| --- | --- |
| A page that points to your private network | Every connection goes through a local filter that resolves the name, refuses private and reserved addresses, and connects to the address it checked. WebRTC, which would go around the filter, is limited to it. `--allow-private` turns this off for one command. |
| A page that attacks the browser | A fresh context without your cookies or sign-ins, with the sandbox of the browser on. If your computer does not allow it, `clonelab doctor` says so. No download, no dialog, no popup, no service worker, no shared worker. The browser is closed after 90 seconds, whatever the page does, and as soon as you or your agent stop CloneLab. Only the browser CloneLab started is ever closed. |
| A page or picture with instructions for your agent | Reports hold measurements and never the text of the page. Names that a page chooses (tags, roles, fonts, properties) are kept only if they are on a list of known words. The picture is announced as data, not instructions. |
| A crafted image or video, or a file name that looks like a command | Limits on the size of the file, on its dimensions and on what it unpacks to. ffmpeg is started without a shell, receives the name as one argument, and can only open the file you name, not the network. |
| A project that contains planted analyses | An id is a plain name, never a path. CloneLab does not write through a link, so a folder of analyses cannot be used to overwrite a file elsewhere. |
| Generated code | Values are validated before they reach a template. Names are restricted to identifiers. The demo page tells the browser to refuse every request. |
| A recording made to put its own words in the code | Every name has to fit a strict pattern before it reaches a generator. The tests feed it `__proto__`, closing tags, line separators and code, in every place that takes a name. |
| Code of a study that somebody changed | It runs in the closed browser below. It runs in Node.js only when every file is word for word what CloneLab writes today, which is worked out again each time. |
| `verify --against`, which creates and deletes things | Only a server on this computer or its network, and only what it created itself is deleted. An agent cannot start it unless you set `CLONELAB_ALLOW_PRIVATE=1`: it gives you the command instead. |
| A component that attacks `verify` | It runs in a browser of its own, where requests are refused, the content policy forbids them, and the only way out is a proxy that does not exist. |
| A component that attacks `preview` | It runs in a frame without an origin. It cannot read the page or your files, use the network, or open a window. The server listens on this computer only and refuses requests made under another name. The curve editor accepts numbers within bounds and nothing else. |
| The servers that a study starts (`node server.ts`, `npm start`) | They listen on this computer only. An agent and a blueprint also refuse requests made under another name or from another site. The files of an agent stay in the folder you chose, through links too. |
| An agent that is talked into something | The generated harness asks before it writes, runs or sends. Once it has read words of strangers, nothing leaves without a person, whatever the rules say. |
| The catalogue of `match` | Read through the same filter as pages, up to 500 kB. Only names, addresses and a few known words are kept. |
| `setup` breaking a configuration | It shows the change, keeps a dated copy, replaces the file in one step, and refuses to touch a file it cannot parse. |
| Community items | They hold no code. The site validates them again, rebuilds the component, and runs it in a frame without an origin. |

## Known limits

- A site that treats a plain reading (`GET`) as an action, or that sends by itself as soon as it opens, behaves as it would with any visitor.
- The frame of `preview` runs code from your own folder in your own browser. Browsers have no reliable way to forbid WebRTC to a frame, so a hostile component could still make a connection from there, without anything of yours to send.
- An agent that uses CloneLab has its own permissions. CloneLab cannot restrict them, and it cannot check that the agent really showed you a preview before it used the code.
- The generated harness asks before it runs a command. It does not lock that command in: once you allow it, it can do what you can do. Use a container for work you do not watch.
- A picture can contain text that tries to steer an agent. Labelling it as data helps and does not guarantee anything.
- The sanitizer looks for known shapes of secrets. Read the preview before you publish.
