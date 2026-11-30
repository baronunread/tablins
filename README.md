# tabots

A team of AI bots that runs in your browser tab. You bring your own model key and your own compute (a boat VM per bot that needs a computer). Apache-2.0. A demo, plus a waitlist for a cloud version.

- Bots (Pi, `@earendil-works/pi-ai`) run in the page. Their files and shell are an unkernel Linux that boots on demand and is released when idle.
- Model keys are encrypted in IndexedDB with a non-extractable WebCrypto key, under a strict CSP. Never sent to us.
- Computers are boat VMs, reached through a stateless Worker (boat's CORS allows only one origin). Sign in with boat is OAuth PKCE.
- Permissions (allow / ask first / block) are enforced in the tool layer, with approval cards and a needs-you inbox.

## Develop

```
bun install
bun scripts/make-dev-vars.ts   # writes .dev.vars (gitignored) from ../secrets/boat-api.env, never prints it
bun build.ts                   # bundles to public/
EMULATE_BASE=4214 node node_modules/.bin/emulate start --config emulate/emulate.config.ts   # AI + Cloudflare search + browser emulators
portless tabots bun dev.ts     # https://tabots.local (COOP/COEP + OPFS need a secure context)
bun scripts/cleanup-vms.ts     # delete every VM labelled tabots-dev and prove none are left
```

The guest `busybox` (for routines) is not committed: put `busybox-static` (arm64, 1.37) at `public/guest/busybox`.

Development uses emulate only, never a hand-written mock: `emulate/emulators/rules.ts` scripts the MVP scenario (Chief of Staff plans, Builder ships, Try styles, Scout researches). Boat calls are real in owner dev mode (`.dev.vars`, local only; anyone on your LAN can then drive the allowlisted boat actions).

`worker/` is the Cloudflare Worker (pass-through, search/read with caps, waitlist on D1). Not deployed from here.
