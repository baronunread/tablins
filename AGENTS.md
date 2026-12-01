# AGENTS.md

Guide for AI coding agents (and humans) working in this repo. `CLAUDE.md` is a symlink to this file.

## What this is

**tablins**: a team of AI bots that runs in the visitor's browser tab. Visitors bring their own model credential and
their own compute (boat VMs, billed to their boat account). The hosted copy is a Cloudflare Worker that serves the static
app, a waitlist on D1, and a stateless pass-through to boat. Public repo: `github.com/baronunread/tablins`. The landing
site is another repo (`tablins-site`); never put site pages here.

## Tooling: use bun

Always use **bun**, never npm/npx/node. Setup is in the README's "Local development".

```sh
bun run build      # bundles src/ to public/ (build.ts) and writes public/_headers from headers.ts
bun run dev        # dev server (dev.ts): real Worker, sqlite D1 stand-in, /ai/* proxied to emulate
bun run emulate    # emulate's AI service with the scripted rules (emulate/emulators/rules.ts)
bun run verify     # format check, lint, typecheck, tests: the local gate, and what CI runs
bun run deploy     # build, then wrangler deploy of worker/wrangler.jsonc
bun run cleanup    # delete every boat VM labelled tablins-dev, and check none are left
```

**Checks run in one place each.** The pre-commit hook (lefthook) only formats staged files. Lint, typecheck and tests
run in CI (`.github/workflows/test.yml`), where nobody can pass `--no-verify`. Lint and format take no path list: `.`
plus the ignores in `.gitignore` and `.oxfmtrc.json`.

**anti-slop** is an oxlint plugin, vendored in `.oxlint/anti-slop` (from rdyrct), that refuses the shapes code takes
when the author did not know the type: `as unknown as`, `unknown` parameters, `Record<string, unknown>`, `typeof`
narrowing of a value nobody parsed, and any assertion with no stated invariant. When it fires: parse the value where it
arrives (zod), name the type it parses to, or write a `SAFETY:` comment on the line above saying which invariant makes
the assertion sound. `.oxlint/tablins` holds `max-comment-lines`.

**Development uses emulate, never a hand-written mock model.** `emulate/emulators/rules.ts` scripts the dev scenario.
Rules can't read earlier tool results, so the model never names an id or a URL: the `computer` tool resolves "main" or a
style name itself. Boat calls are real: sign in with boat, or use owner dev mode (`.dev.vars` with `BOAT_API_KEY` and
`DEV_OWNER=1`, answered on localhost only). Delete your VMs when done (`bun run cleanup`).

**Verify UI in a real browser** at 390 px and desktop width before calling a change done.

## Architecture

```
src/                 The app (React 19, one external store, no router)
  runtime.ts         One Pi Agent per bot; agent events into the feed, status and spend; tool wiring
  bots.ts            Template bots and prompts; customSystem() for bots the user makes
  perms.ts           gate(): every tool asks it before acting (allow / ask / block), plus taint after outside content
  computer.ts        The computer tool: boat VMs through the Worker (create, exec, serve, host, desktop, handover)
  webtools.ts        Search and read, run in Chrome on the bot's own VM (agent-browser)
  github.ts          GitHub App, user-to-server tokens; push and PR always ask
  vm.ts              unkernel Linux in a Web Worker (the bot's own files and shell in the tab)
  auth.ts boatapi.ts Sign in with boat and OpenRouter (PKCE popup); boat calls refresh once on 401
  keys.ts            Credentials encrypted at rest (AES-GCM, non-extractable key, IndexedDB)
  store.ts db.ts     App state; persisted to IndexedDB without secrets
  memory.ts skills.ts  What bots remember; Agent Skills installed from GitHub
  ui/                Shell, feed, settings, first run, floating preview, icons
worker/src/index.ts  The Worker: static files, boat pass-through (an allowlist), token exchanges, waitlist
headers.ts           CSP, COOP/COEP; shared by dev.ts and the deploy
public/auth/         OAuth callback page (posts the code back over a BroadcastChannel)
emulate/             The scripted dev model
test/                bun test
```

**Security invariants.** Changing any of these needs a reason in the commit message.

- No secret is ever persisted unencrypted or sent to the Worker, except token exchanges that pass through and are not
  stored. The store persists no tokens, desktop URLs or keys.
- The Worker has no model, AI or browser bindings: nothing a visitor does may spend the owner's money. CORS is open only
  on `/api/waitlist`. Owner dev mode only answers on localhost.
- The boat pass-through is an allowlist of paths and methods. Add to it, don't widen it.
- Making a link public, deleting a VM and anything on GitHub never get an "always allow" (`NEVER_ALWAYS`). After outside
  content, the next shell command asks (`forceAsk`).
- The CSP allows no third-party scripts.

## Conventions

- **Comments only say what the code cannot.** A good name beats a comment. Keep a comment only for a non-obvious why
  (an outside constraint, a workaround, a security invariant, a choice someone would otherwise "fix"), at most 3 lines.
  `tablins/max-comment-lines` fails anything longer, except `SAFETY:` comments and tool directives.
- `useSyncExternalStore` selectors must return stable values: no `?? []` (use a shared empty constant), no `Date.now()`
  (use the store's `clock`).
- Styles are plain CSS in `src/app.css`, light and dark. Icons come from `src/ui/icons.tsx` (one outline set, 1.5
  stroke, `currentColor`).
- Edit files with the editor tools, not `sed -i` or `perl`.

## Writing copy

All user-facing copy (and this file) follows Orwell's six rules: no stale figures of speech, short words, cut every word
you can, active voice, everyday English over jargon, and break any of these sooner than say anything barbarous. No em
dashes: use a period, comma, colon or parentheses. Be honest about limits; don't oversell.

## Config

Vars live in `worker/wrangler.jsonc`; secrets on the Worker (`bunx wrangler secret put`); local dev reads `.dev.vars`
(`bun scripts/make-dev-vars.ts` writes it). Keys: `BOAT_CLIENT_ID`, `IP_SALT` (secret), `ALLOWED_ORIGINS`,
`GITHUB_CLIENT_ID`/`GITHUB_APP_SLUG` with `GITHUB_CLIENT_SECRET` (secret; GitHub stays off until all three are set),
and for local dev only `BOAT_API_KEY`, `DEV_OWNER`, `DEV_MODEL`, `LABEL`.
