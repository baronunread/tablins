# tablins

A team of AI bots that runs in your browser tab. You bring your own model (OpenAI with ChatGPT sign-in or a key, OpenRouter, Anthropic, xAI, Groq, Mistral, DeepSeek) and your own compute (a boat VM per bot that needs a computer). Apache-2.0. A demo, plus a waitlist for a cloud version.

- Bots (Pi, `@earendil-works/pi-ai`) run in the page. Their files and shell are an unkernel Linux that boots on demand and is released when idle.
- Model keys and sign-ins (one per provider) are encrypted in IndexedDB with a non-extractable WebCrypto key, under a strict CSP. Never sent to us.
- ChatGPT sign-in is a paste flow: OpenAI only accepts a loopback redirect (http://127.0.0.1:1455), so the sign-in tab ends on a page that cannot load and its address is pasted back. Boat and OpenRouter use a popup and `/auth/callback`.
- `window.tb.probe(provider)` sends one request with a bogus key to see whether the browser can reach a provider (a readable 401 means CORS is fine).
- Computers are boat VMs, reached through a stateless Worker (boat's CORS allows only one origin). Sign in with boat is OAuth PKCE.
- Permissions (allow / ask first / block) are enforced in the tool layer, with approval cards and a needs-you inbox.

## Develop

```
bun install
bun scripts/make-dev-vars.ts   # writes .dev.vars (gitignored) from ../secrets/boat-api.env, never prints it
bun build.ts                   # bundles to public/
EMULATE_BASE=4214 node node_modules/.bin/emulate start --config emulate/emulate.config.ts   # AI + Cloudflare search + browser emulators
portless tablins bun dev.ts     # https://tablins.local (COOP/COEP + OPFS need a secure context)
bun scripts/cleanup-vms.ts     # delete every VM labelled tablins-dev and prove none are left
```

The guest `busybox` (for routines) is not committed: put `busybox-static` (arm64, 1.37) at `public/guest/busybox`.

Development uses emulate only, never a hand-written mock: `emulate/emulators/rules.ts` scripts the MVP scenario (Chief of Staff plans, Builder ships, Try styles, Scout researches). Boat calls are real in owner dev mode (`.dev.vars`, local only; anyone on your LAN can then drive the allowlisted boat actions).

`worker/` is the Cloudflare Worker (pass-through, search/read with caps, waitlist on D1). Not deployed from here.

## Notes from building it

- boat's desktop and public pages send no COEP/CORP, so under `require-corp` they only load in `<iframe credentialless>` (Chromium). Verified live; Safari/Firefox support is not tested.
- Under COOP `same-origin` the sign-in popup has no `window.opener`: the OAuth code returns over a `BroadcastChannel` (`public/auth/callback.js`).
- Rules in emulate cannot read earlier tool results, so the model never names an id or URL: the `computer` tool resolves "main" or a style name itself, and clamps "copy N times" to what `GET /limits` allows.
- Desktop URLs and tokens live in memory only. History, VM registry and spend are saved in IndexedDB without secrets.
- A fresh boat desktop is empty and white. After create the Computer tool writes ~/.config/boat/wallpaper.png (the desktop repaints on change) and opens Chrome on a welcome page, then on the site once a port is hosted (`openOnDesktop` in src/computer.ts).
- Closing the tab sends `stop` for running VMs (keepalive fetch, best effort); VMs also carry a ~55 min boat ttl.
