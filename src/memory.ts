// What bots remember across chats: one text per bot and one shared by the team, each a list of "- fact" lines. Every change
// keeps the old text in a short history so you can restore it. Local only (it is saved with the app state in this browser).
import type { Memory } from "./store";

export const MEM_CAP = 4000; // characters per memory
export const HIST_CAP = 50; // entries in the history, all memories together
export const OUTSIDE = "(from outside content) "; // marks a fact written after the bot read text somebody else wrote
export const TEAM = "team"; // the scope of the shared memory; a bot may not take this name (nameError)

export const textOf = (m: Memory, scope: string) =>
  scope === TEAM ? m.team : (m.bots[scope] ?? "");
/** The same memory with `scope` set to `text`; the old text goes to the history (not when nothing changed or it was empty). */
export function setText(m: Memory, scope: string, text: string, now = Date.now()): Memory {
  const prev = textOf(m, scope),
    next = text.slice(0, MEM_CAP);
  if (prev === next) return m;
  const history = prev.trim()
    ? [...m.history, { at: now, scope, text: prev }].slice(-HIST_CAP)
    : m.history;
  return scope === TEAM
    ? { ...m, team: next, history }
    : { ...m, bots: { ...m.bots, [scope]: next }, history };
}
const line = (fact: string, outside: boolean) =>
  "- " +
  (outside ? OUTSIDE : "") +
  fact
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[-*]\s+/, "");

/** Add one fact. Refuses an empty one and a full memory; an identical line is not added twice. */
export function remember(
  m: Memory,
  scope: string,
  fact: string,
  outside = false,
  now = Date.now(),
): { mem: Memory; ok: boolean; msg: string } {
  if (!fact.replace(/\s+/g, " ").trim())
    return { mem: m, ok: false, msg: "Nothing to remember: fact is empty." };
  const l = line(fact, outside),
    cur = textOf(m, scope);
  if (cur.split("\n").includes(l)) return { mem: m, ok: true, msg: "Already remembered." };
  const next = cur ? cur.replace(/\n*$/, "\n") + l : l;
  if (next.length > MEM_CAP)
    return {
      mem: m,
      ok: false,
      msg: `Memory is full (${cur.length} of ${MEM_CAP} characters). Use forget to remove something first.`,
    };
  return { mem: setText(m, scope, next, now), ok: true, msg: "Remembered." };
}
/** Remove every line that contains `needle` (any case) from each scope. */
export function forget(
  m: Memory,
  scopes: string[],
  needle: string,
  now = Date.now(),
): { mem: Memory; n: number } {
  const q = needle.trim().toLowerCase();
  let mem = m,
    n = 0;
  if (!q) return { mem, n };
  for (const sc of scopes) {
    const lines = textOf(mem, sc).split("\n"),
      keep = lines.filter((l) => !l.toLowerCase().includes(q));
    if (keep.length < lines.length) {
      n += lines.length - keep.length;
      mem = setText(mem, sc, keep.join("\n"), now);
    }
  }
  return { mem, n };
}
/** What goes into a bot's prompt after its job: its own memory, then the team's. Empty when there is none. */
export function memoryBlock(m: Memory, bot: string): string {
  const mine = textOf(m, bot).trim(),
    team = m.team.trim();
  return (
    (mine ? `\n\nWhat you remember (yours):\n${mine}` : "") +
    (team ? `\n\nTeam memory (shared by all bots):\n${team}` : "")
  );
}
