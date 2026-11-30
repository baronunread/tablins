// Runs the bots: one Pi Agent per bot, in this page. Turns the agent's events into the chat feed, status line and spend.
import { Agent } from "@earendil-works/pi-agent-core";
import { models, getModel, getApiKey } from "./model";
import { BOT_DEFS, botNames, mentionOf } from "./bots";
import { catalogPrompt, showUiSchema } from "./jr";
import { computerTool, limits, text, fail } from "./computer";
import { gate, denyAll, Denied } from "./perms";
import { webTools } from "./webtools";
import { botTools, addRoutine } from "./vm";
import { get, set, pushFeed, patchFeed, setStatus, addSpend, type FeedItem } from "./store";
import { kvGet, kvSet } from "./db";

const agents = new Map<string, Agent>();
const busy = new Set<string>();
export const isBusy = (bot: string) => busy.has(bot);

// ---- tools -----------------------------------------------------------------------------------------------------------
const wrap = (bot: string, perm: "files" | "shell", tool: any, bg: boolean) => ({
  ...tool,
  async execute(id: string, a: any, signal?: AbortSignal) {
    try {
      await gate(bot, perm, perm === "files" ? "Edit files?" : "Run a command?", `${tool.label}: ${String(a?.path ?? a?.command ?? "").slice(0, 120)}`, { background: bg });
      setStatus(bot, { state: "working", line: perm === "files" ? "Editing files…" : "Running a command…" });
      return await tool.execute(id, a, signal);
    } catch (e: any) { return fail(String(e?.message ?? e)); }
  },
});

export function toolsFor(bot: string, bg = false): any[] {
  const lin = botTools(bot) as any;
  const web = webTools() as any;
  const webWrapped = (t: any) => ({ ...t, async execute(id: string, a: any, s?: AbortSignal) {
    try { await gate(bot, "web", "Read the web?", String(a?.query ?? a?.url ?? ""), { background: bg }); setStatus(bot, { state: "working", line: t.name === "web_search" ? "Searching the web…" : "Reading a page…" }); return await t.execute(id, a, s); } catch (e: any) { return fail(String(e?.message ?? e)); }
  } });
  const handoff = {
    name: "handoff", label: "Hand off", description: "Give a task to a teammate and wait for their reply. to is Builder or Scout.",
    parameters: { type: "object", properties: { to: { type: "string", enum: ["Builder", "Scout"] }, task: { type: "string" } }, required: ["to", "task"] },
    executionMode: "sequential",
    async execute(_id: string, a: { to: string; task: string }, signal?: AbortSignal) {
      try {
        if (!botNames.includes(a.to) || a.to === bot) return fail("Unknown teammate.");
        await gate(bot, "bots", `Message ${a.to}?`, a.task, { background: bg });
        const note = { kind: "handoff" as const, from: bot, to: a.to, task: a.task };
        pushFeed(bot, note); pushFeed(a.to, note);
        setStatus(bot, { state: "idle", line: `Waiting on ${a.to}` });
        const reply = await send(a.to, `[from ${bot}] ${a.task}`, { from: bot, signal });
        return text(`${a.to} replied: ${reply || "(no text)"}`);
      } catch (e: any) { return fail(String(e?.message ?? e)); }
    },
  };
  const checkLimits = {
    name: "check_limits", label: "Check limits", description: "How many computers the user's boat account can run at once, and how many are free right now.",
    parameters: { type: "object", properties: {} }, executionMode: "sequential",
    async execute() {
      const l = await limits();
      if (!l.ok) return fail(l.error);
      const free = Math.max(0, l.max - l.active);
      return text(`boat account: ${l.tier}. ${l.max} computers at once, ${l.active} running, ${free} free. ${l.line}`, { max: l.max, free });
    },
  };
  const schedule = {
    name: "schedule_routine", label: "Schedule routine", description: "Wake a bot on a cron schedule (5 fields, e.g. '0 8 * * 1'). Runs only while this tab is open, and read-only.",
    parameters: { type: "object", properties: { bot: { type: "string" }, cron: { type: "string" }, task: { type: "string" } }, required: ["bot", "cron", "task"] }, executionMode: "sequential",
    async execute(_id: string, a: { bot: string; cron: string; task: string }) {
      try {
        if (!botNames.includes(a.bot) || !/^(\S+\s+){4}\S+$/.test(a.cron)) return fail("Bad bot or cron expression.");
        await gate(bot, "schedule", "Schedule a routine?", `${a.bot}: ${a.task} (${a.cron}). Only runs while this tab is open.`, { background: bg });
        await addRoutine({ bot: a.bot, cron: a.cron, task: a.task }, (b, t) => void send(b, `[routine] ${t}`, { background: true }));
        return text("Scheduled. It runs while this tab is open.");
      } catch (e: any) { return fail(String(e?.message ?? e)); }
    },
  };
  const showUi = { name: "show_ui", label: "Show UI", description: "Render a small UI card for the user. Input is a json-render spec.", parameters: showUiSchema(), executionMode: "sequential", async execute() { return text("ui shown"); } };
  const files = [wrap(bot, "files", lin.read_file, bg), wrap(bot, "files", lin.write_file, bg)];
  switch (bot) {
    case "Chief of Staff": return [...files, handoff, checkLimits, schedule];
    case "Builder": return [computerTool(bot, { background: bg }), ...files];
    default: return [webWrapped(web.web_search), webWrapped(web.read_page), computerTool(bot, { background: bg }), ...files, showUi];
  }
}

// ---- one agent per bot ------------------------------------------------------------------------------------------------
async function agentFor(bot: string): Promise<Agent> {
  let a = agents.get(bot);
  if (a) return a;
  const def = BOT_DEFS[bot]!;
  const system = def.system + (bot === "Scout" ? "\n\n" + catalogPrompt() : "");
  a = new Agent({
    initialState: { systemPrompt: system, model: getModel(), tools: toolsFor(bot) },
    streamFn: models.streamSimple.bind(models),
    getApiKey: () => getApiKey(),
    toolExecution: "sequential",
  } as any);
  const saved = await kvGet<any[]>("agent:" + bot);
  if (saved?.length) a.state.messages = saved as any;
  agents.set(bot, a);
  return a;
}
export function dropAgents() { agents.clear(); }

const saveAgent = (bot: string, a: Agent) => {
  // Screenshots are shown in the chat; keep them out of the saved model context.
  const msgs = a.state.messages.map((m: any) => (m.role === "toolResult" ? { ...m, content: (m.content ?? []).filter((c: any) => c.type !== "image") } : m));
  void kvSet("agent:" + bot, msgs.slice(-60));
};

export async function send(bot: string, textIn: string, o: { from?: string; signal?: AbortSignal; background?: boolean } = {}): Promise<string> {
  if (busy.has(bot)) {
    // A message to a busy bot is queued as a follow-up; the running turn picks it up.
    const a = await agentFor(bot);
    a.followUp({ role: "user", content: textIn, timestamp: Date.now() } as any);
    if (!o.from) pushFeed(bot, { kind: "user", text: textIn });
    return "";
  }
  // One scenario at a time: the dev AI emulator's rule budgets restart when nothing is running.
  if (get().settings.mode === "emulator" && busy.size === 0 && !o.from && !o.background) await fetch("/ai/_ai/reset", { method: "POST" }).catch(() => {});
  busy.add(bot);
  const a = await agentFor(bot);
  if (o.background) a.state.tools = toolsFor(bot, true);
  else a.state.tools = toolsFor(bot, false);
  if (!o.from && !o.background) pushFeed(bot, { kind: "user", text: textIn });
  let stepsId: string | null = null, steps: string[] = [], textId: string | null = null, buf = "", uiId: string | null = null, final = "";
  setStatus(bot, { state: "thinking", line: "Thinking…" });
  const unsub = a.subscribe((e: any) => {
    switch (e.type) {
      case "turn_start": setStatus(bot, { state: "thinking", line: "Thinking…" }); textId = null; buf = ""; break;
      case "message_update": {
        const ev = e.assistantMessageEvent;
        if (ev?.type === "text_delta") {
          buf += ev.delta;
          if (!textId) textId = pushFeed(bot, { kind: "text", text: buf, streaming: true });
          else patchFeed(bot, textId, { text: buf });
        }
        const tc = e.message?.content?.find?.((c: any) => c.type === "toolCall" && c.name === "show_ui");
        if (tc?.arguments?.elements) { if (!uiId) uiId = pushFeed(bot, { kind: "ui", spec: tc.arguments }); else patchFeed(bot, uiId, { spec: tc.arguments }); }
        break;
      }
      case "message_end": {
        const m = e.message;
        if (m?.role === "assistant") {
          if (textId) { patchFeed(bot, textId, { streaming: false }); final = buf; }
          const u = m.usage; if (u) addSpend(bot, Number(u.cost?.total ?? 0), Number(u.input ?? 0), Number(u.output ?? 0));
          if (m.stopReason === "error" && m.errorMessage) pushFeed(bot, { kind: "note", text: "Model error: " + String(m.errorMessage).slice(0, 240) });
          stepsId = null; steps = [];
        }
        break;
      }
      case "tool_execution_start": {
        if (e.toolName === "show_ui") break;
        const label = stepLabel(e.toolName, e.args);
        steps.push(label);
        if (!stepsId) stepsId = pushFeed(bot, { kind: "steps", text: steps.join(" · ") }); else patchFeed(bot, stepsId, { text: steps.join(" · ") });
        break;
      }
      case "tool_execution_end":
        if (e.isError && stepsId && e.toolName !== "show_ui") { steps[steps.length - 1] += " (failed)"; patchFeed(bot, stepsId, { text: steps.join(" · ") }); }
        break;
    }
  });
  const onAbort = () => a.abort();
  o.signal?.addEventListener("abort", onAbort);
  try {
    await a.prompt(textIn);
    await a.waitForIdle();
    saveAgent(bot, a);
    setStatus(bot, { state: "idle", line: final ? "Done" : "Idle" });
    return final;
  } catch (e: any) {
    if (!(e instanceof Denied)) pushFeed(bot, { kind: "note", text: String(e?.message ?? e).slice(0, 240) });
    setStatus(bot, { state: "error", line: "Stopped" });
    return "";
  } finally {
    unsub(); o.signal?.removeEventListener("abort", onAbort);
    busy.delete(bot);
    if (get().status[bot].state === "thinking" || get().status[bot].state === "working") setStatus(bot, { state: "idle", line: "Idle" });
  }
}

function stepLabel(tool: string, a: any): string {
  switch (tool) {
    case "computer": return ({ create: "started a computer", exec: "ran a command", desktop: "opened the desktop", host: "published a link", read_image: "pulled a screenshot", limits: "checked limits", stop: "put it to sleep", resume: "woke it up", delete: "deleted a computer", fork_styles: "copied the computer" } as any)[a?.action] ?? "used the computer";
    case "write_file": return `wrote ${String(a?.path ?? "a file")}`;
    case "read_file": return `read ${String(a?.path ?? "a file")}`;
    case "web_search": return `searched "${String(a?.query ?? "").slice(0, 40)}"`;
    case "read_page": return "read a page";
    case "handoff": return `handed off to ${a?.to}`;
    case "check_limits": return "checked limits";
    case "schedule_routine": return "scheduled a routine";
    default: return tool;
  }
}

// User entry point: "@Builder do X" goes to Builder from any chat.
export function submit(currentBot: string, input: string) {
  const to = mentionOf(input) ?? currentBot;
  const clean = to !== currentBot ? input.replace(/@(chief of staff|chief|builder|scout)\b\s*/i, "") : input;
  if (to !== currentBot) set({ selected: to });
  void send(to, clean);
}
export function interrupt(bot: string) {
  denyAll(bot);
  agents.get(bot)?.abort();
  agents.get(bot)?.clearAllQueues();
}
export function resetConversations() { agents.clear(); }
export const feedOf = (bot: string): FeedItem[] => get().feeds[bot] ?? [];
