// Sign in with boat: OAuth PKCE in a popup. The access token stays in memory (store.auth), never persisted.
// Owner dev mode exists ONLY when the local dev Worker has BOAT_API_KEY in .dev.vars; the key never reaches the browser.
import { get, set } from "./store";

export async function loadConfig() {
  try { const r = await fetch("/api/config"); set({ config: await r.json() }); } catch { /* offline: config stays null */ }
}
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const rand = (n: number) => b64url(crypto.getRandomValues(new Uint8Array(n)));
export type Pkce = { verifier: string; challenge: string; state: string };
export async function makePkce(): Promise<Pkce> {
  const verifier = rand(48);
  return { verifier, challenge: b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)))), state: rand(18) };
}

// Call makePkce() ahead of the click: window.open has to run synchronously inside the click handler.
export function signInBoat(p: Pkce, onError: (m: string) => void): () => void {
  const c = get().config;
  if (!c?.clientId) { onError("Sign in with boat is not switched on yet."); return () => {}; }
  const q = new URLSearchParams({ response_type: "code", client_id: c.clientId, redirect_uri: location.origin + "/auth/callback", scope: c.scopes, state: p.state, code_challenge: p.challenge, code_challenge_method: "S256" });
  window.open(c.authorizeUrl + "?" + q, "boat-signin", "popup=yes,width=520,height=720");
  const ch = new BroadcastChannel("tablins-boat");
  const stop = () => { ch.close(); clearTimeout(t); };
  const t = setTimeout(() => { stop(); onError("Sign-in took too long. Try again."); }, 5 * 60 * 1000);
  ch.onmessage = async (ev) => {
    const d = ev.data;
    if (d?.type !== "boat-code" || d.state !== p.state) return;
    stop();
    if (d.error) return onError("boat said: " + (d.error_description || d.error));
    if (d.iss && d.iss !== c.issuer) return onError("Sign-in didn't match. Try again.");
    const r = await fetch("/api/token", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: d.code, verifier: p.verifier }) });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) return onError(j.message || "boat refused the sign-in.");
    set({ auth: { mode: "boat", token: j.access_token, since: Date.now() } });
  };
  return stop;
}
export const useOwnerDev = () => set({ auth: { mode: "owner", token: null, since: Date.now() } });
export const signOut = () => set({ auth: { mode: "none", token: null, since: 0 } });
