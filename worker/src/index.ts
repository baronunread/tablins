// tablins Worker: a stateless pass-through to boat, web search + page reading with daily caps, and the waitlist.
// The caller's bearer token is forwarded to boat and forgotten. Nothing here logs a token or a URL that carries one.
/* eslint-disable @typescript-eslint/no-explicit-any */
export interface Env {
  DB: D1Database;
  AI: any; // Workers AI binding: env.AI.websearch()
  BROWSER: any; // Browser Run binding: env.BROWSER.quickAction()
  BOAT_API_BASE: string;
  BOAT_API_BASE_ALT?: string; // OAuth tokens may live on the /box path
  BOAT_AUTHORIZE_URL: string;
  BOAT_TOKEN_URL: string;
  BOAT_CLIENT_ID?: string;
  GITHUB_CLIENT_ID?: string; // the tablins GitHub App (user-to-server tokens); empty = GitHub off
  GITHUB_APP_SLUG?: string;
  GITHUB_CLIENT_SECRET?: string; // secret: only for the code exchange and refresh, never sent to the browser // empty: Sign in with boat shows "not switched on"
  LABEL: string; // label put on every VM, e.g. "tablins" (dev: "tablins-dev")
  ALLOWED_ORIGINS?: string; // comma separated exact origins, only needed when the page is served from elsewhere
  DEV_OWNER?: string; // local dev only: "1" lets calls without a bearer use BOAT_API_KEY
  BOAT_API_KEY?: string; // owner key, only ever set by .dev.vars for local dev
  IP_SALT?: string;
  DEV_MODEL?: string; // local dev only: "1" tells the page the AI emulator is available
}

const ID = /^bx_[a-z0-9]{8}$/;
const MAX_TTL = 3600;
const SIZES = ["small", "default"];
const SCOPES = "sandbox.create sandbox.read sandbox.delete-own sandbox.fork sandbox.stop sandbox.resume exec host desktop";
const ISSUER = "https://boat.dev";
const BOAT_TIMEOUT_MS = 25000;

// Owner dev mode (the owner's boat key, no sign-in) only ever answers on the developer's own machine.
const isLocal = (request: Request) => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(request.url).hostname);
function corsHeaders(request: Request, env: Env): Record<string, string> {
  // The landing site may only call the waitlist; everything else is same-origin.
  if (new URL(request.url).pathname !== "/api/waitlist") return { vary: "origin" };
  const o = request.headers.get("origin") || "";
  const ok = !!o && (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).includes(o);
  return ok
    ? { "access-control-allow-origin": o, "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-max-age": "600", vary: "origin" }
    : { vary: "origin" };
}
const json = (body: unknown, status: number, h: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...h } });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// fetch() in Workers does not always honour AbortSignal: race it against a timer.
const withTimeout = <T>(p: Promise<T>, ms: number) => Promise.race([p, sleep(ms).then(() => { throw new Error("timeout"); })]) as Promise<T>;

type Auth = { token: string; owner: boolean };
function auth(request: Request, env: Env): Auth | { err: [any, number] } {
  const m = /^Bearer ([A-Za-z0-9._~+\/=-]{8,4096})$/.exec(request.headers.get("authorization") || "");
  if (m) return { token: m[1]!, owner: false };
  if (env.DEV_OWNER === "1" && env.BOAT_API_KEY && isLocal(request)) return { token: env.BOAT_API_KEY, owner: true };
  return { err: [{ error: "unauthorized", message: "Sign in with boat first." }, 401] };
}

async function boatCall(env: Env, a: Auth, method: string, path: string, body?: unknown, extra: Record<string, string> = {}) {
  const once = async (base: string) => {
    const res = await withTimeout(
      fetch(base + path, {
        method,
        headers: { authorization: "Bearer " + a.token, ...(body !== undefined ? { "content-type": "application/json" } : {}), ...extra },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      BOAT_TIMEOUT_MS,
    );
    const text = await res.text();
    let data: any;
    try { data = JSON.parse(text); } catch { data = { error: "bad_response" }; }
    // Failed boat calls are logged (status and boat's error fields only, never the token) so `wrangler tail` shows why.
    if (res.status >= 400) console.log("boat", method, path.split("?")[0], base.endsWith("/box/v1") ? "box" : "v1", res.status, JSON.stringify({ error: data?.error, code: data?.code, message: data?.message }).slice(0, 300));
    return { status: res.status, data };
  };
  const first = await once(env.BOAT_API_BASE);
  if (!a.owner && env.BOAT_API_BASE_ALT && (first.status === 401 || first.status === 403)) {
    const second = await once(env.BOAT_API_BASE_ALT);
    return second.status === 401 || second.status === 403 ? first : second;
  }
  return first;
}

// The allowlist. Each action maps to ONE boat call; body fields are picked, never forwarded blindly.
async function boatAction(action: string, b: any, env: Env, a: Auth) {
  const label = env.LABEL || "tablins";
  const id = typeof b.id === "string" ? b.id : "";
  const needId = () => (ID.test(id) ? null : { status: 400, data: { error: "bad_id" } });
  const ttl = (v: any) => Math.min(Math.max(Number(v) || 1800, 60), MAX_TTL);
  const size = (v: any) => (SIZES.includes(v) ? v : "small");
  const call = (m: string, p: string, body?: unknown, x?: Record<string, string>) => boatCall(env, a, m, p, body, x);
  switch (action) {
    case "create":
      return call("POST", "/sandboxes", { type: size(b.type), ttlSeconds: ttl(b.ttlSeconds), labels: { project: label } });
    case "list": {
      // boat's list is not filtered by label: keep only ours.
      const r = await call("GET", "/sandboxes?limit=200");
      if (r.status !== 200) return r;
      const sandboxes = (r.data?.sandboxes ?? []).filter((s: any) => s?.labels?.project === label && s.state !== "deleted");
      return { status: 200, data: { sandboxes } };
    }
    case "limits":
      return call("GET", "/limits");
    case "get":
      return needId() || call("GET", "/sandboxes/" + id);
    case "fork":
      return needId() || call("POST", `/sandboxes/${id}/fork`, { type: size(b.type), ttlSeconds: ttl(b.ttlSeconds), labels: { project: label } });
    case "host":
      return needId() || call("POST", `/sandboxes/${id}/host`, { port: Math.min(Math.max(Number(b.port) | 0, 1024), 65535), public: b.public === true, localhost: b.localhost === true, title: String(b.title || "tablins").slice(0, 60) });
    case "desktop":
      return needId() || call("POST", `/sandboxes/${id}/desktop?theme=${b.theme === "light" ? "light" : "dark"}`, {});
    case "commands":
      return needId() || call("POST", `/sandboxes/${id}/commands`, { command: String(b.command || "").slice(0, 100000), timeoutSeconds: Math.min(Math.max(Number(b.timeoutSeconds) || 30, 1), 300) });
    case "read": // file read (<= 5 MiB); base64 for binary such as screenshots
      return needId() || call("GET", `/sandboxes/${id}/files?path=${encodeURIComponent(String(b.path || ""))}&encoding=${b.encoding === "utf8" ? "utf8" : "base64"}`);
    case "stop":
      return needId() || call("POST", `/sandboxes/${id}/stop`, {});
    case "resume":
      return needId() || call("POST", `/sandboxes/${id}/resume`, { ttlSeconds: ttl(b.ttlSeconds) });
    case "delete":
      return needId() || call("DELETE", "/sandboxes/" + id, undefined, { "x-ascii-confirm-delete": id });
    default:
      return { status: 404, data: { error: "unknown_action" } };
  }
}

async function sha256(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
const EMAIL = /^[^\s@]{1,64}@[^\s@.]+(\.[^\s@.]+)+$/;

// --- search + read, with per-visitor daily caps (D1 table caps) ---------------------------------
const CAPS: Record<string, number> = { search: 50, read: 30 };
const GLOBAL_CAPS: Record<string, number> = { search: 2000, read: 1000 };
async function ipHashOf(request: Request, env: Env) {
  // An IPv6 visitor gets a whole /64, so count per /64: rotating addresses inside it must not reset the cap.
  let ip = request.headers.get("cf-connecting-ip") || "unknown";
  if (ip.includes(":")) ip = ip.split(":").slice(0, 4).join(":") + "::/64";
  return (await sha256((env.IP_SALT || "tablins") + ip)).slice(0, 32);
}
// Counts the call BEFORE it runs (a failed upstream call can still cost us, so it still counts).
async function capHit(env: Env, ip: string, kind: string): Promise<{ ok: boolean; used: number; cap: number }> {
  const day = new Date().toISOString().slice(0, 10);
  const cap = CAPS[kind]!;
  await env.DB.prepare("DELETE FROM caps WHERE day < ?").bind(day).run();
  await env.DB.prepare("INSERT INTO caps (ip, day, kind, n) VALUES (?, ?, ?, 1) ON CONFLICT(ip, day, kind) DO UPDATE SET n = n + 1").bind(ip, day, kind).run();
  const r = await env.DB.prepare("SELECT n FROM caps WHERE ip = ? AND day = ? AND kind = ?").bind(ip, day, kind).first<{ n: number }>();
  const used = r?.n || 0;
  // A ceiling for everyone together, so many visitors (or a botnet) cannot run up the bill.
  await env.DB.prepare("INSERT INTO caps (ip, day, kind, n) VALUES ('all', ?, ?, 1) ON CONFLICT(ip, day, kind) DO UPDATE SET n = n + 1").bind(day, kind).run();
  const all = (await env.DB.prepare("SELECT n FROM caps WHERE ip = 'all' AND day = ? AND kind = ?").bind(day, kind).first<{ n: number }>())?.n || 0;
  return { ok: used <= cap && all <= GLOBAL_CAPS[kind]!, used, cap };
}
const capped = (kind: string, c: { cap: number }, h: Record<string, string>) =>
  json({ error: "daily_cap", message: `Daily limit reached: ${c.cap} ${kind === "search" ? "searches" : "page reads"} per visitor per day. Try again tomorrow.`, cap: c.cap }, 429, { ...h, "retry-after": "86400" });

async function search(request: Request, env: Env, h: Record<string, string>) {
  let b: any;
  try { b = await request.json(); } catch { return json({ error: "bad_json" }, 400, h); }
  const query = typeof b?.query === "string" ? b.query.trim().slice(0, 1024) : "";
  if (!query) return json({ error: "bad_query" }, 400, h);
  const limit = Math.min(Math.max(Number(b.count) | 0 || 5, 1), 10);
  const cap = await capHit(env, await ipHashOf(request, env), "search");
  if (!cap.ok) return capped("search", cap, h);
  const t = performance.now();
  let res: Response;
  try { res = await env.AI.websearch({ gatewayId: "default", query, provider: "ceramic", limit }); } catch (e) { return json({ error: "search_failed", message: String((e as Error)?.message || e).slice(0, 300) }, 502, h); }
  const text = await res.text();
  let data: any; try { data = JSON.parse(text); } catch { data = null; }
  if (!res.ok || !data) return json({ error: "search_failed", upstream: res.status, message: text.slice(0, 300) }, 502, h);
  const results = (data.items || []).map((i: any) => ({ title: String(i.title || "").slice(0, 200), url: i.url, snippet: String(i.description || "").slice(0, 400) }));
  return json({ results, ms: Math.round(performance.now() - t), used: cap.used, cap: cap.cap }, 200, h);
}

// Textual SSRF guard. It cannot resolve DNS, so a public name that points at a private address is
// not caught here: Browser Run fetches from Cloudflare's network, not ours, which is the real defence.
function blockedUrl(u: URL): boolean {
  if (u.protocol !== "http:" && u.protocol !== "https:") return true;
  if (u.username || u.password) return true;
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".lan")) return true;
  if (host.includes(":")) return host === "::" || /^(::1$|f[cd]|fe[89ab]|::ffff:)/.test(host);
  if (!host.includes(".")) return true;
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host);
  if (m) {
    const a = Number(m[1]), b = Number(m[2]);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  return /^(0x[0-9a-f]+|\d+)$/i.test(host.split(".").pop() || "");
}

async function readPage(request: Request, env: Env, h: Record<string, string>) {
  let b: any;
  try { b = await request.json(); } catch { return json({ error: "bad_json" }, 400, h); }
  let u: URL;
  try { u = new URL(String(b?.url || "")); } catch { return json({ error: "bad_url" }, 400, h); }
  if (blockedUrl(u)) return json({ error: "blocked_url", message: "That address is not allowed." }, 400, h);
  const cap = await capHit(env, await ipHashOf(request, env), "read");
  if (!cap.ok) return capped("read", cap, h);
  const t = performance.now();
  let res: Response;
  try { res = await env.BROWSER.quickAction("markdown", { url: u.toString() }); } catch (e) { return json({ error: "read_failed", message: String((e as Error)?.message || e).slice(0, 300) }, 502, h); }
  const text = await res.text();
  const msUsed = res.headers.get("x-browser-ms-used");
  let data: any; try { data = JSON.parse(text); } catch { data = null; }
  if (!res.ok || !data?.success) return json({ error: "read_failed", upstream: res.status, message: text.slice(0, 300) }, 502, h);
  const md = String(data.result || "");
  return json({ url: u.toString(), markdown: md.slice(0, 20000), truncated: md.length > 20000, chars: md.length, browserMsUsed: msUsed ? Number(msUsed) : null, ms: Math.round(performance.now() - t), used: cap.used, cap: cap.cap }, 200, h);
}

async function waitlist(request: Request, env: Env, h: Record<string, string>) {
  let b: any;
  try { b = await request.json(); } catch { return json({ error: "bad_json" }, 400, h); }
  const email = String(b?.email || "").trim().toLowerCase();
  if (email.length > 254 || !EMAIL.test(email)) return json({ error: "bad_email", message: "That email does not look right." }, 400, h);
  const use = typeof b?.use === "string" ? b.use.trim().slice(0, 500) : null;
  const ipHash = (await sha256((env.IP_SALT || "tablins") + (request.headers.get("cf-connecting-ip") || "unknown"))).slice(0, 32);
  const now = Math.floor(Date.now() / 1000);
  // At most 5 attempts per IP per hour; the attempts table keeps only salted hashes.
  await env.DB.prepare("DELETE FROM attempts WHERE at < ?").bind(now - 3600).run();
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM attempts WHERE ip = ?").bind(ipHash).first<{ n: number }>();
  if ((n?.n || 0) >= 5) return json({ error: "rate_limited", message: "Too many tries. Try again later." }, 429, { ...h, "retry-after": "3600" });
  await env.DB.prepare("INSERT INTO attempts (ip, at) VALUES (?, ?)").bind(ipHash, now).run();
  // Idempotent: a repeat sign-up answers ok without revealing it.
  await env.DB.prepare("INSERT OR IGNORE INTO waitlist (email, use, created_at) VALUES (?, ?, ?)").bind(email, use, now).run();
  return json({ ok: true }, 200, h);
}

// --- Sign in with boat (OAuth PKCE; the browser holds the token in memory only) --------------------
function originOf(request: Request) {
  const u = new URL(request.url);
  const local = /^(localhost|127\.|0\.0\.0\.0|10\.|192\.168\.)/.test(u.hostname);
  return (local ? u.protocol : "https:") + "//" + u.host;
}
async function handleToken(request: Request, env: Env, h: Record<string, string>) {
  if (!env.BOAT_CLIENT_ID) return json({ error: "not_configured", message: "Sign in with boat is not switched on yet." }, 503, h);
  let b: any;
  try { b = await request.json(); } catch { return json({ error: "bad_request" }, 400, h); }
  // Sign-out: revoke the refresh token at boat. Best effort, nothing to return.
  if (typeof b?.revoke === "string" && b.revoke.length >= 8 && b.revoke.length <= 4096) {
    await withTimeout(fetch(env.BOAT_TOKEN_URL.replace(/\/token$/, "/revoke"), { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: b.revoke, client_id: env.BOAT_CLIENT_ID }) }), BOAT_TIMEOUT_MS).catch(() => {});
    return json({ ok: true }, 200, h);
  }
  // Two grants: the sign-in code (with its PKCE verifier), or a refresh token the browser kept. Nothing is stored here.
  const refresh = typeof b?.refresh_token === "string" && b.refresh_token.length >= 8 && b.refresh_token.length <= 4096 ? b.refresh_token : null;
  if (!refresh && (!b || typeof b.code !== "string" || typeof b.verifier !== "string" || b.code.length > 2048 || b.verifier.length < 43 || b.verifier.length > 128)) return json({ error: "bad_request" }, 400, h);
  const form = refresh
    ? new URLSearchParams({ grant_type: "refresh_token", refresh_token: refresh, client_id: env.BOAT_CLIENT_ID })
    : new URLSearchParams({ grant_type: "authorization_code", code: b.code, code_verifier: b.verifier, client_id: env.BOAT_CLIENT_ID, redirect_uri: originOf(request) + "/auth/callback" });
  let res: Response;
  try { res = await withTimeout(fetch(env.BOAT_TOKEN_URL, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" }, body: form }), BOAT_TIMEOUT_MS); } catch { return json({ error: "boat_timeout", message: "boat did not answer in time." }, 504, h); }
  let d: any = null;
  try { d = JSON.parse(await res.text()); } catch {}
  if (res.status >= 400 || !d?.access_token) return json({ error: d?.error || "token_failed", message: d?.error_description || "boat refused the sign-in." }, res.status >= 400 ? res.status : 502, h);
  // The refresh token goes back to the browser, which keeps it encrypted; boat may rotate it on each refresh.
  return json({ access_token: d.access_token, refresh_token: d.refresh_token || null, expires_in: d.expires_in || 3600, scope: d.scope || "" }, 200, h);
}

// --- GitHub App sign-in (user-to-server). The browser keeps the tokens; this only adds the client secret GitHub requires. ---
async function handleGithubToken(request: Request, env: Env, h: Record<string, string>) {
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) return json({ error: "not_configured", message: "GitHub is not switched on yet." }, 503, h);
  let b: any;
  try { b = await request.json(); } catch { return json({ error: "bad_request" }, 400, h); }
  const str = (v: unknown, min: number, max: number) => typeof v === "string" && v.length >= min && v.length <= max ? v : null;
  // Sign-out: revoke the whole grant (all of this user's tokens for the app). Best effort.
  const revoke = str(b?.revoke, 8, 512);
  if (revoke) {
    await withTimeout(fetch(`https://api.github.com/applications/${env.GITHUB_CLIENT_ID}/grant`, { method: "DELETE", headers: { authorization: "Basic " + btoa(env.GITHUB_CLIENT_ID + ":" + env.GITHUB_CLIENT_SECRET), accept: "application/vnd.github+json", "user-agent": "tablins", "content-type": "application/json" }, body: JSON.stringify({ access_token: revoke }) }), BOAT_TIMEOUT_MS).catch(() => {});
    return json({ ok: true }, 200, h);
  }
  const refresh = str(b?.refresh_token, 8, 512), code = str(b?.code, 4, 512), verifier = str(b?.verifier, 43, 128);
  if (!refresh && !code) return json({ error: "bad_request" }, 400, h);
  const form = new URLSearchParams({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET });
  if (refresh) { form.set("grant_type", "refresh_token"); form.set("refresh_token", refresh); }
  else { form.set("code", code!); form.set("redirect_uri", originOf(request) + "/auth/callback"); if (verifier) form.set("code_verifier", verifier); }
  let res: Response;
  try { res = await withTimeout(fetch("https://github.com/login/oauth/access_token", { method: "POST", headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded", "user-agent": "tablins" }, body: form }), BOAT_TIMEOUT_MS); } catch { return json({ error: "github_timeout", message: "GitHub did not answer in time." }, 504, h); }
  const d: any = await res.json().catch(() => null);
  // GitHub answers 200 with {error} for a bad code or refresh token.
  if (!res.ok || !d?.access_token) return json({ error: d?.error || "token_failed", message: d?.error_description || "GitHub refused the sign-in." }, 400, h);
  return json({ access_token: d.access_token, expires_in: d.expires_in || 28800, refresh_token: d.refresh_token || null, refresh_token_expires_in: d.refresh_token_expires_in || null }, 200, h);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const h = corsHeaders(request, env);
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
    const p = url.pathname;
    const post = request.method === "POST";
    if (p === "/api/health") return json({ ok: true }, 200, h);
    if (p === "/api/config") {
      return json({ clientId: env.BOAT_CLIENT_ID || "", authorizeUrl: env.BOAT_AUTHORIZE_URL, scopes: SCOPES, issuer: ISSUER, ownerDev: env.DEV_OWNER === "1" && !!env.BOAT_API_KEY && isLocal(request), devModel: env.DEV_MODEL === "1", label: env.LABEL || "tablins", github: env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET && env.GITHUB_APP_SLUG ? { clientId: env.GITHUB_CLIENT_ID, slug: env.GITHUB_APP_SLUG } : null }, 200, h);
    }
    if (p === "/api/token") return post ? handleToken(request, env, h) : json({ error: "method" }, 405, h);
    if (p === "/api/github/token") return post ? handleGithubToken(request, env, h) : json({ error: "method" }, 405, h);
    if (p === "/api/waitlist") return post ? waitlist(request, env, h) : json({ error: "method" }, 405, h);
    if (p === "/api/search") return post ? search(request, env, h) : json({ error: "method" }, 405, h);
    if (p === "/api/read") return post ? readPage(request, env, h) : json({ error: "method" }, 405, h);
    const m = /^\/api\/boat\/([a-z]+)$/.exec(p);
    if (m) {
      if (!post) return json({ error: "method" }, 405, h);
      const a = auth(request, env);
      if ("err" in a) return json(a.err[0], a.err[1], h);
      let body: any = {};
      try { body = await request.json(); } catch {}
      if (!body || typeof body !== "object") body = {};
      let r;
      try { r = await boatAction(m[1]!, body, env, a); } catch { return json({ error: "boat_unreachable" }, 502, h); }
      return json(r.data, r.status >= 100 && r.status < 600 ? r.status : 502, h);
    }
    return json({ error: "not_found" }, 404, h);
  },
};
