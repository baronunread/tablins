import { boat, log } from "./boat.ts";
const list = (await boat("GET", "/sandboxes?limit=50")).data.sandboxes ?? [];
const s = list.find((x: any) => x.labels?.project === "tablins-dev"); log("vm", s?.id, s?.state);
const r = await boat("POST", `/sandboxes/${s.id}/commands`, { command: process.argv[2] ?? "echo hi", timeoutSeconds: 60 });
log(r.status, r.data);
