import React from "react";
import { createRoot } from "react-dom/client";
import { App, applyTheme } from "./ui/shell";
import { get, load, set, allBots, type Status } from "./store";
import { loadConfig, refreshBoat, restoreBoat, useOwnerDev } from "./auth";
import { saveSecret } from "./keys";
import { listCreds } from "./keys";
import { reconcileModel } from "./model";
import { probe } from "./probe";
import { restoreGithub } from "./github";
import { isStaleChunk, offerReload } from "./stale";
import { adopt, startIdleWatcher, stopAllOnClose } from "./computer";
import { taglineOf } from "./bots";
import { preferFreeIfNeeded, promptFor, submit, toolsFor } from "./runtime";
import { gate } from "./perms";

const showErr = (m: any) => {
  const p = document.createElement("pre");
  p.style.cssText = "padding:12px;white-space:pre-wrap;color:#f77";
  p.textContent = "tablins error: " + String(m?.stack ?? m?.message ?? m).slice(0, 900);
  // SAFETY: Element.append takes nodes; bun-types shadows the DOM signature.
  (document.body as any).append(p);
};
addEventListener("error", (e: any) => {
  if (/ResizeObserver loop/.test(String(e.message ?? ""))) return;
  if (isStaleChunk(e.error ?? e.message)) return offerReload();
  showErr(e.error ?? e.message);
});
addEventListener("unhandledrejection", (e: any) => {
  if (isStaleChunk(e.reason)) return offerReload();
  showErr(e.reason);
});
try {
  applyTheme(localStorage.getItem("tablins.theme") ?? "system");
} catch {}

async function init() {
  await load();
  await loadConfig();
  await restoreBoat();
  await restoreGithub().catch(() => {});
  set({ creds: await listCreds().catch(() => ({})) });
  reconcileModel();
  void preferFreeIfNeeded();
  // Owner dev mode is only offered by the local dev Worker; remember the choice on this device.
  try {
    if (get().config?.ownerDev && localStorage.getItem("tablins.owner") === "1") useOwnerDev();
  } catch {}
  // Without a key a returning user still sees their chats; the composer asks for a key.
  if (get().onboarded)
    set({
      status: Object.fromEntries(
        allBots().map((b) => [b, { state: "idle", line: taglineOf(b) } satisfies Status]),
      ),
    });
  startIdleWatcher();
  await adopt();
}
void init();
addEventListener("pagehide", () => stopAllOnClose());
// SAFETY: window has no `tb`; this assigns the dev/test hooks.
(window as any).tb = {
  get,
  set,
  submit,
  gate,
  probe,
  toolsFor,
  promptFor,
  boat: { refreshBoat, restoreBoat, saveSecret },
};

type BoundaryState = { e: any };
class Boundary extends React.Component<{ children: any }, BoundaryState> {
  state: BoundaryState = { e: null };
  static getDerivedStateFromError(e: any) {
    return { e };
  }
  render() {
    return this.state.e ? (
      <pre style={{ padding: 16, whiteSpace: "pre-wrap" }}>
        tablins hit an error: {String(this.state.e?.stack ?? this.state.e).slice(0, 800)}
      </pre>
    ) : (
      this.props.children
    );
  }
}
createRoot(document.getElementById("root")!).render(
  <Boundary>
    <React.Suspense fallback={<p style={{ padding: 16 }}>Loading…</p>}>
      <App />
    </React.Suspense>
  </Boundary>,
);
