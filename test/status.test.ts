import { expect, test } from "bun:test";
import { statusOf, type State } from "../src/store";

const st = (status: Record<string, any>): State => ({ status, feeds: {} }) as any;

test("Chief stops waiting on Builder as soon as Builder is stopped", () => {
  const waiting = {
    "Chief of Staff": { state: "working", line: "Waiting on Builder", on: "Builder" },
    Builder: { state: "working", line: "Running a command…" },
  };
  expect(statusOf(st(waiting), "Chief of Staff").line).toBe("Waiting on Builder");
  const stopped = { ...waiting, Builder: { state: "idle", line: "Stopped" } };
  expect(statusOf(st(stopped), "Chief of Staff").line).toBe("Reading Builder's reply");
  expect(statusOf(st(stopped), "Builder").line).toBe("Stopped");
});
test("derived status objects are stable", () => {
  const s = st({ A: { state: "working", line: "x", on: "B" }, B: { state: "idle", line: "Done" } });
  expect(statusOf(s, "A")).toBe(statusOf(s, "A"));
});
