// A bot's computer: a boat VM, driven through our Worker's allowlisted pass-through.
// Rules of this file:
//  - the model never supplies an id or a URL: "main" or a style name resolves to a VM here;
//  - desktop URLs and tokens live in memory only (never in history, never in tool text the model sees);
//  - every create / fork / delete / public link goes through gate() first.
import { boatApi, boatError, sleep, type R } from "./boatapi";
import { gate, isTainted, untaint, waitForHandover } from "./perms";
import { ensureBoat } from "./auth";
import { get, set, pushFeed, patchFeed, upsertVm, setStatus, today, type VmRec } from "./store";

const READY = ["ready", "idle", "running"];
const TTL = 3300; // boat stops it by itself after this, a backstop for "closing the tab stops the VMs"
export const SMALL_USD_PER_H = 0.018;

export const text = (t: string, details: any = {}, extra: any = {}) => ({
  content: [{ type: "text" as const, text: t }],
  details,
  ...extra,
});
export const fail = (t: string, details: any = {}) => ({
  content: [{ type: "text" as const, text: t }],
  details,
  isError: true,
});

export const vmOf = (bot: string, label = "main") =>
  get().vms.find(
    (v) => v.bot === bot && v.label.toLowerCase() === label.toLowerCase() && v.state !== "deleting",
  );
const resolve = (bot: string, target?: string) =>
  target ? (vmOf(bot, target) ?? get().vms.find((v) => v.id === target)) : vmOf(bot, "main");

// ---- lifecycle bookkeeping -----------------------------------------------------------------------------
export function markRunning(id: string) {
  const v = get().vms.find((x) => x.id === id);
  if (!v || v.runningSince) {
    if (v && v.state !== "running") upsertVm({ id, state: "running" });
    return;
  }
  upsertVm({ id, state: "running", runningSince: Date.now(), lastUsed: Date.now(), day: today() });
}
export function markAsleep(id: string) {
  const v = get().vms.find((x) => x.id === id);
  if (!v) return;
  upsertVm({
    id,
    state: "asleep",
    runningSince: null,
    accruedSec: v.accruedSec + (v.runningSince ? (Date.now() - v.runningSince) / 1000 : 0),
  });
}
export const touch = (id: string) => upsertVm({ id, lastUsed: Date.now() });

async function waitState(
  id: string,
  want: string[],
  maxMs = 90000,
  signal?: AbortSignal,
): Promise<string> {
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) {
    if (signal?.aborted) throw new Error("stopped");
    const r = await boatApi("get", { id });
    const st = r.data?.sandbox?.state ?? r.data?.state;
    if (r.status === 200 && want.includes(st)) return st;
    if (r.status === 404) throw new Error("gone");
    // Each check is a server call: 1 s at first, then every 1.5 s (a boot takes 15 to 30 s either way).
    await sleep(Date.now() - t0 < 4000 ? 1000 : 1500);
  }
  throw new Error("timeout waiting for " + want.join("/"));
}
const idOf = (r: R) => (r.data?.sandbox?.id ?? r.data?.id) as string | undefined;

export async function limits() {
  const r = await boatApi("limits");
  if (r.status !== 200) return { ok: false as const, error: boatError(r) };
  const d = r.data;
  return {
    ok: true as const,
    max: Number(d.maxActiveSandboxes ?? 2),
    active: Number(d.activeSandboxes ?? 0),
    tier: String(d.accessTier ?? "trial"),
    line: String(d.trialLine ?? ""),
    perMinute: Number(d.starts?.minute?.remaining ?? 5),
  };
}

export async function wake(v: VmRec, signal?: AbortSignal) {
  const g = await boatApi("get", { id: v.id });
  if (g.status === 404) {
    set((s) => ({ vms: s.vms.filter((x) => x.id !== v.id) }));
    throw new Error("That computer no longer exists.");
  }
  const st = g.data?.sandbox?.state;
  if (READY.includes(st)) {
    markRunning(v.id);
    touch(v.id);
    return;
  }
  upsertVm({ id: v.id, state: "starting" });
  const r = await boatApi("resume", { id: v.id, ttlSeconds: TTL });
  if (r.status >= 400 && r.data?.error !== "sandbox_resuming") {
    markAsleep(v.id);
    throw new Error(boatError(r));
  }
  await waitState(v.id, READY, 90000, signal);
  markRunning(v.id);
  touch(v.id);
}
export async function sleepVm(id: string) {
  const v = get().vms.find((x) => x.id === id);
  if (!v || v.state === "asleep" || v.state === "deleting") return;
  await boatApi("stop", { id });
  markAsleep(id);
}
export async function removeVm(id: string) {
  upsertVm({ id, state: "deleting" });
  const r = await boatApi("delete", { id });
  if (r.status < 400 || r.status === 404) {
    markAsleep(id);
    set((s) => ({
      vms: s.vms.map((v) => (v.id === id ? { ...v, state: "deleting" as const } : v)),
    }));
    // keep the accrued cost on the books for today's line, hide the VM from "on" counts
    return true;
  }
  upsertVm({ id, state: "asleep" });
  return false;
}

// Desktop URLs: requested fresh on each mount, kept in memory, never persisted or shown to the model.
const desktops = new Map<string, { url: string; at: number }>();
export async function freshDesktop(id: string, theme: "light" | "dark"): Promise<string | null> {
  const v = get().vms.find((x) => x.id === id);
  if (!v) return null;
  await wake(v);
  const r = await boatApi("desktop", { id, theme });
  if (r.status !== 200 || !r.data?.desktopUrl) return null;
  desktops.set(id, { url: r.data.desktopUrl, at: Date.now() });
  return r.data.desktopUrl as string;
}

// ---- idle sleep and tab close -------------------------------------------------------------------------------------
let idleTimer: ReturnType<typeof setInterval> | undefined;
export function startIdleWatcher() {
  clearInterval(idleTimer);
  idleTimer = setInterval(() => {
    const s = get();
    if (!s.vms.some((v) => v.state === "running")) return;
    for (const v of s.vms) {
      if (v.state !== "running") continue;
      const busy = ["thinking", "working", "needs"].includes(s.status[v.bot]?.state ?? "");
      // A computer serving a public link keeps running (boat stops it at its ttl), so a link you shared keeps working.
      if (!busy && !v.shared && Date.now() - v.lastUsed > s.settings.idleSleepSec * 1000)
        void sleepVm(v.id);
    }
  }, 5000);
}
// Best effort: closing the tab stops what is running (boat's own ttl is the backstop).
export function stopAllOnClose() {
  for (const v of get().vms)
    if ((v.state === "running" || v.state === "starting") && !v.shared)
      void boatApi("stop", { id: v.id }, { keepalive: true });
}

// Find our VMs again after a reload.
export async function adopt() {
  if (get().auth.mode === "none") return;
  const r = await boatApi("list");
  if (r.status !== 200) return;
  const live = new Map<string, any>((r.data.sandboxes ?? []).map((s: any) => [s.id, s]));
  set((s) => ({
    vms: s.vms
      .filter((v) => live.has(v.id) || (v.state === "deleting" && v.day === today()))
      .map((v) => {
        if (v.state === "deleting") return v;
        const st = live.get(v.id).state;
        return READY.includes(st)
          ? {
              ...v,
              state: "running" as const,
              runningSince: v.runningSince ?? Date.now(),
              lastUsed: Date.now(),
            }
          : {
              ...v,
              state: "asleep" as const,
              runningSince: null,
              accruedSec:
                v.accruedSec +
                (v.runningSince
                  ? (Math.max(v.lastUsed, v.runningSince) - v.runningSince) / 1000 + 30
                  : 0),
            };
      }),
  }));
}

// What a bot's desktop shows. A fresh boat desktop is an empty white screen (no windows, no wallpaper), so the tool dresses it:
// a dark wallpaper (the desktop repaints when ~/.config/boat/wallpaper.png appears) and a Chrome window, first on a quiet welcome page, then on the site once it is served. Best effort and
// never awaited: the commands run detached in the guest, so a failure leaves the plain desktop and nothing else.
const WELCOME = (bot: string) =>
  `<!doctype html><meta charset=utf-8><title>${bot}'s computer</title><style>html,body{height:100%;margin:0}body{display:grid;place-items:center;background:#16181d;color:#e8eaed;font:15px/1.5 system-ui,sans-serif}main{text-align:center}h1{font-size:20px;font-weight:600;margin:0 0 6px;letter-spacing:-.01em}p{margin:0;color:#8b919a}</style><main><h1>${bot}'s computer is ready</h1><p>Whatever it works on shows up here.</p></main>`;
const OPEN = `PORT="$1"
export DISPLAY=:0 GOOGLE_API_KEY=x GOOGLE_DEFAULT_CLIENT_ID=x GOOGLE_DEFAULT_CLIENT_SECRET=x
[ -f ~/.config/boat/wallpaper.png ] || { mkdir -p ~/.config/boat; convert -size 1920x1080 gradient:"#262a33-#14161a" ~/.config/boat/wallpaper.png; }
# the site if something answers on its port (a woken computer has no web server yet), else the welcome page
URL=file:///home/user/.tablins/welcome.html
[ -n "$PORT" ] && curl -fs -o /dev/null --max-time 2 "http://localhost:$PORT/" && URL="http://localhost:$PORT/"
[ -n "$2" ] && URL="$2" # a page the user must sign in to (handover)
# Chrome already open on this desktop: reuse its window (raise it, navigate the current tab) instead of opening another one.
if wmctrl -l 2>/dev/null | grep -qi 'google-chrome\|chrome'; then
  wmctrl -x -a google-chrome 2>/dev/null || wmctrl -a Chrome
  if [ "$(cat ~/.tablins/last-url 2>/dev/null)" != "$URL" ]; then
    if command -v xdotool >/dev/null 2>&1; then xdotool key --clearmodifiers ctrl+l; sleep 0.2; xdotool type --delay 5 "$URL"; xdotool key Return
    else google-chrome "$URL" >/dev/null 2>&1 & fi # no way to drive the tab: a new tab in the same window, never a new window
  fi
else
  google-chrome --no-first-run --no-default-browser-check --new-window "$URL" >/dev/null 2>&1 &
  sleep 2.5
  wmctrl -r :ACTIVE: -b add,maximized_vert,maximized_horz
fi
echo "$URL" > ~/.tablins/last-url`;
const sitePort = new Map<string, number>(); // the port each computer serves its site on, once known
export async function openOnDesktop(id: string, port: number | null, bot: string, url?: string) {
  const cmd = `mkdir -p ~/.tablins && cat > ~/.tablins/welcome.html <<'TBEOF'\n${WELCOME(bot)}\nTBEOF\ncat > ~/.tablins/open.sh <<'TBEOF'\n${OPEN}\nTBEOF\n(setsid nohup sh ~/.tablins/open.sh '${port ?? ""}' '${(url ?? "").replace(/'/g, "%27")}' >/dev/null 2>&1 < /dev/null &); echo ok`;
  try {
    await boatApi("commands", { id, command: cmd, timeoutSeconds: 15 });
  } catch {}
}

// ---- the tool ---------------------------------------------------------------------------------------------------------
const SERVE = (port: number) =>
  `mkdir -p ~/site && cd ~/site && (fuser -k ${port}/tcp >/dev/null 2>&1; true) && setsid nohup python3 -m http.server ${port} --bind 0.0.0.0 >/tmp/site.log 2>&1 < /dev/null & sleep 1; echo serving`;

export function computerTool(bot: string, o: { background?: boolean } = {}) {
  return {
    name: "computer",
    label: "Computer",
    description:
      "Your own Linux computer (a boat VM) with Chrome. Actions: create; exec {command, target?, timeoutSec?} (never start servers with exec); serve {dir, port} (serve a folder of static files in the background: use this for sites); desktop (show its live screen in the chat); host {port, public, title} (a link anyone can open when public); read_image {path} (show a PNG from the computer); limits; stop; resume; delete {target}; fork_styles {styles:[names], port} (stop it, copy it once per style within the account limit, and publish each copy); handover {reason, url?} (when a site needs the user to sign in, solve a captcha or pay: opens url on your desktop, gives the user the desktop and waits until they press done). Never invent ids or URLs: say 'main' or a style name as target.",
    parameters: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: [
            "create",
            "exec",
            "serve",
            "desktop",
            "host",
            "read_image",
            "limits",
            "stop",
            "resume",
            "delete",
            "fork_styles",
            "handover",
          ],
        },
        reason: { type: "string" },
        url: { type: "string" },
        command: { type: "string" },
        target: { type: "string" },
        timeoutSec: { type: "number" },
        port: { type: "number" },
        public: { type: "boolean" },
        title: { type: "string" },
        path: { type: "string" },
        styles: { type: "array", items: { type: "string" } },
      },
      required: ["action"],
    },
    executionMode: "sequential",
    async execute(_id: string, a: any, signal?: AbortSignal) {
      try {
        return await run(bot, a, signal, !!o.background);
      } catch (e: any) {
        return fail(String(e?.message ?? e).slice(0, 400));
      }
    },
  };
}

/** Commands that start a long-running web server (and are not already backgrounded). */
export function serverCommand(cmd: string): boolean {
  // Already detached only when it is nohup/setsid/disown AND its output goes to a file: a bare "cmd &" keeps the command's
  // output open, and the command runner waits on it until the timeout.
  const t = cmd.trim();
  if (/(^|[;&|]\s*)(nohup|setsid)\b|\bdisown\b/.test(t) && />\s*\S/.test(t)) return false;
  return /\b(python3? -m http\.server|npx (-y )?(serve|http-server|vite)|http-server\b|serve (-s|-l|\.)|npm (run )?(dev|start|serve|preview)\b|bun (run )?(dev|start)\b|vite( |$)|node \S*(server|app|index)\.m?js\b|php -S)/.test(
    cmd,
  );
}
/** Run a server command detached, wait a moment, and print the start of its log. */
export function backgrounded(cmd: string): string {
  const q = cmd
    .trim()
    .replace(/\s*&\s*$/, "")
    .replace(/'/g, "'\\''"); // the wrapper backgrounds it
  // setsid puts it in its own session, so it outlives the command runner's process group; nohup where setsid is missing.
  const run = "sh -c '" + q + "' > /tmp/server.log 2>&1 < /dev/null";
  return (
    "if command -v setsid >/dev/null 2>&1; then setsid -f " +
    run +
    "; else nohup " +
    run +
    ' & fi; sleep 3; echo "started in the background (log: /tmp/server.log)"; tail -n 5 /tmp/server.log'
  );
}

/** Bots whose computer action failed because you are signed out of boat during the current turn. */
export const needsSignin = new Set<string>();

async function run(bot: string, a: any, signal: AbortSignal | undefined, background: boolean) {
  if (!(await ensureBoat())) {
    needsSignin.add(bot); // the chat shows a sign-in card after this turn, and the bot carries on once you sign in
    return fail(
      "The user is not signed in with boat, so no computer can start. A Sign in with boat button will appear under your reply, and you will be told to carry on as soon as they sign in. In one short sentence, ask them to sign in. Do not say the session expired.",
    );
  }
  const need = (target?: string) => {
    const v = resolve(bot, target);
    if (!v)
      throw new Error(
        target
          ? `No computer called "${target}".`
          : "You have no computer yet. Use action create first.",
      );
    return v;
  };
  switch (a.action) {
    case "limits": {
      const l = await limits();
      if (!l.ok) return fail(l.error);
      const free = Math.max(0, l.max - l.active);
      return text(
        `Account: ${l.tier}. ${l.max} computers may run at once; ${l.active} running now; ${free} free. ${l.line}`,
        { max: l.max, active: l.active, free },
      );
    }
    case "create": {
      const ex = vmOf(bot);
      if (ex) {
        await wake(ex, signal);
        return text("You already have a computer; it is awake and ready.");
      }
      await gate(
        bot,
        "vm.create",
        "wants a computer",
        `Small Linux machine in your boat account · about $${SMALL_USD_PER_H.toFixed(2)}/h · sleeps when idle`,
        { background },
      );
      const l = await limits();
      if (l.ok && l.active >= l.max)
        return fail(
          `Your boat account already has ${l.active} of ${l.max} computers running. Ask the user to put one to sleep, or finish with what you have.`,
        );
      setStatus(bot, { state: "working", line: "Starting a computer…" });
      const r = await boatApi("create", { type: "small", ttlSeconds: TTL });
      const id = idOf(r);
      if (!id) return fail(boatError(r));
      upsertVm({ id, bot, label: "main", state: "starting", lastUsed: Date.now() });
      // The card appears as soon as the machine starts, so the wait is shown instead of hidden.
      pushFeed(bot, { kind: "computer", vmId: id });
      await waitState(id, READY, 90000, signal);
      markRunning(id);
      void openOnDesktop(id, null, bot);
      return text(
        "Your computer is ready (small Linux VM, user 'user', home /home/user, node, python3 and Chrome installed).",
      );
    }
    case "exec": {
      const v = need(a.target);
      const cmd = String(a.command ?? "");
      if (!cmd) return fail("command is required");
      const browser = /agent-browser/.test(cmd);
      // Every command passes the shell gate (the model writes the text, so "agent-browser" in it must not switch gates); a
      // browser command also passes the browser gate. After reading outside content, the first command asks either way.
      const risky = isTainted(bot);
      await gate(
        bot,
        "shell",
        risky ? "wants to run a command after reading outside content" : "wants to run a command",
        cmd.slice(0, 160),
        { background, forceAsk: risky },
      );
      if (risky) untaint(bot);
      if (browser)
        await gate(bot, "browser", "wants to use the browser", cmd.slice(0, 160), { background });
      await wake(v, signal);
      setStatus(bot, {
        state: "working",
        line: browser ? "Using the browser…" : "Running a command…",
      });
      const sec = Math.min(Math.max(Number(a.timeoutSec) || 60, 1), 300);
      // A web server never exits: run in the foreground it holds the command until the timeout and dies with it.
      // Such commands start in the background instead, and the result shows the first lines of its log.
      const srv = serverCommand(cmd);
      const r = await boatApi("commands", {
        id: v.id,
        command: srv ? backgrounded(cmd) : cmd,
        timeoutSeconds: srv ? 30 : sec,
      });
      touch(v.id);
      if (a.target) bumpForks(bot);
      if (r.status !== 200) return fail(boatError(r));
      const out = String(r.data.stdout ?? "").slice(-6000),
        err = String(r.data.stderr ?? "").slice(-2000);
      const body = `exit ${r.data.exitCode}\n${out}${err ? "\n[stderr]\n" + err : ""}`;
      return r.data.exitCode ? fail(body) : text(body, { exitCode: 0 });
    }
    case "desktop": {
      const v = need(a.target);
      await wake(v, signal);
      void openOnDesktop(v.id, sitePort.get(v.id) ?? null, bot);
      const last = [...(get().feeds[bot] ?? [])].reverse().find((i) => i.kind === "computer");
      if (!last || (last.kind === "computer" && last.vmId !== v.id))
        pushFeed(bot, { kind: "computer", vmId: v.id });
      return text("The live desktop is showing in the chat. The user can watch it and expand it.");
    }
    case "serve": {
      // One step for the common case: serve a folder of static files on a port, in the background, on all addresses.
      const v = need(a.target);
      const port = Math.min(Math.max(Number(a.port) || 3000, 1024), 65535);
      const dir = String(a.dir || "~/site").replace(/[^\w~./-]/g, "");
      await gate(bot, "shell", "wants to serve a folder", `${dir} on port ${port}`, { background });
      await wake(v, signal);
      setStatus(bot, { state: "working", line: "Starting the web server…" });
      const r = await boatApi("commands", {
        id: v.id,
        command: `mkdir -p ${dir} && cd ${dir} && (fuser -k ${port}/tcp >/dev/null 2>&1; true) && setsid -f python3 -m http.server ${port} --bind 0.0.0.0 >/tmp/serve-${port}.log 2>&1 < /dev/null; sleep 1; curl -s -o /dev/null -w '%{http_code}' --max-time 4 http://127.0.0.1:${port}/`,
        timeoutSeconds: 30,
      });
      touch(v.id);
      const code = String(r.data?.stdout ?? "").trim();
      if (r.status !== 200 || !/^[23]\d\d$/.test(code))
        return fail(
          `The server did not answer on port ${port} (${code || boatError(r)}). Check that ${dir} exists and has an index.html.`,
        );
      sitePort.set(v.id, port);
      return text(
        `Serving ${dir} on port ${port}. Next: computer host {port: ${port}, public: true, title}.`,
      );
    }
    case "host": {
      const v = need(a.target);
      const port = Number(a.port) || 3000;
      await wake(v, signal);
      // Publish only a port that answers; otherwise the link opens on "upstream unavailable".
      // Also read which address it listens on: boat's link reaches the sandbox address, so a server bound to 127.0.0.1 or ::1
      // only is published with boat's localhost relay (docs.boat.dev/hosting/how-it-works).
      const probe = await boatApi("commands", {
        id: v.id,
        command:
          "curl -s -o /dev/null -w '%{http_code}' --max-time 4 http://127.0.0.1:" +
          port +
          "/ || true; echo; ss -Hltn 'sport = :" +
          port +
          "' 2>/dev/null | awk '{print $4}'",
        timeoutSeconds: 10,
      });
      const [codeLine = "", ...binds] = String(probe.data?.stdout ?? "")
        .trim()
        .split("\n");
      const code = Number(codeLine.trim()) || 0;
      const localOnly =
        binds.length > 0 && binds.every((b) => /^(127\.|\[::1\]|::1)/.test(b.trim()));
      if (probe.status === 200 && (code === 0 || code >= 500))
        return fail(
          `Nothing answers on port ${port} yet (${code || "no connection"}). Start the server first (exec runs servers in the background by itself), for example: python3 -m http.server ${port} --bind 0.0.0.0 --directory ~/site. Then host again.`,
        );
      if (a.public)
        await gate(
          bot,
          "vm.public",
          "wants to publish a public link",
          `Port ${port} of its computer, open to anyone who has the link.`,
          { background },
        );
      await wake(v, signal);
      const r = await boatApi("host", {
        id: v.id,
        port,
        public: a.public === true,
        localhost: localOnly,
        title: a.title ?? "tablins",
      });
      if (r.status !== 200 || !r.data?.url) return fail(boatError(r));
      touch(v.id);
      sitePort.set(v.id, port);
      if (a.public === true) upsertVm({ id: v.id, shared: true });
      void openOnDesktop(v.id, port, bot);
      pushFeed(bot, {
        kind: "link",
        vmId: v.id,
        url: r.data.url,
        title: String(a.title ?? "Live site"),
      });
      return text(
        `The link is live and shown in the chat (${r.data.access === "public" ? "public" : "private"}).`,
        { access: r.data.access },
      );
    }
    case "read_image": {
      const v = need(a.target);
      await wake(v, signal);
      const r = await boatApi("read", { id: v.id, path: String(a.path ?? ""), encoding: "base64" });
      if (r.status !== 200 || !r.data?.content) return fail(boatError(r));
      touch(v.id);
      const kb = Math.round((r.data.size ?? r.data.content.length * 0.75) / 1024);
      pushFeed(bot, {
        kind: "image",
        dataUrl: "data:image/png;base64," + r.data.content,
        caption: `${String(a.path).split("/").pop()} · ${kb} KB`,
      });
      return {
        content: [
          { type: "text" as const, text: `Showed the screenshot to the user (${kb} KB).` },
          { type: "image" as const, data: r.data.content, mimeType: "image/png" },
        ],
        details: {},
      };
    }
    case "stop": {
      const v = need(a.target);
      await sleepVm(v.id);
      return text("The computer is asleep. It wakes when you use it.");
    }
    case "resume": {
      const v = need(a.target);
      await wake(v, signal);
      return text("The computer is awake.");
    }
    case "delete": {
      const v = need(a.target);
      await gate(
        bot,
        "vm.delete",
        "wants to delete a computer",
        `${v.label === "main" ? "Its" : `"${v.label}" and its`} files are gone for good.`,
        { background },
      );
      const ok = await removeVm(v.id);
      return ok ? text("Deleted.") : fail("boat could not delete it.");
    }
    case "handover":
      return handover(bot, a, signal, background);
    case "fork_styles":
      return forkStyles(bot, a, signal, background);
    default:
      return fail("unknown action");
  }
}

// Hand the desktop to the user: wake it, open the page, make sure the live desktop is the latest computer card in this chat, then
// put a handover card under it and wait. The user signs in on the desktop (we never see the keys they type) and presses I'm done.
async function handover(bot: string, a: any, signal: AbortSignal | undefined, background: boolean) {
  if (background)
    return fail(
      "A background run cannot hand over the browser: nobody is there. Say what you need and stop.",
    );
  const reason = String(a.reason ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
  if (!reason) return fail("reason is required: say in a few words what the user needs to do.");
  let url: string | undefined;
  if (a.url) {
    // only a web page; shown to the user on the card, so a made-up address cannot hide
    try {
      const u = new URL(String(a.url));
      if (u.protocol === "https:" || u.protocol === "http:") url = u.href;
    } catch {}
    if (!url) return fail("url must be a full http or https address.");
  }
  const v = need2(bot);
  await wake(v, signal);
  void openOnDesktop(v.id, sitePort.get(v.id) ?? null, bot, url);
  const last = [...(get().feeds[bot] ?? [])].reverse().find((i) => i.kind === "computer");
  if (!last || (last.kind === "computer" && last.vmId !== v.id))
    pushFeed(bot, { kind: "computer", vmId: v.id });
  const id = pushFeed(bot, {
    kind: "handover",
    vmId: v.id,
    reason,
    ...(url ? { url } : {}),
    status: "waiting",
  });
  try {
    await waitForHandover(bot, id, reason);
  } catch (e: any) {
    return fail(String(e?.message ?? "The user cancelled the handover."));
  }
  touch(v.id);
  return text("The user is done. Continue.");
}

// Copy the main computer once per style: stop it first (a fork of a running VM uses an older snapshot), fork the stopped
// source in parallel, restart each copy's web server and publish it. The count never exceeds what the account allows.
async function forkStyles(
  bot: string,
  a: any,
  signal: AbortSignal | undefined,
  background: boolean,
) {
  const src = need2(bot);
  const styles: string[] = (Array.isArray(a.styles) ? a.styles : [])
    .map((s: any) => String(s).slice(0, 24))
    .filter(Boolean)
    .slice(0, 3);
  if (!styles.length) return fail("styles is required");
  const port = Number(a.port) || 3000;
  const l = await limits();
  if (!l.ok) return fail(l.error);
  const othersRunning = l.active - (src.state === "running" ? 1 : 0);
  const free = Math.max(0, l.max - othersRunning);
  const n = Math.min(styles.length, free);
  if (n < 1)
    return fail(
      `No room: ${l.max} computers may run at once and ${othersRunning} others are running. Ask the user to put one to sleep first.`,
    );
  await gate(
    bot,
    "vm.create",
    `wants to copy its computer ${n} time${n > 1 ? "s" : ""}`,
    `${n} small Linux machine${n > 1 ? "s" : ""} · about $${(n * SMALL_USD_PER_H).toFixed(2)}/h${n < styles.length ? ` · your account runs ${l.max} at once, so ${n} instead of ${styles.length}` : ""} · the ones you don't pick are deleted`,
    { background },
  );
  setStatus(bot, { state: "working", line: "Copying the computer…" });
  if (src.state === "running") {
    await boatApi("stop", { id: src.id });
    await waitState(src.id, ["archived", "stopped"], 30000, signal);
    markAsleep(src.id);
  }
  const used = styles.slice(0, n);
  const made = await Promise.all(
    used.map(async (name) => {
      const r = await boatApi("fork", { id: src.id, type: "small", ttlSeconds: TTL });
      const id = idOf(r);
      if (!id) return { name, err: boatError(r) };
      upsertVm({ id, bot, label: name, state: "starting", lastUsed: Date.now() });
      try {
        await waitState(id, READY, 90000, signal);
      } catch (e: any) {
        void removeVm(id);
        return { name, id, err: String(e?.message) };
      } // a copy that never came up is not left half-registered
      markRunning(id);
      sitePort.set(id, port);
      return { name, id };
    }),
  );
  const ok: { name: string; vmId: string; url: string }[] = [];
  await Promise.all(
    made.map(async (m) => {
      if (!m.id || m.err) return;
      await boatApi("commands", { id: m.id, command: SERVE(port), timeoutSeconds: 30 });
      // Private (token-gated) links: the previews show in the chat, and only the pick may later be published with host {public}.
      const h = await boatApi("host", { id: m.id, port, public: false, title: `${m.name} style` });
      if (h.data?.url) ok.push({ name: m.name, vmId: m.id, url: h.data.url });
    }),
  );
  ok.sort((x, y) => used.indexOf(x.name) - used.indexOf(y.name));
  if (!ok.length)
    return fail(
      "The copies did not come up: " +
        made
          .map((m) => m.err)
          .filter(Boolean)
          .join("; "),
    );
  pushFeed(bot, { kind: "forks", styles: ok });
  setStatus(bot, { state: "needs", line: "Pick a style" });
  return text(
    `Made ${ok.length} copies: ${ok.map((o) => o.name).join(", ")}. Each is published and shown to the user. Restyle each with exec {target: "<style name>"} (the copy already serves port ${port} from ~/site), then wait for the user's pick.`,
    { n: ok.length },
  );
}
function need2(bot: string) {
  const v = vmOf(bot);
  if (!v) throw new Error("You have no computer yet. Use action create first.");
  return v;
}
const bumpForks = (bot: string) => {
  const last = [...(get().feeds[bot] ?? [])].reverse().find((i) => i.kind === "forks");
  if (last && last.kind === "forks") patchFeed(bot, last.id, { rev: ((last as any).rev ?? 0) + 1 });
};

// The user's pick: keep that copy as the bot's computer, delete the rest (a click is the approval).
export async function pickStyle(bot: string, itemId: string, name: string) {
  const item = get().feeds[bot]?.find((i) => i.id === itemId);
  if (!item || item.kind !== "forks" || item.picked) return;
  patchFeed(bot, itemId, { picked: name, note: "Deleting the others…" });
  const keep = vmOf(bot, name);
  const drop = get().vms.filter((v) => v.bot === bot && v.state !== "deleting" && v !== keep);
  for (const v of drop) await removeVm(v.id);
  if (keep) upsertVm({ id: keep.id, label: "main" });
  patchFeed(bot, itemId, {
    note: `Kept ${name}. Deleted ${drop.length} other computer${drop.length === 1 ? "" : "s"}.`,
  });
  const url = item.styles.find((s) => s.name === name)?.url;
  if (keep && url) pushFeed(bot, { kind: "link", vmId: keep.id, url, title: `${name} style` });
  setStatus(bot, { state: "idle", line: `Shipped the ${name} style` });
}
