// Dev server: serves public/ with cross-origin isolation + strict CSP, runs the REAL Worker (worker/src/index.ts) with
// a sqlite D1 stand-in, and proxies /ai/* to emulate's AI service (the scripted dev model).
// Boat calls are real (owner dev mode: BOAT_API_KEY from .dev.vars, never sent to the browser).
import { Database } from "bun:sqlite";
import worker from "./worker/src/index.ts";
import { ISO } from "./headers.ts";

const PORT = Number(process.env.PORT ?? 8841);
const BASE = Number(process.env.EMULATE_BASE ?? 4214);
const EMULATE = `http://127.0.0.1:${BASE}`;

const vars: Record<string, string> = {};
for (const line of (
  await Bun.file(".dev.vars")
    .text()
    .catch(() => "")
).split("\n")) {
  const m = /^([A-Z_]+)=(.*)$/.exec(line.trim());
  if (m) vars[m[1]!] = m[2]!;
}

// D1 stand-in over bun:sqlite, schema from worker/schema.sql.
const db = new Database(".run/dev.db", { create: true });
db.exec(await Bun.file("worker/schema.sql").text());
const d1 = {
  prepare(sql: string) {
    return {
      bind: (...a: any[]) => ({
        async run() {
          db.query(sql).run(...a);
          return {};
        },
        async first() {
          return db.query(sql).get(...a) ?? null;
        },
        async all() {
          return { results: db.query(sql).all(...a) };
        },
      }),
    };
  },
};
const env = {
  ...vars,
  DB: d1,
  BOAT_API_BASE: "https://boat.dev/api/v1",
  BOAT_API_BASE_ALT: "https://boat.dev/api/box/v1",
  BOAT_AUTHORIZE_URL: "https://boat.dev/api/box/oauth2/authorize",
  BOAT_TOKEN_URL: "https://boat.dev/api/box/oauth2/token",
  BOAT_CLIENT_ID: vars.BOAT_CLIENT_ID ?? "",
};

const s = Bun.serve({
  hostname: "127.0.0.1",
  port: PORT,
  idleTimeout: 120,
  async fetch(req) {
    const u = new URL(req.url);
    if (u.pathname.startsWith("/api/")) {
      // SAFETY: the Worker's default export is a fetch handler; its Env is the dev bindings object built above.
      return (worker as any).fetch(req, env);
    }
    if (u.pathname.startsWith("/ai/")) {
      const h = new Headers(req.headers);
      for (const k of [
        "origin",
        "host",
        "referer",
        "sec-fetch-site",
        "sec-fetch-mode",
        "sec-fetch-dest",
      ])
        h.delete(k);
      // SAFETY: bun's RequestInit lacks duplex, which a streamed request body needs.
      const r = await fetch(EMULATE + u.pathname.slice(3) + u.search, {
        method: req.method,
        headers: h,
        body: req.method === "GET" ? undefined : req.body,
        duplex: "half",
      } as any);
      return new Response(r.body, { status: r.status, headers: r.headers });
    }
    const path =
      u.pathname === "/"
        ? "/index.html"
        : u.pathname === "/auth/callback"
          ? "/auth/callback.html"
          : u.pathname;
    const f = Bun.file("public" + path);
    if (path.includes("..") || !(await f.exists()))
      return new Response("not found", { status: 404 });
    return new Response(f, { headers: { ...ISO, "cache-control": "no-store" } });
  },
});
console.log("tablins dev on", s.port, "-> emulate", EMULATE);
