// Sign in with boat and with OpenRouter: OAuth PKCE in a popup. Both come back through /auth/callback on one BroadcastChannel. The access token stays in memory (store.auth), never persisted.
// Owner dev mode exists ONLY when the local dev Worker has BOAT_API_KEY in .dev.vars; the key never reaches the browser.
import { get, set } from "./store";

export async function loadConfig() {
  try { const r = await fetch("/api/config"); set({ config: await r.json() }); } catch { /* offline: config stays null */ }
}
export { makePkce, type Pkce };
import { makePkce, type Pkce } from "./pkce";

export type OAuthCode = { type: "oauth-code"; state: string; code: string; client_id: string; iss: string; error?: string; error_description?: string };
/** Wait for the callback page to post the code for this state. Resolves null on timeout; stop() ends it early. */
export function waitForCode(state: string, ms = 5 * 60 * 1000): { done: Promise<OAuthCode | null>; stop: () => void } {
  const ch = new BroadcastChannel("tablins-oauth");
  let t: ReturnType<typeof setTimeout>, fin: (v: OAuthCode | null) => void;
  const done = new Promise<OAuthCode | null>((r) => (fin = r));
  const stop = () => { ch.close(); clearTimeout(t); fin(null); };
  t = setTimeout(stop, ms);
  ch.onmessage = (ev) => { const d = ev.data; if (d?.type !== "oauth-code" || d.state !== state) return; ch.close(); clearTimeout(t); fin(d); };
  return { done, stop };
}

// Call makePkce() ahead of the click: window.open has to run synchronously inside the click handler.
export function signInBoat(p: Pkce, onError: (m: string) => void): () => void {
  const c = get().config;
  if (!c?.clientId) { onError("Sign in with boat is not switched on yet."); return () => {}; }
  const q = new URLSearchParams({ response_type: "code", client_id: c.clientId, redirect_uri: location.origin + "/auth/callback", scope: c.scopes, state: p.state, code_challenge: p.challenge, code_challenge_method: "S256" });
  window.open(c.authorizeUrl + "?" + q, "boat-signin", "popup=yes,width=520,height=720");
  const w = waitForCode(p.state);
  void w.done.then(async (d) => {
    if (!d) return onError("Sign-in took too long. Try again.");
    if (d.error) return onError("boat said: " + (d.error_description || d.error));
    if (d.iss && d.iss !== c.issuer) return onError("Sign-in didn't match. Try again.");
    const r = await fetch("/api/token", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: d.code, verifier: p.verifier }) });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) return onError(j.message || "boat refused the sign-in.");
    const expires = Date.now() + (Number(j.expires_in) || 3600) * 1000;
    set({ auth: { mode: "boat", token: j.access_token, since: Date.now(), expires } });
    try { sessionStorage.setItem(BOAT_KEY, JSON.stringify({ token: j.access_token, expires })); } catch {}
    dispatchEvent(new Event("tablins:boat-signed-in"));
  });
  return w.stop;
}
export const useOwnerDev = () => set({ auth: { mode: "owner", token: null, since: Date.now() } });
export const signOut = () => { try { sessionStorage.removeItem(BOAT_KEY); } catch {} set({ auth: { mode: "none", token: null, since: 0 } }); };
// The boat token (about an hour) is kept in this tab's sessionStorage so a reload keeps you signed in. It is gone when the
// tab closes, never reaches our server except on calls you make, and is dropped early (one minute margin) before it expires.
const BOAT_KEY = "tablins.boat";
export function restoreBoat() {
  try {
    const v = JSON.parse(sessionStorage.getItem(BOAT_KEY) || "null");
    if (v?.token && v.expires > Date.now() + 60_000) set({ auth: { mode: "boat", token: v.token, since: Date.now(), expires: v.expires } });
    else sessionStorage.removeItem(BOAT_KEY);
  } catch {}
}
/** True while a boat sign-in (or the dev owner account) can be used. An expired token signs you out. */
export function boatReady(): boolean {
  const a = get().auth;
  if (a.mode === "owner") return true;
  if (a.mode !== "boat" || !a.token) return false;
  if (a.expires && a.expires < Date.now() + 60_000) { signOut(); return false; }
  return true;
}

// Sign in with OpenRouter: the popup returns a code, which is traded for a normal API key (the same flow pi-ai uses in node).
export const openrouterUrl = (challenge: string, state: string, origin: string) =>
  "https://openrouter.ai/auth?" + new URLSearchParams({ callback_url: origin + "/auth/callback?state=" + state, code_challenge: challenge, code_challenge_method: "S256" });
/** Opens the popup (call inside the click) and resolves with the API key. Rejects with a readable message. */
export function signInOpenRouter(p: Pkce): { done: Promise<string>; stop: () => void } {
  window.open(openrouterUrl(p.challenge, p.state, location.origin), "openrouter-signin", "popup=yes,width=520,height=720");
  const w = waitForCode(p.state);
  const done = w.done.then(async (d) => {
    if (!d) throw new Error("Sign-in took too long or was cancelled.");
    if (d.error) throw new Error("OpenRouter said: " + (d.error_description || d.error));
    const r = await fetch("https://openrouter.ai/api/v1/auth/keys", { method: "POST", headers: { accept: "application/json", "content-type": "application/json" }, body: JSON.stringify({ code: d.code, code_verifier: p.verifier, code_challenge_method: "S256" }) });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok || typeof j.key !== "string" || !j.key) throw new Error(`OpenRouter did not give a key (HTTP ${r.status})${j?.error?.message ? ": " + j.error.message : ""}`);
    return j.key as string;
  });
  return { done, stop: w.stop };
}
