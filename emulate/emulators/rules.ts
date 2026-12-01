// Rules for emulate's AI service: the scripted MVP scenario (first match answers; `times` is a budget).
// Rules cannot read earlier tool results, so the model never names an id or a URL: the `computer` tool resolves
// "main" or a style name itself. The page calls POST /_ai/reset once at the start of a scenario.
import { z } from "zod";

type Json = z.infer<ReturnType<typeof z.json>>;
type Rule = {
  id: string;
  match: { textContains: string; hasToolResult: boolean };
  reply: Json[];
  times?: number;
  timing?: Json;
};
export const rules: Rule[] = [];
const add = (r: Rule) => rules.push(r);
const call = (name: string, args: Json) => ({ type: "tool_call", name, arguments: args });
const say = (t: string) => ({ type: "text", text: t });

// ---- 1. Chief of Staff plans, Builder ships ----------------------------------------------------------------------------
const M1 = "bakery landing page";
add({
  id: "cos-1",
  match: { textContains: M1, hasToolResult: false },
  times: 1,
  reply: [
    say(
      "Plan: Builder makes a one-page site for Rosa's bakery on its own computer, then publishes a link. I'll hand it over now. ",
    ),
    call("write_file", {
      path: "plan.md",
      content:
        "# Bakery site\n- Builder: one-page site, warm colours, public link\n- Then: try other styles if you like\n",
    }),
    call("handoff", {
      to: "Builder",
      task: "BUILD-SITE: a one-page site for Rosa's bakery (name, opening hours, three products), published as a public link.",
    }),
  ],
});
add({
  id: "cos-1-done",
  match: { textContains: M1, hasToolResult: true },
  reply: [
    say("The site is live. Want to see a couple of other looks? Use Try styles on the link."),
  ],
});

const B = (
  id: string,
  h: boolean,
  times: number | undefined,
  reply: Json[],
  marker = "BUILD-SITE",
) => {
  const rule: Rule = { id, match: { textContains: marker, hasToolResult: h }, reply };
  if (times) rule.times = times;
  return add(rule);
};
B("b-1", false, 1, [say("Starting a computer. "), call("computer", { action: "create" })]);
B("b-2", true, 1, [call("computer", { action: "desktop" })]);
B("b-3", true, 1, [
  say("Writing the page. "),
  call("computer", {
    action: "exec",
    timeoutSec: 30,
    command:
      'mkdir -p ~/site && cd ~/site && cat > index.html <<\'EOF\'\n<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Rosa\'s Bakery</title><link rel="stylesheet" href="style.css"></head><body><header><h1>Rosa\'s Bakery</h1><p>Bread, buns and cakes, baked before sunrise.</p></header><main><section><h2>Today</h2><ul><li>Sourdough loaf</li><li>Cardamom bun</li><li>Lemon cake</li></ul></section><section><h2>Hours</h2><p>Tue to Sun, 7:00 to 15:00</p></section></main></body></html>\nEOF\ncat > style.css <<\'EOF\'\nbody{margin:0;font:18px/1.6 Georgia,serif;background:#fff7ee;color:#3b2a1d}header{padding:64px 24px;text-align:center;background:#f3d9bd}h1{margin:0;font-size:48px;color:#a4521f}main{max-width:640px;margin:0 auto;padding:24px}h2{color:#a4521f}\nEOF\nls',
  }),
]);
B("b-4", true, 1, [
  call("computer", {
    action: "exec",
    timeoutSec: 30,
    command:
      "cd ~/site && (setsid nohup python3 -m http.server 3000 --bind 0.0.0.0 >/tmp/site.log 2>&1 < /dev/null &) ; sleep 1; curl -s -o /dev/null -w '%{http_code}' http://localhost:3000/",
  }),
]);
B("b-5", true, 1, [
  say("It serves. This link is for Rosa to share, so it will be public. "),
  call("computer", { action: "host", port: 3000, public: true, title: "Rosa's Bakery" }),
]);
B("b-6", true, undefined, [
  say(
    "Done. The site is live at the link above, served from my computer. It sleeps when I'm idle and wakes when I'm needed.",
  ),
]);

// ---- 2. Try styles: Chief of Staff reads the limits, Builder copies the computer -------------------------------------------
const M2 = "Try styles";
add({
  id: "cos-s1",
  match: { textContains: M2, hasToolResult: false },
  times: 1,
  reply: [say("Checking what your boat account allows. "), call("check_limits", {})],
});
add({
  id: "cos-s2",
  match: { textContains: M2, hasToolResult: true },
  times: 1,
  reply: [
    say("Your account runs two computers at once, so two styles it is, not three. "),
    call("handoff", {
      to: "Builder",
      task: "STYLES: make two other looks of the bakery site, Warm and Minimal.",
    }),
  ],
});
add({
  id: "cos-s3",
  match: { textContains: M2, hasToolResult: true },
  reply: [say("Two copies are up. Pick the one you like and I will delete the other.")],
});
const S = (id: string, h: boolean, times: number | undefined, reply: Json[]) =>
  B(id, h, times, reply, "STYLES:");
S("st-1", false, 1, [
  say("Copying my computer. "),
  call("computer", { action: "fork_styles", styles: ["Warm", "Minimal"], port: 3000 }),
]);
S("st-2", true, 1, [
  call("computer", {
    action: "exec",
    target: "Warm",
    timeoutSec: 20,
    command:
      "cd ~/site && cat > style.css <<'EOF'\nbody{margin:0;font:18px/1.6 Georgia,serif;background:#ffe9d1;color:#4a2511}header{padding:72px 24px;text-align:center;background:#e8833a;color:#fff}h1{margin:0;font-size:52px}h2{color:#b8470f}main{max-width:640px;margin:0 auto;padding:24px}\nEOF",
  }),
]);
S("st-3", true, 1, [
  call("computer", {
    action: "exec",
    target: "Minimal",
    timeoutSec: 20,
    command:
      "cd ~/site && cat > style.css <<'EOF'\nbody{margin:0;font:17px/1.7 system-ui,sans-serif;background:#fff;color:#111}header{padding:56px 24px 16px;max-width:640px;margin:0 auto}h1{margin:0;font-size:34px;font-weight:600;letter-spacing:-.02em}header p{color:#666}h2{font-size:14px;text-transform:uppercase;letter-spacing:.08em;color:#888}main{max-width:640px;margin:0 auto;padding:8px 24px}\nEOF",
  }),
]);
S("st-4", true, undefined, [say("Both copies are restyled and live. Pick the one you like.")]);

// ---- 3. Scout: search, read, then a real Chrome on its own computer, a screenshot and findings ----------------------------
const M3 = "research unkernel";
const uiFindings = {
  root: "card",
  elements: {
    card: { type: "Card", props: { title: "What is unkernel?" }, children: ["tbl", "btn"] },
    tbl: {
      type: "Table",
      props: {
        columns: ["Source", "Finding"],
        rows: [
          ["unkernel.dev", "Linux built to WebAssembly, boots in a browser tab in under a second"],
          ["docs.unkernel.dev", "Worker mode with several CPUs needs cross-origin isolation"],
          ["Real Chrome", "Opened the live site and took the screenshot above"],
        ],
      },
      children: [],
    },
    btn: {
      type: "Button",
      props: { label: "Save to team notes" },
      on: {
        press: {
          action: "remember",
          params: { what: "unkernel: Linux in WebAssembly, boots in a tab" },
        },
      },
      children: [],
    },
  },
};
const SC = (id: string, h: boolean, times: number | undefined, reply: Json[], timing?: Json) => {
  const rule: Rule = { id, match: { textContains: M3, hasToolResult: h }, reply };
  if (times) rule.times = times;
  if (timing) rule.timing = timing;
  return add(rule);
};
SC("sc-1", false, 1, [
  say("Searching first. "),
  call("web_search", { query: "unkernel linux webassembly browser", count: 3 }),
]);
SC("sc-2", true, 1, [call("read_page", { url: "https://unkernel.dev/" })]);
SC("sc-3", true, 1, [
  say("The text is not enough for a JavaScript site, so I'll open it in a real Chrome. "),
  call("computer", { action: "create" }),
]);
SC("sc-4", true, 1, [
  call("computer", {
    action: "exec",
    timeoutSec: 120,
    command:
      "command -v agent-browser >/dev/null || (npm i -g agent-browser >/dev/null 2>&1 && agent-browser install >/dev/null 2>&1); agent-browser --version",
  }),
]);
SC("sc-5", true, 1, [
  call("computer", {
    action: "exec",
    timeoutSec: 120,
    command:
      "agent-browser open https://unkernel.dev/ && agent-browser get title && agent-browser screenshot /home/user/shot.png",
  }),
]);
SC("sc-6", true, 1, [call("computer", { action: "read_image", path: "/home/user/shot.png" })]);
SC("sc-7", true, 1, [call("show_ui", uiFindings)], { ttftMs: 30, chunkDelayMs: 40 });
SC("sc-8", true, undefined, [
  say("Done: searched, read the page, opened it in Chrome and posted the findings above."),
]);

// ---- 4. A routine, and the permission-block demo ---------------------------------------------------------------------------
add({
  id: "rt-1",
  match: { textContains: "every Monday", hasToolResult: false },
  times: 1,
  reply: [
    call("schedule_routine", {
      bot: "Scout",
      cron: "0 8 * * 1",
      task: "Check unkernel.dev for news",
    }),
  ],
});
add({
  id: "rt-2",
  match: { textContains: "every Monday", hasToolResult: true },
  reply: [say("Scheduled Scout for Mondays at 8:00. It only runs while this tab is open.")],
});
