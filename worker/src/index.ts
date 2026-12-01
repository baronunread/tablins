// tablins Worker: static files, an allowlisted stateless pass-through to boat, sign-in helpers and the waitlist.
// Nothing here spends the owner's money on a visitor's behalf: no model calls, no search, no page reading.
// The caller's bearer token is forwarded to boat and forgotten; nothing logs a token or a URL that carries one.
import { z } from "zod";

type Json = z.infer<ReturnType<typeof z.json>>;

export interface Env {
  DB: D1Database;
  BOAT_API_BASE: string;
  BOAT_API_BASE_ALT?: string; // OAuth tokens may live on the /box path
  BOAT_AUTHORIZE_URL: string;
  BOAT_TOKEN_URL: string;
  BOAT_CLIENT_ID?: string;
  GITHUB_CLIENT_ID?: string; // the tablins GitHub App (user-to-server tokens); empty = GitHub off
  GITHUB_APP_SLUG?: string;
  GITHUB_CLIENT_SECRET?: string; // secret: only for the code exchange and refresh, never sent to the browser
  LABEL: string;
  ALLOWED_ORIGINS?: string; // comma separated exact origins
  DEV_OWNER?: string; // local dev only: "1" lets calls without a bearer use BOAT_API_KEY
  BOAT_API_KEY?: string;
  IP_SALT?: string;
  DEV_MODEL?: string; // local dev only: "1" tells the page the AI emulator is available
}

const ID = /^bx_[a-z0-9]{8}$/;
const MAX_TTL = 3600;
const SCOPES =
  "sandbox.create sandbox.read sandbox.delete-own sandbox.fork sandbox.stop sandbox.resume exec host desktop";
const ISSUER = "https://boat.dev";
const BOAT_TIMEOUT_MS = 25000;

// Owner dev mode (the owner's boat key, no sign-in) only ever answers on the developer's own machine.
const isLocal = (request: Request) =>
  /^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(request.url).hostname);
function corsHeaders(request: Request, env: Env) {
  // The landing site may only call the waitlist; everything else is same-origin.
  if (new URL(request.url).pathname !== "/api/waitlist") return { vary: "origin" };
  const o = request.headers.get("origin") || "";
  const ok =
    !!o &&
    (env.ALLOWED_ORIGINS || "")
      .split(",")
      .map((s) => s.trim())
      .includes(o);
  return Object.fromEntries(
    ok
      ? [
          ["access-control-allow-origin", o],
          ["access-control-allow-headers", "authorization, content-type"],
          ["access-control-allow-methods", "GET, POST, OPTIONS"],
          ["access-control-max-age", "600"],
          ["vary", "origin"],
        ]
      : [["vary", "origin"]],
  );
}
const json = (body: Json, status: number, h: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...h,
    },
  });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// fetch() in Workers does not always honour AbortSignal: race it against a timer.
const withTimeout = <T>(p: Promise<T>, ms: number) =>
  // SAFETY: the timer arm only ever rejects, so the race settles with p's own value, Awaited<T>, which is T for a Promise<T>.
  Promise.race([
    p,
    sleep(ms).then(() => {
      throw new Error("timeout");
    }),
  ]) as Promise<T>;

type Auth = { token: string; owner: boolean };
function auth(request: Request, env: Env): Auth | { err: [Json, number] } {
  const m = /^Bearer ([A-Za-z0-9._~+/=-]{8,4096})$/.exec(
    request.headers.get("authorization") || "",
  );
  if (m) return { token: m[1]!, owner: false };
  if (env.DEV_OWNER === "1" && env.BOAT_API_KEY && isLocal(request))
    return { token: env.BOAT_API_KEY, owner: true };
  return { err: [{ error: "unauthorized", message: "Sign in with boat first." }, 401] };
}

const BoatErrorFields = z.object({
  error: z.json().optional(),
  code: z.json().optional(),
  message: z.json().optional(),
});

async function boatCall(
  env: Env,
  a: Auth,
  method: string,
  path: string,
  body?: Json,
  extra: Record<string, string> = {},
) {
  const headers = new Headers({ authorization: "Bearer " + a.token });
  if (body !== undefined) headers.set("content-type", "application/json");
  for (const [k, v] of Object.entries(extra)) headers.set(k, v);
  const once = async (base: string) => {
    const res = await withTimeout(
      fetch(base + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      BOAT_TIMEOUT_MS,
    );
    const text = await res.text();
    let data: Json;
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: "bad_response" };
    }
    // Failed boat calls are logged (status and boat's error fields only, never the token) so `wrangler tail` shows why.
    if (res.status >= 400) {
      const fields = BoatErrorFields.safeParse(data).data;
      console.log(
        "boat",
        method,
        path.split("?")[0],
        base.endsWith("/box/v1") ? "box" : "v1",
        res.status,
        JSON.stringify({
          error: fields?.error,
          code: fields?.code,
          message: fields?.message,
        }).slice(0, 300),
      );
    }
    return { status: res.status, data };
  };
  const first = await once(env.BOAT_API_BASE);
  if (!a.owner && env.BOAT_API_BASE_ALT && (first.status === 401 || first.status === 403)) {
    const second = await once(env.BOAT_API_BASE_ALT);
    return second.status === 401 || second.status === 403 ? first : second;
  }
  return first;
}

// Each field is coerced the way the allowlisted call needs it, so nothing unvetted reaches boat.
const text = z.string().catch("");

const BoatBody = z.object({
  id: z.string().catch(""),
  type: z.enum(["small", "default"]).catch("small"),
  ttlSeconds: z
    .json()
    .optional()
    .transform((v) => Math.min(Math.max(Number(v) || 1800, 60), MAX_TTL)),
  port: z
    .json()
    .optional()
    .transform((v) => Math.min(Math.max(Number(v) | 0, 1024), 65535)),
  public: z.boolean().catch(false),
  localhost: z.boolean().catch(false),
  title: text.transform((v) => (v || "tablins").slice(0, 60)),
  theme: z.enum(["light", "dark"]).catch("dark"),
  command: text.transform((v) => v.slice(0, 100000)),
  timeoutSeconds: z
    .json()
    .optional()
    .transform((v) => Math.min(Math.max(Number(v) || 30, 1), 300)),
  path: text,
  encoding: z.enum(["utf8", "base64"]).catch("base64"),
});
type BoatBody = z.infer<typeof BoatBody>;

const Sandbox = z
  .object({
    labels: z.object({ project: z.string().optional() }).optional(),
    state: z.string().optional(),
  })
  .loose();

// The allowlist. Each action maps to ONE boat call; body fields are picked, never forwarded blindly.
async function boatAction(action: string, b: BoatBody, env: Env, a: Auth) {
  const label = env.LABEL || "tablins";
  const id = b.id;
  const needId = () => (ID.test(id) ? null : { status: 400, data: { error: "bad_id" } });
  const call = (m: string, p: string, body?: Json, x?: Record<string, string>) =>
    boatCall(env, a, m, p, body, x);
  switch (action) {
    case "create":
      return call("POST", "/sandboxes", {
        type: b.type,
        ttlSeconds: b.ttlSeconds,
        labels: { project: label },
      });
    case "list": {
      // boat's list is not filtered by label: keep only ours.
      const r = await call("GET", "/sandboxes?limit=200");
      if (r.status !== 200) return r;
      const listed =
        z.object({ sandboxes: z.array(z.json()).catch([]) }).safeParse(r.data).data?.sandboxes ??
        [];
      const sandboxes = listed.filter((s) => {
        const sb = Sandbox.safeParse(s).data;
        return sb?.labels?.project === label && sb.state !== "deleted";
      });
      return { status: 200, data: { sandboxes } };
    }
    case "limits":
      return call("GET", "/limits");
    case "get":
      return needId() || call("GET", "/sandboxes/" + id);
    case "fork":
      return (
        needId() ||
        call("POST", `/sandboxes/${id}/fork`, {
          type: b.type,
          ttlSeconds: b.ttlSeconds,
          labels: { project: label },
        })
      );
    case "host":
      return (
        needId() ||
        call("POST", `/sandboxes/${id}/host`, {
          port: b.port,
          public: b.public,
          localhost: b.localhost,
          title: b.title,
        })
      );
    case "desktop":
      return needId() || call("POST", `/sandboxes/${id}/desktop?theme=${b.theme}`, {});
    case "commands":
      return (
        needId() ||
        call("POST", `/sandboxes/${id}/commands`, {
          command: b.command,
          timeoutSeconds: b.timeoutSeconds,
        })
      );
    case "read": // file read (<= 5 MiB); base64 for binary such as screenshots
      return (
        needId() ||
        call(
          "GET",
          `/sandboxes/${id}/files?path=${encodeURIComponent(b.path)}&encoding=${b.encoding}`,
        )
      );
    case "stop":
      return needId() || call("POST", `/sandboxes/${id}/stop`, {});
    case "resume":
      return needId() || call("POST", `/sandboxes/${id}/resume`, { ttlSeconds: b.ttlSeconds });
    case "delete":
      return (
        needId() || call("DELETE", "/sandboxes/" + id, undefined, { "x-ascii-confirm-delete": id })
      );
    default:
      return { status: 404, data: { error: "unknown_action" } };
  }
}

async function sha256(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
const EMAIL = /^[^\s@]{1,64}@[^\s@.]+(\.[^\s@.]+)+$/;

// --- visitors are counted by a salted hash of their address (waitlist attempts) ----------------------
async function ipHashOf(request: Request, env: Env) {
  // An IPv6 visitor gets a whole /64, so count per /64: rotating addresses inside it must not reset a limit.
  let ip = request.headers.get("cf-connecting-ip") || "unknown";
  if (ip.includes(":")) ip = ip.split(":").slice(0, 4).join(":") + "::/64";
  return (await sha256((env.IP_SALT || "tablins") + ip)).slice(0, 32);
}

const bounded = (min: number, max: number) =>
  z.string().min(min).max(max).optional().catch(undefined);

// A body that is not valid JSON is null; any other JSON is returned as is for the caller's schema.
async function readJson(request: Request): Promise<{ value: Json } | null> {
  try {
    return { value: await request.json() };
  } catch {
    return null;
  }
}

const WaitlistBody = z.object({
  email: text.transform((v) => v.trim().toLowerCase()),
  use: z.string().optional().catch(undefined),
});

async function waitlist(request: Request, env: Env, h: Record<string, string>) {
  const raw = await readJson(request);
  if (!raw) return json({ error: "bad_json" }, 400, h);
  const b = WaitlistBody.safeParse(raw.value).data ?? { email: "", use: undefined };
  const email = b.email;
  if (email.length > 254 || !EMAIL.test(email))
    return json({ error: "bad_email", message: "That email does not look right." }, 400, h);
  const use = b.use === undefined ? null : b.use.trim().slice(0, 500);
  const ipHash = await ipHashOf(request, env);
  const now = Math.floor(Date.now() / 1000);
  // At most 5 attempts per IP per hour; the attempts table keeps only salted hashes.
  await env.DB.prepare("DELETE FROM attempts WHERE at < ?")
    .bind(now - 3600)
    .run();
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM attempts WHERE ip = ?")
    .bind(ipHash)
    .first<{ n: number }>();
  if ((n?.n || 0) >= 5)
    return json({ error: "rate_limited", message: "Too many tries. Try again later." }, 429, {
      ...h,
      "retry-after": "3600",
    });
  await env.DB.prepare("INSERT INTO attempts (ip, at) VALUES (?, ?)").bind(ipHash, now).run();
  // Idempotent: a repeat sign-up answers ok without revealing it.
  await env.DB.prepare("INSERT OR IGNORE INTO waitlist (email, use, created_at) VALUES (?, ?, ?)")
    .bind(email, use, now)
    .run();
  return json({ ok: true }, 200, h);
}

// --- Sign in with boat (OAuth PKCE; the browser holds the token in memory only) --------------------
function originOf(request: Request) {
  const u = new URL(request.url);
  const local = /^(localhost|127\.|0\.0\.0\.0|10\.|192\.168\.)/.test(u.hostname);
  return (local ? u.protocol : "https:") + "//" + u.host;
}
const TokenBody = z.object({
  revoke: bounded(8, 4096),
  refresh_token: bounded(8, 4096),
  code: z.string().max(2048).optional().catch(undefined),
  verifier: bounded(43, 128),
});

const TokenReply = z.object({
  error: z.json().optional(),
  error_description: z.json().optional(),
  access_token: z.json().optional(),
  refresh_token: z.json().optional(),
  expires_in: z.json().optional(),
  scope: z.json().optional(),
  refresh_token_expires_in: z.json().optional(),
});

async function handleToken(request: Request, env: Env, h: Record<string, string>) {
  if (!env.BOAT_CLIENT_ID)
    return json(
      { error: "not_configured", message: "Sign in with boat is not switched on yet." },
      503,
      h,
    );
  const raw = await readJson(request);
  if (!raw) return json({ error: "bad_request" }, 400, h);
  const b = TokenBody.safeParse(raw.value).data ?? {};
  // Sign-out: revoke the refresh token at boat. Best effort, nothing to return.
  if (b.revoke !== undefined) {
    await withTimeout(
      fetch(env.BOAT_TOKEN_URL.replace(/\/token$/, "/revoke"), {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token: b.revoke, client_id: env.BOAT_CLIENT_ID }),
      }),
      BOAT_TIMEOUT_MS,
    ).catch(() => {});
    return json({ ok: true }, 200, h);
  }
  // Two grants: the sign-in code (with its PKCE verifier), or a refresh token the browser kept. Nothing is stored here.
  let form: URLSearchParams;
  if (b.refresh_token !== undefined)
    form = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: b.refresh_token,
      client_id: env.BOAT_CLIENT_ID,
    });
  else if (b.code !== undefined && b.verifier !== undefined)
    form = new URLSearchParams({
      grant_type: "authorization_code",
      code: b.code,
      code_verifier: b.verifier,
      client_id: env.BOAT_CLIENT_ID,
      redirect_uri: originOf(request) + "/auth/callback",
    });
  else return json({ error: "bad_request" }, 400, h);
  let res: Response;
  try {
    res = await withTimeout(
      fetch(env.BOAT_TOKEN_URL, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          accept: "application/json",
        },
        body: form,
      }),
      BOAT_TIMEOUT_MS,
    );
  } catch {
    return json({ error: "boat_timeout", message: "boat did not answer in time." }, 504, h);
  }
  let d: z.infer<typeof TokenReply> = {};
  try {
    d = TokenReply.safeParse(JSON.parse(await res.text())).data ?? {};
  } catch {}
  if (res.status >= 400 || !d.access_token)
    return json(
      {
        error: d.error || "token_failed",
        message: d.error_description || "boat refused the sign-in.",
      },
      res.status >= 400 ? res.status : 502,
      h,
    );
  // The refresh token goes back to the browser, which keeps it encrypted; boat may rotate it on each refresh.
  return json(
    {
      access_token: d.access_token,
      refresh_token: d.refresh_token || null,
      expires_in: d.expires_in || 3600,
      scope: d.scope || "",
    },
    200,
    h,
  );
}

// --- GitHub App sign-in (user-to-server). The browser keeps the tokens; this only adds the client secret GitHub requires. ---
const GithubTokenBody = z.object({
  revoke: bounded(8, 512),
  refresh_token: bounded(8, 512),
  code: bounded(4, 512),
  verifier: bounded(43, 128),
});

async function handleGithubToken(request: Request, env: Env, h: Record<string, string>) {
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET)
    return json({ error: "not_configured", message: "GitHub is not switched on yet." }, 503, h);
  const raw = await readJson(request);
  if (!raw) return json({ error: "bad_request" }, 400, h);
  const b = GithubTokenBody.safeParse(raw.value).data ?? {};
  // Sign-out: revoke the whole grant (all of this user's tokens for the app). Best effort.
  const revoke = b.revoke;
  if (revoke) {
    await withTimeout(
      fetch(`https://api.github.com/applications/${env.GITHUB_CLIENT_ID}/grant`, {
        method: "DELETE",
        headers: {
          authorization: "Basic " + btoa(env.GITHUB_CLIENT_ID + ":" + env.GITHUB_CLIENT_SECRET),
          accept: "application/vnd.github+json",
          "user-agent": "tablins",
          "content-type": "application/json",
        },
        body: JSON.stringify({ access_token: revoke }),
      }),
      BOAT_TIMEOUT_MS,
    ).catch(() => {});
    return json({ ok: true }, 200, h);
  }
  const { refresh_token: refresh, code, verifier } = b;
  if (!refresh && !code) return json({ error: "bad_request" }, 400, h);
  const form = new URLSearchParams({
    client_id: env.GITHUB_CLIENT_ID,
    client_secret: env.GITHUB_CLIENT_SECRET,
  });
  if (refresh) {
    form.set("grant_type", "refresh_token");
    form.set("refresh_token", refresh);
  } else {
    form.set("code", code!);
    form.set("redirect_uri", originOf(request) + "/auth/callback");
    if (verifier) form.set("code_verifier", verifier);
  }
  let res: Response;
  try {
    res = await withTimeout(
      fetch("https://github.com/login/oauth/access_token", {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/x-www-form-urlencoded",
          "user-agent": "tablins",
        },
        body: form,
      }),
      BOAT_TIMEOUT_MS,
    );
  } catch {
    return json({ error: "github_timeout", message: "GitHub did not answer in time." }, 504, h);
  }
  const d = TokenReply.safeParse(await res.json().catch(() => null)).data ?? {};
  // GitHub answers 200 with {error} for a bad code or refresh token.
  if (!res.ok || !d.access_token)
    return json(
      {
        error: d.error || "token_failed",
        message: d.error_description || "GitHub refused the sign-in.",
      },
      400,
      h,
    );
  return json(
    {
      access_token: d.access_token,
      expires_in: d.expires_in || 28800,
      refresh_token: d.refresh_token || null,
      refresh_token_expires_in: d.refresh_token_expires_in || null,
    },
    200,
    h,
  );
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
      return json(
        {
          clientId: env.BOAT_CLIENT_ID || "",
          authorizeUrl: env.BOAT_AUTHORIZE_URL,
          scopes: SCOPES,
          issuer: ISSUER,
          ownerDev: env.DEV_OWNER === "1" && !!env.BOAT_API_KEY && isLocal(request),
          devModel: env.DEV_MODEL === "1",
          label: env.LABEL || "tablins",
          github:
            env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET && env.GITHUB_APP_SLUG
              ? { clientId: env.GITHUB_CLIENT_ID, slug: env.GITHUB_APP_SLUG }
              : null,
        },
        200,
        h,
      );
    }
    if (p === "/api/token")
      return post ? handleToken(request, env, h) : json({ error: "method" }, 405, h);
    if (p === "/api/github/token")
      return post ? handleGithubToken(request, env, h) : json({ error: "method" }, 405, h);
    if (p === "/api/waitlist")
      return post ? waitlist(request, env, h) : json({ error: "method" }, 405, h);
    const m = /^\/api\/boat\/([a-z]+)$/.exec(p);
    if (m) {
      if (!post) return json({ error: "method" }, 405, h);
      const a = auth(request, env);
      if ("err" in a) return json(a.err[0], a.err[1], h);
      const raw = await readJson(request);
      const body = BoatBody.safeParse(raw?.value).data ?? BoatBody.parse({});
      let r;
      try {
        r = await boatAction(m[1]!, body, env, a);
      } catch {
        return json({ error: "boat_unreachable" }, 502, h);
      }
      return json(r.data, r.status >= 100 && r.status < 600 ? r.status : 502, h);
    }
    return json({ error: "not_found" }, 404, h);
  },
};
