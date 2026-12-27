# Put CloneLab online

Everything here fits in free plans. Nothing below runs by itself: each command is yours to type.

## Before you start

1. Set `githubRepo` in `clonelab.config.json`, and `siteUrl` if you do not use the default. Put your own `xAccount` and `contactEmail`, or leave them empty.
2. Run `pnpm check:release`. It lists what is still missing.
3. Run `pnpm verify`. It must end with "Everything passed".

## The site, on Cloudflare Pages

```bash
pnpm build
npx wrangler login
npx wrangler pages project create clonelab --production-branch main
npx wrangler pages deploy apps/dashboard/dist --project-name clonelab
```

Cloudflare prints an address that ends with `pages.dev`. Put it in `siteUrl`, the address the site is made for.

To use a domain of your own, open the project in the Cloudflare dashboard, then Custom domains, and add it. If the domain is already in the same account, the DNS record is made for you. Once it answers, change `siteUrl`, build and deploy again: the canonical link, the sitemap, `llms.txt` and the share links follow. The first address goes on working.

CloneLab and the library at `libraryUrl` are two repositories and two projects. Once `libraryUrl` is set, the footer links to the library. Nothing else is shared.

## The command, on npm

```bash
npm view clonelab-agents     # "404" means the name is free
pnpm --filter clonelab-agents build
cd packages/cli
npm publish --dry-run        # shows the exact files
npm publish
```

npm asks for two-factor authentication before it takes a package. It also refuses a name that only differs from an existing one by its dashes: that is why the package is `clonelab-agents`, and the command `clonelab`.

After the very first publish, npm shows an empty version, `0.0.0-stage`, while it looks at the package. For a few minutes `npx` says "could not determine executable to run". Wait until `npm view clonelab-agents version` prints the real one.

To use another name, change it in `clonelab.config.json` and in `packages/cli/package.json`, under `name` and `bin`. The site, `setup` and the messages follow. The README and `AGENTS.md` are written by hand, and a test compares them with the configuration.

## The gallery, optional

Without it the site shows the official examples, and `clonelab publish` writes a file instead of sending it.

```bash
cd packages/cloudflare-api
npx wrangler d1 create clonelab     # copy the id it prints into wrangler.toml
pnpm run migrate
pnpm run deploy                     # prints the address of the Worker
```

Put that address in `apiBaseUrl`, then build and deploy the site again. In a browser, only the site at `siteUrl` may read the gallery. Other origins, such as a second address of the same site, go in `ALSO_READABLE_FROM` in `wrangler.toml`.

### Moderation

New items wait for you. From the root of the repository:

```bash
pnpm --filter @clonelab/cloudflare-api moderate list --remote
pnpm --filter @clonelab/cloudflare-api moderate show <id> --remote
pnpm --filter @clonelab/cloudflare-api moderate approve <id> --remote
pnpm --filter @clonelab/cloudflare-api moderate delete <id> --remote
```

`AUTO_APPROVE = "true"` in `wrangler.toml` publishes at once. Titles are free text written by strangers, so that is not the default.

What protects it: a closed list of fields, no code and no picture in an item, 200 kB at most, the same sanitizer as the command line, 10 items per hour for one visitor and 300 per day in total. Addresses of visitors are never stored: only a hash with a salt that changes every day.

### Try it on your computer first

```bash
pnpm --filter @clonelab/cloudflare-api dev                                    # http://localhost:8787
CLONELAB_API_BASE_URL=http://localhost:8787 pnpm dev                          # the site, in another terminal
CLONELAB_API_BASE_URL=http://localhost:8787 node packages/cli/dist/cli.js publish latest
pnpm --filter @clonelab/cloudflare-api moderate list                          # without --remote
```
