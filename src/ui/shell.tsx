// The shell: sidebar (team, where it runs, inbox, computers + spend), chat header, composer, first run, settings.
import React, { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@ui-sdk/react/dialog";
import { Button } from "@ui-sdk/react/button";
import { BOTS, PERM_LABELS, boatUsdToday, botVmUsd, computersOn, get, pendingApprovals, pendingPicks, resetAll, set, setStatus, today, useStore, type PermMode, type PermType } from "../store";
import { interrupt, isBusy, resetConversations, submit } from "../runtime";
import { BOT_DEFS } from "../bots";
import { Face, Feed } from "./feed";
import { askNotifications, syncTitle } from "../perms";
import { forgetKeys, saveKey } from "../keys";
import { makePkce, signInBoat, signOut, useOwnerDev, type Pkce } from "../auth";
import { boatApi } from "../boatapi";
import { markAsleep } from "../computer";
import { modelName } from "../model";

const usd = (n: number) => "$" + (n < 0.1 ? n.toFixed(3) : n.toFixed(2));
const modelUsd = (s: ReturnType<typeof get>, bot?: string) => Object.entries(s.spend).filter(([b, v]) => v.day === today() && (!bot || b === bot)).reduce((a, [, v]) => a + v.usd, 0);

// SWR keeps the "N computers on · $X today" line fresh; it ticks only while a computer is on, and pauses in a hidden tab.
function useTotals() {
  const on = useStore(computersOn);
  const { data } = useSWR(["totals", on], () => { const s = get(); return { on: computersOn(s), boat: boatUsdToday(s), model: modelUsd(s) }; }, { refreshInterval: on > 0 ? 5000 : 0, isPaused: () => document.hidden, revalidateOnFocus: true });
  return data ?? { on: 0, boat: 0, model: 0 };
}
// Reconcile what boat says with what we think (a VM the TTL or boat stopped, or one removed elsewhere).
function useVmSync() {
  const mode = useStore((s) => s.auth.mode);
  const any = useStore((s) => s.vms.some((v) => v.state === "running"));
  useSWR(mode !== "none" && any ? "vms" : null, async () => {
    const r = await boatApi("list");
    if (r.status !== 200) return null;
    const live = new Map<string, string>((r.data.sandboxes ?? []).map((x: any) => [x.id, x.state]));
    for (const v of get().vms) if (v.state === "running" && (!live.has(v.id) || ["archived", "archiving", "stopped", "error"].includes(live.get(v.id)!))) markAsleep(v.id);
    return live.size;
  }, { refreshInterval: 20000, isPaused: () => document.hidden });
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
      const r = await fetch("/api/waitlist", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, use: use || undefined }) });
      const d: any = await r.json().catch(() => ({}));
      if (r.ok) { setState("ok"); } else { setState("err"); setMsg(d.message ?? "Something went wrong. Try again."); }
    } catch { setState("err"); setMsg("Could not reach the server."); }
  };
  return (
    <Popover>
      <PopoverTrigger className="where" aria-label="Where your team runs: this tab. Open for options"><span className="dot live" />this tab ▾</PopoverTrigger>
      <PopoverContent className="pop" side="bottom" align="start" sideOffset={6}>
        <div className="opt on"><span className="dot live" style={{ marginTop: 6 }} /><div><b>This tab</b><small>Free. Your team works while the tab is open. Nothing is stored by us.</small></div></div>
        <div className="opt"><span className="ic" aria-hidden>☁</span><div><b>Cloud <span className="soon">soon</span></b><small>Keep your team working when the tab is closed: routines, check-ins, pings to your phone.</small></div></div>
        {state === "ok" ? <div className="okline" style={{ margin: "4px 7px" }} role="status">You're on the list. We'll email you once.</div> : (
          <form className="wl" onSubmit={join}>
            <input className="in" type="email" required placeholder="you@email.com" aria-label="Email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
            <input className="in" type="text" maxLength={500} placeholder="What would you use it for? (optional)" aria-label="What would you use it for" value={use} onChange={(e) => setUse(e.target.value)} style={{ flexBasis: "100%" }} />
            <button className="btn pri" disabled={state === "busy"}>{state === "busy" ? "Joining…" : "Join waitlist"}</button>
            {state === "err" && <span className="err" role="alert" style={{ flexBasis: "100%" }}>{msg}</span>}
          </form>
        )}
        <div className="fine">Only used to email you about tabots Cloud. Reply to unsubscribe.</div>
      </PopoverContent>
    </Popover>
  );
}

function Sidebar() {
  const selected = useStore((s) => s.selected);
  const status = useStore((s) => s.status);
  const feeds = useStore((s) => s.feeds);
  const needs = React.useMemo(() => { const st = get(); return [...pendingApprovals(st).map((a) => a.bot), ...pendingPicks(st).map((p) => p.bot)]; }, [feeds]);
  const t = useTotals();
  useEffect(() => { syncTitle(needs.length); }, [needs.length]);
  return (
    <aside className="side">
      <div className="top"><b>tabots</b><WherePill /></div>
      <nav className="bots" aria-label="Your team">
        {BOTS.map((b) => {
          const st = status[b]!;
          const n = needs.filter((x) => x === b).length;
          return (
            <button key={b} className="bot" aria-current={selected === b} data-needs={n > 0} onClick={() => set({ selected: b })}>
              <Face name={b} size={32} />
              <span className="t"><b>{b}</b><small><i className="dot" data-state={st.state} /><span>{n > 0 ? (pendingPicks(get()).some((p) => p.bot === b) ? "Pick a style" : "Needs your OK") : st.line}</span></small></span>
            </button>
          );
        })}
      </nav>
      <div className="grow" />
      <div className="foot">
        {needs.length > 0 && <button className="need" onClick={() => set({ selected: needs[0]! })}>{needs.length} {needs.length === 1 ? "thing needs" : "things need"} you</button>}
        <div className="row"><span>{t.on} {t.on === 1 ? "computer" : "computers"} on</span><span title={`Computers ${usd(t.boat)} · models ${usd(t.model)}`}>{usd(t.boat + t.model)} today</span></div>
        <div className="row"><SettingsDialog /></div>
      </div>
    </aside>
  );
}

function Header({ bot }: { bot: string }) {
  const st = useStore((s) => s.status[bot]!);
  const spend = useStore((s) => modelUsd(s, bot) + botVmUsd(s, bot));
  const busy = ["thinking", "working", "needs"].includes(st.state);
  return (
    <header className="hd">
      <Face name={bot} size={24} />
      <b>{bot}</b>
      <span className="st"><i className="dot" data-state={st.state} /><span>{st.line}</span></span>
      <span className="sp">
        <span title="This bot's spend today: model tokens plus its computers">{usd(spend)} today</span>
        <Menu onAction={(v) => { if (v === "stop") interrupt(bot); if (v === "clear") { set((s) => ({ feeds: { ...s.feeds, [bot]: [] } })); resetConversations(); } }}>
          <MenuTrigger className="btn ghost sm" aria-label={`More for ${bot}`}>⋯</MenuTrigger>
          <MenuContent className="menu" align="end" sideOffset={4}>
            <MenuItem value="stop" disabled={!busy}>Stop {bot}</MenuItem>
            <MenuItem value="clear" destructive>Clear this chat</MenuItem>
          </MenuContent>
        </Menu>
      </span>
    </header>
  );
}

function Composer({ bot }: { bot: string }) {
  const [v, setV] = useState("");
  const ta = useRef<HTMLTextAreaElement>(null);
  const busy = useStore((s) => ["thinking", "working", "needs"].includes(s.status[bot]!.state));
  const go = () => { const t = v.trim(); if (!t) return; setV(""); submit(bot, t); };
  useEffect(() => { const el = ta.current; if (el) { el.style.height = "auto"; el.style.height = Math.min(el.scrollHeight, 140) + "px"; } }, [v]);
  return (
    <form className="comp" onSubmit={(e) => { e.preventDefault(); go(); }}>
      <textarea ref={ta} rows={1} value={v} placeholder={`Message ${bot}, or @ a bot`} aria-label={`Message ${bot}`}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); go(); } }} />
      {busy && <button type="button" className="send stop" aria-label={`Stop ${bot}`} title="Stop" onClick={() => interrupt(bot)}>■</button>}
      <button className="send" aria-label="Send" disabled={!v.trim()} title="Send">↑</button>
    </form>
  );
}

// ---- settings -------------------------------------------------------------------------------------------------------------------
const Seg = ({ value, onChange, opts, label }: { value: string; onChange: (v: string) => void; opts: [string, string][]; label: string }) => (
  <div className="seg" role="radiogroup" aria-label={label}>
    {opts.map(([k, l]) => <button key={k} role="radio" aria-checked={value === k} data-mode={k} onClick={() => onChange(k)}>{l}</button>)}
  </div>
);

export function applyTheme(t: string) {
  try { localStorage.setItem("tabots.theme", t); } catch {}
  if (t === "system") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
}
const theme = () => { try { return localStorage.getItem("tabots.theme") ?? "system"; } catch { return "system"; } };

function SettingsDialog() {
  const s = useStore((x) => x);
  const [th, setTh] = useState(theme());
  const [pkce, setPkce] = useState<Pkce | null>(null);
  const [err, setErr] = useState("");
  const [notif, setNotif] = useState(typeof Notification !== "undefined" ? Notification.permission : "denied");
  useEffect(() => { void makePkce().then(setPkce); }, []);
  const perms = Object.keys(PERM_LABELS) as PermType[];
  const boat = s.auth.mode === "boat" ? "Signed in with boat" : s.auth.mode === "owner" ? "Owner dev account (local only)" : "Not signed in";
  return (
    <Dialog>
      <DialogTrigger className="btn ghost sm" style={{ marginLeft: -8 }}>Settings</DialogTrigger>
      <DialogBackdrop />
      <DialogContent className="dlg">
        <DialogTitle>Settings</DialogTitle>
        <DialogDescription className="mut" style={{ margin: 0 }}>Everything here stays in this browser.</DialogDescription>
        <div className="sec"><h3>What bots may do</h3>
          {perms.map((p) => (
            <div className="prow" key={p}><div>{PERM_LABELS[p].label}<small>{PERM_LABELS[p].hint}</small></div>
              <Seg label={PERM_LABELS[p].label} value={s.settings.perms[p]} onChange={(v) => set((x) => ({ settings: { ...x.settings, perms: { ...x.settings.perms, [p]: v as PermMode } } }))} opts={[["allow", "Allow"], ["ask", "Ask first"], ["block", "Block"]]} /></div>
          ))}
        </div>
        <div className="sec"><h3>Computers</h3>
          <div className="prow"><div>boat<small>{boat}</small></div>
            {s.auth.mode === "none" ? (
              <span style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
                {s.config?.ownerDev && <button className="btn sm" onClick={() => { try { localStorage.setItem("tabots.owner", "1"); } catch {} useOwnerDev(); }}>Use owner dev account</button>}
                <button className="boatbtn" disabled={!s.config?.clientId || !pkce} title={s.config?.clientId ? "" : "Not switched on yet"} onClick={() => pkce && signInBoat(pkce, setErr)}>⛵ Sign in with boat</button>
              </span>
            ) : <button className="btn sm" onClick={() => { try { localStorage.removeItem("tabots.owner"); } catch {} signOut(); }}>Sign out</button>}
          </div>
          {!s.config?.clientId && s.auth.mode === "none" && <small className="mut">Sign in with boat is not switched on yet.</small>}
          {err && <div className="err">{err}</div>}
          <div className="prow"><div>Sleep idle computers after<small>They wake when a bot needs them (about 1 to 3 s).</small></div>
            <Seg label="Idle sleep" value={String(s.settings.idleSleepSec)} onChange={(v) => set((x) => ({ settings: { ...x.settings, idleSleepSec: Number(v) } }))} opts={[["60", "1 min"], ["300", "5 min"], ["900", "15 min"]]} /></div>
        </div>
        <div className="sec"><h3>Model</h3>
          <div className="prow"><div>{modelName()}<small>{s.settings.mode === "emulator" ? "Scripted dev model, no key used." : "Your key stays encrypted in this browser and goes only to Anthropic."}</small></div>
            <button className="btn sm bad" onClick={async () => { await forgetKeys(); set((x) => ({ hasKey: false, onboarded: false, settings: { ...x.settings, mode: "none" } })); }}>Forget keys</button></div>
        </div>
        <div className="sec"><h3>This device</h3>
          <div className="prow"><div>Appearance</div><Seg label="Appearance" value={th} onChange={(v) => { setTh(v); applyTheme(v); }} opts={[["system", "System"], ["light", "Light"], ["dark", "Dark"]]} /></div>
          <div className="prow"><div>Notifications<small>A browser notification when a bot needs you and this tab is in the background.</small></div>
            <button className="btn sm" disabled={notif === "granted" || notif === "denied"} onClick={async () => { await askNotifications(); setNotif(Notification.permission); }}>{notif === "granted" ? "On" : notif === "denied" ? "Blocked" : "Turn on"}</button></div>
          <div className="prow"><div>History<small>Chats, spend and settings.</small></div>
            <button className="btn sm bad" onClick={async () => { await resetAll(); resetConversations(); }}>Delete all</button></div>
        </div>
        <div className="prow" style={{ marginTop: 14, justifyContent: "flex-end" }}><DialogClose className="btn pri">Done</DialogClose></div>
      </DialogContent>
    </Dialog>
  );
}

// ---- first run ---------------------------------------------------------------------------------------------------------------------
function FirstRun() {
  const s = useStore((x) => x);
  const [key, setKey] = useState("");
  const [msg, setMsg] = useState("");
  const [pkce, setPkce] = useState<Pkce | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { void makePkce().then(setPkce); }, []);
  const keyOk = s.hasKey || s.settings.mode === "emulator";
  const boatOk = s.auth.mode !== "none";
  const save = async () => {
    if (!/^sk-ant-[A-Za-z0-9_-]{20,}$/.test(key.trim())) { setMsg("That doesn't look like an Anthropic key (it starts with sk-ant-)."); return; }
    await saveKey("anthropic", key.trim()); setKey("");
    set((x) => ({ hasKey: true, settings: { ...x.settings, mode: "anthropic" } })); setMsg("");
  };
  return (
    <main className="main" style={{ overflowY: "auto" }}>
      <div className="ob">
        <h1>Your bot team, in this tab</h1>
        <p>They run in your browser. Bring a model key, and give them computers if you like.</p>
        <section className="step" aria-label="Model key">
          <div className="h"><span className={"num" + (keyOk ? " done" : "")}>{keyOk ? "✓" : "1"}</span>Model key<span className={"tag" + (keyOk ? " ok" : "")}>{keyOk ? (s.settings.mode === "emulator" ? "dev emulator" : "saved in this browser") : "stays in this browser"}</span></div>
          <small>Sent only to Anthropic, straight from this tab. Never to us. Encrypted here; "Forget keys" wipes it.</small>
          {!keyOk && <>
            <form className="fld" onSubmit={(e) => { e.preventDefault(); void save(); }}>
              <input className="in" type="password" autoComplete="off" spellCheck={false} placeholder="sk-ant-…" aria-label="Anthropic API key" value={key} onChange={(e) => setKey(e.target.value)} />
              <button className="btn pri" disabled={!key.trim()}>Save key</button>
            </form>
            {msg && <div className="err" role="alert">{msg}</div>}
            {s.config?.devModel && <div><button className="btn sm" onClick={() => set((x) => ({ settings: { ...x.settings, mode: "emulator" } }))}>Use the dev emulator instead (local only)</button></div>}
          </>}
        </section>
        <section className="step" aria-label="Computers">
          <div className="h"><span className={"num" + (boatOk ? " done" : "")}>{boatOk ? "✓" : "2"}</span>Computers<span className={"tag" + (boatOk ? " ok" : "")}>{boatOk ? (s.auth.mode === "owner" ? "owner dev account" : "signed in") : "optional"}</span></div>
          <small>Bots get real Linux machines with Chrome, in your own boat account. Without one, they can still plan, search and write notes.</small>
          {!boatOk && <div className="fld" style={{ alignItems: "center" }}>
            <button className="boatbtn" disabled={!s.config?.clientId || !pkce} onClick={() => pkce && signInBoat(pkce, setErr)}>⛵ Sign in with boat</button>
            {!s.config?.clientId && <small>Not switched on yet.</small>}
            {s.config?.ownerDev && <button className="btn sm" onClick={() => { try { localStorage.setItem("tabots.owner", "1"); } catch {} useOwnerDev(); }}>Use the owner dev account (local only)</button>}
          </div>}
          {err && <div className="err">{err}</div>}
        </section>
        <button className="btn pri" style={{ alignSelf: "flex-start", padding: "6px 14px" }} disabled={!keyOk} onClick={() => { set({ onboarded: true, status: Object.fromEntries(BOTS.map((b) => [b, { state: "idle", line: BOT_DEFS[b]!.tagline }])) as any }); }}>Start the team →</button>
      </div>
    </main>
  );
}

export function App() {
  const ready = useStore((s) => s.ready);
  const onboarded = useStore((s) => s.onboarded);
  const selected = useStore((s) => s.selected);
  useVmSync();
  if (!ready) return null;
  return (
    <div className="app">
      <Sidebar />
      {onboarded ? (
        <main className="main">
          <Header bot={selected} />
          <Feed bot={selected} />
          <Composer bot={selected} />
        </main>
      ) : <FirstRun />}
    </div>
  );
}
