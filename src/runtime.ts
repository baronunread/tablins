// Runs the bots: one Pi Agent per bot, in this page. Turns the agent's events into the chat feed, status line and spend.
import { Agent } from "@earendil-works/pi-agent-core";
import { models, getModel, getApiKey, reconcileModel } from "./model";
import { findModel, freeModels, type ProviderId } from "./providers";
import { BOT_DEFS, MEMORY_HINT, customSystem, mention, nameError } from "./bots";
import { forget, memoryBlock, remember, TEAM as TEAM_SCOPE, OUTSIDE } from "./memory";
import { skillsBlock } from "./skills";
import { catalogPrompt, showUiSchema } from "./jr";
import { computerTool, limits, text, fail, sleepVm, needsSignin } from "./computer";
import { boatReady } from "./auth";
import { isStaleChunk, offerReload } from "./stale";
import { deleteCred, loadCred, saveCred, type CredKind } from "./keys";
import {
  gate,
  denyAll,
  Denied,
  onDecision,
  onAsk,
  hasOpenApproval,
  taint,
  untaint,
  isTainted,
} from "./perms";
import { webTools } from "./webtools";
import { botTools, addRoutine } from "./vm";
import {
  get,
  set,
  pushFeed,
  patchFeed,
  setStatus,
  addSpend,
  uid,
  needsKey,
  isEmulator,
  allBots,
  customOf,
  removeState,
  renameState,
  type CustomBot,
  type FeedItem,
  type Step,
} from "./store";
import { kvDel, kvGet, kvSet } from "./db";
import { githubTool } from "./github";

const agents = new Map<string, Agent>();
const MAX_CALLS = 80; // tool calls per task: a looping model on the user's own key stops here
const busy = new Set<string>();
const stopped = new Set<string>(); // bots the user stopped during the current run
export const isBusy = (bot: string) => busy.has(bot);

// ---- tools -----------------------------------------------------------------------------------------------------------
const wrap = (bot: string, perm: "files" | "shell", tool: any, bg: boolean) => ({
  ...tool,
  async execute(id: string, a: any, signal?: AbortSignal) {
    try {
      await gate(
        bot,
        perm,
        perm === "files" ? "wants to edit files" : "wants to run a command",
        `${tool.label}: ${String(a?.path ?? a?.command ?? "").slice(0, 120)}`,
        { background: bg },
      );
      setStatus(bot, {
        state: "working",
        line: perm === "files" ? "Editing files…" : "Running a command…",
      });
      return await tool.execute(id, a, signal);
    } catch (e: any) {
      return fail(String(e?.message ?? e));
    }
  },
});

export function toolsFor(bot: string, bg = false): any[] {
  // SAFETY: the tool lists are handed to Agent as-is; their typed shapes differ from Agent's AgentTool<any> only in generics.
  const lin = botTools(bot) as any;
  // SAFETY: as above.
  const web = webTools(bot) as any;
  const webWrapped = (t: any) => ({
    ...t,
    async execute(id: string, a: any, s?: AbortSignal) {
      try {
        await gate(bot, "web", "wants to read the web", String(a?.query ?? a?.url ?? ""), {
          background: bg,
        });
        setStatus(bot, {
          state: "working",
          line: t.name === "web_search" ? "Searching the web…" : "Reading a page…",
        });
        taint(bot);
        return await t.execute(id, a, s);
      } catch (e: any) {
        return fail(String(e?.message ?? e));
      }
    },
  });
  // Who this bot may hand work to: Builder and Scout, and your own bots that have tools (a bot with no tools can only write notes).
  const targets = [
    "Builder",
    "Scout",
    ...get()
      .custom.filter((c) => c.tools.length && c.name !== bot)
      .map((c) => c.name),
  ].filter((n) => n !== bot);
  const handoff = {
    name: "handoff",
    label: "Hand off",
    description: `Give a task to a teammate and wait for their reply. to is one of: ${targets.join(", ")}.`,
    parameters: {
      type: "object",
      properties: { to: { type: "string", enum: targets }, task: { type: "string" } },
      required: ["to", "task"],
    },
    executionMode: "sequential",
    async execute(_id: string, a: { to: string; task: string }, signal?: AbortSignal) {
      try {
        if (!targets.includes(a.to) || !allBots().includes(a.to)) return fail("Unknown teammate.");
        await gate(bot, "bots", `wants to message ${a.to}`, a.task, { background: bg });
        const note = { kind: "handoff" as const, from: bot, to: a.to, task: a.task };
        pushFeed(bot, note);
        pushFeed(a.to, note);
        if (isTainted(bot)) taint(a.to); // the task may carry text the sender read elsewhere
        setStatus(bot, { state: "working", line: `Waiting on ${a.to}`, on: a.to });
        const reply = await send(a.to, `[from ${bot}] ${a.task}`, { from: bot, signal });
        return text(
          reply
            ? `${a.to} replied: ${reply}`
            : `${a.to} did not reply (the user may have stopped them).`,
        );
      } catch (e: any) {
        return fail(String(e?.message ?? e));
      }
    },
  };
  const checkLimits = {
    name: "check_limits",
    label: "Check limits",
    description:
      "How many computers the user's boat account can run at once, and how many are free right now.",
    parameters: { type: "object", properties: {} },
    executionMode: "sequential",
    async execute() {
      const l = await limits();
      if (!l.ok) return fail(l.error);
      const free = Math.max(0, l.max - l.active);
      return text(
        `boat account: ${l.tier}. ${l.max} computers at once, ${l.active} running, ${free} free. ${l.line}`,
        { max: l.max, free },
      );
    },
  };
  const schedule = {
    name: "schedule_routine",
    label: "Schedule routine",
    description:
      "Wake a bot on a cron schedule (5 fields, e.g. '0 8 * * 1'). Runs only while this tab is open, and read-only.",
    parameters: {
      type: "object",
      properties: { bot: { type: "string" }, cron: { type: "string" }, task: { type: "string" } },
      required: ["bot", "cron", "task"],
    },
    executionMode: "sequential",
    async execute(_id: string, a: { bot: string; cron: string; task: string }) {
      try {
        if (!allBots().includes(a.bot) || !/^(\S+\s+){4}\S+$/.test(a.cron))
          return fail("Bad bot or cron expression.");
        await gate(
          bot,
          "schedule",
          "wants to schedule a routine",
          `${a.bot}: ${a.task} (${a.cron}). Only runs while this tab is open.`,
          { background: bg },
        );
        await addRoutine(
          { bot: a.bot, cron: a.cron, task: a.task },
          (b, t) => void send(b, `[routine] ${t}`, { background: true }),
        );
        return text("Scheduled. It runs while this tab is open.");
      } catch (e: any) {
        return fail(String(e?.message ?? e));
      }
    },
  };
  const showUi = {
    name: "show_ui",
    label: "Show UI",
    description: "Render a small UI card for the user. Input is a json-render spec.",
    parameters: showUiSchema(),
    executionMode: "sequential",
    async execute() {
      return text("ui shown");
    },
  };
  const files = [wrap(bot, "files", lin.read_file, bg), wrap(bot, "files", lin.write_file, bg)];
  // Memory and skills: for every bot. Memory is local, so nothing here asks; a background run may only change its own memory.
  const mem = [
    {
      name: "remember",
      label: "Remember",
      description:
        "Save one short lasting fact. shared: true saves it in the team memory every bot sees; otherwise only you keep it.",
      parameters: {
        type: "object",
        properties: { fact: { type: "string" }, shared: { type: "boolean" } },
        required: ["fact"],
      },
      executionMode: "sequential",
      async execute(_id: string, a: { fact: string; shared?: boolean }) {
        if (a.shared && bg) return fail("A background run can only change your own memory.");
        const scope = a.shared ? TEAM_SCOPE : bot;
        const r = remember(get().memory, scope, String(a.fact ?? "").slice(0, 400), isTainted(bot)); // text read on the web is marked, so it is never mistaken for the user's own words
        if (r.ok) set({ memory: r.mem });
        return r.ok
          ? text(r.msg + (isTainted(bot) ? ` (marked "${OUTSIDE.trim()}")` : ""))
          : fail(r.msg);
      },
    },
    {
      name: "forget",
      label: "Forget",
      description:
        "Remove every remembered line that contains this text, from your memory and the team's.",
      parameters: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
      executionMode: "sequential",
      async execute(_id: string, a: { text: string }) {
        const r = forget(get().memory, bg ? [bot] : [bot, TEAM_SCOPE], String(a.text ?? ""));
        if (r.n) set({ memory: r.mem });
        return text(r.n ? `Forgot ${r.n} line${r.n > 1 ? "s" : ""}.` : "Nothing matched.");
      },
    },
  ];
  const loadSkill = {
    name: "load_skill",
    label: "Load skill",
    description: "Read the instructions of an installed skill, by name.",
    parameters: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
    executionMode: "sequential",
    async execute(_id: string, a: { name: string }) {
      const k = get().skills.find(
        (x) =>
          x.name.toLowerCase() ===
          String(a.name ?? "")
            .trim()
            .toLowerCase(),
      ); // installed by the user, so reading it does not taint
      return k
        ? text(k.body)
        : fail(
            `No skill called "${a.name}". Installed: ${
              get()
                .skills.map((x) => x.name)
                .join(", ") || "none"
            }.`,
          );
    },
  };
  const common = [...mem, ...(get().skills.length ? [loadSkill] : [])];
  const c = customOf(bot);
  if (c) {
    const has = (t: CustomBot["tools"][number]) => c.tools.includes(t),
      web2 = has("computer") || has("web");
    const nameIt = {
      name: "name_yourself",
      label: "Name yourself",
      description:
        "Pick your name (1 to 3 words, unique, not Chief of Staff, Builder or Scout). Call it once, first, based on your first task.",
      parameters: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
      executionMode: "sequential",
      async execute(_id: string, a: { name: string }) {
        const nm = String(a.name ?? "").trim(),
          err = nameError(
            nm,
            allBots().filter((n) => n !== bot),
          );
        if (err) return fail(err + " Pick another name.");
        pendingName.set(bot, nm); // applied when this turn ends: the chat and status of this turn still belong to the old name
        return text(`Named. From now on you are ${nm}. Carry on with the task.`);
      },
    };
    return [
      ...files,
      ...(c.named ? [] : [nameIt]),
      ...(web2
        ? [
            webWrapped(web.web_search),
            webWrapped(web.read_page),
            computerTool(bot, { background: bg }),
          ]
        : []),
      ...(has("github") ? [githubTool(bot, { background: bg })] : []),
      ...(has("handoff") ? [handoff] : []),
      ...common,
    ];
  }
  switch (bot) {
    case "Chief of Staff":
      return [
        ...files,
        handoff,
        checkLimits,
        schedule,
        githubTool(bot, { background: bg }),
        ...common,
      ];
    case "Builder":
      return [
        computerTool(bot, { background: bg }),
        githubTool(bot, { background: bg }),
        ...files,
        ...common,
      ];
    default:
      return [
        webWrapped(web.web_search),
        webWrapped(web.read_page),
        computerTool(bot, { background: bg }),
        ...files,
        showUi,
        ...common,
      ];
  }
}
const pendingName = new Map<string, string>(); // bot -> the name it picked this turn

/** A bot's whole system prompt, rebuilt before every message: its job, the other bots you made, skills, and what it remembers. */
export function promptFor(bot: string): string {
  const s = get(),
    c = customOf(bot);
  let p = c
    ? customSystem(
        c,
        s.custom.filter((o) => o.name !== bot && o.named),
      )
    : BOT_DEFS[bot]!.system + (bot === "Scout" ? "\n\n" + catalogPrompt() : "");
  const mates = s.custom.filter(
    (o) =>
      o.name !== bot &&
      o.tools.length &&
      (bot === "Chief of Staff" || c?.tools.includes("handoff")),
  );
  if (!c && mates.length)
    p += `\nBots the user made, which you can also hand work to: ${mates.map((o) => `${o.name} (${o.job.replace(/\s+/g, " ").slice(0, 100)})`).join("; ")}.`;
  else if (c && mates.length)
    p += `\nTeammates you can hand work to: Builder, Scout, ${mates.map((o) => `${o.name} (${o.job.replace(/\s+/g, " ").slice(0, 100)})`).join("; ")}.`;
  return p + "\n" + MEMORY_HINT + skillsBlock(s.skills) + memoryBlock(s.memory, bot);
}
// The system prompt lives in the saved transcript as its first message: swap its text, keep the tool list it carries.
function setPrompt(a: Agent, prompt: string) {
  // SAFETY: the saved transcript holds messages of several roles; only role and content are read here.
  const m = a.state.messages as any[],
    head = m[0];
  // SAFETY: the rebuilt transcript keeps every message the saved one had, with the system message replaced.
  a.state.messages = (
    head?.role === "system"
      ? [{ ...head, content: prompt, sections: undefined }, ...m.slice(1)]
      : [{ role: "system", content: prompt, timestamp: 0 }, ...m]
  ) as any;
}

// ---- one agent per bot ------------------------------------------------------------------------------------------------
async function agentFor(bot: string): Promise<Agent> {
  let a = agents.get(bot);
  if (a) return a;
  // SAFETY: the options object carries fields (such as toolExecution) that Agent accepts but its option type omits.
  a = new Agent({
    initialState: { systemPrompt: promptFor(bot), model: getModel(), tools: toolsFor(bot) },
    streamFn: models.streamSimple.bind(models),
    getApiKey: () => getApiKey(),
    toolExecution: "sequential",
  } as any);
  const saved = await kvGet<any[]>("agent:" + bot);
  if (saved?.length) {
    // SAFETY: saved is what this app wrote under this key, so it is a message list.
    a.state.messages = saved as any;
  }
  agents.set(bot, a);
  return a;
}
export function dropAgents() {
  agents.clear();
}

const saveAgent = (bot: string, a: Agent) => {
  // Screenshots are shown in the chat; keep them out of the saved model context.
  const msgs = a.state.messages.map((m: any) =>
    m.role === "toolResult"
      ? { ...m, content: (m.content ?? []).filter((c: any) => c.type !== "image") }
      : m,
  );
  void kvSet("agent:" + bot, msgs.slice(-60));
};

export async function send(
  bot: string,
  textIn: string,
  o: { from?: string; signal?: AbortSignal; background?: boolean } = {},
): Promise<string> {
  if (busy.has(bot)) {
    // A message to a busy bot is queued as a follow-up; the running turn picks it up.
    const a = await agentFor(bot);
    // SAFETY: a user message needs only role, content and timestamp; Agent's message type also lists optional fields.
    a.followUp({ role: "user", content: textIn, timestamp: Date.now() } as any);
    if (!o.from) pushFeed(bot, { kind: "user", text: textIn });
    return "";
  }
  // One scenario at a time: the dev AI emulator's rule budgets restart when nothing is running.
  if (isEmulator(get()) && busy.size === 0 && !o.from && !o.background)
    await fetch("/ai/_ai/reset", { method: "POST" }).catch(() => {});
  busy.add(bot);
  const a = await agentFor(bot);
  a.state.model = getModel(); // the team model may have changed since this agent was made; its history stays
  a.state.tools = toolsFor(bot, !!o.background);
  setPrompt(a, promptFor(bot)); // the memory, skills and team may have changed since the last message
  if (!o.from && !o.background) {
    pushFeed(bot, { kind: "user", text: textIn });
    untaint(bot);
  } // a new task from you starts clean
  stopped.delete(bot);
  let stepsId: string | null = null,
    textId: string | null = null,
    buf = "",
    uiId: string | null = null,
    final = "",
    calls = 0;
  // Steps are one quiet list per stretch of work. A step that waits behind an approval is placed after that approval, and a
  // group is only extended while it is still the last thing in the chat, so the order on screen is the order it happened.
  const byCall = new Map<string, Step>(),
    placed = new Set<string>(),
    held: Step[] = [];
  const stepItem = (id: string) =>
    (get().feeds[bot] ?? []).find((i) => i.kind === "steps" && i.items?.some((x) => x.id === id));
  const place = (st: Step) => {
    if (placed.has(st.id)) return;
    placed.add(st.id);
    const last = (get().feeds[bot] ?? []).at(-1);
    if (stepsId && last?.id === stepsId && last.kind === "steps")
      patchFeed(bot, stepsId, { items: [...last.items, st] });
    else stepsId = pushFeed(bot, { kind: "steps", items: [st] });
  };
  const finish = (st: Step, state: Step["state"]) => {
    st.state = state;
    const it = stepItem(st.id);
    if (it && it.kind === "steps")
      patchFeed(bot, it.id, { items: it.items.map((x) => (x.id === st.id ? { ...x, state } : x)) });
  };
  // A tool that only now asks for approval (after it already started) is taken back out of the list and re-placed after the answer.
  const unplace = (st: Step) => {
    const it = stepItem(st.id);
    placed.delete(st.id);
    held.push(st);
    if (!it || it.kind !== "steps") return;
    const rest = it.items.filter((x) => x.id !== st.id);
    if (rest.length) patchFeed(bot, it.id, { items: rest });
    else {
      set((x) => ({
        feeds: { ...x.feeds, [bot]: (x.feeds[bot] ?? []).filter((i) => i.id !== it.id) },
      }));
      if (stepsId === it.id) stepsId = null;
    }
  };
  const unAsk = onAsk((b) => {
    if (b === bot)
      for (const st of byCall.values()) if (st.state === "run" && placed.has(st.id)) unplace(st);
  });
  const unDecide = onDecision((b) => {
    if (b === bot) {
      const h = held.splice(0);
      h.forEach(place);
    }
  });
  setStatus(bot, { state: "thinking", line: "Thinking…" });
  // Reasoning streams into the status (throttled), so the chat can show it live under your message.
  // The chat smooths the typing itself, so updates only need to be frequent, not even. Done reasoning becomes a folded feed item.
  let think = "",
    thinkAt = 0,
    thinkT0 = 0;
  const showThought = () => {
    const now = Date.now();
    if (now - thinkAt < 50) return;
    thinkAt = now;
    setStatus(bot, { state: "thinking", line: "Thinking…", thought: think.slice(-6000) });
  };
  const foldThought = () => {
    if (think.trim())
      pushFeed(bot, {
        kind: "thought",
        text: think.slice(-6000),
        ms: Date.now() - (thinkT0 || Date.now()),
      });
    think = "";
    setStatus(bot, { state: "thinking", line: "Thinking…" });
  };
  const unsub = a.subscribe((e: any) => {
    switch (e.type) {
      case "turn_start":
        setStatus(bot, { state: "thinking", line: "Thinking…" });
        textId = null;
        buf = "";
        think = "";
        break;
      case "message_update": {
        const ev = e.assistantMessageEvent;
        if (ev?.type === "thinking_start") {
          thinkT0 = Date.now();
          think = "";
        }
        if (ev?.type === "thinking_delta") {
          if (!thinkT0) thinkT0 = Date.now();
          think += ev.delta ?? "";
          showThought();
        }
        if (ev?.type === "thinking_end" || (ev?.type === "text_delta" && think)) {
          foldThought();
          thinkT0 = 0;
        }
        if (ev?.type === "text_delta") {
          buf += ev.delta;
          if (!textId) {
            stepsId = null;
            textId = pushFeed(bot, { kind: "text", text: buf, streaming: true });
          } else patchFeed(bot, textId, { text: buf });
        }
        const tc = e.message?.content?.find?.(
          (c: any) => c.type === "toolCall" && c.name === "show_ui",
        );
        if (tc?.arguments?.elements) {
          if (!uiId) uiId = pushFeed(bot, { kind: "ui", spec: tc.arguments });
          else patchFeed(bot, uiId, { spec: tc.arguments });
        }
        break;
      }
      case "message_end": {
        const m = e.message;
        if (m?.role === "assistant") {
          if (textId) {
            patchFeed(bot, textId, { streaming: false });
            final = buf;
          }
          const u = m.usage;
          if (u)
            addSpend(bot, Number(u.cost?.total ?? 0), Number(u.input ?? 0), Number(u.output ?? 0));
          if (m.stopReason === "error" && m.errorMessage) {
            if (isStaleChunk(m.errorMessage)) {
              offerReload();
              pushFeed(bot, {
                kind: "note",
                text: "tablins was updated while this tab was open. Reload to continue.",
              });
            } else
              pushFeed(bot, {
                kind: "note",
                text: "Model error: " + String(m.errorMessage).slice(0, 240),
              });
          }
        }
        break;
      }
      case "tool_execution_start": {
        if (++calls === MAX_CALLS) {
          pushFeed(bot, {
            kind: "note",
            text: `${bot} stopped after ${MAX_CALLS} steps in one task. Send a message to let it continue.`,
          });
          stopped.add(bot);
          a.abort();
          break;
        }
        if (
          e.toolName === "show_ui" ||
          (e.toolName === "computer" && e.args?.action === "handover")
        )
          break; // a handover is its own card, not a step
        const st: Step = {
          id: uid(),
          label: stepLabel(e.toolName, e.args),
          state: "run",
          at: Date.now(),
        };
        byCall.set(e.toolCallId ?? e.toolName, st);
        setStatus(bot, { state: "working", line: st.label + "…" });
        // The tool asks for approval a moment after it starts; wait one tick to see whether it did.
        setTimeout(() => {
          if (placed.has(st.id)) return;
          if (hasOpenApproval(bot)) held.push(st);
          else place(st);
        }, 0);
        break;
      }
      case "tool_execution_end": {
        if (e.toolName === "show_ui") break;
        const st = byCall.get(e.toolCallId ?? e.toolName);
        if (!st) break;
        const final = e.isError ? (stopped.has(bot) ? "stopped" : "fail") : "ok";
        if (get().status[bot]?.state === "working")
          setStatus(bot, { state: "thinking", line: "Thinking…" });
        if (!placed.has(st.id)) {
          held.splice(held.indexOf(st) >>> 0, 1);
          st.state = final;
          place(st);
        } else finish(st, final);
        break;
      }
    }
  });
  const onAbort = () => {
    stopped.add(bot);
    a.abort();
  };
  o.signal?.addEventListener("abort", onAbort);
  try {
    await a.prompt(textIn);
    await a.waitForIdle();
    saveAgent(bot, a);
    if (stopped.has(bot)) {
      setStatus(bot, { state: "idle", line: "Stopped" });
      pushFeed(bot, { kind: "note", text: `You stopped ${bot}.` });
      return "";
    }
    setStatus(bot, { state: "idle", line: final ? "Done" : "Idle" });
    return final;
  } catch (e: any) {
    if (stopped.has(bot)) {
      setStatus(bot, { state: "idle", line: "Stopped" });
      pushFeed(bot, { kind: "note", text: `You stopped ${bot}.` });
      return "";
    }
    if (!(e instanceof Denied))
      pushFeed(bot, { kind: "note", text: String(e?.message ?? e).slice(0, 240) });
    setStatus(bot, { state: "error", line: "Hit an error" });
    return "";
  } finally {
    unsub();
    unDecide();
    unAsk();
    o.signal?.removeEventListener("abort", onAbort);
    busy.delete(bot);
    if (get().status[bot]?.state === "thinking" || get().status[bot]?.state === "working")
      setStatus(bot, { state: "idle", line: "Idle" });
    // A bot that picked its name during this turn is renamed now that its turn is over.
    const picked = pendingName.get(bot);
    if (picked) {
      pendingName.delete(bot);
      if (customOf(bot) && !allBots().includes(picked)) {
        applyRename(bot, picked);
        bot = picked;
      }
    }
    // The sign-in card goes after the bot's reply, and the bot waits for it.
    if (needsSignin.delete(bot)) {
      if (boatReady())
        queueMicrotask(
          () =>
            void send(bot, "I signed in with boat. Carry on where you left off.", { from: "you" }),
        ); // signed in mid-turn
      else pushFeed(bot, { kind: "signin" });
    }
  }
}

// After you sign in with boat, every bot that asked for it carries on by itself.
// Read from the saved chat, so it also works after a reload: a bot whose latest sign-in card is still open is waiting.
const openSignin = (bot: string) =>
  [...(get().feeds[bot] ?? [])]
    .reverse()
    .find((i): i is Extract<FeedItem, { kind: "signin" }> => i.kind === "signin" && !i.done);
/** Mark the bot's open sign-in card as handled and tell the bot to carry on. Also the card's Continue button. */
export function continueAfterSignin(bot: string) {
  const card = openSignin(bot);
  if (card) patchFeed(bot, card.id, { done: true });
  if (!busy.has(bot))
    void send(bot, "I signed in with boat. Carry on where you left off.", { from: "you" });
}
if ("addEventListener" in globalThis)
  addEventListener("tablins:boat-signed-in", () => {
    for (const bot of allBots()) if (openSignin(bot)) continueAfterSignin(bot);
  });

// A short plain-words label for a shell command, so the steps list reads like what happened.
export function cmdLabel(cmd: string, target?: string): string {
  const c = cmd.trim(),
    on = target ? ` on ${target}` : "";
  const files = [...c.matchAll(/cat\s*>\s*(\S+)\s*<</g)].map((m) =>
    m[1]!.replace(/^~?\/?site\//, ""),
  );
  if (files.length) return `wrote ${[...new Set(files)].join(", ")}${on}`;
  if (/agent-browser/.test(c) && /(npm i|agent-browser install)/.test(c))
    return "set up the browser tool";
  const open = /agent-browser\s+open\s+(\S+)/.exec(c);
  if (open)
    return `opened ${open[1]!.replace(/^https?:\/\//, "").replace(/[/?#].*$/, "")} in Chrome${/screenshot/.test(c) ? " and took a screenshot" : ""}`;
  if (/http\.server/.test(c)) return `started the web server${on}`;
  if (/^curl\b|&&\s*curl\b|;\s*curl\b/.test(c)) return "checked the site responds";
  const w = c.replace(/\s+/g, " ");
  return `ran ${w.length > 36 ? w.slice(0, 36) + "…" : w}${on}`;
}
const COMPUTER_STEPS = new Map(
  Object.entries({
    create: "started a computer",
    desktop: "opened its desktop",
    host: "published a link",
    read_image: "pulled a screenshot",
    limits: "checked limits",
    stop: "put it to sleep",
    resume: "woke it up",
    delete: "deleted a computer",
    fork_styles: "copied the computer",
  }),
);
function stepLabel(tool: string, a: any): string {
  switch (tool) {
    case "computer":
      return a?.action === "exec"
        ? cmdLabel(String(a?.command ?? ""), a?.target)
        : (COMPUTER_STEPS.get(a?.action) ?? "used the computer");
    case "write_file":
      return `wrote ${String(a?.path ?? "a file")}`;
    case "read_file":
      return `read ${String(a?.path ?? "a file")}`;
    case "web_search":
      return `searched "${String(a?.query ?? "").slice(0, 40)}"`;
    case "read_page":
      return "read a page";
    case "handoff":
      return `handed off to ${a?.to}`;
    case "check_limits":
      return "checked limits";
    case "schedule_routine":
      return "scheduled a routine";
    case "remember":
      return a?.shared ? "saved to team memory" : "saved to memory";
    case "forget":
      return "cleaned up memory";
    case "load_skill":
      return `loaded the ${String(a?.name ?? "").slice(0, 40)} skill`;
    case "name_yourself":
      return `picked the name ${String(a?.name ?? "").slice(0, 30)}`;
    default:
      return tool;
  }
}

// User entry point: "@Builder do X" goes to Builder from any chat.
export function submit(currentBot: string, input: string) {
  if (needsKey(get())) return;
  const m = mention(input, allBots());
  const to = m?.bot ?? currentBot;
  const clean = m && to !== currentBot ? input.replace(m.raw, "").trim() : input;
  set({ selected: to });
  void send(to, clean);
}
export function interrupt(bot: string) {
  stopped.add(bot);
  if (busy.has(bot)) setStatus(bot, { state: "idle", line: "Stopping…" }); // show it now; the run unwinds a moment later
  denyAll(bot);
  agents.get(bot)?.abort();
  agents.get(bot)?.clearAllQueues();
}
export function resetConversations() {
  agents.clear();
}

// ---- your own bots: rename and delete ----------------------------------------------------------------------------------------------
/** Move a bot's name everywhere (state keys, the agent and its saved history). Only while it is not running a turn. */
function applyRename(from: string, to: string) {
  set((s) => renameState(s, from, to));
  const a = agents.get(from);
  if (a) {
    agents.delete(from);
    agents.set(to, a);
    saveAgent(to, a);
  } else void kvGet<any[]>("agent:" + from).then((h) => h && kvSet("agent:" + to, h));
  void kvDel("agent:" + from);
  stopped.delete(from);
}
/** The user renames one of their bots. Returns an error to show, or null when done. */
export function renameBot(from: string, to: string): string | null {
  if (!customOf(from)) return "Only your own bots can be renamed.";
  if (busy.has(from)) return "Stop it first, or wait until it is done.";
  const name = to.trim(),
    err =
      name === from
        ? null
        : nameError(
            name,
            allBots().filter((n) => n !== from),
          );
  if (err) return err;
  if (name !== from) applyRename(from, name);
  set((s) => ({ custom: s.custom.map((c) => (c.name === name ? { ...c, named: true } : c)) }));
  return null;
}
/** The user deletes one of their bots: it stops, and its chat, memory and saved history go. Its computers are put to sleep, not deleted. */
export async function deleteBot(name: string) {
  if (!customOf(name)) return; // the fixed three can not be deleted
  interrupt(name);
  for (let i = 0; i < 30 && busy.has(name); i++) await new Promise((r) => setTimeout(r, 100)); // let the stopped turn unwind
  pendingName.delete(name);
  for (const v of get().vms)
    if (v.bot === name && v.state === "running") void sleepVm(v.id).catch(() => {});
  set((s) => removeState(s, name));
  agents.delete(name);
  stopped.delete(name);
  await kvDel("agent:" + name);
}

// Pick the team model. Existing agents switch at once (history stays); a running turn finishes on its old model.
export function selectModel(provider: ProviderId | "emulator", id: string) {
  if (provider !== "emulator" && !findModel(provider, id)) return;
  set((x) => ({ settings: { ...x.settings, model: { provider, id } } }));
  for (const a of agents.values()) a.state.model = getModel();
}
/** An OpenRouter account that never bought credit can only run free models, so a team on a paid OpenRouter model moves to the
 *  first free pick. Asks OpenRouter about the key (GET /api/v1/key), straight from this tab. */
export async function preferFreeIfNeeded() {
  const m = get().settings.model;
  const free = freeModels("openrouter");
  if (
    m?.provider !== "openrouter" ||
    !free.length ||
    findModel("openrouter", m.id)?.cost?.input === 0
  )
    return;
  const c = await loadCred("openrouter").catch(() => null);
  if (!c) return;
  const r = await fetch("https://openrouter.ai/api/v1/key", {
    headers: { authorization: "Bearer " + c.secret },
  }).catch(() => null);
  const j: any = r?.ok ? await r.json().catch(() => null) : null;
  if (j?.data?.is_free_tier === true && get().settings.model?.provider === "openrouter")
    selectModel("openrouter", free[0]!.id);
}
// Save a credential for a provider. The first provider connected becomes the team model.
export async function connectProvider(
  provider: ProviderId,
  kind: CredKind,
  secret: string,
  remember = true,
) {
  await saveCred(provider, kind, secret, remember);
  set((x) => ({ creds: { ...x.creds, [provider]: kind } }));
  reconcileModel();
  for (const a of agents.values()) a.state.model = getModel();
  if (provider === "openrouter") void preferFreeIfNeeded();
}
// Disconnect one provider. If the team model uses it: stop whatever is running (bots, then their computers) first, keep every
// chat on screen, and move to another connected provider's default model (or none).
export async function disconnectProvider(provider: ProviderId) {
  if (get().settings.model?.provider === provider) {
    for (const b of allBots()) if (busy.has(b)) interrupt(b);
    await Promise.all(
      get()
        .vms.filter((v) => v.state === "running")
        .map((v) => sleepVm(v.id).catch(() => {})),
    );
  }
  await deleteCred(provider);
  set((x) => {
    const creds = { ...x.creds };
    delete creds[provider];
    return { creds };
  });
  reconcileModel();
  for (const a of agents.values()) a.state.model = getModel();
}
export const feedOf = (bot: string): FeedItem[] => get().feeds[bot] ?? [];
