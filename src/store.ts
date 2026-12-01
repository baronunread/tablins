// The app's state: one small external store (useSyncExternalStore), persisted to IndexedDB without secrets.
import { useMemo, useSyncExternalStore } from "react";
import { kvGet, kvSet } from "./db";
import type { ProviderId } from "./providers";
export type { ProviderId };

export type PermType =
  | "files"
  | "shell"
  | "web"
  | "browser"
  | "bots"
  | "schedule"
  | "vm.create"
  | "vm.delete"
  | "vm.public"
  | "github";
export type PermMode = "allow" | "ask" | "block";
export const PERM_LABELS = {
  files: { label: "Edit files", hint: "Write notes and files in this tab's Linux" },
  shell: { label: "Run commands", hint: "In this tab's Linux and on a bot's computer" },
  web: { label: "Read the web", hint: "Search and read pages" },
  browser: { label: "Drive the browser", hint: "A real Chrome on a bot's computer" },
  bots: { label: "Message other bots", hint: "Hand work to a teammate" },
  schedule: { label: "Schedule routines", hint: "Cron jobs that wake a bot" },
  "vm.create": {
    label: "Start or copy a computer",
    hint: "Each small boat VM costs about $0.018/h",
  },
  "vm.delete": { label: "Delete a computer", hint: "Its files are gone" },
  "vm.public": { label: "Publish a public link", hint: "Anyone on the internet can open it" },
  github: {
    label: "Push code and open pull requests",
    hint: "On your GitHub, as you, in the repos you granted",
  },
} satisfies Record<PermType, { label: string; hint: string }>;
export const DEFAULT_PERMS = {
  files: "allow",
  shell: "allow",
  web: "allow",
  browser: "allow",
  bots: "allow",
  schedule: "ask",
  "vm.create": "ask",
  "vm.delete": "ask",
  "vm.public": "ask",
  github: "ask",
} satisfies Record<PermType, PermMode>;

export type Step = {
  id: string;
  label: string;
  state: "run" | "ok" | "fail" | "stopped";
  at: number;
};
export type FeedItem = { id: string; at: number; bot: string } & (
  | { kind: "user"; text: string }
  | { kind: "text"; text: string; streaming?: boolean }
  | { kind: "steps"; items: Step[]; text?: string }
  | {
      kind: "approval";
      perm: PermType;
      title: string;
      detail: string;
      status: "pending" | "allowed" | "denied" | "expired" | "cancelled";
      always?: boolean;
    }
  | { kind: "computer"; vmId: string }
  | { kind: "link"; vmId: string; url: string; title: string }
  | { kind: "image"; dataUrl: string; caption: string }
  | {
      kind: "forks";
      styles: { name: string; vmId: string; url: string }[];
      picked?: string;
      note?: string;
      rev?: number;
    }
  | { kind: "ui"; spec: any }
  | { kind: "handoff"; from: string; to: string; task: string }
  | { kind: "note"; text: string }
  | { kind: "thought"; text: string; ms: number } // the reasoning of one model turn, folded once it is done
  | {
      kind: "pr";
      repo: string;
      number: number;
      title: string;
      url: string;
      branch: string;
      base: string;
    } // a pull request a bot opened
  | {
      kind: "handover";
      vmId: string;
      reason: string;
      url?: string;
      status: "waiting" | "done" | "cancelled";
    } // the bot gave you its desktop and waits for you (a login, a captcha, a payment)
  | { kind: "signin"; done?: boolean } // done: the bot was told to carry on after you signed in // a Sign in with boat button in the chat, when a bot needs a computer and you are signed out
);
export type FeedInput = FeedItem extends infer T
  ? T extends any
    ? Omit<T, "id" | "at" | "bot">
    : never
  : never;

export type VmRec = {
  id: string;
  bot: string;
  label: string;
  state: "starting" | "running" | "asleep" | "deleting";
  runningSince: number | null;
  accruedSec: number;
  lastUsed: number;
  day: string;
  shared?: boolean;
}; // shared: serves a public link, so idle sleep and closing the tab leave it running
export type Status = {
  state: "idle" | "thinking" | "working" | "needs" | "asleep" | "error";
  line: string;
  on?: string;
  thought?: string;
}; // thought: the tail of the reasoning the model is streaming // on: the teammate this bot is waiting for (handoff)
export type Spend = { day: string; usd: number; tokensIn: number; tokensOut: number };
export type ModelChoice = { provider: ProviderId | "emulator"; id: string };
export type Creds = Partial<Record<ProviderId, "key">>;
export type Settings = {
  perms: Record<PermType, PermMode>;
  idleSleepSec: number;
  model: ModelChoice | null;
  notified: boolean;
};

export type BotTool = "computer" | "web" | "github" | "handoff";
export type CustomBot = { name: string; job: string; tools: BotTool[]; named: boolean }; // named: false until the bot picked its own name
export type Memory = {
  team: string;
  bots: Record<string, string>;
  history: { at: number; scope: string; text: string }[];
}; // scope: "team" or a bot's name
export type Skill = { name: string; description: string; body: string; source: string };

export type State = {
  ready: boolean;
  custom: CustomBot[];
  memory: Memory;
  skills: Skill[];
  feeds: Record<string, FeedItem[]>;
  status: Record<string, Status>;
  vms: VmRec[];
  spend: Record<string, Spend>;
  settings: Settings;
  auth: { mode: "none" | "owner" | "boat"; token: string | null; since: number; expires?: number };
  config: {
    issuer: string;
    clientId: string;
    authorizeUrl: string;
    scopes: string;
    ownerDev: boolean;
    devModel: boolean;
    label: string;
    github?: { clientId: string; slug: string } | null;
  } | null;
  github: { login: string } | null; // connected GitHub account; the tokens stay in keys.ts
  creds: Creds; // which providers are connected, and how; the secrets stay in keys.ts
  selected: string;
  onboarded: boolean;
  linux: { state: "off" | "booting" | "on"; ms: number };
};

export const BOTS = ["Chief of Staff", "Builder", "Scout"] as const;
export const MAX_CUSTOM = 5;
export const BOAT_USD_PER_SEC = 0.018 / 3600;
export const today = () => new Date().toISOString().slice(0, 10);

const initial = (): State => ({
  ready: false,
  custom: [],
  memory: { team: "", bots: {}, history: [] },
  skills: [],
  feeds: Object.fromEntries(BOTS.map((b) => [b, []])),
  status: Object.fromEntries(
    BOTS.map((b) => [b, { state: "asleep", line: "Not started" } satisfies Status]),
  ),
  vms: [],
  spend: Object.fromEntries(
    BOTS.map((b) => [b, { day: today(), usd: 0, tokensIn: 0, tokensOut: 0 }]),
  ),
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
  state = { ...state, ...(p instanceof Function ? p(state) : p) };
  subs.forEach((f) => f());
  persistSoon();
}
export function useStore<T>(sel: (s: State) => T): T {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => sel(state),
  );
}

// Every bot there is: the fixed three, then your own. A name that is not here gets no feed, status or spend (a deleted bot's late writes).
export const allBotsOf = (s: State): string[] => [...BOTS, ...s.custom.map((c) => c.name)];
export const allBots = () => allBotsOf(state);
const FIXED_BOTS: readonly string[] = BOTS;
export const isBot = (name: string) =>
  FIXED_BOTS.includes(name) || state.custom.some((c) => c.name === name);
export const customOf = (name: string) => state.custom.find((c) => c.name === name);
export function useBots(): string[] {
  const custom = useStore((s) => s.custom);
  return useMemo(() => [...BOTS, ...custom.map((c) => c.name)], [custom]);
}
/** A bot's job as a short status line (the sidebar and header cut it again to fit). */
export const jobLine = (job: string) => {
  const j = job.replace(/\s+/g, " ").trim();
  return j ? (j.length > 36 ? j.slice(0, 35).trimEnd() + "…" : j) : "Your own bot";
};
/** The next free "New bot N". */
export const freshName = (taken: string[]) => {
  let i = 1;
  while (taken.includes("New bot " + i)) i++;
  return "New bot " + i;
};
/** Add a bot of your own (up to MAX_CUSTOM). Returns its name, or null when the team is full. */
export function createBot(job: string, tools: BotTool[]): string | null {
  if (state.custom.length >= MAX_CUSTOM) return null;
  const name = freshName(allBots());
  set((s) => ({
    custom: [...s.custom, { name, job: job.trim().slice(0, 1500), tools, named: false }],
    feeds: { ...s.feeds, [name]: [] },
    status: { ...s.status, [name]: { state: "idle", line: jobLine(job) } },
    spend: { ...s.spend, [name]: { day: today(), usd: 0, tokensIn: 0, tokensOut: 0 } },
    selected: name,
  }));
  return name;
}
/** A bot's name changed everywhere it is a key: its entry, chat, status, spend, computers, memory and the selection. Pure. */
export function renameState(s: State, from: string, to: string): Partial<State> {
  const key = <T>(o: Record<string, T>, f: (v: T) => T = (v) => v): Record<string, T> =>
    Object.fromEntries(
      Object.entries(o).map(([k, v]) => [k === from ? to : k, k === from ? f(v) : v]),
    );
  const re = (n: string) => (n === from ? to : n);
  return {
    custom: s.custom.map((c) => (c.name === from ? { ...c, name: to, named: true } : c)),
    // handoff notes sit in both bots' chats, so they are rewritten everywhere
    feeds: Object.fromEntries(
      Object.entries(s.feeds).map(([k, l]) => [
        re(k),
        l.map((i) => {
          const moved = k === from ? { ...i, bot: to } : i;
          return moved.kind === "handoff"
            ? { ...moved, from: re(moved.from), to: re(moved.to) }
            : moved;
        }),
      ]),
    ),
    status: Object.fromEntries(
      Object.entries(s.status).map(([k, v]) => [re(k), v.on ? { ...v, on: re(v.on) } : v]),
    ),
    spend: key(s.spend),
    vms: s.vms.map((v) => (v.bot === from ? { ...v, bot: to } : v)),
    selected: re(s.selected),
    memory: {
      ...s.memory,
      bots: key(s.memory.bots),
      history: s.memory.history.map((h) => (h.scope === from ? { ...h, scope: to } : h)),
    },
  };
}
/** A bot is gone: its chat, status, spend and memory go with it (its computers stay, asleep). Pure. */
export function removeState(s: State, name: string): Partial<State> {
  const without = <T>(o: Record<string, T>) =>
    Object.fromEntries(Object.entries(o).filter(([k]) => k !== name));
  const rest = s.custom.filter((c) => c.name !== name);
  return {
    custom: rest,
    feeds: without(s.feeds),
    status: without(s.status),
    spend: without(s.spend),
    memory: {
      ...s.memory,
      bots: without(s.memory.bots),
      history: s.memory.history.filter((h) => h.scope !== name),
    },
    selected: s.selected === name ? BOTS[0] : s.selected,
  };
}

let n = 0;
export const uid = () => Date.now().toString(36) + (n++).toString(36);
export function pushFeed(bot: string, item: FeedInput): string {
  if (!isBot(bot)) return "";
  const id = uid();
  set((s) => ({
    feeds: {
      ...s.feeds,
      // SAFETY: item is a FeedInput, so adding id, at and bot yields the matching FeedItem member.
      [bot]: [...(s.feeds[bot] ?? []), { ...item, id, at: Date.now(), bot } as FeedItem],
    },
  }));
  return id;
}
export function patchFeed(bot: string, id: string, p: Partial<FeedItem>) {
  if (!isBot(bot)) return;
  set((s) => ({
    feeds: {
      ...s.feeds,
      // SAFETY: callers patch only fields that belong to the item they hold the id of.
      [bot]: (s.feeds[bot] ?? []).map((i) => (i.id === id ? ({ ...i, ...p } as FeedItem) : i)),
    },
  }));
}
export const setStatus = (bot: string, st: Status) => {
  if (isBot(bot)) set((s) => ({ status: { ...s.status, [bot]: st } }));
};
// One source of truth for what a bot is doing: the raw status, overridden by anything that waits on the user.
const NEEDS_YOU: Status = { state: "needs", line: "Needs you" },
  NEEDS_PICK: Status = { state: "needs", line: "Pick a style" },
  NEEDS_OK: Status = { state: "needs", line: "Needs your OK" },
  NOT_STARTED: Status = { state: "asleep", line: "Not started" };
const AFTER = new Map<string, Status>();
const afterReply = (from: string): Status => {
  let x = AFTER.get(from);
  if (!x) AFTER.set(from, (x = { state: "working", line: `Reading ${from}'s reply` }));
  return x;
};
export function statusOf(s: State, bot: string, waiting = true): Status {
  // returns stable objects: it is used as a store selector
  let raw = s.status[bot] ?? NOT_STARTED;
  // "Waiting on X" only holds while X is still at work; when X was stopped or finished, this bot is already past it.
  if (waiting && raw.on && !isActive(statusOf(s, raw.on, false))) raw = afterReply(raw.on);
  const feed = s.feeds[bot] ?? [];
  if (feed.some((i) => i.kind === "forks" && !i.picked && i.styles.length > 1)) return NEEDS_PICK;
  if (feed.some((i) => i.kind === "approval" && i.status === "pending")) return NEEDS_OK;
  if (feed.some((i) => i.kind === "handover" && i.status === "waiting")) return NEEDS_YOU;
  return raw;
}
export const isActive = (st: Status) =>
  st.state === "thinking" || st.state === "working" || st.state === "needs";
export const isEmulator = (s: State) => s.settings.model?.provider === "emulator";
/** No usable model: none picked, or its provider is not connected (the dev emulator counts only on a dev server). */
export const needsKey = (s: State) => {
  const m = s.settings.model;
  if (!m) return true;
  return m.provider === "emulator" ? !s.config?.devModel : !s.creds[m.provider];
};
export function addSpend(bot: string, usd: number, tin: number, tout: number) {
  if (!isBot(bot)) return;
  // The dev emulator prices tokens like the real model; that is not money anyone spends.
  if (isEmulator(get())) usd = 0;
  set((s) => {
    const cur =
      s.spend[bot]?.day === today()
        ? s.spend[bot]!
        : { day: today(), usd: 0, tokensIn: 0, tokensOut: 0 };
    return {
      spend: {
        ...s.spend,
        [bot]: {
          ...cur,
          usd: cur.usd + usd,
          tokensIn: cur.tokensIn + tin,
          tokensOut: cur.tokensOut + tout,
        },
      },
    };
  });
}
export function upsertVm(rec: Partial<VmRec> & { id: string }) {
  set((s) => {
    const ex = s.vms.find((v) => v.id === rec.id);
    return {
      vms: ex
        ? s.vms.map((v) => (v.id === rec.id ? { ...v, ...rec } : v))
        : [
            ...s.vms,
            {
              bot: "",
              label: "main",
              state: "starting",
              runningSince: null,
              accruedSec: 0,
              lastUsed: Date.now(),
              day: today(),
              ...rec,
            },
          ],
    };
  });
}
// Money for boat time: accrued seconds of running VMs today (a VM stops accruing while asleep).
// Running costs grow with time, but a store selector must return the same value until the store changes, or React re-renders
// forever. So the live figures read a clock that ticks every 2 s (and tells subscribers), never Date.now() directly.
let clock = Date.now();
if ("setInterval" in globalThis)
  setInterval(() => {
    if (state.vms.some((v) => v.runningSince)) {
      clock = Date.now();
      subs.forEach((f) => f());
    }
  }, 2000);
export const vmSeconds = (v: VmRec, now = clock) =>
  v.accruedSec + (v.runningSince ? (now - v.runningSince) / 1000 : 0);
export const boatUsdToday = (s: State, now = clock) =>
  s.vms
    .filter((v) => v.day === today())
    .reduce((a, v) => a + vmSeconds(v, now) * BOAT_USD_PER_SEC, 0);
export const botVmUsd = (s: State, bot: string, now = clock) =>
  s.vms
    .filter((v) => v.bot === bot && v.day === today())
    .reduce((a, v) => a + vmSeconds(v, now) * BOAT_USD_PER_SEC, 0);
export const computersOn = (s: State) =>
  s.vms.filter((v) => v.state === "running" || v.state === "starting").length;
export const pendingApprovals = (s: State) =>
  Object.values(s.feeds)
    .flat()
    .filter(
      (i): i is Extract<FeedItem, { kind: "approval" }> =>
        i.kind === "approval" && i.status === "pending",
    );
export const pendingHandovers = (s: State) =>
  Object.values(s.feeds)
    .flat()
    .filter(
      (i): i is Extract<FeedItem, { kind: "handover" }> =>
        i.kind === "handover" && i.status === "waiting",
    );
export const pendingPicks = (s: State) =>
  Object.values(s.feeds)
    .flat()
    .filter(
      (i): i is Extract<FeedItem, { kind: "forks" }> =>
        i.kind === "forks" && !i.picked && i.styles.length > 1,
    );

// ---- persistence (no secrets: no tokens, no desktop URLs, no keys) ------------------------------------
let timer: ReturnType<typeof setTimeout> | undefined;
function persistSoon() {
  if (!state.ready) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    const { feeds, vms, spend, settings, selected, onboarded, custom, memory, skills } = state;
    // A still-streaming item is saved as finished text.
    const clean = Object.fromEntries(
      Object.entries(feeds).map(([b, l]) => [
        b,
        l
          .map((i) => (i.kind === "text" && i.streaming ? { ...i, streaming: false } : i))
          .slice(-300),
      ]),
    );
    void kvSet("app", {
      feeds: clean,
      vms,
      spend,
      settings,
      selected,
      onboarded,
      custom,
      memory,
      skills,
    });
  }, 400);
}
export async function load() {
  const saved: any = await kvGet("app");
  if (saved) {
    const base = initial();
    // The agent that asked lived in the old page, so it cannot resume: an open request has expired (it was not refused).
    const feeds = Object.fromEntries(
      Object.entries(saved.feeds ?? {}).map(([b, l]: any) => [
        b,
        l.map((i: FeedItem) =>
          i.kind === "approval" && i.status === "pending"
            ? { ...i, status: "expired" }
            : i.kind === "handover" && i.status === "waiting"
              ? { ...i, status: "cancelled" }
              : i.kind === "steps" && i.items?.some((x) => x.state === "run")
                ? {
                    ...i,
                    items: i.items.map((x) =>
                      x.state === "run" ? { ...x, state: "stopped" as const } : x,
                    ),
                  }
                : i,
        ),
      ]),
    );
    const { mode, ...rest } = saved.settings ?? {};
    // Before providers existed the model was a mode: "anthropic" is now Anthropic's default model.
    const model =
      rest.model ??
      (mode === "anthropic"
        ? { provider: "anthropic", id: "claude-sonnet-5-5" }
        : mode === "emulator"
          ? { provider: "emulator", id: "dev" }
          : null);
    const custom: CustomBot[] = Array.isArray(saved.custom)
      ? saved.custom.slice(0, MAX_CUSTOM)
      : [];
    const mem = saved.memory ?? {};
    const memory: Memory = {
      team: String(mem.team ?? ""),
      bots: mem.bots ?? {},
      history: Array.isArray(mem.history) ? mem.history : [],
    };
    const mine = Object.fromEntries(
      custom.map((c) => [c.name, { state: "asleep", line: "Not started" } satisfies Status]),
    );
    const mineSpend = Object.fromEntries(
      custom.map((c) => [c.name, { day: today(), usd: 0, tokensIn: 0, tokensOut: 0 }]),
    );
    state = {
      ...base,
      custom,
      memory,
      skills: Array.isArray(saved.skills) ? saved.skills : [],
      status: { ...base.status, ...mine },
      feeds: { ...base.feeds, ...Object.fromEntries(custom.map((c) => [c.name, []])), ...feeds },
      vms: saved.vms ?? [],
      spend: { ...base.spend, ...mineSpend, ...saved.spend },
      settings: {
        ...base.settings,
        ...rest,
        model,
        perms: { ...DEFAULT_PERMS, ...saved.settings?.perms },
      },
      selected: saved.selected ?? base.selected,
      onboarded: !!saved.onboarded,
    };
  }
  state = { ...state, ready: true };
  subs.forEach((f) => f());
}
export async function resetAll() {
  const { kvClear } = await import("./db");
  await kvClear();
  // Credentials live outside the history, so a connected user stays connected and keeps the chosen model.
  state = {
    ...initial(),
    ready: true,
    config: state.config,
    auth: state.auth,
    github: state.github,
    creds: state.creds,
    settings: { ...initial().settings, model: state.settings.model },
  };
  subs.forEach((f) => f());
}
