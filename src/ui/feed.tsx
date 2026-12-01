// Chat items: text (Streamdown), approval cards, the live computer, link cards, screenshots, style copies, generated UI.
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Streamdown } from "streamdown";
import {
  isEmulator,
  useStore,
  statusOf,
  isActive,
  type FeedItem,
  type Step,
  botVmUsd,
} from "../store";
import { decide, endHandover } from "../perms";
import { freshDesktop, pickStyle, sleepVm, wake, touch } from "../computer";
import { continueAfterSignin, submit } from "../runtime";
import { UI } from "../jr";
import { Face } from "./face";
import { BoatSignIn } from "./controls";
import { IconBtn } from "./ibtn";
import { FloatWin } from "./floatwin";
import {
  Arrow,
  Check,
  Chevron,
  Cross,
  Expand,
  External,
  GitHubMark,
  PopOut,
  IcCode,
  IcEnv,
  IcFile,
  IcGlobe,
  IcHandoff,
  IcLink,
  IcList,
  IcSearch,
  IcTable,
  Moon,
  Shrink,
} from "./icons";
export { Face, FACE_COLORS } from "./face";

// A boat page in an iframe. The page is cross-origin isolated (COEP require-corp), and boat's pages send no COEP/CORP of their
// own, so the frame must be `credentialless`. React 19 has no prop for it, so the element is made by hand.
function Frame({
  src,
  sandbox,
  allow,
  title,
  onLoad,
}: {
  src: string;
  sandbox?: string;
  allow?: string;
  title: string;
  onLoad?: () => void;
}) {
  const host = useRef<HTMLSpanElement>(null);
  const cb = useRef(onLoad);
  cb.current = onLoad;
  useLayoutEffect(() => {
    const f = document.createElement("iframe");
    f.setAttribute("credentialless", "");
    if (sandbox) f.setAttribute("sandbox", sandbox);
    if (allow) f.setAttribute("allow", allow);
    f.setAttribute("referrerpolicy", "no-referrer");
    f.title = title;
    f.addEventListener("load", () => cb.current?.());
    f.src = src;
    host.current!.replaceChildren(f);
    return () => {
      f.remove();
    };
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
    const ro = new ResizeObserver(go);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={box} className="pv">
      <FramePreview src={src} title={title} rev={rev} k={k} />
    </div>
  );
}
function FramePreview({
  src,
  title,
  rev,
  k,
}: {
  src: string;
  title: string;
  rev: number;
  k: number;
}) {
  const host = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const f = document.createElement("iframe");
    f.setAttribute("credentialless", "");
    f.setAttribute("sandbox", "allow-scripts");
    f.setAttribute("referrerpolicy", "no-referrer");
    f.setAttribute("loading", "lazy");
    f.title = title;
    f.src = src + (src.includes("?") ? "&" : "?") + "r=" + rev;
    f.style.transform = `scale(${k})`;
    host.current!.replaceChildren(f);
    return () => {
      f.remove();
    };
  }, [src, rev, title]);
  useEffect(() => {
    const f = host.current?.firstElementChild;
    if (f instanceof HTMLElement) f.style.transform = `scale(${k})`;
  }, [k]);
  return <span ref={host} style={{ display: "contents" }} />;
}

const useVisible = () => {
  const [v, setV] = useState(document.visibilityState === "visible");
  useEffect(() => {
    const f = () => setV(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", f);
    return () => document.removeEventListener("visibilitychange", f);
  }, []);
  return v;
};
const dark = () =>
  document.documentElement.dataset.theme
    ? document.documentElement.dataset.theme === "dark"
    : matchMedia("(prefers-color-scheme: dark)").matches;

const fmtT = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const usdf = (n: number) => "$" + n.toFixed(3);

// The computer. Booting is shown as it happens: a skeleton desktop with the real stages and elapsed time inside a framed
// window, then the live desktop fades in over it when its page has loaded.
const STAGES = ["Starting the computer", "Opening a browser", "Ready"];
// Desktops shown in their own window. One window per computer: popping out again focuses or reloads it, never a second one.
const poppedOut = new Set<string>();
const hiddenFloat = new Set<string>(); // computers whose floating window the user closed (this page load)
function popOut(vmId: string, url: string) {
  const w = Math.min(1440, screen.availWidth - 80),
    h = Math.min(900, screen.availHeight - 80);
  const left = Math.max(0, (screen.availWidth - w) / 2),
    top = Math.max(0, (screen.availHeight - h) / 2);
  window.open(
    url,
    "tablins-desktop-" + vmId,
    `popup,noopener,width=${w},height=${h},left=${left},top=${top}`,
  );
  poppedOut.add(vmId);
}

/** A pull request a bot opened on your GitHub. */
function PrCard({ item }: { item: Extract<FeedItem, { kind: "pr" }> }) {
  return (
    <div className="link pr">
      <span className="prico">
        <GitHubMark />
      </span>
      <div className="m">
        <span className="u" title={item.title}>
          {item.title}
        </span>
        <small>
          {item.repo}#{item.number} · {item.branch} → {item.base} · pull request
        </small>
      </div>
      <span className="r">
        <a className="btn sm pri" href={item.url} target="_blank" rel="noopener noreferrer">
          Open <External />
        </a>
      </span>
    </div>
  );
}

// Kinds that always ask: one click must never stop the guard for every later request (and every prompt injection).
const NEVER_ALWAYS = new Set(["vm.public", "vm.delete", "github"]);

function ComputerCard({
  item,
  latest,
}: {
  item: Extract<FeedItem, { kind: "computer" }>;
  latest: boolean;
}) {
  const vm = useStore((s) => s.vms.find((v) => v.id === item.vmId));
  const usd = useStore((s) => (vm ? botVmUsd(s, vm.bot) : 0));
  const visible = useVisible();
  const [open, setOpen] = useState(true);
  const [big, setBig] = useState(false); // maximised floating window
  const [hidden, setHidden] = useState(() => hiddenFloat.has(item.vmId)); // closed: only the chat line shows
  const [popped, setPopped] = useState(() => poppedOut.has(item.vmId));
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [ready, setReady] = useState(false);
  const [out, setOut] = useState(false);
  const [tries, setTries] = useState(0);
  const [now, setNow] = useState(Date.now());
  const t0 = useRef(Date.now() - item.at < 180000 ? item.at : Date.now());
  const doneAt = useRef<number | null>(null);
  // Only a computer that is genuinely booting (it was "starting" when this card mounted) plays the boot stages. One that is
  // already up (a reload, coming back to the chat) goes straight to its desktop, with no stages and no 6 s wait.
  const boot = useRef(vm?.state === "starting" && Date.now() - item.at < 180000);
  const running = vm?.state === "running";
  const live = latest && open && visible && running && !popped && !hidden;
  useEffect(() => {
    if (!live) {
      setUrl(null);
      setLoaded(false);
      setReady(false);
      setOut(false);
      return;
    }
    let dead = false;
    setErr("");
    void freshDesktop(item.vmId, dark() ? "dark" : "light")
      .then((u) => {
        if (!dead) {
          if (u) setUrl(u);
          else setErr("The desktop is not available right now.");
        }
      })
      .catch((e) => !dead && setErr(String(e?.message ?? e)));
    const keep = setInterval(() => touch(item.vmId), 20000);
    return () => {
      dead = true;
      clearInterval(keep);
      setUrl(null);
      setLoaded(false);
      setReady(false);
      setOut(false);
    };
  }, [live, item.vmId, tries]);
  // The page of the desktop loads before its picture does; give the stream a moment before the cover fades.
  useEffect(() => {
    if (!loaded) return;
    const t = setTimeout(
      () => {
        doneAt.current ??= Date.now();
        setReady(true);
      },
      boot.current ? 6000 : 0,
    );
    return () => clearTimeout(t);
  }, [loaded]);
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => setOut(true), 550);
    return () => clearTimeout(t);
  }, [ready]);
  const booting =
    !!vm &&
    vm.state !== "asleep" &&
    vm.state !== "deleting" &&
    latest &&
    !err &&
    visible &&
    !ready &&
    boot.current;
  useEffect(() => {
    if (!booting) return;
    const i = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(i);
  }, [booting]);
  if (!vm)
    return (
      <div className="cc">
        <div className="cc-bar">
          <div className="m">
            <b>This computer no longer exists</b>
          </div>
        </div>
      </div>
    );
  const deleted = vm.state === "deleting";
  const stage = vm.state === "starting" ? 0 : ready ? 2 : 1;
  const replay = boot.current;
  const elapsed = fmtT((doneAt.current ?? now) - t0.current);
  const title = `${vm.bot}'s computer${vm.label !== "main" ? ` · ${vm.label}` : ""}`;
  const compact = deleted || !latest; // an old or deleted computer is just its header, the live one is further down
  // The current computer opens in a floating window above the app; the chat keeps one line with a way back to it.
  const floating = !compact && !hidden && !popped && vm.state !== "asleep";
  const meta = deleted ? (
    "Deleted"
  ) : !latest ? (
    "Closed. The current desktop is further down."
  ) : vm.state === "asleep" ? (
    <>
      Asleep · <span className="tn">{usdf(usd)}</span> so far
    </>
  ) : booting ? (
    <>
      {STAGES[stage]} · <span className="tn">{elapsed}</span>
    </>
  ) : (
    <>
      Running · small · <span className="tn">$0.018/h</span> ·{" "}
      <span className="tn">{usdf(usd)}</span> so far
    </>
  );
  let cover: React.ReactNode = null;
  if (deleted) cover = <div className="msg2">This computer was deleted.</div>;
  else if (vm.state === "asleep")
    cover = (
      <div className="msg2">
        Asleep. It wakes in a few seconds.
        <button
          className="btn sm"
          onClick={() => {
            setOpen(true);
            void wake(vm);
          }}
        >
          Wake it
        </button>
      </div>
    );
  else if (!latest) cover = <div className="msg2">The current desktop is further down.</div>;
  else if (hidden)
    cover = (
      <div className="msg2">
        Preview closed.
        <button
          className="btn sm"
          onClick={() => {
            hiddenFloat.delete(item.vmId);
            setHidden(false);
          }}
        >
          Show the desktop
        </button>
      </div>
    );
  else if (popped)
    cover = (
      <div className="msg2">
        Open in its own window.
        <button
          className="btn sm"
          onClick={() => {
            poppedOut.delete(item.vmId);
            setPopped(false);
          }}
        >
          Show here
        </button>
      </div>
    );
  else if (!visible) cover = <div className="msg2">Paused while this tab is hidden.</div>;
  else if (err)
    cover = (
      <div className="msg2">
        {err}
        <button className="btn sm" onClick={() => setTries(tries + 1)}>
          Try again
        </button>
      </div>
    );
  const stages = (
    <ol className="stages" aria-live="polite">
      {STAGES.map((l, i) => (
        <li
          key={l}
          data-s={i < stage || (i === 2 && ready) ? "done" : i === stage ? "now" : "todo"}
        >
          <span className="mk">{(i < stage || (i === 2 && ready)) && <Check />}</span>
          {l}
        </li>
      ))}
    </ol>
  );
  const screen = !compact && (
    <div className="cc-screen">
      {url && (
        <Frame
          src={url}
          title={`${vm.bot}'s live desktop`}
          allow="autoplay; fullscreen; clipboard-read; clipboard-write"
          onLoad={() => setLoaded(true)}
        />
      )}
      <div className={"boot" + (out && !cover ? " out" : "")}>
        <span className="glow" />
        <span className="bar">
          <i style={{ width: "5%" }} />
          <i style={{ width: "12%" }} />
          <i style={{ width: "6%", marginLeft: "auto" }} />
        </span>
        <span className="dock">
          <i />
          <i />
          <i />
          <i />
        </span>
        <span className="shimmer" />
        {cover ?? (replay ? stages : null)}
        {!cover && replay && (
          <span className="elapsed">{ready ? `Ready in ${elapsed}` : elapsed}</span>
        )}
      </div>
    </div>
  );
  const close = () => {
    hiddenFloat.add(item.vmId);
    setHidden(true);
    setBig(false);
  };
  if (!floating)
    return (
      <div className="cc">
        <div className="cc-bar">
          <Face name={vm.bot} size={28} />
          <div className="m">
            <b>{title}</b>
            <span>{meta}</span>
          </div>
          <span className="r">
            {running ? (
              <IconBtn label="Put to sleep" onClick={() => void sleepVm(vm.id)}>
                <Moon />
              </IconBtn>
            ) : null}
          </span>
        </div>
        {screen}
      </div>
    );
  // Floating, like T3 Code's preview mini player: only the picture; a small toolbar shows on hover (always on touch screens).
  return (
    <>
      <div className="ccline">
        <Face name={vm.bot} size={20} />
        <span className="m">
          <b>{title}</b> · {meta}
        </span>
        {big ? (
          <button className="btn sm" onClick={() => setBig(false)}>
            Make small
          </button>
        ) : (
          <span className="ccnote">In the preview</span>
        )}
      </div>
      <FloatWin mode={big ? "max" : "open"} label={`${title}, live desktop`}>
        {screen}
        <div className="fw-pill">
          <span className="fw-handle" aria-hidden="true" title="Drag to move">
            <Face name={vm.bot} size={16} />
          </span>
          <IconBtn
            label={big ? "Make small" : "Make big"}
            pressed={big}
            onClick={() => setBig(!big)}
          >
            {big ? <Shrink /> : <Expand />}
          </IconBtn>
          {url && (
            <IconBtn
              label="Open in its own window"
              onClick={() => {
                popOut(item.vmId, url);
                setPopped(true);
              }}
            >
              <PopOut />
            </IconBtn>
          )}
          {running && (
            <IconBtn label="Put to sleep" onClick={() => void sleepVm(vm.id)}>
              <Moon />
            </IconBtn>
          )}
          <IconBtn label="Close the preview" onClick={close}>
            <Cross />
          </IconBtn>
        </div>
      </FloatWin>
    </>
  );
}

function LinkCard({ item, bot }: { item: Extract<FeedItem, { kind: "link" }>; bot: string }) {
  const vm = useStore((s) => s.vms.find((v) => v.id === item.vmId));
  const hasForks = useStore((s) => (s.feeds[bot] ?? []).some((i) => i.kind === "forks"));
  const chiefBusy = useStore((s) => isActive(statusOf(s, "Chief of Staff")));
  const [tried, setTried] = useState(false);
  useEffect(() => {
    if (tried && !chiefBusy && !hasForks) {
      const t = setTimeout(() => setTried(false), 1500);
      return () => clearTimeout(t);
    }
  }, [tried, chiefBusy, hasForks]);
  const host = item.url.replace(/^https?:\/\//, "").replace(/[?#].*$/, "");
  const gone = !vm || vm.state === "deleting";
  const asleep = gone || vm.state === "asleep";
  return (
    <div className="link">
      <span className="thumb">
        {!asleep && <FramePreviewBox url={item.url} title={item.title} />}
      </span>
      <div className="m">
        <span className="u" title={host}>
          {host}
        </span>
        <small>
          {gone
            ? "Deleted. This link no longer works."
            : asleep
              ? "Asleep. The link only works while its computer is awake."
              : `${item.title} · from ${bot}'s computer · public, stays up about an hour`}
        </small>
      </div>
      <span className="r">
        {!gone && asleep && vm && (
          <button className="btn sm" onClick={() => void wake(vm)}>
            Wake
          </button>
        )}
        {!gone && (
          <a className="btn sm pri" href={item.url} target="_blank" rel="noopener noreferrer">
            Open <External />
          </a>
        )}
        {!gone && bot === "Builder" && !hasForks && vm && vm.label === "main" && (
          <button
            className="btn sm"
            disabled={tried || chiefBusy}
            onClick={() => {
              setTried(true);
              submit(
                "Chief of Staff",
                "Try styles: show me a couple of other looks for the bakery site.",
              );
            }}
          >
            {tried ? "Trying styles…" : "Try styles"}
          </button>
        )}
      </span>
    </div>
  );
}
function FramePreviewBox({ url, title }: { url: string; title: string }) {
  const host = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const f = document.createElement("iframe");
    f.setAttribute("credentialless", "");
    f.setAttribute("sandbox", "allow-scripts");
    f.setAttribute("referrerpolicy", "no-referrer");
    f.setAttribute("loading", "lazy");
    f.title = title;
    f.src = url;
    host.current!.replaceChildren(f);
    return () => {
      f.remove();
    };
  }, [url, title]);
  return <span ref={host} style={{ display: "contents" }} />;
}

// One request component for every kind of ask (a computer, a public link, a copy, a command...).
const RESULT = {
  pending: "Waiting",
  allowed: "Allowed",
  denied: "Not now",
  expired: "Expired",
  cancelled: "Cancelled",
} as const;
function Approval({ item }: { item: Extract<FeedItem, { kind: "approval" }> }) {
  const pending = item.status === "pending";
  const code = item.perm === "shell" || item.perm === "browser" || item.perm === "files";
  const old = item.title.endsWith("?"); // asks saved by an earlier version are whole questions
  return (
    <div
      className="ap"
      data-status={item.status}
      role={pending ? "group" : undefined}
      aria-label={pending ? "Needs your answer" : undefined}
    >
      <div className="q">
        <Face name={item.bot} size={20} />
        <span>
          {old ? (
            item.title
          ) : (
            <>
              <b style={{ fontWeight: 600 }}>{item.bot}</b> {item.title}
            </>
          )}
          {!pending && (
            <>
              {" "}
              · {item.status === "allowed" && item.always ? "Always allowed" : RESULT[item.status]}
            </>
          )}
        </span>
      </div>
      {pending && (
        <p className={"d" + (code ? " code" : "")} style={{ margin: "0 0 0 28px" }}>
          {item.detail}
        </p>
      )}
      {pending && (
        <div className="acts">
          <button className="btn pri sm" onClick={() => decide(item.bot, item.id, "allow")}>
            Allow
          </button>
          {!NEVER_ALWAYS.has(item.perm) && (
            <button
              className="btn sm"
              onClick={() => decide(item.bot, item.id, "always")}
              title="Stop asking for this kind of request"
            >
              Always allow
            </button>
          )}
          <button className="btn sm quiet" onClick={() => decide(item.bot, item.id, "deny")}>
            Not now
          </button>
        </div>
      )}
    </div>
  );
}

/** The bot gave you its desktop (the live one above) and waits: sign in, solve the captcha or pay there, then press I'm done. */
function Handover({ item }: { item: Extract<FeedItem, { kind: "handover" }> }) {
  if (item.status !== "waiting")
    return (
      <div className="msg">
        <span style={{ width: 24, flex: "none" }} />
        <div className="body">
          <div className="signed">
            {item.status === "done" ? <Check /> : <Cross />}
            <span>handed over the browser · {item.status}</span>
          </div>
        </div>
      </div>
    );
  const host = item.url ? new URL(item.url).host : "";
  return (
    <div className="msg">
      <span style={{ width: 24, flex: "none" }} />
      <div className="body">
        <div className="ap" data-status="pending" role="group" aria-label="Needs you">
          <div className="q">
            <Face name={item.bot} size={20} />
            <span>
              <b style={{ fontWeight: 600 }}>{item.bot}</b> needs you:{" "}
              {item.reason.replace(/[.\s]+$/, "")}. Use the desktop above, then press I'm done.
            </span>
          </div>
          {host && (
            <p className="d" style={{ margin: "0 0 0 28px" }}>
              It opened {host}.
            </p>
          )}
          <div className="acts">
            <button className="btn pri sm" onClick={() => endHandover(item.bot, item.id, "done")}>
              I'm done
            </button>
            <button
              className="btn sm quiet"
              onClick={() => endHandover(item.bot, item.id, "cancel")}
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Steps({ item }: { item: Extract<FeedItem, { kind: "steps" }> }) {
  const items: Step[] =
    item.items ??
    (item.text ?? "")
      .split(" · ")
      .filter(Boolean)
      .map((t, i) => ({
        id: String(i),
        label: t.replace(/ \(failed\)$/, ""),
        state: t.endsWith("(failed)") ? ("fail" as const) : ("ok" as const),
        at: 0,
      }));
  const run = items.find((x) => x.state === "run");
  const bad = items.filter((x) => x.state === "fail").length;
  // A short group says what it did; a long one just counts.
  const summary = run
    ? `${run.label}…`
    : items.length <= 2
      ? items
          .map(
            (x) =>
              x.label +
              (x.state === "fail" ? " (didn't work)" : x.state === "stopped" ? " (stopped)" : ""),
          )
          .join(" · ")
      : `${items.length} steps${bad ? ` · ${bad} didn't work` : ""}`;
  return (
    <details className="steps">
      <summary>
        <Chevron />
        <span>{summary}</span>
      </summary>
      <ol>
        {items.map((x) => (
          <li key={x.id} data-state={x.state}>
            <span className="mk">
              {x.state === "ok" && <Check />}
              {x.state === "fail" && <Cross />}
              {x.state === "stopped" && <Cross />}
            </span>
            <span>
              {x.label}
              {x.state === "fail" && <small> · didn't work</small>}
              {x.state === "stopped" && <small> · stopped</small>}
            </span>
          </li>
        ))}
      </ol>
    </details>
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
            <div
              key={st.vmId}
              className={"fk" + (item.picked === st.name ? " sel" : "") + (gone ? " gone" : "")}
            >
              {gone || asleep ? (
                <div
                  className="pv"
                  style={{
                    display: "grid",
                    placeItems: "center",
                    color: "var(--faint)",
                    fontSize: 12.5,
                  }}
                >
                  {gone ? "Deleted" : "Asleep"}
                </div>
              ) : (
                <Scaled src={st.url} title={`${st.name} style preview`} rev={item.rev ?? 0} />
              )}
              <div className="ft">
                <b>{st.name}</b>
                <span className="r">
                  {!gone && (
                    <a
                      className="btn sm quiet"
                      href={st.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Open ${st.name} in a new tab`}
                    >
                      Open <External />
                    </a>
                  )}
                  {!item.picked && (
                    <button
                      className="btn sm pri"
                      onClick={() => void pickStyle(item.bot, item.id, st.name)}
                    >
                      Pick
                    </button>
                  )}
                  {item.picked === st.name && (
                    <span className="picked">
                      <Check />
                      Picked
                    </span>
                  )}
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

function Item({
  item,
  latestComputer,
  first,
}: {
  item: FeedItem;
  latestComputer: string | null;
  first: boolean;
}) {
  switch (item.kind) {
    case "user":
      return <div className="you">{item.text}</div>;
    case "note":
      return <div className="note">{item.text}</div>;
    case "signin":
      return <SignInCard item={item} bot={item.bot} />;
    case "handover":
      return <Handover item={item} />;
    case "thought":
      return <Thought item={item} />;
    case "handoff":
      return (
        <div className="handoff">
          <Face name={item.from} size={16} />
          <Arrow />
          <Face name={item.to} size={16} />
          <span className="hv">
            <b>{item.from}</b> to <b>{item.to}</b>: {item.task.replace(/^[A-Z-]+: /, "")}
          </span>
        </div>
      );
    default:
      return (
        <div className="msg">
          {first ? (
            <Face name={item.bot} size={24} />
          ) : (
            <span style={{ width: 24, flex: "none" }} />
          )}
          <div className="body">
            {item.kind === "text" && (
              <>
                {first && <div className="who">{item.bot}</div>}
                <div className="md">
                  <Streamdown
                    controls={false}
                    linkSafety={{ enabled: false }}
                    isAnimating={!!item.streaming}
                    mode={item.streaming ? "streaming" : "static"}
                  >
                    {item.text}
                  </Streamdown>
                </div>
              </>
            )}
            {item.kind === "steps" && <Steps item={item} />}
            {item.kind === "approval" && <Approval item={item} />}
            {item.kind === "computer" && (
              <ComputerCard item={item} latest={latestComputer === item.id} />
            )}
            {item.kind === "link" && <LinkCard item={item} bot={item.bot} />}
            {item.kind === "pr" && <PrCard item={item} />}
            {item.kind === "image" && (
              <div className="shotc">
                <img
                  className="shot"
                  src={item.dataUrl}
                  alt="Screenshot from the computer's Chrome"
                />
                <div className="cap">{item.caption}</div>
              </div>
            )}
            {item.kind === "forks" && <Forks item={item} />}
            {item.kind === "ui" && (
              <UI spec={item.spec} onAction={(n, p) => void onUiAction(item.bot, n, p)} />
            )}
          </div>
        </div>
      );
  }
}

// One click, one note: a repeat of the same line while it is being written (or already in the file) is ignored.
const saving = new Set<string>();
async function onUiAction(bot: string, name: string, p: any) {
  if (name !== "remember") return;
  const line = String(p?.what ?? "")
    .replace(/'/g, "'\\''")
    .slice(0, 300);
  const key = bot + "|" + line;
  if (saving.has(key)) return;
  saving.add(key);
  try {
    const { botTools } = await import("../vm");
    const { pushFeed } = await import("../store");
    // SAFETY: botTools returns the tool objects by name; bash is always among them.
    const t: any = (botTools("team") as any).bash;
    await t.execute("ui", {
      command: `L='- ${line}'; grep -qxF -- "$L" notes.md 2>/dev/null || printf '%s\\n' "$L" >> notes.md; wc -l < notes.md`,
    });
    pushFeed(bot, { kind: "note", text: "Saved to team notes (~/bots/team/notes.md)." });
  } finally {
    setTimeout(() => saving.delete(key), 4000);
  }
}

// A "pick one" line the bot wrote before the user picked is stale afterwards.
const STALE = /\bpick (the one|one|a style)\b/i;

/** Shown when a bot needs a computer and you are signed out of boat. Turns into a short confirmation once you sign in. */
function SignInCard({ item, bot }: { item: Extract<FeedItem, { kind: "signin" }>; bot: string }) {
  const mode = useStore((s) => s.auth.mode);
  const running = useStore((s) => isActive(statusOf(s, bot)));
  // Signed in: one quiet step line on the bot's side, like a tool call. Continue only when nothing is running yet.
  if (mode !== "none")
    return (
      <div className="msg">
        <span style={{ width: 24, flex: "none" }} />
        <div className="body">
          <div className="signed">
            <Check />
            <span>signed in with boat</span>
            {!running && !item.done && (
              <button className="btn sm" onClick={() => continueAfterSignin(bot)}>
                Continue
              </button>
            )}
          </div>
        </div>
      </div>
    );
  return (
    <div className="signc">
      <div className="signt">
        <b>{bot} needs a computer.</b> Sign in with boat to give it one. You pay boat directly.
      </div>
      <BoatSignIn ownerLink={false} />
    </div>
  );
}

/** While the bot thinks: a row right under the last message, with the reasoning the model streams (if it streams any). */
const calm = () =>
  "matchMedia" in globalThis && matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Reveals `target` at a steady pace (faster when far behind), so text that arrives in bursts reads as smooth typing. */
function useSmoothText(target: string) {
  const [shown, setShown] = useState(() => (calm() ? target : ""));
  const r = useRef({ shown: calm() ? target : "", target });
  r.current.target = target;
  useEffect(() => {
    if (calm()) return;
    let raf = 0,
      last = performance.now();
    const tick = (now: number) => {
      const s = r.current,
        dt = Math.min(now - last, 100);
      last = now;
      if (!s.target.startsWith(s.shown)) s.shown = "";
      const behind = s.target.length - s.shown.length;
      if (behind > 0) {
        s.shown = s.target.slice(0, s.shown.length + Math.max(1, Math.round(behind * (dt / 300))));
        setShown(s.shown);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return calm() ? target : shown;
}
/** A short window onto the reasoning, pinned to its newest line, fading out at the top. */
function ThoughtWindow({ text }: { text: string }) {
  const el = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const e = el.current;
    if (e) e.scrollTop = e.scrollHeight;
  }, [text]);
  return (
    <div className="thkt" ref={el}>
      {text}
    </div>
  );
}
/** Animates its height whenever its content grows or shrinks (and from zero when `grow`: a new item), so nothing in the
 *  chat jumps. The gap above it is inside the animated box. Between animations it is plain auto height with no clipping. */
function SmoothHeight({ children, grow = false }: { children: React.ReactNode; grow?: boolean }) {
  const outer = useRef<HTMLDivElement>(null),
    inner = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const o = outer.current!,
      i = inner.current!;
    let last = grow ? 0 : i.offsetHeight;
    const to = (h: number) => {
      if (h === last) return;
      if (calm()) {
        last = h;
        return;
      }
      const from = o.style.height ? o.getBoundingClientRect().height : last; // mid-animation: start where it is now
      o.style.overflow = "hidden";
      o.style.height = from + "px";
      o.getBoundingClientRect(); // commit the start height before the target, so the transition runs
      o.style.height = h + "px";
      last = h;
    };
    if (grow) {
      last = 0;
      to(i.offsetHeight);
    }
    const ro = new ResizeObserver(() => to(i.offsetHeight));
    ro.observe(i);
    const end = (e: TransitionEvent) => {
      if (e.target === o && e.propertyName === "height" && o.style.height === last + "px") {
        o.style.height = "";
        o.style.overflow = "";
      }
    };
    o.addEventListener("transitionend", end);
    return () => {
      ro.disconnect();
      o.removeEventListener("transitionend", end);
    };
  }, []);
  return (
    <div ref={outer} className="smh">
      <div ref={inner}>{children}</div>
    </div>
  );
}

/** One steady row under the last message for the whole run: "Thinking" (with the reasoning typing in, when the model
 *  streams any) or "Working" while a tool runs. It stays mounted across tool calls, so nothing below it jumps or blinks. */
function Thinking({ bot }: { bot: string }) {
  const st = useStore((s) => s.status[bot]);
  const active = st?.state === "thinking" || st?.state === "working";
  const text = useSmoothText(
    (st?.state === "thinking" ? st.thought : "")?.replace(/\n{3,}/g, "\n\n") ?? "",
  );
  if (!active) return null;
  const label = st.state === "working" ? "Working" : "Thinking";
  return (
    <div className="thk" aria-label={`${bot}: ${label}`}>
      <div className="thkh">
        <Face name={bot} size={16} />
        <span className="thkl">{label}</span>
      </div>
      {text && <ThoughtWindow text={text} />}
    </div>
  );
}
/** Reasoning that is done: one quiet line, opens to the full text. */
function Thought({ item }: { item: Extract<FeedItem, { kind: "thought" }> }) {
  const [open, setOpen] = useState(false);
  const s = Math.max(1, Math.round(item.ms / 1000));
  return (
    <div className="tho" data-open={open}>
      <button className="thob" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Chevron />
        <span>Thought for {s}s</span>
      </button>
      {open && <div className="thof">{item.text.trim()}</div>}
    </div>
  );
}

const NO_ITEMS: FeedItem[] = [];
export function Feed({ bot }: { bot: string }) {
  const all = useStore((s) => s.feeds[bot] ?? NO_ITEMS); // a stable empty list: a new [] on every read loops React forever
  const feeds = useStore((s) => s.feeds);
  // Hide a "pick one" line only when the copies it was about (the latest forks card before it) have been picked.
  const forks = Object.values(feeds)
    .flat()
    .filter((i) => i.kind === "forks");
  const stale = (t: FeedItem) => {
    if (t.kind !== "text" || t.streaming || !STALE.test(t.text)) return false;
    const f = forks.filter((x) => x.at < t.at).sort((a, b) => b.at - a.at)[0];
    return !!f && f.kind === "forks" && !!f.picked;
  };
  const items = all.filter((i) => !stale(i));
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const lastItem = items.at(-1);
  const lastText = lastItem?.kind === "text" ? lastItem.text.length : 0;
  const thought = useStore((s) =>
    s.status[bot]?.state === "thinking" ? (s.status[bot]?.thought?.length ?? 0) + 1 : 0,
  );
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [items.length, lastText, thought, bot]);
  // Entry animations only for what arrives after the chat is on screen, never for history on load or on switching bots.
  const [live, setLive] = useState(false);
  const seen = useRef(new Set<string>()); // items on screen when this chat opened: shown as they are, never animated in
  useLayoutEffect(() => {
    seen.current = new Set(all.map((i) => i.id));
    setLive(false);
    const r = requestAnimationFrame(() => setLive(true));
    return () => cancelAnimationFrame(r);
  }, [bot]);
  // Heights animate (the live row, new steps), so keep following the bottom while they do, not just on new items.
  useEffect(() => {
    const el = scroller.current,
      col = el?.querySelector(".col");
    if (!el || !col) return;
    const ro = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(col);
    return () => ro.disconnect();
  }, [bot, items.length > 0]);
  let shown = false; // the avatar goes on the first thing a bot says after a boundary (you, a note, a handoff)
  const latestComputer = [...items].reverse().find((i) => i.kind === "computer")?.id ?? null;
  return (
    <div
      className="feed"
      ref={scroller}
      onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      }}
      role="log"
      aria-live="polite"
      aria-label={`Chat with ${bot}`}
    >
      {items.length === 0 ? (
        <Empty bot={bot} />
      ) : (
        <div className="col">
          {items.map((i) => {
            if (i.kind === "user" || i.kind === "note" || i.kind === "handoff") shown = false;
            const first =
              !shown &&
              (i.kind === "text" ||
                i.kind === "link" ||
                i.kind === "image" ||
                i.kind === "forks" ||
                i.kind === "ui");
            if (first) shown = true;
            return (
              <SmoothHeight key={i.id} grow={live && !seen.current.has(i.id)}>
                <Item item={i} latestComputer={latestComputer} first={first} />
              </SmoothHeight>
            );
          })}
          <SmoothHeight>
            {!(lastItem && "streaming" in lastItem && lastItem.streaming) && <Thinking bot={bot} />}
          </SmoothHeight>
        </div>
      )}
    </div>
  );
}

// [title, what is sent, scripted, subtitle]: the dev emulator only answers the scripted ones, so only those are offered in emulator mode.
const SUGGEST = new Map(
  Object.entries({
    "Chief of Staff": [
      [
        "Plan a bakery landing page",
        "Plan and ship a bakery landing page with a public link.",
        true,
        "Plans it, hands it to Builder, you get a public link.",
      ],
      [
        "Weekly news watch",
        "Ask Scout to check unkernel.dev for news every Monday.",
        false,
        "Scout checks a site for you every Monday.",
      ],
      [
        "Who does what?",
        "Which of my bots should do what?",
        false,
        "How the team would split your work.",
      ],
    ],
    Builder: [
      [
        "A site for Rosa's bakery",
        "Build a one-page site for Rosa's bakery and give me a link.",
        false,
        "One page, live, with a public link.",
      ],
      [
        "A yoga studio landing page",
        "Make a landing page for a small yoga studio.",
        false,
        "Calm and clean, ready to share.",
      ],
      [
        "Show me your computer",
        "Show me what you can do on your computer.",
        false,
        "Watch Builder work on its own desktop.",
      ],
    ],
    Scout: [
      [
        "Research unkernel",
        "Please research unkernel: search, read, and open it in a real browser for a screenshot.",
        true,
        "Searches, reads, and screenshots it in a real browser.",
      ],
      [
        "Compare two static hosts",
        "Compare two static site hosts and show a table.",
        false,
        "A table with the sources.",
      ],
      [
        "Recent WebAssembly posts",
        "Find three recent posts about WebAssembly in the browser.",
        false,
        "Three finds, with links.",
      ],
    ],
  } satisfies Record<string, [string, string, boolean, string][]>),
);
const ABOUT = new Map(
  Object.entries({
    "Chief of Staff": {
      role: "Plans the work and hands it to Builder or Scout.",
      does: [
        [<IcList />, "Breaks a goal into a short plan"],
        [<IcHandoff />, "Hands tasks to Builder or Scout"],
        [<IcFile />, "Keeps notes in plan.md"],
      ],
    },
    Builder: {
      role: "Builds and ships sites on its own computer.",
      does: [
        [<IcCode />, "Writes and runs real code"],
        [<IcEnv />, "Works on its own Linux desktop you can watch"],
        [<IcLink />, "Gives you a public link"],
      ],
    },
    Scout: {
      role: "Researches the web and drives a real Chrome.",
      does: [
        [<IcSearch />, "Searches and reads pages"],
        [<IcGlobe />, "Opens sites in a real browser"],
        [<IcTable />, "Reports with tables and sources"],
      ],
    },
  } satisfies Record<string, { role: string; does: [React.ReactNode, string][] }>),
);
function Empty({ bot }: { bot: string }) {
  const emu = useStore(isEmulator);
  const cards = (SUGGEST.get(bot) ?? []).filter(([, , scripted]) => scripted || !emu);
  const a = ABOUT.get(bot);
  const job = useStore((s) => s.custom.find((c) => c.name === bot));
  return (
    <div className="empty">
      <Face name={bot} size={64} />
      <b>{bot}</b>
      <p className="job">{a?.role ?? job?.job}</p>
      {job && !job.named && (
        <p className="mut">It picks its own name when you give it the first task.</p>
      )}
      <ul className="caps">
        {a?.does.map(([ic, t]) => (
          <li key={t}>
            {ic}
            <span>{t}</span>
          </li>
        ))}
      </ul>
      <div className="sugg" aria-label="Things to try">
        {cards.map(([title, text, , sub]) => (
          <button key={title} className="sug" onClick={() => submit(bot, text)}>
            <b>{title}</b>
            <small>{sub}</small>
          </button>
        ))}
      </div>
    </div>
  );
}
