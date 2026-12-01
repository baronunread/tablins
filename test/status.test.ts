import { expect, test } from "bun:test";
import { get, statusOf, type State, type Status } from "../src/store";

const st = (status: Record<string, Status>): State => ({ ...get(), status, feeds: {} });

test("Chief stops waiting on Builder as soon as Builder is stopped", () => {
  const waiting = {
    "Chief of Staff": { state: "working", line: "Waiting on Builder", on: "Builder" },
    Builder: { state: "working", line: "Running a command…" },
  } satisfies Record<string, Status>;
  expect(statusOf(st(waiting), "Chief of Staff").line).toBe("Waiting on Builder");
  const stopped = { ...waiting, Builder: { state: "idle", line: "Stopped" } satisfies Status };
  expect(statusOf(st(stopped), "Chief of Staff").line).toBe("Reading Builder's reply");
  expect(statusOf(st(stopped), "Builder").line).toBe("Stopped");
});
test("derived status objects are stable", () => {
  const s = st({ A: { state: "working", line: "x", on: "B" }, B: { state: "idle", line: "Done" } });
  expect(statusOf(s, "A")).toBe(statusOf(s, "A"));
});
