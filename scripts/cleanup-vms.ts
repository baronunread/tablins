// Deletes every boat VM labelled project:tablins-dev, waits ~8 s and proves the list is empty.
import { boat, log, sleep, LABEL } from "./boat.ts";
const mine = async () =>
  ((await boat("GET", "/sandboxes?limit=200")).data.sandboxes ?? []).filter(
    (s: any) => s.labels?.project === LABEL && s.state !== "deleted",
  );
const list = await mine();
log("found", list.length, list.map((s: any) => s.id + ":" + s.state).join(" "));
for (const s of list) {
  const r = await boat("DELETE", "/sandboxes/" + s.id, undefined, {
    "x-ascii-confirm-delete": s.id,
  });
  log("delete", s.id, r.status);
}
await sleep(list.length ? 8000 : 0);
const left = await mine();
log(
  `GET /sandboxes with label project=${LABEL}:`,
  left.length === 0 ? "none" : left.map((s: any) => s.id + ":" + s.state).join(" "),
);
process.exit(left.length ? 1 : 0);
