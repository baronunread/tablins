# tablins

A team of AI bots that lives in your browser tab. You bring your own model and your own computer: each bot that needs a
machine borrows a Linux VM from your [boat](https://boat.dev) account (boat rents VMs by the minute), billed to you.
There is no tablins server holding your keys or running your bots.

Try it: <https://tablins.brnr.dev>. It's an experiment, so read the limits below first.

![The Builder has made a bakery site on its own computer and shared a public link; its desktop shows in a floating preview.](docs/screenshot.png)

## What it does

- A Chief of Staff, a Builder and a Scout, plus bots you make yourself, each with its own chat.
- Bots run in the page on the [Pi](https://www.npmjs.com/package/@earendil-works/pi-agent-core) agent library. Their
  own files and shell are an [unkernel](https://www.npmjs.com/package/unkernel) Linux that boots in the tab.
- When a job needs a real computer, a bot starts a boat VM: it runs commands, serves a site and shares a public link, and
  searches and reads the web in Chrome on that VM. You watch the desktop in a floating preview and can take it over
  (for a sign-in, for example).
- Memory (per bot or shared by the team), skills, and an approvals system: allow, ask first or block, per kind of action.
- Models: OpenAI, OpenRouter, Anthropic, xAI, Groq, Mistral and DeepSeek, with your key or an OpenRouter sign-in.

## Limits

- **The tab is the server.** Bots only work while the tab is open. Close or reload it and a running task stops. Your chats
  survive, but there is no background work, no schedules while it's closed, and no email or webhooks.
- **It isn't zero setup.** You need a model key (or OpenRouter) and a boat account for computers, and boat bills you per
  minute.
- **Results depend on the model you bring.** Free models loop and fail at work with many steps.
- **Computers are slow to start**, about 20 to 30 seconds. Search runs in Chrome on the bot's VM (7 to 11 seconds) and
  can hit a bot check, so it falls back from DuckDuckGo to Bing.
- **Public links don't last.** A shared link works until boat stops the VM, about an hour after the bot last woke it.
- **It's young.** Your own bots, memory, browser handover and skills have run against the scripted dev model, not much
  against real ones. GitHub access is built but switched off on the hosted copy.
- **Browsers:** the live desktop uses `<iframe credentialless>`, so it needs a Chromium browser. Safari and Firefox are
  untested.

## Security

- Model keys and sign-in tokens are encrypted in IndexedDB with a non-extractable WebCrypto key. They go from your
  browser to the provider and are never sent to the tablins Worker, except boat and GitHub token exchanges, which pass
  through it and are not stored.
- The page runs under a strict CSP with no third-party scripts. This does not protect you from a malicious browser
  extension, which can read anything the page can.
- After a bot reads outside content (a web page, an issue, a skill), its next shell command needs your approval. Making
  a link public, deleting a VM and anything on GitHub ask every time: they can't be set to "always allow". This reduces
  prompt injection; it does not solve it.
- The Worker only serves the static app, a waitlist (it keeps a salted hash of your IP, not the IP) and an allowlisted
  pass-through to boat, which doesn't accept calls straight from other websites. It has no model or browser bindings, so
  visitors can't spend the owner's money.

Found a security problem? Open a [private security advisory](https://github.com/baronunread/tablins/security/advisories/new)
rather than an issue.

## Local development

You need [Bun](https://bun.sh) 1.4.

```sh
bun install                    # also installs the pre-commit hook
bun scripts/make-dev-vars.ts   # writes .dev.vars; with BOAT_API_KEY set, owner dev mode (your boat key, no sign-in)
bun run emulate                # the scripted dev model (emulate's AI service), in a second terminal
bun run build                  # bundles to public/
bun run dev                    # http://localhost:8841
bun run verify                 # format check, lint, typecheck, tests: what CI runs
bun run cleanup                # delete every VM labelled tablins-dev and check none are left
```

Open the app at `localhost` exactly: it's a secure context (the app needs COOP/COEP and OPFS), and owner dev mode
only answers there. Anyone who can reach your dev server can still use your boat key through the allowlisted actions,
so don't expose it on a shared network.

The guest `busybox` (for routines) isn't committed: put `busybox-static` (arm64, 1.37) at `public/guest/busybox`.

`AGENTS.md` has the architecture and the rules for changing the code.

## Run your own copy

The app and its Worker deploy to your own Cloudflare account.

- Create an OAuth app in boat with the callback `https://<your domain>/auth/callback`, and put its client id in
  `BOAT_CLIENT_ID` in `worker/wrangler.jsonc`.
- Create the waitlist database: `bunx wrangler d1 create tablins-waitlist`, put its id in `wrangler.jsonc`, then
  `bunx wrangler d1 execute tablins-waitlist --remote --file worker/schema.sql -c worker/wrangler.jsonc`.
- Set the salt for IP hashes: `bunx wrangler secret put IP_SALT -c worker/wrangler.jsonc`.
- Change `routes` to your domain (or remove it and set `workers_dev` to `true`).
- Optional: GitHub access needs a GitHub App (`GITHUB_CLIENT_ID`, `GITHUB_APP_SLUG`, and the `GITHUB_CLIENT_SECRET`
  secret). It stays off until all three are set.
- `bun run deploy`.

## Licence

Apache-2.0. See [LICENSE](LICENSE).
