import { z } from "zod";
import { ensureBoat, refreshBoat } from "./auth";
// Client for our Worker's boat pass-through. The access token lives in memory only (store.auth), never persisted.
import { get } from "./store";

type Json = z.infer<ReturnType<typeof z.json>>;
export type R = { status: number; data: any };
export async function boatApi(
  action: string,
  body: Record<string, Json> = {},
  opts: { keepalive?: boolean } = {},
): Promise<R> {
  if (!opts.keepalive) await ensureBoat(); // renew a token about to expire (no-op for the dev owner account)
  const once = async () => {
    const a = get().auth;
    const headers = new Headers({ "content-type": "application/json" });
    if (a.mode === "boat" && a.token) headers.set("authorization", "Bearer " + a.token);
    const res = await fetch("/api/boat/" + action, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      keepalive: opts.keepalive,
    });
    let data: any = {};
    try {
      data = await res.json();
    } catch {}
    return { status: res.status, data };
  };
  let r = await once();
  // boat rejected the token: renew once and retry; if that fails too, refreshBoat signs out so the sign-in shows again.
  if (r.status === 401 && get().auth.mode === "boat" && !opts.keepalive && (await refreshBoat()))
    r = await once();
  return r;
}
// What the user and the model see for a boat failure: short, actionable, never a raw upstream body.
export function boatError(r: R): string {
  const d = r.data ?? {},
    code = d.error ?? "";
  if (r.status === 401) return "Your boat sign-in is missing or expired. Sign in with boat again.";
  if (r.status === 402 || code === "billing_required")
    return "boat needs a card on file to start its free trial. Set that up at boat.dev, then come back.";
  if (code === "limit_reached" || code === "trial_compute_limit_reached" || r.status === 429)
    return "Your boat account is at its limit (free trial: 2 computers at once). Put one to sleep or delete one, then try again.";
  if (code === "fork_failed")
    return "boat could not copy the computer yet (it needs a finished snapshot). Stopping it first fixes that.";
  if (code === "trial_saved_snapshots_not_allowed")
    return "Saved snapshots are not on the free trial.";
  return `boat said no (${r.status}${code ? ", " + code : ""}).`;
}
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
