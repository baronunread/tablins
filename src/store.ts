// The app's state: one small external store (useSyncExternalStore), persisted to IndexedDB without secrets.
import { useSyncExternalStore } from "react";
import { kvGet, kvSet } from "./db";
import type { ProviderId } from "./providers";
export type { ProviderId };

export type PermType = "files" | "shell" | "web" | "browser" | "bots" | "schedule" | "vm.create" | "vm.delete" | "vm.public" | "github";
export type PermMode = "allow" | "ask" | "block";
export const PERM_LABELS: Record<PermType, { label: string; hint: string }> = {
  files: { label: "Edit files", hint: "Write notes and files in this tab's Linux" },
  shell: { label: "Run commands", hint: "In this tab's Linux and on a bot's computer" },
  web: { label: "Read the web", hint: "Search and read pages" },
  browser: { label: "Drive the browser", hint: "A real Chrome on a bot's computer" },
  bots: { label: "Message other bots", hint: "Hand work to a teammate" },
  schedule: { label: "Schedule routines", hint: "Cron jobs that wake a bot" },
  "vm.create": { label: "Start or copy a computer", hint: "Each small boat VM costs about $0.018/h" },
  "vm.delete": { label: "Delete a computer", hint: "Its files are gone" },
  "vm.public": { label: "Publish a public link", hint: "Anyone on the internet can open it" },
  github: { label: "Push code and open pull requests", hint: "On your GitHub, as you, in the repos you granted" },
};
export const DEFAULT_PERMS: Record<PermType, PermMode> = {
  files: "allow", shell: "allow", web: "allow", browser: "allow", bots: "allow", schedule: "ask", "vm.create": "ask", "vm.delete": "ask", "vm.public": "ask", github: "ask",
};

export type Step = { id: string; label: string; state: "run" | "ok" | "fail" | "stopped"; at: number };
export type FeedItem = { id: string; at: number; bot: string } & (
  | { kind: "user"; text: string }
  | { kind: "text"; text: string; streaming?: boolean }
  | { kind: "steps"; items: Step[]; text?: string }
  | { kind: "approval"; perm: PermType; title: string; detail: string; status: "pending" | "allowed" | "denied" | "expired" | "cancelled"; always?: boolean }
  | { kind: "computer"; vmId: string }
  | { kind: "link"; vmId: string; url: string; title: string }
  | { kind: "image"; dataUrl: string; caption: string }
  | { kind: "forks"; styles: { name: string; vmId: string; url: string }[]; picked?: string; note?: string; rev?: number }
  | { kind: "ui"; spec: any }
  | { kind: "handoff"; from: string; to: string; task: string }
  | { kind: "note"; text: string }
  | { kind: "thought"; text: string; ms: number } // the reasoning of one model turn, folded once it is done
  | { kind: "pr"; repo: string; number: number; title: string; url: string; branch: string; base: string } // a pull request a bot opened
  | { kind: "signin"; done?: boolean } // done: the bot was told to carry on after you signed in // a Sign in with boat button in the chat, when a bot needs a computer and you are signed out
);
export type FeedInput = FeedItem extends infer T ? (T extends any ? Omit<T, "id" | "at" | "bot"> : never) : never;

export type VmRec = { id: string; bot: string; label: string; state: "starting" | "running" | "asleep" | "deleting"; runningSince: number | null; accruedSec: number; lastUsed: number; day: string; shared?: boolean }; // shared: serves a public link, so idle sleep and closing the tab leave it running
export type Status = { state: "idle" | "thinking" | "working" | "needs" | "asleep" | "error"; line: string; on?: string; thought?: string }; // thought: the tail of the reasoning the model is streaming // on: the teammate this bot is waiting for (handoff)
export type Spend = { day: string; usd: number; tokensIn: number; tokensOut: number };
export type ModelChoice = { provider: ProviderId | "emulator"; id: string };
export type Creds = Partial<Record<ProviderId, "key">>;
export type Settings = { perms: Record<PermType, PermMode>; idleSleepSec: number; model: ModelChoice | null; notified: boolean };

export type State = {
  ready: boolean;
  feeds: Record<string, FeedItem[]>;
  status: Record<string, Status>;
  vms: VmRec[];
  spend: Record<string, Spend>;
  settings: Settings;
  auth: { mode: "none" | "owner" | "boat"; token: string | null; since: number; expires?: number };
  config: { issuer: string; clientId: string; authorizeUrl: string; scopes: string; ownerDev: boolean; devModel: boolean; label: string; github?: { clientId: string; slug: string } | null } | null;
  github: { login: string } | null; // connected GitHub account; the tokens stay in keys.ts
  creds: Creds; // which providers are connected, and how; the secrets stay in keys.ts
  selected: string;
  onboarded: boolean;
  linux: { state: "off" | "booting" | "on"; ms: number };
};

export const BOTS = ["Chief of Staff", "Builder", "Scout"] as const;
export const BOAT_USD_PER_SEC = 0.018 / 3600;
export const today = () => new Date().toISOString().slice(0, 10);

const initial = (): State => ({
  ready: false,
  feeds: Object.fromEntries(BOTS.map((b) => [b, []])),
  status: Object.fromEntries(BOTS.map((b) => [b, { state: "asleep", line: "Not started" } as Status])),
  vms: [],
  spend: Object.fromEntries(BOTS.map((b) => [b, { day: today(), usd: 0, tokensIn: 0, tokensOut: 0 }])),
  settings: { perms: { ...DEFAULT_PERMS }, idleSleepSec: 300, model: null, notified: false },
  auth: { mode: "none", token: null, since: 0 },
  github: null,
  config: null,
  creds: {},
  selected: "Chief of Staff",
  onboarded: false,
  linux: { state: "off", ms: 0 },
});

let state: State = initial();
const subs = new Set<() => void>();
export const get = () => state;
export function set(p: Partial<State> | ((s: State) => Partial<State>)) {
  state = { ...state, ...(typeof p === "function" ? p(state) : p) };
  subs.forEach((f) => f());
  persistSoon();
}
export function useStore<T>(sel: (s: State) => T): T {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => sel(state));
}

let n = 0;
export const uid = () => Date.now().toString(36) + (n++).toString(36);
export function pushFeed(bot: string, item: FeedInput): string {
  const id = uid();
  set((s) => ({ feeds: { ...s.feeds, [bot]: [...(s.feeds[bot] ?? []), { ...item, id, at: Date.now(), bot } as FeedItem] } }));
  return id;
}
export function patchFeed(bot: string, id: string, p: Record<string, any>) {
  set((s) => ({ feeds: { ...s.feeds, [bot]: (s.feeds[bot] ?? []).map((i) => (i.id === id ? ({ ...i, ...p } as FeedItem) : i)) } }));
}
export const setStatus = (bot: string, st: Status) => set((s) => ({ status: { ...s.status, [bot]: st } }));
// One source of truth for what a bot is doing: the raw status, overridden by anything that waits on the user.
const NEEDS_PICK: Status = { state: "needs", line: "Pick a style" }, NEEDS_OK: Status = { state: "needs", line: "Needs your OK" }, NOT_STARTED: Status = { state: "asleep", line: "Not started" };
const AFTER = new Map<string, Status>();
const afterReply = (from: string): Status => { let x = AFTER.get(from); if (!x) AFTER.set(from, (x = { state: "working", line: `Reading ${from}'s reply` })); return x; };
export function statusOf(s: State, bot: string, waiting = true): Status { // returns stable objects: it is used as a store selector
  let raw = s.status[bot] ?? NOT_STARTED;
  // "Waiting on X" only holds while X is still at work; when X was stopped or finished, this bot is already past it.
  if (waiting && raw.on && !isActive(statusOf(s, raw.on, false))) raw = afterReply(raw.on);
  const feed = s.feeds[bot] ?? [];
  if (feed.some((i) => i.kind === "forks" && !i.picked && i.styles.length > 1)) return NEEDS_PICK;
  if (feed.some((i) => i.kind === "approval" && i.status === "pending")) return NEEDS_OK;
  return raw;
}
export const isActive = (st: Status) => st.state === "thinking" || st.state === "working" || st.state === "needs";
export const isEmulator = (s: State) => s.settings.model?.provider === "emulator";
/** No usable model: none picked, or its provider is not connected (the dev emulator counts only on a dev server). */
export const needsKey = (s: State) => {
  const m = s.settings.model;
  if (!m) return true;
  return m.provider === "emulator" ? !s.config?.devModel : !s.creds[m.provider];
};
export function addSpend(bot: string, usd: number, tin: number, tout: number) {
  // The dev emulator prices tokens like the real model; that is not money anyone spends.
  if (isEmulator(get())) usd = 0;
  set((s) => {
    const cur = s.spend[bot]?.day === today() ? s.spend[bot]! : { day: today(), usd: 0, tokensIn: 0, tokensOut: 0 };
    return { spend: { ...s.spend, [bot]: { ...cur, usd: cur.usd + usd, tokensIn: cur.tokensIn + tin, tokensOut: cur.tokensOut + tout } } };
  });
}
export function upsertVm(rec: Partial<VmRec> & { id: string }) {
  set((s) => {
    const ex = s.vms.find((v) => v.id === rec.id);
    return { vms: ex ? s.vms.map((v) => (v.id === rec.id ? { ...v, ...rec } : v)) : [...s.vms, { bot: "", label: "main", state: "starting", runningSince: null, accruedSec: 0, lastUsed: Date.now(), day: today(), ...rec }] };
  });
}
// Money for boat time: accrued seconds of running VMs today (a VM stops accruing while asleep).
export const vmSeconds = (v: VmRec, now = Date.now()) => v.accruedSec + (v.runningSince ? (now - v.runningSince) / 1000 : 0);
export const boatUsdToday = (s: State, now = Date.now()) => s.vms.filter((v) => v.day === today()).reduce((a, v) => a + vmSeconds(v, now) * BOAT_USD_PER_SEC, 0);
export const botVmUsd = (s: State, bot: string, now = Date.now()) => s.vms.filter((v) => v.bot === bot && v.day === today()).reduce((a, v) => a + vmSeconds(v, now) * BOAT_USD_PER_SEC, 0);
export const computersOn = (s: State) => s.vms.filter((v) => v.state === "running" || v.state === "starting").length;
export const pendingApprovals = (s: State) => Object.values(s.feeds).flat().filter((i) => i.kind === "approval" && i.status === "pending") as Extract<FeedItem, { kind: "approval" }>[];
export const pendingPicks = (s: State) => Object.values(s.feeds).flat().filter((i) => i.kind === "forks" && !i.picked && i.styles.length > 1) as Extract<FeedItem, { kind: "forks" }>[];

// ---- persistence (no secrets: no tokens, no desktop URLs, no keys) ------------------------------------
let timer: ReturnType<typeof setTimeout> | undefined;
function persistSoon() {
  if (!state.ready) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    const { feeds, vms, spend, settings, selected, onboarded } = state;
    // A still-streaming item is saved as finished text.
    const clean = Object.fromEntries(Object.entries(feeds).map(([b, l]) => [b, l.map((i) => (i.kind === "text" && i.streaming ? { ...i, streaming: false } : i)).slice(-300)]));
    void kvSet("app", { feeds: clean, vms, spend, settings, selected, onboarded });
  }, 400);
}
export async function load() {
  const saved: any = await kvGet("app");
  if (saved) {
    const base = initial();
    // The agent that asked lived in the old page, so it cannot resume: an open request has expired (it was not refused).
    const feeds = Object.fromEntries(Object.entries(saved.feeds ?? {}).map(([b, l]: any) => [b, l.map((i: FeedItem) => (i.kind === "approval" && i.status === "pending" ? { ...i, status: "expired" } : i.kind === "steps" && i.items?.some((x) => x.state === "run") ? { ...i, items: i.items.map((x) => (x.state === "run" ? { ...x, state: "stopped" as const } : x)) } : i))]));
    const { mode, ...rest } = saved.settings ?? {};
    // Before providers existed the model was a mode: "anthropic" is now Anthropic's default model.
    const model = rest.model ?? (mode === "anthropic" ? { provider: "anthropic", id: "claude-sonnet-5-5" } : mode === "emulator" ? { provider: "emulator", id: "dev" } : null);
    state = { ...base, feeds: { ...base.feeds, ...feeds }, vms: saved.vms ?? [], spend: { ...base.spend, ...(saved.spend ?? {}) }, settings: { ...base.settings, ...rest, model, perms: { ...DEFAULT_PERMS, ...(saved.settings?.perms ?? {}) } }, selected: saved.selected ?? base.selected, onboarded: !!saved.onboarded };
  }
  state = { ...state, ready: true };
  subs.forEach((f) => f());
}
export async function resetAll() {
  const { kvClear } = await import("./db");
  await kvClear();
  // Credentials live outside the history, so a connected user stays connected and keeps the chosen model.
  state = { ...initial(), ready: true, config: state.config, auth: state.auth, github: state.github, creds: state.creds, settings: { ...initial().settings, model: state.settings.model } };
  subs.forEach((f) => f());
}
