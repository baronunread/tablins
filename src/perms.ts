// Permissions are enforced HERE, in the tool layer, never by the prompt: every tool calls gate() before it acts.
// allow = go, ask = an approval card in that bot's chat (and the needs-you inbox) waits for a click, block = refused.
import { get, set, pushFeed, patchFeed, setStatus, PERM_LABELS, type PermType } from "./store";

type Waiter = { resolve: () => void; reject: (e: Error) => void; bot: string; itemId: string };
const waiters = new Map<string, Waiter>();
export class Denied extends Error {}

// Bots that read text written by someone else during this task (prompt injection could be in it).
const tainted = new Set<string>();
export const taint = (bot: string) => {
  tainted.add(bot);
};
export const untaint = (bot: string) => {
  tainted.delete(bot);
};
export const isTainted = (bot: string) => tainted.has(bot);

export async function gate(
  bot: string,
  perm: PermType,
  title: string,
  detail: string,
  opts: { background?: boolean; forceAsk?: boolean } = {},
): Promise<void> {
  const set0 = get().settings.perms[perm];
  const mode = opts.forceAsk && set0 === "allow" ? "ask" : set0;
  if (opts.background && perm !== "web" && perm !== "files")
    throw new Denied(`Blocked: a background run is read-only (${PERM_LABELS[perm].label}).`);
  if (mode === "allow") return;
  if (mode === "block")
    throw new Denied(
      `Blocked by the user's rules: ${PERM_LABELS[perm].label} is off. Do not retry; tell the user what you could not do.`,
    );
  const itemId = pushFeed(bot, { kind: "approval", perm, title, detail, status: "pending" });
  askListeners.forEach((f) => f(bot));
  const prev = get().status[bot];
  setStatus(bot, { state: "needs", line: "Needs your OK" });
  // The user is probably watching whoever handed the work over: bring them to the question.
  const there = get().status[get().selected];
  if (there?.state === "idle" || there?.line.startsWith("Waiting on")) set({ selected: bot });
  notify(bot, title);
  try {
    await new Promise<void>((resolve, reject) =>
      waiters.set(itemId, { resolve, reject, bot, itemId }),
    );
  } finally {
    waiters.delete(itemId);
    if (get().status[bot]?.state === "needs")
      setStatus(bot, { state: "working", line: prev?.line ?? "Working" });
  }
}

// The runtime listens so it can place a step after the approval it waited on.
const decisionListeners = new Set<(bot: string) => void>();
const askListeners = new Set<(bot: string) => void>();
export const onAsk = (f: (bot: string) => void) => {
  askListeners.add(f);
  return () => {
    askListeners.delete(f);
  };
};
export const onDecision = (f: (bot: string) => void) => {
  decisionListeners.add(f);
  return () => {
    decisionListeners.delete(f);
  };
};

export function decide(
  bot: string,
  itemId: string,
  choice: "allow" | "always" | "deny" | "cancel",
) {
  const w = waiters.get(itemId);
  const item = get().feeds[bot]?.find((i) => i.id === itemId);
  if (!w || !item || item.kind !== "approval") return;
  if (choice === "always")
    set((s) => ({
      settings: { ...s.settings, perms: { ...s.settings.perms, [item.perm]: "allow" } },
    }));
  patchFeed(bot, itemId, {
    status: choice === "deny" ? "denied" : choice === "cancel" ? "cancelled" : "allowed",
    always: choice === "always",
  });
  if (choice === "deny")
    w.reject(
      new Denied(
        "The user said no. Do not retry this; carry on without it or say what you could not do.",
      ),
    );
  else if (choice === "cancel") w.reject(new Denied("The user stopped you. Do not continue."));
  else w.resolve();
  decisionListeners.forEach((f) => f(bot));
}
// Stop/interrupt: every open question of that bot is cancelled (not refused).
export function denyAll(bot: string) {
  for (const w of [...waiters.values()]) if (w.bot === bot) decide(bot, w.itemId, "cancel");
  for (const w of [...handovers.values()]) if (w.bot === bot) endHandover(bot, w.itemId, "cancel");
}

// ---- handover: the bot gave you its desktop and waits until you press "I'm done" (or Cancel, or you stop the bot) ----------------
// Not an approval (nothing is being allowed), so it has its own waiters; the card is a "handover" feed item.
const handovers = new Map<string, Waiter>();
/** Waits for the user. Pushes nothing itself: the caller already put the card in the chat. Resolves on done, rejects on cancel. */
export async function waitForHandover(bot: string, itemId: string, title: string): Promise<void> {
  const prev = get().status[bot];
  setStatus(bot, { state: "needs", line: "Needs you" });
  const there = get().status[get().selected];
  if (there?.state === "idle" || there?.line.startsWith("Waiting on")) set({ selected: bot });
  notify(bot, title);
  try {
    await new Promise<void>((resolve, reject) =>
      handovers.set(itemId, { resolve, reject, bot, itemId }),
    );
  } finally {
    handovers.delete(itemId);
    if (get().status[bot]?.state === "needs")
      setStatus(bot, {
        state: "working",
        line: prev?.state === "needs" ? "Working" : (prev?.line ?? "Working"),
      });
  }
}
export function endHandover(bot: string, itemId: string, choice: "done" | "cancel") {
  const w = handovers.get(itemId);
  if (!w) return;
  patchFeed(bot, itemId, { status: choice === "done" ? "done" : "cancelled" });
  if (choice === "done") w.resolve();
  else w.reject(new Denied("The user cancelled the handover."));
}
export const hasOpenApproval = (bot: string) => [...waiters.values()].some((w) => w.bot === bot);

// ---- needs-you inbox: count in the tab title + a browser notification ---------------------------------------
const baseTitle = "tablins";
export function syncTitle(n: number) {
  document.title = n > 0 ? `(${n}) ${baseTitle}` : baseTitle;
}
export function notify(bot: string, title: string) {
  try {
    if (document.visibilityState === "visible" && document.hasFocus()) return;
    if (typeof Notification !== "undefined" && Notification.permission === "granted")
      new Notification(`${bot} needs you`, { body: title, tag: "tablins-needs" });
  } catch {}
}
export async function askNotifications() {
  try {
    if (typeof Notification !== "undefined" && Notification.permission === "default")
      await Notification.requestPermission();
  } catch {}
}
