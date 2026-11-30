// Sign in with ChatGPT, ported from pi-ai's node flow (auth/oauth/openai-chatgpt.js) to the browser.
// OpenAI only accepts a loopback redirect for this flow, so it is a paste flow: the sign-in opens in a new tab, ends on
// http://127.0.0.1:1455/... (a page that will not load), and the user pastes that address back here.
// The pure parts (URL, parsing, token validation) touch no window or store, so they are unit-tested.
import { challengeOf, rand } from "./pkce";

export const AUTHORIZE_URL = "https://auth.openai.com/api/accounts/authorize";
export const TOKEN_URL = "https://auth.openai.com/api/accounts/oauth/token";
export const RESOURCE = "https://api.openai.com/v1";
export const REDIRECT_URI = "http://127.0.0.1:1455/auth/callback";
export const DYNAMIC_CLIENT_ID = "dynamic_agent_client";
export const DIRECT_TOKEN_SCOPE = "chatgpt.tokens.use.direct";
export const SCOPE = `openid profile email offline_access resource.invoke ${DIRECT_TOKEN_SCOPE}`;
export const EXPIRY_MARGIN_MS = 3 * 60 * 1000;

export type ChatgptCred = { access: string; refresh: string; expires: number; clientId: string; scopes: string[] };
export type Attempt = { verifier: string; challenge: string; state: string; nonce: string };

export async function newAttempt(): Promise<Attempt> {
  const verifier = rand(48);
  return { verifier, challenge: await challengeOf(verifier), state: rand(32), nonce: rand(32) };
}

export function authorizeUrl(a: Attempt, deviceId: string): string {
  const u = new URL(AUTHORIZE_URL);
  u.search = new URLSearchParams({
    client_id: DYNAMIC_CLIENT_ID, agent_name_hint: "tablins", ext_agent_host_id: "urn:uuid:" + deviceId.toLowerCase(),
    response_type: "code", redirect_uri: REDIRECT_URI, resource: RESOURCE, scope: SCOPE,
    state: a.state, code_challenge: a.challenge, code_challenge_method: "S256", nonce: a.nonce,
  }).toString();
  return u.toString();
}

/** The pasted address of the page that would not load: code, state and the issued client id. */
export function parsePasted(input: string, expectedState: string): { code: string; clientId: string } {
  let url: URL;
  try { url = new URL(input.trim()); } catch { throw new Error("Paste the full address from the other tab, starting with http://127.0.0.1:1455"); }
  const want = new URL(REDIRECT_URI);
  if (url.origin !== want.origin || url.pathname !== want.pathname) throw new Error(`The address should start with ${REDIRECT_URI}`);
  const error = url.searchParams.get("error");
  if (error) throw new Error(`ChatGPT sign-in failed: ${url.searchParams.get("error_description") || error}`);
  const code = url.searchParams.get("code");
  if (!code) throw new Error("The address has no authorization code. Copy it again after the page finishes loading.");
  const state = url.searchParams.get("state");
  if (!state) throw new Error("The address has no state.");
  if (state !== expectedState) throw new Error("This address is from a different sign-in. Start again.");
  const clientId = url.searchParams.get("client_id")?.trim();
  if (!clientId) throw new Error("OpenAI did not send a client id. Start again.");
  return { code, clientId };
}

const str = (v: unknown, f: string) => { if (typeof v !== "string" || !v.trim()) throw new Error(`OpenAI token response has invalid ${f}`); return v; };
export function credFromToken(t: any, clientId: string, now = Date.now()): ChatgptCred {
  if (!t || typeof t !== "object" || Array.isArray(t)) throw new Error("OpenAI token response must be an object");
  const access = str(t.access_token, "access_token"), refresh = str(t.refresh_token, "refresh_token"), scope = str(t.scope, "scope");
  if (typeof t.expires_in !== "number" || !Number.isFinite(t.expires_in) || t.expires_in <= 0) throw new Error("OpenAI token response has invalid expires_in");
  const scopes = scope.trim().split(/\s+/).filter(Boolean);
  if (!scopes.includes(DIRECT_TOKEN_SCOPE)) throw new Error(`OpenAI grant did not include ${DIRECT_TOKEN_SCOPE}`);
  return { access, refresh, expires: now + t.expires_in * 1000 - EXPIRY_MARGIN_MS, clientId, scopes };
}
/** Only the first exchange returns an id_token; pi requires it as part of the contract. */
export function requireIdToken(t: any) { if (typeof t?.id_token !== "string" || !t.id_token.trim()) throw new Error("OpenAI token response did not contain an ID token"); }

async function requestToken(body: URLSearchParams) {
  const r = await fetch(TOKEN_URL, { method: "POST", headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" }, body });
  if (!r.ok) throw new Error(`OpenAI token request failed (${r.status}): ${(await r.text().catch(() => "")).slice(0, 200) || r.statusText}`);
  return r.json();
}
export async function exchangeCode(code: string, verifier: string, clientId: string): Promise<ChatgptCred> {
  const t = await requestToken(new URLSearchParams({ grant_type: "authorization_code", client_id: clientId, code, code_verifier: verifier, redirect_uri: REDIRECT_URI, resource: RESOURCE }));
  requireIdToken(t);
  return credFromToken(t, clientId);
}
export async function refreshCred(c: ChatgptCred): Promise<ChatgptCred> {
  if (!c.clientId) throw new Error("The saved ChatGPT sign-in has no client id. Connect ChatGPT again.");
  return credFromToken(await requestToken(new URLSearchParams({ grant_type: "refresh_token", client_id: c.clientId, refresh_token: c.refresh, resource: RESOURCE })), c.clientId);
}

// ---- browser side ---------------------------------------------------------------------------------------------------------
export function deviceId(): string {
  try {
    let d = localStorage.getItem("tablins.device");
    if (!d) { d = crypto.randomUUID(); localStorage.setItem("tablins.device", d); }
    return d;
  } catch { return crypto.randomUUID(); }
}
// The pending attempt lives here (not in a component) so it survives leaving the settings page while the other tab is open.
let pending: Attempt | null = null;
export const hasPending = () => !!pending;
export const cancelPending = () => { pending = null; };
/** Call with an attempt prepared ahead of the click: window.open must run synchronously inside the click. */
export function openSignIn(a: Attempt) {
  pending = a;
  // A small window beside the app, so the page it ends on reads as part of this step. Phones open it as a tab.
  const w = 480, h = 720;
  const left = Math.max(0, window.screenX + window.outerWidth - w - 24), top = Math.max(0, window.screenY + 64);
  window.open(authorizeUrl(a, deviceId()), "tablins-chatgpt", `popup,noopener,width=${w},height=${h},left=${left},top=${top}`);
}
/** True when the text looks like the address the sign-in ends on, so a paste can finish without a button. */
export const looksLikeCallback = (s: string) => s.trim().startsWith(REDIRECT_URI + "?");
/** Returns the credential; the caller saves it. */
export async function finishPasted(input: string): Promise<ChatgptCred> {
  if (!pending) throw new Error("Start the sign-in first.");
  const { code, clientId } = parsePasted(input, pending.state);
  const cred = await exchangeCode(code, pending.verifier, clientId);
  pending = null;
  return cred;
}
