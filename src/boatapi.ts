import { signOut } from "./auth";
// Client for our Worker's boat pass-through. The access token lives in memory only (store.auth), never persisted.
import { get } from "./store";

export type R = { status: number; data: any };
export async function boatApi(action: string, body: Record<string, unknown> = {}, opts: { keepalive?: boolean } = {}): Promise<R> {
  const a = get().auth;
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (a.mode === "boat" && a.token) headers.authorization = "Bearer " + a.token;
  const res = await fetch("/api/boat/" + action, { method: "POST", headers, body: JSON.stringify(body), keepalive: opts.keepalive });
  let data: any = {};
  try { data = await res.json(); } catch {}
  // boat rejected the token (expired or revoked): show the sign-in again instead of a stale "Signed in".
  if (res.status === 401 && a.mode === "boat") signOut();
  return { status: res.status, data };
}
// What the user and the model see for a boat failure: short, actionable, never a raw upstream body.
export function boatError(r: R): string {
  const d = r.data ?? {}, code = d.error ?? "";
  if (r.status === 401) return "Your boat sign-in is missing or expired. Sign in with boat again.";
  if (r.status === 402 || code === "billing_required") return "boat needs a card on file to start its free trial. Set that up at boat.dev, then come back.";
  if (code === "limit_reached" || code === "trial_compute_limit_reached" || r.status === 429) return "Your boat account is at its limit (free trial: 2 computers at once). Put one to sleep or delete one, then try again.";
  if (code === "fork_failed") return "boat could not copy the computer yet (it needs a finished snapshot). Stopping it first fixes that.";
  if (code === "trial_saved_snapshots_not_allowed") return "Saved snapshots are not on the free trial.";
  return `boat said no (${r.status}${code ? ", " + code : ""}).`;
}
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
