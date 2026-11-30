// Chat items: text (Streamdown), approval cards, the live computer, link cards, screenshots, style copies, generated UI.
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Streamdown } from "streamdown";
import { Facehash } from "facehash";
import { get, useStore, type FeedItem, PERM_LABELS, botVmUsd } from "../store";
import { decide } from "../perms";
import { freshDesktop, pickStyle, sleepVm, wake, touch } from "../computer";
import { submit } from "../runtime";
import { UI } from "../jr";

export const FACE_COLORS = ["#2a9d8f", "#e9a23b", "#e76f51", "#6c63ff", "#2b8fd6", "#c2548a"];
const SEED: Record<string, string> = { Scout: "Scout 2" };
export const Face = ({ name, size = 32 }: { name: string; size?: number }) => (
  <Facehash name={SEED[name] ?? name} size={size} interactive={false} intensity3d="none" showInitial={false} variant="solid" colors={FACE_COLORS} className="face" style={{ borderRadius: Math.round(size / 4), flex: "none" }} />
);

// A boat page in an iframe. The page is cross-origin isolated (COEP require-corp), and boat's pages send no COEP/CORP of their
// own, so the frame must be `credentialless`. React 19 has no prop for it, so the element is made by hand.
function Frame({ src, sandbox, allow, title }: { src: string; sandbox?: string; allow?: string; title: string }) {
  const host = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const f = document.createElement("iframe");
    f.setAttribute("credentialless", "");
    if (sandbox) f.setAttribute("sandbox", sandbox);
    if (allow) f.setAttribute("allow", allow);
    f.setAttribute("referrerpolicy", "no-referrer");
    f.title = title;
    f.src = src;
    host.current!.replaceChildren(f);
    return () => { f.remove(); };
  }, [src, sandbox, allow, title]);
  return <span ref={host} style={{ display: "contents" }} />;
}
// Previews are 1280x800 pages scaled into a box.
function Scaled({ src, title, rev = 0 }: { src: string; title: string; rev?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [k, setK] = useState(0.2);
  useLayoutEffect(() => {
    const el = box.current!;
    const go = () => setK(el.clientWidth / 1280);
    go();
    const ro = new ResizeObserver(go); ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return <div ref={box} className="pv"><FramePreview src={src} title={title} rev={rev} k={k} /></div>;
}
function FramePreview({ src, title, rev, k }: { src: string; title: string; rev: number; k: number }) {
  const host = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const f = document.createElement("iframe");
    f.setAttribute("credentialless", ""); f.setAttribute("sandbox", "allow-scripts"); f.setAttribute("referrerpolicy", "no-referrer"); f.setAttribute("loading", "lazy");
    f.title = title; f.src = src + (src.includes("?") ? "&" : "?") + "r=" + rev;
    f.style.transform = `scale(${k})`;
    host.current!.replaceChildren(f);
    return () => { f.remove(); };
  }, [src, rev, title]);
  useEffect(() => { const f = host.current?.firstElementChild as HTMLElement | null; if (f) f.style.transform = `scale(${k})`; }, [k]);
  return <span ref={host} style={{ display: "contents" }} />;
}

const useVisible = () => {
  const [v, setV] = useState(document.visibilityState === "visible");
  useEffect(() => { const f = () => setV(document.visibilityState === "visible"); document.addEventListener("visibilitychange", f); return () => document.removeEventListener("visibilitychange", f); }, []);
  return v;
};
const dark = () => (document.documentElement.dataset.theme ? document.documentElement.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches);

function ComputerCard({ item, latest }: { item: Extract<FeedItem, { kind: "computer" }>; latest: boolean }) {
  const vm = useStore((s) => s.vms.find((v) => v.id === item.vmId));
  const usd = useStore((s) => (vm ? botVmUsd(s, vm.bot) : 0));
  const visible = useVisible();
  const [open, setOpen] = useState(true);
  const [big, setBig] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const running = vm?.state === "running";
  const live = latest && open && visible && running;
  useEffect(() => {
    if (!live) { setUrl(null); return; }
    let dead = false;
    setErr("");
    void freshDesktop(item.vmId, dark() ? "dark" : "light").then((u) => { if (!dead) { if (u) setUrl(u); else setErr("The desktop is not available right now."); } }).catch((e) => !dead && setErr(String(e?.message ?? e)));
    const keep = setInterval(() => touch(item.vmId), 20000);
    return () => { dead = true; clearInterval(keep); setUrl(null); };
  }, [live, item.vmId]);
  if (!vm) return <div className="card"><div className="cardh"><span className="livetag off">gone</span><span className="t">This computer no longer exists.</span></div></div>;
  const state = vm.state === "deleting" ? "deleted" : running ? (url ? "live" : "starting") : vm.state === "starting" ? "starting" : "asleep";
  return (
    <div className={"card" + (big ? " wide" : "")}>
      <div className="cardh">
        <span className={"livetag" + (state === "live" ? "" : " off")}>{state}</span>
        <span className="t">{vm.bot}'s computer{vm.label !== "main" ? ` · ${vm.label}` : ""} · boat small · $0.018/h · ${usd.toFixed(3)} so far</span>
        <span className="r">
          {live && <button className="btn sm" onClick={() => setBig(!big)} aria-pressed={big}>{big ? "Shrink" : "Expand"}</button>}
          {running ? <button className="btn sm" onClick={() => void sleepVm(vm.id)}>Sleep</button> : vm.state === "asleep" ? <button className="btn sm" onClick={() => { setOpen(true); void wake(vm); }}>Wake</button> : null}
        </span>
      </div>
      <div className={"screen" + (big ? " big" : "")}>
        {url ? <Frame src={url} title={`${vm.bot}'s live desktop`} allow="autoplay; fullscreen; clipboard-read; clipboard-write" /> :
          err ? <span>{err}</span> :
          !latest ? <span>Desktop closed. Scroll down for the current one.</span> :
          running && live ? <span>Connecting to the desktop…</span> :
          running ? <span>Paused while this tab is hidden.</span> :
          vm.state === "starting" ? <span>Starting…</span> : <span>Asleep. Wake it to watch.</span>}
      </div>
    </div>
  );
}

function LinkCard({ item, bot }: { item: Extract<FeedItem, { kind: "link" }>; bot: string }) {
  const vm = useStore((s) => s.vms.find((v) => v.id === item.vmId));
  const hasForks = useStore((s) => (s.feeds[bot] ?? []).some((i) => i.kind === "forks"));
  const host = item.url.replace(/^https?:\/\//, "").replace(/[?#].*$/, "");
  const gone = !vm || vm.state === "deleting";
  const asleep = gone || vm.state === "asleep";
  return (
    <div className="link">
      <span className="thumb">{!asleep && <FramePreviewBox url={item.url} title={item.title} />}</span>
      <div className="m"><span className="u" title={host}>{host}</span><small>{gone ? "Deleted. This link no longer works." : asleep ? "Asleep. The link only works while its computer is awake." : `${item.title} · live from ${bot}'s computer · public`}</small></div>
      <span className="r">
        {!gone && asleep && vm && <button className="btn sm" onClick={() => void wake(vm)}>Wake</button>}
        {!gone && <a className="btn sm pri" href={item.url} target="_blank" rel="noopener noreferrer">Open ↗</a>}
        {!gone && bot === "Builder" && !hasForks && vm && vm.label === "main" && <button className="btn sm" onClick={() => submit("Chief of Staff", "Try styles: show me a couple of other looks for the bakery site.")}>Try styles</button>}
      </span>
    </div>
  );
}
function FramePreviewBox({ url, title }: { url: string; title: string }) {
  const host = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const f = document.createElement("iframe");
    f.setAttribute("credentialless", ""); f.setAttribute("sandbox", "allow-scripts"); f.setAttribute("referrerpolicy", "no-referrer"); f.setAttribute("loading", "lazy");
    f.title = title; f.src = url; host.current!.replaceChildren(f);
    return () => { f.remove(); };
  }, [url, title]);
  return <span ref={host} style={{ display: "contents" }} />;
}

function Approval({ item }: { item: Extract<FeedItem, { kind: "approval" }> }) {
  const pending = item.status === "pending";
  return (
    <div className="ap" data-status={item.status} role={pending ? "group" : undefined} aria-label={pending ? "Needs your answer" : undefined}>
      <div className="q">{item.title}</div>
      <small>{item.detail}</small>
      {pending ? (
        <div className="acts">
          <button className="btn pri sm" onClick={() => decide(item.bot, item.id, "allow")}>Allow</button>
          <button className="btn sm" onClick={() => decide(item.bot, item.id, "always")} title={`Stop asking for: ${PERM_LABELS[item.perm].label}`}>Always allow</button>
          <button className="btn sm bad" onClick={() => decide(item.bot, item.id, "deny")}>No</button>
        </div>
      ) : <div className="res">{item.status === "allowed" ? (item.always ? "Allowed, and no longer asked." : "Allowed.") : "Denied."}</div>}
    </div>
  );
}

function Forks({ item }: { item: Extract<FeedItem, { kind: "forks" }> }) {
  const vms = useStore((s) => s.vms);
  return (
    <div style={{ width: "100%", display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 6 }}>
      <div className="forks">
        {item.styles.map((st) => {
          const vm = vms.find((v) => v.id === st.vmId);
          const gone = !!item.picked && item.picked !== st.name;
          const asleep = !vm || vm.state !== "running";
          return (
            <div key={st.vmId} className={"fk" + (item.picked === st.name ? " sel" : "") + (gone ? " gone" : "")}>
              {gone || asleep ? <div className="pv" style={{ display: "grid", placeItems: "center", color: "var(--faint)", fontSize: 12 }}>{gone ? "Deleted" : "Asleep"}</div> : <Scaled src={st.url} title={`${st.name} style preview`} rev={item.rev ?? 0} />}
              <div className="ft"><b>{st.name}</b>
                <span className="r">
                  {!gone && <a className="btn sm" href={st.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${st.name} in a new tab`}>Open ↗</a>}
                  {!item.picked && <button className="btn sm pri" onClick={() => void pickStyle(item.bot, item.id, st.name)}>Pick</button>}
                  {item.picked === st.name && <span className="okline">Picked</span>}
                </span>
              </div>
            </div>
          );
        })}
      </div>
      {item.note && <div className="forknote">{item.note}</div>}
    </div>
  );
}

function Item({ item, latestComputer, first }: { item: FeedItem; latestComputer: string | null; first: boolean }) {
  switch (item.kind) {
    case "user": return <div className="you">{item.text}</div>;
    case "note": return <div className="note">{item.text}</div>;
    case "handoff": return <div className="handoff"><Face name={item.from} size={16} />→<Face name={item.to} size={16} /><span><b>{item.from}</b> to <b>{item.to}</b>: {item.task.replace(/^[A-Z-]+: /, "")}</span></div>;
    default: return (
      <div className="msg">
        {first ? <Face name={item.bot} size={24} /> : <span style={{ width: 24, flex: "none" }} />}
        <div className="body">
          {item.kind === "text" && <>{first && <div className="who">{item.bot}</div>}<div className="md"><Streamdown controls={false} linkSafety={{ enabled: false } as any} isAnimating={!!item.streaming} mode={item.streaming ? "streaming" : "static"}>{item.text}</Streamdown></div></>}
          {item.kind === "steps" && <div className="steps">{item.text}</div>}
          {item.kind === "approval" && <Approval item={item} />}
          {item.kind === "computer" && <ComputerCard item={item} latest={latestComputer === item.id} />}
          {item.kind === "link" && <LinkCard item={item} bot={item.bot} />}
          {item.kind === "image" && <div className="card"><img className="shot" src={item.dataUrl} alt="Screenshot from the computer's Chrome" /><div className="cardh" style={{ borderTop: "1px solid var(--line)", borderBottom: 0 }}><span className="t">{item.caption}</span></div></div>}
          {item.kind === "forks" && <Forks item={item} />}
          {item.kind === "ui" && <UI spec={item.spec} onAction={(n, p) => void onUiAction(item.bot, n, p)} />}
        </div>
      </div>
    );
  }
}

async function onUiAction(bot: string, name: string, p: any) {
  if (name !== "remember") return;
  const { botTools } = await import("../vm");
  const { pushFeed } = await import("../store");
  const t: any = (botTools("team") as any).bash;
  const line = String(p?.what ?? "").replace(/'/g, "'\\''").slice(0, 300);
  await t.execute("ui", { command: `echo '- ${line}' >> notes.md && wc -l notes.md` });
  pushFeed(bot, { kind: "note", text: "Saved to team notes (~/bots/team/notes.md)." });
}

export function Feed({ bot }: { bot: string }) {
  const items = useStore((s) => s.feeds[bot] ?? []);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const lastText = items.at(-1)?.kind === "text" ? (items.at(-1) as any).text.length : 0;
  useLayoutEffect(() => { const el = scroller.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [items.length, lastText, bot]);
  const latestComputer = [...items].reverse().find((i) => i.kind === "computer")?.id ?? null;
  return (
    <div className="feed" ref={scroller} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }} role="log" aria-live="polite" aria-label={`Chat with ${bot}`}>
      {items.length === 0 ? <Empty bot={bot} /> : <div className="col">{items.map((i, n) => { const p = items[n - 1]; const first = !p || p.kind === "user" || p.kind === "note" || p.kind === "handoff"; return <Item key={i.id} item={i} latestComputer={latestComputer} first={first} />; })}</div>}
    </div>
  );
}

const SUGGEST: Record<string, string[]> = {
  "Chief of Staff": ["Plan and ship a bakery landing page with a public link."],
  Builder: ["@Builder build a one-page site for Rosa's bakery and give me a link."],
  Scout: ["Please research unkernel: search, read, and open it in a real browser for a screenshot."],
};
const ABOUT: Record<string, string> = {
  "Chief of Staff": "Plans the work and hands it to Builder or Scout.",
  Builder: "Builds and ships sites on its own computer, with a live desktop.",
  Scout: "Researches the web and drives a real Chrome on its own computer.",
};
function Empty({ bot }: { bot: string }) {
  return (
    <div className="empty">
      <Face name={bot} size={44} />
      <div><b>{bot}</b><br />{ABOUT[bot]}</div>
      <div className="chips">{(SUGGEST[bot] ?? []).map((t) => <button key={t} className="btn sm" onClick={() => submit(bot, t)}>{t}</button>)}</div>
    </div>
  );
}
