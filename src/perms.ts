// Permissions are enforced HERE, in the tool layer, never by the prompt: every tool calls gate() before it acts.
// allow = go, ask = an approval card in that bot's chat (and the needs-you inbox) waits for a click, block = refused.
import { get, set, pushFeed, patchFeed, setStatus, PERM_LABELS, type PermType } from "./store";

type Waiter = { resolve: () => void; reject: (e: Error) => void; bot: string; itemId: string };
const waiters = new Map<string, Waiter>();
export class Denied extends Error {}

export async function gate(bot: string, perm: PermType, title: string, detail: string, opts: { background?: boolean } = {}): Promise<void> {
  const mode = get().settings.perms[perm];
  if (opts.background && perm !== "web" && perm !== "files") throw new Denied(`Blocked: a background run is read-only (${PERM_LABELS[perm].label}).`);
  if (mode === "allow") return;
  if (mode === "block") throw new Denied(`Blocked by the user's rules: ${PERM_LABELS[perm].label} is off. Do not retry; tell the user what you could not do.`);
  const itemId = pushFeed(bot, { kind: "approval", perm, title, detail, status: "pending" });
  const prev = get().status[bot];
  setStatus(bot, { state: "needs", line: "Needs your OK" });
  // The user is probably watching whoever handed the work over: bring them to the question.
  if (get().status[get().selected]?.state === "idle") set({ selected: bot });
  notify(bot, title);
  try {
    await new Promise<void>((resolve, reject) => waiters.set(itemId, { resolve, reject, bot, itemId }));
  } finally {
    waiters.delete(itemId);
    if (get().status[bot].state === "needs") setStatus(bot, { state: "working", line: prev?.line ?? "Working" });
  }
}

export function decide(bot: string, itemId: string, choice: "allow" | "always" | "deny") {
  const w = waiters.get(itemId);
  const item = get().feeds[bot]?.find((i) => i.id === itemId);
  if (!w || !item || item.kind !== "approval") return;
  if (choice === "always") set((s) => ({ settings: { ...s.settings, perms: { ...s.settings.perms, [item.perm]: "allow" } } }));
  patchFeed(bot, itemId, { status: choice === "deny" ? "denied" : "allowed", always: choice === "always" });
  if (choice === "deny") w.reject(new Denied("The user said no. Do not retry this; carry on without it or say what you could not do."));
  else w.resolve();
}
// Stop/interrupt: every pending question of that bot is answered "no".
export function denyAll(bot: string) {
  for (const w of [...waiters.values()]) if (w.bot === bot) decide(bot, w.itemId, "deny");
}

// ---- needs-you inbox: count in the tab title + a browser notification ---------------------------------------
const baseTitle = "tabots";
export function syncTitle(n: number) { document.title = n > 0 ? `(${n}) ${baseTitle}` : baseTitle; }
function notify(bot: string, title: string) {
  try {
    if (document.visibilityState === "visible" && document.hasFocus()) return;
    if (typeof Notification !== "undefined" && Notification.permission === "granted") new Notification(`${bot} needs you`, { body: title, tag: "tabots-needs" });
  } catch {}
}
export async function askNotifications() {
  try { if (typeof Notification !== "undefined" && Notification.permission === "default") await Notification.requestPermission(); } catch {}
}
