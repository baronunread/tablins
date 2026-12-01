// Sign in with boat and with OpenRouter: OAuth PKCE in a popup. Both come back through /auth/callback on one BroadcastChannel. The access token stays in memory (store.auth), never persisted.
// Owner dev mode exists ONLY when the local dev Worker has BOAT_API_KEY in .dev.vars; the key never reaches the browser.
import { z } from "zod";
import { get, set } from "./store";

export async function loadConfig() {
  try {
    const r = await fetch("/api/config");
    set({ config: await r.json() });
  } catch {
    /* offline: config stays null */
  }
}
export { makePkce, type Pkce };
import { makePkce, type Pkce } from "./pkce";
import { deleteSecret, loadSecret, saveSecret } from "./keys";

export type OAuthCode = {
  type: "oauth-code";
  state: string;
  code: string;
  client_id: string;
  iss: string;
  error?: string;
  error_description?: string;
};
type CodeWait = { done: Promise<OAuthCode | null>; stop: () => void };
/** Wait for the callback page to post the code for this state. Resolves null on timeout; stop() ends it early. */
export function waitForCode(state: string, ms = 5 * 60 * 1000): CodeWait {
  const ch = new BroadcastChannel("tablins-oauth");
  let t: ReturnType<typeof setTimeout>, fin: (v: OAuthCode | null) => void;
  const done = new Promise<OAuthCode | null>((r) => (fin = r));
  const stop = () => {
    ch.close();
    clearTimeout(t);
    fin(null);
  };
  t = setTimeout(stop, ms);
  ch.onmessage = (ev) => {
    const d = ev.data;
    if (d?.type !== "oauth-code" || d.state !== state) return;
    ch.close();
    clearTimeout(t);
    fin(d);
  };
  return { done, stop };
}

// Call makePkce() ahead of the click: window.open has to run synchronously inside the click handler.
export function signInBoat(p: Pkce, onError: (m: string) => void): () => void {
  const c = get().config;
  if (!c?.clientId) {
    onError("Sign in with boat is not switched on yet.");
    return () => {};
  }
  const q = new URLSearchParams({
    response_type: "code",
    client_id: c.clientId,
    redirect_uri: location.origin + "/auth/callback",
    scope: c.scopes,
    state: p.state,
    code_challenge: p.challenge,
    code_challenge_method: "S256",
  });
  window.open(c.authorizeUrl + "?" + q, "boat-signin", "popup=yes,width=520,height=720");
  const w = waitForCode(p.state);
  void w.done.then(async (d) => {
    if (!d) return onError("Sign-in took too long. Try again.");
    if (d.error) return onError("boat said: " + (d.error_description || d.error));
    if (d.iss && d.iss !== c.issuer) return onError("Sign-in didn't match. Try again.");
    const r = await fetch("/api/token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: d.code, verifier: p.verifier }),
    });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) return onError(j.message || "boat refused the sign-in.");
    await useBoatToken(j);
    dispatchEvent(new Event("tablins:boat-signed-in"));
  });
  return w.stop;
}
export const useOwnerDev = () => set({ auth: { mode: "owner", token: null, since: Date.now() } });
export const signOut = () => {
  void forgetBoat();
  set({ auth: { mode: "none", token: null, since: 0 } });
};
/** Sign-out: ask boat to revoke the refresh token (through our Worker), then delete both kept tokens. */
async function forgetBoat() {
  const rt = await loadSecret(REFRESH).catch(() => null);
  await Promise.all([deleteSecret(REFRESH), deleteSecret(ACCESS)]).catch(() => {});
  if (rt)
    void fetch("/api/token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ revoke: rt }),
      keepalive: true,
    }).catch(() => {});
}
// Both boat tokens stay in this browser, encrypted in IndexedDB, so a new tab signs you back in quietly.
// boat rotates the refresh token each time and disconnects the app if an old one comes back or two refreshes race,
// so every tab refreshes under one browser-wide lock and a tab that waited uses the token the other one saved.
const REFRESH = "boat-refresh",
  ACCESS = "boat-access";
async function useBoatToken(j: any) {
  const expires = Date.now() + (Number(j.expires_in) || 3600) * 1000;
  if (j.refresh_token) await saveSecret(REFRESH, j.refresh_token).catch(() => {});
  await saveSecret(ACCESS, JSON.stringify({ token: j.access_token, expires })).catch(() => {});
  set({ auth: { mode: "boat", token: j.access_token, since: Date.now(), expires } });
}
async function savedAccess(): Promise<{ token: string; expires: number } | null> {
  try {
    const v = JSON.parse((await loadSecret(ACCESS)) || "null");
    return v?.token && v.expires > Date.now() + 60_000 ? v : null;
  } catch {
    return null;
  }
}
const withLock = <T>(f: () => Promise<T>): Promise<T> =>
  navigator.locks?.request ? navigator.locks.request("tablins-boat-refresh", f) : f();
let refreshing: Promise<boolean> | null = null;
/** A valid access token: the one another tab saved, or a new one from the kept refresh token. false (and signed out) when
 *  boat refuses the refresh token. */
export function refreshBoat(): Promise<boolean> {
  refreshing ??= withLock(async () => {
    try {
      const saved = await savedAccess(); // another tab may have refreshed while this one waited for the lock
      if (saved && saved.token !== get().auth.token) {
        set({
          auth: { mode: "boat", token: saved.token, since: Date.now(), expires: saved.expires },
        });
        return true;
      }
      const rt = await loadSecret(REFRESH).catch(() => null);
      if (!rt) return false;
      const r = await fetch("/api/token", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ refresh_token: rt }),
      });
      const j: any = await r.json().catch(() => ({}));
      if (r.ok && j.access_token) {
        await useBoatToken(j);
        return true;
      }
      if (r.status === 400 || r.status === 401) signOut(); // revoked or expired for good: show the sign-in
      return false;
    } catch {
      return false;
    }
  }).finally(() => {
    refreshing = null;
  });
  return refreshing!;
}
/** On load: the saved access token if it is still good, else a quiet refresh. */
export async function restoreBoat() {
  const saved = await savedAccess();
  if (saved) {
    set({ auth: { mode: "boat", token: saved.token, since: Date.now(), expires: saved.expires } });
    return;
  }
  await refreshBoat();
}
/** Like boatReady, but renews an expiring token first. */
export async function ensureBoat(): Promise<boolean> {
  const a = get().auth;
  if (a.mode === "owner") return true;
  if (a.mode === "boat" && a.token && (!a.expires || a.expires > Date.now() + 60_000)) return true;
  return refreshBoat();
}
/** True while a boat sign-in (or the dev owner account) can be used. An expired token signs you out. */
export function boatReady(): boolean {
  const a = get().auth;
  if (a.mode === "owner") return true;
  if (a.mode !== "boat" || !a.token) return false;
  if (a.expires && a.expires < Date.now() + 60_000) return false; // ensureBoat renews it
  return true;
}

// Sign in with OpenRouter: the popup returns a code, which is traded for a normal API key (the same flow pi-ai uses in node).
export const openrouterUrl = (challenge: string, state: string, origin: string) =>
  "https://openrouter.ai/auth?" +
  new URLSearchParams({
    callback_url: origin + "/auth/callback?state=" + state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
/** Opens the popup (call inside the click) and resolves with the API key. Rejects with a readable message. */
const OpenRouterReply = z.object({
  key: z.string().optional(),
  error: z.object({ message: z.string().optional() }).optional(),
});
type KeyWait = { done: Promise<string>; stop: () => void };
export function signInOpenRouter(p: Pkce): KeyWait {
  window.open(
    openrouterUrl(p.challenge, p.state, location.origin),
    "openrouter-signin",
    "popup=yes,width=520,height=720",
  );
  const w = waitForCode(p.state);
  const done = w.done.then(async (d) => {
    if (!d) throw new Error("Sign-in took too long or was cancelled.");
    if (d.error) throw new Error("OpenRouter said: " + (d.error_description || d.error));
    const r = await fetch("https://openrouter.ai/api/v1/auth/keys", {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({
        code: d.code,
        code_verifier: p.verifier,
        code_challenge_method: "S256",
      }),
    });
    const j = OpenRouterReply.safeParse(await r.json().catch(() => ({}))).data ?? {};
    if (!r.ok || !j.key)
      throw new Error(
        `OpenRouter did not give a key (HTTP ${r.status})${j.error?.message ? ": " + j.error.message : ""}`,
      );
    return j.key;
  });
  return { done, stop: w.stop };
}
