// The shell: sidebar (team, where it runs, inbox, computers + spend), chat header, composer, first run, settings.
import React, { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import {
  MAX_CUSTOM,
  boatUsdToday,
  botVmUsd,
  computersOn,
  get,
  isEmulator,
  needsKey,
  pendingApprovals,
  pendingHandovers,
  pendingPicks,
  set,
  statusOf,
  isActive,
  today,
  useBots,
  useStore,
} from "../store";
import { interrupt, resetConversations, selectModel, submit } from "../runtime";
import { Feed } from "./feed";
import { Face } from "./face";
import { DeleteDialog, NewBotDialog, RenameDialog } from "./botforms";
import { Check, ChevronDown, IcGear, IcPlus, Send, Stop, Mark } from "./icons";
import { syncTitle } from "../perms";
import { boatApi } from "../boatapi";
import { markAsleep } from "../computer";
import { OPEN_SETTINGS, openSettings, type SectionId } from "./controls";
const CLOSE_SETTINGS = "tablins:settings-close";
import { SettingsPage } from "./settings";
import { FirstRun } from "./firstrun";
import { modelGroups, shortName } from "../providers";
import { modelName } from "../model";
export { applyTheme } from "./theme";

const usd = (n: number) => "$" + (n < 0.1 ? n.toFixed(3) : n.toFixed(2));
const modelUsd = (s: ReturnType<typeof get>, bot?: string) =>
  Object.entries(s.spend)
    .filter(([b, v]) => v.day === today() && (!bot || b === bot))
    .reduce((a, [, v]) => a + v.usd, 0);

// SWR keeps the "N computers on · $X today" line fresh; it ticks only while a computer is on, and pauses in a hidden tab.
function useTotals() {
  const on = useStore(computersOn);
  const { data } = useSWR(
    ["totals", on],
    () => {
      const s = get();
      return { on: computersOn(s), boat: boatUsdToday(s), model: modelUsd(s) };
    },
    {
      refreshInterval: on > 0 ? 5000 : 0,
      isPaused: () => document.hidden,
      revalidateOnFocus: true,
    },
  );
  return data ?? { on: 0, boat: 0, model: 0 };
}
// Reconcile what boat says with what we think (a VM the TTL or boat stopped, or one removed elsewhere).
function useVmSync() {
  const mode = useStore((s) => s.auth.mode);
  const any = useStore((s) => s.vms.some((v) => v.state === "running"));
  useSWR(
    mode !== "none" && any ? "vms" : null,
    async () => {
      const r = await boatApi("list");
      if (r.status !== 200) return null;
      const live = new Map<string, string>(
        (r.data.sandboxes ?? []).map((x: any) => [x.id, x.state]),
      );
      for (const v of get().vms)
        if (
          v.state === "running" &&
          (!live.has(v.id) ||
            ["archived", "archiving", "stopped", "error"].includes(live.get(v.id)!))
        )
          markAsleep(v.id);
      return live.size;
    },
    { refreshInterval: 60000, isPaused: () => document.hidden },
  ); // a server call each time: once a minute is plenty
}

function WherePill() {
  const [email, setEmail] = useState("");
  const [use, setUse] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "ok" | "err">("idle");
  const [msg, setMsg] = useState("");
  const join = async (e: React.FormEvent) => {
    e.preventDefault();
    setState("busy");
    try {
      const r = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, use: use || undefined }),
      });
      const d: any = await r.json().catch(() => ({}));
      if (r.ok) {
        setState("ok");
      } else {
        setState("err");
        setMsg(d.message ?? "Something went wrong. Try again.");
      }
    } catch {
      setState("err");
      setMsg("Could not reach the server.");
    }
  };
  return (
    <Popover>
      <PopoverTrigger
        className="where"
        aria-label="Where your team runs: this tab. Open for options"
      >
        This tab
        <ChevronDown />
      </PopoverTrigger>
      <PopoverContent className="pop" side="bottom" align="start" sideOffset={6}>
        <div className="opt on">
          <div>
            <b>This tab</b>
            <small>Free. Your team works while the tab is open. Nothing is stored by us.</small>
          </div>
        </div>
        <div className="opt">
          <div>
            <b>
              Cloud <span className="mut2">· coming soon</span>
            </b>
            <small>
              Keep your team working when the tab is closed: routines, check-ins, pings to your
              phone.
            </small>
          </div>
        </div>
        {state === "ok" ? (
          <div className="okline" style={{ margin: "4px 8px" }} role="status">
            You're on the list. We'll email you once.
          </div>
        ) : (
          <form className="wl" onSubmit={join}>
            <input
              className="in"
              type="email"
              required
              placeholder="you@email.com"
              aria-label="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
            />
            <input
              className="in"
              type="text"
              maxLength={500}
              placeholder="What would you use it for? (optional)"
              aria-label="What would you use it for"
              value={use}
              onChange={(e) => setUse(e.target.value)}
              style={{ flexBasis: "100%" }}
            />
            <button className="btn pri" disabled={state === "busy"}>
              {state === "busy" ? "Joining…" : "Join waitlist"}
            </button>
            {state === "err" && (
              <span className="err" role="alert" style={{ flexBasis: "100%" }}>
                {msg}
              </span>
            )}
          </form>
        )}
        <div className="fine">
          Only used to email you about tablins Cloud. Reply to unsubscribe.
        </div>
      </PopoverContent>
    </Popover>
  );
}

// A status dot only where it means something: working (a quiet pulse) or waiting on you (warm). Idle has none.
const Dot = ({ state }: { state: string }) =>
  state === "needs" || state === "working" || state === "thinking" ? (
    <i className="dot" data-state={state} aria-hidden="true" />
  ) : null;

function Sidebar() {
  const selected = useStore((s) => s.selected);
  const feeds = useStore((s) => s.feeds);
  const status = useStore((s) => s.status);
  const emu = useStore(isEmulator);
  const needs = React.useMemo(() => {
    const st = get();
    return [
      ...pendingApprovals(st).map((a) => a.bot),
      ...pendingHandovers(st).map((h) => h.bot),
      ...pendingPicks(st).map((p) => p.bot),
    ];
  }, [feeds]);
  const t = useTotals();
  const bots = useBots();
  const [making, setMaking] = useState(false);
  useEffect(() => {
    syncTitle(needs.length);
  }, [needs.length]);
  return (
    <aside className="side">
      <div className="top">
        <b className="brand">
          <Mark size={22} />
          tablins
        </b>
        <WherePill />
      </div>
      <nav className="bots" aria-label="Your team">
        {bots.map((b) => {
          const st = statusOf({ ...get(), feeds, status }, b);
          return (
            <button
              key={b}
              className="bot"
              aria-current={selected === b}
              data-needs={st.state === "needs"}
              onClick={() => {
                set({ selected: b });
                dispatchEvent(new Event(CLOSE_SETTINGS));
              }}
            >
              <Face name={b} size={32} />
              <i className="mark" aria-hidden="true" />
              <span className="t">
                <b>{b}</b>
                <small>
                  <Dot state={st.state} />
                  <span>{st.line}</span>
                </small>
              </span>
              {st.state === "needs" && <span className="sr">needs you</span>}
            </button>
          );
        })}
        {bots.length - 3 < MAX_CUSTOM && (
          <button className="bot newbot" onClick={() => setMaking(true)}>
            <span className="plus">
              <IcPlus />
            </span>
            <span className="t">
              <b>New bot</b>
            </span>
          </button>
        )}
      </nav>
      {making && <NewBotDialog onClose={() => setMaking(false)} />}
      <div className="grow" />
      <div className="foot">
        {needs.length > 0 && (
          <button className="need" onClick={() => set({ selected: needs[0]! })}>
            {needs.length} {needs.length === 1 ? "thing needs" : "things need"} you
          </button>
        )}
        <div className="row tot">
          <span className="tn" style={{ whiteSpace: "nowrap" }}>
            {t.on} {t.on === 1 ? "computer" : "computers"} on
          </span>
          <span
            className="tn"
            style={{ whiteSpace: "nowrap" }}
            title={`Computers ${usd(t.boat)} · model ${emu ? "emulated, $0.00" : usd(t.model)}`}
          >
            {usd(t.boat + t.model)} today
          </span>
        </div>
        {emu && (
          <div className="row emu">
            <span>Model emulated, $0.00</span>
          </div>
        )}
        <div className="row set">
          <button className="btn quiet sm setbtn" onClick={() => openSettings()}>
            <IcGear />
            Settings
          </button>
        </div>
      </div>
    </aside>
  );
}

function Header({ bot }: { bot: string }) {
  const st = useStore((s) => statusOf(s, bot));
  const emu = useStore(isEmulator);
  const vm = useStore((s) => botVmUsd(s, bot));
  const model = useStore((s) => modelUsd(s, bot));
  const mine = useStore((s) => s.custom.some((c) => c.name === bot)); // your own bot: it can be renamed and deleted, the fixed three can not
  const [dialog, setDialog] = useState<"rename" | "delete" | null>(null);
  return (
    <header className="hd">
      <Face name={bot} size={24} />
      <b>{bot}</b>
      <span className="st">
        <Dot state={st.state} />
        <span>{st.line}</span>
      </span>
      <span className="sp">
        <span
          className="tn"
          title={`Computers ${usd(vm)} · model ${emu ? "emulated, $0.00" : usd(model)}`}
        >
          {usd(vm + model)}
          <span className="hide-m"> today</span>
          {emu && " · emulated"}
        </span>
        <Menu
          onAction={(v) => {
            if (v === "stop") interrupt(bot);
            if (v === "clear") {
              set((s) => ({ feeds: { ...s.feeds, [bot]: [] } }));
              resetConversations();
            }
            if (v === "memory") openSettings("memory");
            if (v === "rename" || v === "delete") setDialog(v);
          }}
        >
          <MenuTrigger className="btn quiet sm" aria-label={`More for ${bot}`}>
            ⋯
          </MenuTrigger>
          <MenuContent className="menu" align="end" sideOffset={4}>
            <MenuItem value="stop" disabled={!isActive(st)}>
              Stop {bot}
            </MenuItem>
            <MenuItem value="memory">Memory</MenuItem>
            {mine && (
              <MenuItem value="rename" disabled={isActive(st)}>
                Rename
              </MenuItem>
            )}
            <MenuItem value="clear" destructive>
              Clear this chat
            </MenuItem>
            {mine && (
              <MenuItem value="delete" destructive>
                Delete {bot}
              </MenuItem>
            )}
          </MenuContent>
        </Menu>
      </span>
      {dialog === "rename" && <RenameDialog bot={bot} onClose={() => setDialog(null)} />}
      {dialog === "delete" && <DeleteDialog bot={bot} onClose={() => setDialog(null)} />}
    </header>
  );
}

// The model chip at the composer's lower left: the model in use, and a menu of the models of connected providers.
function ModelChip() {
  const creds = useStore((s) => s.creds);
  const model = useStore((s) => s.settings.model);
  const emu = useStore(isEmulator);
  const [open, setOpen] = useState(false);
  const groups = modelGroups(creds, false, model);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className="mchip" aria-label={`Model: ${modelName()}. Change`}>
        <span>{modelName()}</span>
        <ChevronDown />
      </PopoverTrigger>
      <PopoverContent
        className="pop mpop"
        side="top"
        align="start"
        sideOffset={8}
        initialFocus="content"
      >
        {emu && <div className="mgl">Dev emulator</div>}
        {groups.map((g) => (
          <div key={g.key} role="group" aria-label={g.label}>
            <div className="mgl">{g.label}</div>
            {g.models.map((m) => {
              const on = model?.provider === g.provider.id && model.id === m.id;
              return (
                <button
                  key={m.id}
                  className="mi"
                  aria-pressed={on}
                  onClick={() => {
                    selectModel(g.provider.id, m.id);
                    setOpen(false);
                  }}
                >
                  <span>{shortName(m)}</span>
                  {on && <Check />}
                </button>
              );
            })}
          </div>
        ))}
        <button
          className="mi manage"
          onClick={() => {
            setOpen(false);
            openSettings("models");
          }}
        >
          Manage providers…
        </button>
      </PopoverContent>
    </Popover>
  );
}

function Composer({ bot }: { bot: string }) {
  const [v, setV] = useState("");
  const ta = useRef<HTMLTextAreaElement>(null);
  const busy = useStore((s) => isActive(statusOf(s, bot)));
  const noKey = useStore(needsKey);
  const go = () => {
    const t = v.trim();
    if (!t) return;
    setV("");
    submit(bot, t);
  };
  useEffect(() => {
    const el = ta.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = Math.min(el.scrollHeight, 140) + "px";
    }
  }, [v]);
  if (noKey)
    return (
      <div className="comp nokey" role="status">
        <span>Connect a model to continue. Your chats are still here.</span>
        <button className="btn sm pri" onClick={() => openSettings("models")}>
          Connect a model
        </button>
      </div>
    );
  return (
    <form
      className="comp"
      onSubmit={(e) => {
        e.preventDefault();
        go();
      }}
    >
      <textarea
        ref={ta}
        rows={1}
        value={v}
        placeholder={`Message ${bot}, or @ a bot`}
        aria-label={`Message ${bot}`}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            go();
          }
        }}
      />
      <div className="compbar">
        <ModelChip />
        <span className="grow" />
        {busy && (
          <button
            type="button"
            className="send stop"
            aria-label={`Stop ${bot}`}
            title="Stop"
            onClick={() => interrupt(bot)}
          >
            <Stop />
          </button>
        )}
        <button className="send" aria-label="Send" disabled={!v.trim()} title="Send">
          <Send />
        </button>
      </div>
    </form>
  );
}

export function App() {
  const ready = useStore((s) => s.ready);
  const onboarded = useStore((s) => s.onboarded);
  const selected = useStore((s) => s.selected);
  const [view, setView] = useState<{ section: SectionId } | null>(null);
  useVmSync();
  useEffect(() => {
    const open = (e: Event) =>
      setView({ section: (e instanceof CustomEvent ? e.detail : undefined) ?? "models" });
    const close = () => setView(null);
    addEventListener(OPEN_SETTINGS, open);
    addEventListener(CLOSE_SETTINGS, close);
    return () => {
      removeEventListener(OPEN_SETTINGS, open);
      removeEventListener(CLOSE_SETTINGS, close);
    };
  }, []);
  if (!ready) return null;
  return (
    <div className="app">
      <Sidebar />
      {view ? (
        <SettingsPage
          section={view.section}
          onSection={(section) => setView({ section })}
          onClose={() => setView(null)}
        />
      ) : onboarded ? (
        <main className="main">
          <Header bot={selected} />
          <Feed bot={selected} />
          <Composer bot={selected} />
        </main>
      ) : (
        <FirstRun />
      )}
    </div>
  );
}
