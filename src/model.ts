// The model: Pi's real Anthropic provider, called straight from the browser with the user's own key.
// Dev only: mode "emulator" points the same provider at emulate's AI service through our dev server (/ai).
import { createModels } from "@earendil-works/pi-ai";
import { anthropicProvider } from "@earendil-works/pi-ai/providers/anthropic";
import { get } from "./store";
import { loadKey } from "./keys";

export const models = createModels();
models.setProvider(anthropicProvider());
const base = models.getModel("anthropic", "claude-sonnet-4-6")!;
export const getModel = () => (get().settings.mode === "emulator" ? ({ ...base, baseUrl: location.origin + "/ai" } as any) : base);
export async function getApiKey(): Promise<string | undefined> {
  if (get().settings.mode === "emulator") return "dev-emulator-key";
  return (await loadKey("anthropic").catch(() => null)) ?? undefined;
}
export const modelName = () => (get().settings.mode === "emulator" ? "dev emulator (emulate AI service)" : "Claude Sonnet 4.6");
