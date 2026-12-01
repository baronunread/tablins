// The model the team uses: any provider in providers.ts, called straight from this tab with the user's own credential.
// Dev only: provider "emulator" points an Anthropic model at emulate's AI service through our dev server (/ai).
import { get, set, isEmulator } from "./store";
import { loadCred } from "./keys";
import {
  PROVIDERS,
  defaultModel,
  findModel,
  models,
  shortName,
  type ProviderId,
} from "./providers";
export { models };

const emuBase = () =>
  (findModel("anthropic", "claude-sonnet-4-6") ??
    findModel("anthropic", defaultModel("anthropic")))!;
export function getModel(): any {
  const m = get().settings.model;
  if (!m || m.provider === "emulator") return { ...emuBase(), baseUrl: location.origin + "/ai" };
  return findModel(m.provider, m.id) ?? findModel(m.provider, defaultModel(m.provider));
}
export async function getApiKey(): Promise<string | undefined> {
  const m = get().settings.model;
  if (!m) return undefined;
  if (m.provider === "emulator") return "dev-emulator-key";
  const c = await loadCred(m.provider).catch(() => null);
  if (!c) return undefined;
  return c.kind === "key" ? c.secret : undefined;
}
/** "Claude Sonnet 5.5", or the dev label. */
export const modelName = () =>
  isEmulator(get()) ? "Dev emulator" : getModel() ? shortName(getModel()) : "No model";

/** Make the chosen model valid: its provider connected and its id known; else the first connected provider's default, else none. */
export function reconcileModel() {
  const s = get();
  const cur = s.settings.model;
  let next = cur;
  if (cur?.provider === "emulator") {
    if (!s.config?.devModel) next = null;
  } else {
    if (cur && !s.creds[cur.provider]) next = null;
    // "~vendor/x-latest" ids were OpenRouter aliases picked before 2026-11-30; they read as "Latest", so move to a named model.
    else if (cur && (!findModel(cur.provider, cur.id) || cur.id.startsWith("~")))
      next = { provider: cur.provider, id: defaultModel(cur.provider) };
    if (!next) {
      const p = PROVIDERS.find((x) => s.creds[x.id]);
      next = p ? { provider: p.id as ProviderId, id: defaultModel(p.id) } : null;
    }
  }
  if (next?.provider !== cur?.provider || next?.id !== cur?.id)
    set((x) => ({ settings: { ...x.settings, model: next } }));
}
