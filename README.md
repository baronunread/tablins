# tablins

A team of AI bots that lives in your browser tab. You bring your own model and your own computer: each bot that needs a
machine borrows a Linux VM from your [boat](https://boat.dev) account, billed to you. There is no tablins server holding
your keys or running your bots.

Try it: <https://tablins.baronunreadts.workers.dev>. It's an experiment, so read the limits below first.

## What it does

- A Chief of Staff, a Builder and a Scout, plus bots you make yourself, each with its own chat.
- Bots run in the page (Pi: `@earendil-works/pi-ai` and `pi-agent-core`). Their own files and shell are an
  [unkernel](https://www.npmjs.com/package/unkernel) Linux that boots in the tab.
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
- **Public links don't last.** A shared link works until boat stops the VM, about an hour after it started.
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
- The Worker only serves the static app, a waitlist (it keeps a salted hash of your IP, not the IP) and an allowlisted pass-through to
  boat, whose CORS only admits one origin. It has no model or browser bindings, so visitors can't spend the owner's
  money.

Found a security problem? Open a [private security advisory](https://github.com/baronunread/tablins/security/advisories/new)
rather than an issue.

## Local development

You need [Bun](https://bun.sh) 1.4 and, for the dev address, [portless](https://github.com/vercel-labs/portless). The app
needs a secure context (COOP/COEP and OPFS), which portless provides.

```sh
bun install                    # also installs the pre-commit hook
bun scripts/make-dev-vars.ts   # writes .dev.vars; with BOAT_API_KEY set, owner dev mode (your boat key, no sign-in)
bun run emulate                # the scripted dev model (emulate's AI service), in a second terminal
bun run build                  # bundles to public/
portless tablins bun dev.ts    # https://tablins.localhost
bun run verify                 # format check, lint, typecheck, tests: what CI runs
bun run cleanup                # delete every VM labelled tablins-dev and check none are left
```

Owner dev mode only answers on localhost, but anyone who can reach your dev server can then use your boat key through the
allowlisted actions, so don't expose it on a shared network.

The guest `busybox` (for routines) isn't committed: put `busybox-static` (arm64, 1.37) at `public/guest/busybox`.

`AGENTS.md` has the architecture and the rules for changing the code.

## Licence

Apache-2.0. See [LICENSE](LICENSE).
