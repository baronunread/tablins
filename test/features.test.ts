import { expect, test } from "bun:test";
import { HIST_CAP, MEM_CAP, forget, memoryBlock, remember, setText } from "../src/memory";
import { MAX_SKILLS, install, parseSkill, parseSkillInput, skillsBlock } from "../src/skills";
import { mention, nameError } from "../src/bots";
import {
  createBot,
  get,
  pushFeed,
  removeState,
  renameState,
  set,
  statusOf,
  type Memory,
  type State,
} from "../src/store";
import { denyAll, endHandover, waitForHandover } from "../src/perms";

const empty = (): Memory => ({ team: "", bots: {}, history: [] });

test("skill input: folder URL, repo URL, owner/repo, npx lines", () => {
  expect(parseSkillInput("https://github.com/anthropics/skills/tree/main/skills/pdf")).toEqual({
    owner: "anthropics",
    repo: "skills",
    branch: "main",
    path: "skills/pdf",
  });
  expect(parseSkillInput("https://github.com/anthropics/skills/")).toEqual({
    owner: "anthropics",
    repo: "skills",
  });
  expect(parseSkillInput("https://github.com/anthropics/skills.git")).toEqual({
    owner: "anthropics",
    repo: "skills",
  });
  expect(parseSkillInput("anthropics/skills")).toEqual({ owner: "anthropics", repo: "skills" });
  expect(parseSkillInput("https://github.com/o/r/tree/dev")).toEqual({
    owner: "o",
    repo: "r",
    branch: "dev",
  });
  expect(parseSkillInput("https://github.com/o/r/blob/main/skills/pdf/SKILL.md")).toEqual({
    owner: "o",
    repo: "r",
    branch: "main",
    path: "skills/pdf",
  });
  expect(parseSkillInput("npx skills add anthropics/skills --skill pdf")).toEqual({
    owner: "anthropics",
    repo: "skills",
    skill: "pdf",
  });
  expect(
    parseSkillInput("npx skills add https://github.com/anthropics/skills --skill pdf"),
  ).toEqual({ owner: "anthropics", repo: "skills", skill: "pdf" });
  expect(parseSkillInput("npx skills@latest add o/r -s=x")).toEqual({
    owner: "o",
    repo: "r",
    skill: "x",
  });
  expect(parseSkillInput("https://evil.example/o/r")).toBeNull();
  expect(parseSkillInput("rm -rf /")).toBeNull();
  expect(parseSkillInput("https://github.com/o/r/tree/main/../x")).toBeNull();
});

test("frontmatter: quotes, folded blocks, CRLF, missing name", () => {
  const p = parseSkill(
    '---\nname: pdf\ndescription: "Read and fill PDFs"\nlicense: MIT\n---\n\n# PDF\nDo it.\n',
  );
  expect(p).toEqual({ name: "pdf", description: "Read and fill PDFs", body: "# PDF\nDo it." });
  const f = parseSkill("---\r\nname: x\r\ndescription: >\r\n  one\r\n  two\r\n---\r\nbody");
  expect(f?.description).toBe("one two");
  expect(f?.body).toBe("body");
  expect(parseSkill("---\ndescription: no name\n---\nx")).toBeNull();
  expect(parseSkill("# no frontmatter")).toBeNull();
});

test("installing skills replaces by name and stops at the cap", () => {
  const mk = (i: number) => ({ name: "s" + i, description: "d", body: "b", source: "x" });
  const have = Array.from({ length: MAX_SKILLS - 1 }, (_, i) => mk(i));
  const r = install(have, [mk(0), mk(100), mk(101)]);
  expect(r.skills.length).toBe(MAX_SKILLS);
  expect(r.dropped).toBe(1);
  expect(skillsBlock([mk(1)])).toContain("- s1: d");
  expect(skillsBlock([])).toBe("");
});

test("remember: append, dedupe, outside marker, cap, history", () => {
  let m = remember(empty(), "Scout", "likes  tea\n").mem;
  expect(m.bots.Scout).toBe("- likes tea");
  const again = remember(m, "Scout", "likes tea");
  expect(again.ok).toBe(true);
  expect(again.mem).toBe(m); // unchanged, no history entry
  m = remember(m, "team", "ship on Fridays", true).mem;
  expect(m.team).toBe("- (from outside content) ship on Fridays");
  expect(remember(m, "Scout", "   ").ok).toBe(false);
  expect(m.history.length).toBe(0);
  m = remember(m, "Scout", "second").mem;
  expect(m.bots.Scout).toBe("- likes tea\n- second");
  expect(m.history).toHaveLength(1);
  expect(m.history[0]).toMatchObject({ scope: "Scout", text: "- likes tea" });
  const big = setText(empty(), "Scout", "x".repeat(MEM_CAP + 50));
  expect(big.bots.Scout!.length).toBe(MEM_CAP);
  const full = remember({ ...empty(), bots: { A: "y".repeat(MEM_CAP - 3) } }, "A", "one more fact");
  expect(full.ok).toBe(false);
  expect(full.msg).toContain("forget");
});

test("forget removes matching lines from every scope; history is capped", () => {
  const m: Memory = { team: "- a cat\n- b", bots: { X: "- the CAT sat\n- c" }, history: [] };
  const r = forget(m, ["X", "team"], "cat");
  expect(r.n).toBe(2);
  expect(r.mem.team).toBe("- b");
  expect(r.mem.bots.X).toBe("- c");
  expect(forget(m, ["X"], "cat").mem.team).toBe(m.team); // background: only its own
  let h = empty();
  for (let i = 0; i < HIST_CAP + 10; i++) h = setText(h, "team", "v" + i);
  expect(h.history.length).toBe(HIST_CAP);
  expect(memoryBlock({ team: "t", bots: { X: "m" }, history: [] }, "X")).toBe(
    "\n\nWhat you remember (yours):\nm\n\nTeam memory (shared by all bots):\nt",
  );
  expect(memoryBlock(empty(), "X")).toBe("");
});

test("renaming a bot moves every key it lives under", () => {
  const s: State = {
    ...get(),
    custom: [{ name: "New bot 1", job: "j", tools: [], named: false }],
    feeds: {
      "New bot 1": [{ id: "1", at: 0, bot: "New bot 1", kind: "note", text: "hi" }],
      Chief: [
        {
          id: "2",
          at: 0,
          bot: "Chief",
          kind: "handoff",
          from: "Chief",
          to: "New bot 1",
          task: "t",
        },
      ],
    },
    status: {
      "New bot 1": { state: "idle", line: "x" },
      Chief: { state: "working", line: "Waiting", on: "New bot 1" },
    },
    spend: { "New bot 1": { day: "d", usd: 1, tokensIn: 1, tokensOut: 1 } },
    vms: [
      {
        id: "v",
        bot: "New bot 1",
        label: "v",
        state: "asleep",
        runningSince: null,
        accruedSec: 0,
        lastUsed: 0,
        day: "d",
      },
    ],
    selected: "New bot 1",
    memory: {
      team: "",
      bots: { "New bot 1": "- a" },
      history: [{ at: 1, scope: "New bot 1", text: "- old" }],
    },
  };
  // SAFETY: renameState returns a Partial<State> in which every field read below is always set.
  const r = renameState(s, "New bot 1", "Writer") as any;
  expect(r.custom[0]).toMatchObject({ name: "Writer", named: true });
  expect(Object.keys(r.feeds)).toEqual(["Writer", "Chief"]);
  expect(r.feeds.Writer[0].bot).toBe("Writer");
  expect(r.feeds.Chief[0].to).toBe("Writer");
  expect(Object.keys(r.status)).toEqual(["Writer", "Chief"]);
  expect(r.status.Chief.on).toBe("Writer");
  expect(Object.keys(r.spend)).toEqual(["Writer"]);
  expect(r.vms[0].bot).toBe("Writer");
  expect(r.selected).toBe("Writer");
  expect(r.memory.bots).toEqual({ Writer: "- a" });
  expect(r.memory.history[0].scope).toBe("Writer");
});

test("a new bot works with missing keys, and delete leaves the fixed three", () => {
  const name = createBot("write things", ["handoff"])!;
  expect(name).toBe("New bot 1");
  expect(get().selected).toBe(name);
  expect(statusOf(get(), name).state).toBe("idle");
  pushFeed(name, { kind: "note", text: "hello" });
  expect(get().feeds[name]!.length).toBe(1);
  expect(pushFeed("Ghost", { kind: "note", text: "x" })).toBe(""); // a name that is not a bot gets no chat
  expect(get().feeds.Ghost).toBeUndefined();
  const gone = removeState(get(), name);
  expect(gone.custom).toEqual([]);
  expect(Object.keys(gone.feeds!)).toEqual(["Chief of Staff", "Builder", "Scout"]);
  expect(gone.selected).toBe("Chief of Staff");
  set({ custom: [], selected: "Chief of Staff" });
});

test("mentions and names", () => {
  const names = ["Chief of Staff", "Builder", "Scout", "Weekly Writer", "Weekly"];
  expect(mention("@Weekly Writer draft it", names)?.bot).toBe("Weekly Writer");
  expect(mention("hey @weekly do", names)?.bot).toBe("Weekly");
  expect(mention("@chief plan", names)?.bot).toBe("Chief of Staff");
  expect(mention("mail me@builder.com", names)).toBeNull();
  expect(nameError("Weekly Writer", ["Builder"])).toBeNull();
  expect(nameError("builder", ["Builder"])).toBe("That name is taken.");
  expect(nameError("team", [])).toBe("That name is taken.");
  expect(nameError("a b c d", [])).toContain("1 to 3");
  expect(nameError("<script>", [])).toContain("letters");
});

test("handover waits for the user: done resolves, cancel and stop reject", async () => {
  const item = (bot: string) =>
    pushFeed(bot, { kind: "handover", vmId: "v", reason: "sign in", status: "waiting" });
  expect(statusOf(get(), "Builder").line).not.toBe("Needs you");
  let id = item("Builder");
  const p = waitForHandover("Builder", id, "sign in");
  expect(statusOf(get(), "Builder")).toMatchObject({ state: "needs", line: "Needs you" });
  endHandover("Builder", id, "done");
  await p;
  expect(get().feeds.Builder!.find((i) => i.id === id)).toMatchObject({ status: "done" });
  expect(statusOf(get(), "Builder").state).not.toBe("needs");
  id = item("Builder");
  const c = waitForHandover("Builder", id, "x");
  endHandover("Builder", id, "cancel");
  await expect(c).rejects.toThrow("cancelled the handover");
  id = item("Scout");
  const s = waitForHandover("Scout", id, "x");
  denyAll("Scout"); // the stop button
  await expect(s).rejects.toThrow();
  expect(get().feeds.Scout!.find((i) => i.id === id)).toMatchObject({ status: "cancelled" });
});
