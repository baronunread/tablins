import React from "react";
import { createRoot } from "react-dom/client";
import { App, applyTheme } from "./ui/shell";
import { get, load, set, BOTS } from "./store";
import { loadConfig, useOwnerDev } from "./auth";
import { loadKey } from "./keys";
import { adopt, startIdleWatcher, stopAllOnClose } from "./computer";
import { BOT_DEFS } from "./bots";
import { submit } from "./runtime";

try { applyTheme(localStorage.getItem("tabots.theme") ?? "system"); } catch {}

async function init() {
  await load();
  await loadConfig();
  const hasKey = !!(await loadKey("anthropic").catch(() => null));
  const mode = get().settings.mode;
  set((s) => ({ hasKey, settings: { ...s.settings, mode: hasKey ? "anthropic" : mode === "emulator" ? "emulator" : "none" } }));
  // Owner dev mode is only offered by the local dev Worker; remember the choice on this device.
  try { if (get().config?.ownerDev && localStorage.getItem("tabots.owner") === "1") useOwnerDev(); } catch {}
  if (get().onboarded && (hasKey || get().settings.mode === "emulator")) set({ status: Object.fromEntries(BOTS.map((b) => [b, { state: "idle", line: BOT_DEFS[b]!.tagline }])) as any });
  else set({ onboarded: false });
  startIdleWatcher();
  await adopt();
}
void init();
addEventListener("pagehide", () => stopAllOnClose());
(window as any).tb = { get, submit };

createRoot(document.getElementById("root")!).render(<App />);
