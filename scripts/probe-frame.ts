// Probe: can a boat desktop be framed under COEP? Serves 3 variants; the desktop URL stays in memory.
import { boat, log, sleep, LABEL } from "./boat.ts";
const c = await boat("POST", "/sandboxes", { type: "small", ttlSeconds: 1800, labels: { project: LABEL } });
const id = c.data?.sandbox?.id ?? c.data?.id; log("create", c.status, id);
for (let i = 0; i < 60; i++) { const g = await boat("GET", "/sandboxes/" + id); if (["ready","idle","running"].includes(g.data?.sandbox?.state)) break; await sleep(500); }
const d = await boat("POST", `/sandboxes/${id}/desktop?theme=dark`, {}); log("desktop", d.status);
const url = d.data.desktopUrl as string;
const page = (coep: string) => `<!doctype html><title>p</title><iframe id=f style="width:600px;height:340px" ${coep === "credentialless-attr" ? "credentialless" : ""} allow="autoplay; fullscreen"></iframe><script>fetch("/url").then(r=>r.text()).then(u=>{f.src=u});</script>`;
Bun.serve({ port: 4999, hostname: "127.0.0.1", fetch(req) {
  const p = new URL(req.url).pathname;
  if (p === "/url") return new Response(url);
  const v = p.slice(1);
  const coep = v === "cl" ? "credentialless" : "require-corp";
  return new Response(page(v === "attr" ? "credentialless-attr" : ""), { headers: { "content-type": "text/html", "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": coep } });
} });
console.log("ready", id);
