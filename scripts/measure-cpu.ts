export {};
// Usage: bun measure-cpu.ts <seconds>
// Samples cumulative CPU time (ps) of every T3 Code helper process before and after, prints CPU% (of one core) and RSS per process.
const secs = Number(process.argv[2] ?? 30);
const snap = async () => {
  const out = await Bun.$`ps -Ao pid=,time=,rss=,command=`.text();
  const m = new Map<number, { cpu: number; rss: number; name: string }>();
  for (const l of out.split("\n")) {
    const x = l.trim().match(/^(\d+)\s+([\d:.]+)\s+(\d+)\s+(.*)$/);
    if (!x || !x[4].includes("T3 Code (Nightly)")) continue;
    const parts = x[2].split(":").map(Number); // M:SS.ss or H:MM:SS.ss
    const cpu = parts.reduce((a, p) => a * 60 + p, 0);
    const t = /--type=(\w[\w-]*)/.exec(x[4])?.[1] ?? (x[4].includes("Renderer") ? "renderer?" : "main");
    m.set(+x[1], { cpu, rss: +x[3], name: t });
  }
  return m;
};
const a = await snap();
const t0 = performance.now();
await Bun.sleep(secs * 1000);
const b = await snap();
const dt = (performance.now() - t0) / 1000;
const rows: string[] = [];
let total = 0;
for (const [pid, v] of b) {
  const p = a.get(pid);
  const pct = p ? ((v.cpu - p.cpu) / dt) * 100 : 0;
  total += pct;
  if (pct >= 0.3 || v.rss > 200000) rows.push(`${pid} ${v.name} cpu=${pct.toFixed(1)}% rss=${Math.round(v.rss / 1024)}MiB`);
}
console.log(JSON.stringify({ secs: Math.round(dt), totalCpuPct: +total.toFixed(1) }), "\n" + rows.join("\n"));
