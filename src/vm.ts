// S2: unkernel in a Web Worker, 4 CPUs, OPFS data disk; guest tools; vsock cron callback.
import { createKernel, checkSupport } from "unkernel";
import { set as setStore } from "./store";

const DISTRO =
  "https://mirror.unkernel.dev/github/pithings/unkernel/releases/download/v0.2.0-261128-df6d726/debian.erofs";
export type Vm = any;

export async function boot(
  log: (s: string) => void,
  opts: { cpus?: number; backend?: "opfs" | "idb" } = {},
): Promise<{ vm: Vm; ms: number; info: any }> {
  const t0 = performance.now();
  const sup = await checkSupport().catch((e: any) => ({ ok: false, problems: [String(e)] }));
  log("support " + JSON.stringify(sup));
  const disk: any = { kind: "data", template: "bundled" };
  if (opts.backend !== "idb") disk.backend = "opfs";
  const vm: any = await createKernel({
    worker: true,
    cpus: opts.cpus ?? 2,
    distro: DISTRO,
    memoryMiB: 1024,
    disks: [disk],
    onProgress: (p: any) => {
      if (p.stage === "download")
        log(
          "download " +
            (p.total
              ? Math.floor((p.loaded / p.total) * 100) + "%"
              : Math.round(p.loaded / 1048576) + " MiB"),
        );
      else log("stage " + p.stage);
    },
  } as any);
  const ms = Math.round(performance.now() - t0);
  let stats: any = null;
  try {
    stats = vm.stats?.();
  } catch {}
  return { vm, ms, info: { transport: vm.transport, stats, isolated: crossOriginIsolated } };
}

// ---- lazy lifecycle -----------------------------------------------------------------------------
// The kernel boots on the first file/shell tool call (or when cron is enabled), runs on 2 CPUs, and is released when the
// tab is hidden or idle and nothing needs it. unkernel has no pause/suspend API, so "release" = sync the disk and stop
// the kernel (its worker and ~1 GiB of guest memory go away); the OPFS data disk keeps the files, and the next tool call
// boots again (about 0.7 s warm).
export const life = {
  boots: 0,
  releases: 0,
  lastBootMs: 0,
  firstToolMs: 0,
  cron: false,
  active: 0,
  vm: null as Vm | null,
};
let vmP: Promise<Vm> | null = null;
let idleTimer: ReturnType<typeof setTimeout> | undefined;
export const IDLE_MS = 20000;

export function ensureVm(log: (s: string) => void = () => {}): Promise<Vm> {
  clearTimeout(idleTimer);
  if (!vmP) {
    setStore({ linux: { state: "booting", ms: 0 } });
    vmP = boot(log).then(
      (r) => {
        setStore({ linux: { state: "on", ms: r.ms } });
        life.boots++;
        life.lastBootMs = r.ms;
        life.vm = r.vm;
        return r.vm;
      },
      (e) => {
        vmP = null;
        setStore({ linux: { state: "off", ms: 0 } });
        throw e;
      },
    );
  }
  return vmP;
}
export async function useVm<T>(f: (vm: Vm) => Promise<T>): Promise<T> {
  const vm = await ensureVm();
  life.active++;
  try {
    return await f(vm);
  } finally {
    life.active--;
    armIdle();
  }
}
function armIdle() {
  clearTimeout(idleTimer);
  if (life.cron || life.active > 0 || !vmP) return;
  idleTimer = setTimeout(() => void releaseVm("idle"), IDLE_MS);
}
export async function releaseVm(reason: string): Promise<boolean> {
  if (!vmP || life.cron || life.active > 0) return false;
  const vm = await vmP;
  vmP = null;
  life.vm = null;
  life.releases++;
  try {
    await vm.sync?.();
  } catch {}
  try {
    await vm.stop?.();
  } catch {}
  setStore({ linux: { state: "off", ms: 0 } });
  return true;
}
export function setCron(on: boolean) {
  life.cron = on;
  if (on) void ensureVm();
  else armIdle();
}
// Hidden tab: release soon (a background tab is throttled anyway and nobody waits for the answer); visible again: nothing, the next tool call boots.
export function onVisibility(hidden: boolean) {
  if (hidden) {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => void releaseVm("hidden"), 5000);
  } else armIdle();
}
document.addEventListener("visibilitychange", () =>
  onVisibility(document.visibilityState === "hidden"),
);

// ---- guest-backed bot tools --------------------------------------------------------------------
const ROOT = "/home/user/bots";
// Resolve $2 under $1 (the bot's root) without escaping it; exit 99 on escape.
const SAFE = `root="$1"; mkdir -p "$root"; p=$(realpath -m "$root/$2") || exit 98; case "$p" in "$root"|"$root"/*) ;; *) echo "path escapes bot root" >&2; exit 99;; esac;`;

export function botTools(bot: string) {
  const root = `${ROOT}/${bot}`;
  const sh = (script: string, args: string[], input?: string, timeoutMs = 30000) =>
    Promise.race([
      useVm((vm) =>
        vm.exec("sh", ["-c", script, "sh", root, ...args], input !== undefined ? { input } : {}),
      ),
      new Promise((_, rej) => setTimeout(() => rej(new Error("exec timeout")), timeoutMs)),
    ]) as Promise<{ stdout: string; stderr: string; exitCode: number }>;
  const text = (t: string, details: any = {}) => ({
    content: [{ type: "text" as const, text: t }],
    details,
  });
  const fail = (t: string) => ({
    content: [{ type: "text" as const, text: t }],
    details: {},
    isError: true,
  });
  return {
    read_file: {
      name: "read_file",
      label: "Read file",
      description: "Read a text file under the bot's home (~/bots/<bot>/).",
      parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
      async execute(_id: string, a: { path: string }) {
        const r = await sh(`${SAFE} cat "$p"`, [a.path]);
        return r.exitCode
          ? fail(r.stderr || "read failed")
          : text(r.stdout, { bytes: r.stdout.length });
      },
    },
    write_file: {
      name: "write_file",
      label: "Write file",
      description: "Write (create/overwrite) a text file under the bot's home.",
      parameters: {
        type: "object",
        properties: { path: { type: "string" }, content: { type: "string" } },
        required: ["path", "content"],
      },
      async execute(_id: string, a: { path: string; content: string }) {
        const r = await sh(`${SAFE} mkdir -p "$(dirname "$p")" && cat > "$p"`, [a.path], a.content);
        return r.exitCode
          ? fail(r.stderr || "write failed")
          : text(`wrote ${a.content.length} bytes to ${a.path}`);
      },
    },
    edit_file: {
      name: "edit_file",
      label: "Edit file",
      description: "Replace exactly one occurrence of `old` with `new` in a file.",
      parameters: {
        type: "object",
        properties: { path: { type: "string" }, old: { type: "string" }, new: { type: "string" } },
        required: ["path", "old", "new"],
      },
      async execute(_id: string, a: { path: string; old: string; new: string }) {
        const r = await sh(`${SAFE} cat "$p"`, [a.path]);
        if (r.exitCode) return fail(r.stderr || "read failed");
        const n = r.stdout.split(a.old).length - 1;
        if (n !== 1) return fail(`expected exactly 1 match, found ${n}`);
        const w = await sh(
          `${SAFE} cat > "$p"`,
          [a.path],
          r.stdout.replace(a.old, () => a.new),
        );
        return w.exitCode ? fail(w.stderr) : text("edited " + a.path);
      },
    },
    bash: {
      name: "bash",
      label: "Run command",
      description: "Run a shell command with cwd ~/bots/<bot>/. Default timeout 20 s.",
      parameters: {
        type: "object",
        properties: { command: { type: "string" }, timeoutSec: { type: "number" } },
        required: ["command"],
      },
      async execute(
        _id: string,
        a: { command: string; timeoutSec?: number },
        signal?: AbortSignal,
      ) {
        const t = Math.min(Math.max(a.timeoutSec ?? 20, 1), 120);
        // `timeout -k` inside the guest really kills the process tree member; the JS race is only the backstop.
        const r = await sh(
          `mkdir -p "$1" && cd "$1" && exec timeout -k 2 ${t} sh -c "$2"`,
          [a.command],
          undefined,
          (t + 5) * 1000,
        );
        const out = (r.stdout + (r.stderr ? "\n[stderr]\n" + r.stderr : "")).slice(-8000);
        return r.exitCode === 124
          ? fail(`timed out after ${t}s\n${out}`)
          : {
              content: [{ type: "text" as const, text: `exit ${r.exitCode}\n${out}` }],
              details: { exitCode: r.exitCode },
              ...(r.exitCode ? { isError: true } : {}),
            };
      },
    },
  };
}
// NOTE: `sh()` passes root as $1 and the user arg as $2 only for file tools; bash passes (root, command).

// ---- routines: busybox crond inside the guest, ticks come back over vsock ---------------------------------------
// There is no cron in the guest image, so busybox-static is copied in from /guest/busybox. crond only reads the file named
// "root" in its spool dir. Routines only exist while this tab (and so the kernel) is up: Cloud is what removes that limit.
export type Routine = { bot: string; cron: string; task: string };
export const routines: Routine[] = [];
let cronUp = false;
export async function addRoutine(r: Routine, onTick: (bot: string, task: string) => void) {
  routines.push(r);
  const vm = await ensureVm();
  setCron(true);
  if (!cronUp) {
    const bb = new Uint8Array(await (await fetch("/guest/busybox")).arrayBuffer());
    await vm.exec(
      "sh",
      [
        "-c",
        "mkdir -p /home/user/.local/bin /home/user/crontabs && cat > /home/user/.local/bin/busybox && chmod +x /home/user/.local/bin/busybox",
      ],
      { input: bb },
    );
    const listener = vm.vsock.listen(5000);
    (async () => {
      for (;;) {
        const conn = await listener.accept();
        if (!conn) return;
        void (async () => {
          const body = (await new Response(conn.readable).text()).trim();
          const [bot, ...t] = body.split("|");
          if (bot) onTick(bot, t.join("|"));
          conn.close?.();
        })();
      }
    })();
    cronUp = true;
  }
  const lines =
    routines
      .map(
        (x, i) =>
          `${x.cron} echo "${x.bot}|${x.task.replace(/["\\$`]/g, "")}" | kwbox vsock connect 5000`,
      )
      .join("\n") + "\n";
  await vm.exec(
    "sh",
    [
      "-c",
      "cat > /home/user/crontabs/root; pkill crond 2>/dev/null; sudo /home/user/.local/bin/busybox crond -b -c /home/user/crontabs",
    ],
    { input: lines },
  );
}
