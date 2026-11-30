// Model providers the bots can use, all called straight from this tab with the user's own credential.
// Only providers whose APIs allow browser requests (CORS) are here: checked from the deployed origin on 2026-11-30.
// Google Gemini, Fireworks, Moonshot and Z.ai block browsers; reach them through OpenRouter.
import { createModels, type Model, type Api } from "@earendil-works/pi-ai";
import { anthropicProvider } from "@earendil-works/pi-ai/providers/anthropic";
import { deepseekProvider } from "@earendil-works/pi-ai/providers/deepseek";
import { groqProvider } from "@earendil-works/pi-ai/providers/groq";
import { mistralProvider } from "@earendil-works/pi-ai/providers/mistral";
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
import { openrouterProvider } from "@earendil-works/pi-ai/providers/openrouter";
import { xaiProvider } from "@earendil-works/pi-ai/providers/xai";

export const models = createModels();
for (const p of [openaiProvider(), anthropicProvider(), openrouterProvider(), xaiProvider(), groqProvider(), mistralProvider(), deepseekProvider()]) models.setProvider(p);

export type ProviderId = "openai" | "anthropic" | "openrouter" | "xai" | "groq" | "mistral" | "deepseek";
/** How a provider can be connected. "openrouter" is a browser sign-in; "key" is a pasted API key.
 *  No ChatGPT-plan sign-in: OpenAI only offers it to local apps (loopback redirect) and to approved partner websites. */
export type AuthKind = "key" | "openrouter";

export type ProviderDef = {
  id: ProviderId;
  name: string;
  blurb: string;
  auth: AuthKind[];
  keyPrefix?: string; // a light format check, never a validity check
  keyUrl: string; // where to create a key
  /** A short list worth picking from; the first is the default. Everything else is behind "All models". */
  picks: string[];
};

export const PROVIDERS: ProviderDef[] = [
  { id: "openai", name: "OpenAI", blurb: "GPT models with an OpenAI API key.", auth: ["key"], keyPrefix: "sk-", keyUrl: "https://platform.openai.com/api-keys", picks: ["gpt-6.2-sol", "gpt-6.1-terra", "gpt-6-luna", "gpt-5.4-mini"] },
  { id: "openrouter", name: "OpenRouter", blurb: "One account for hundreds of models, including GPT, Gemini and Claude.", auth: ["openrouter", "key"], keyPrefix: "sk-or-", keyUrl: "https://openrouter.ai/keys", picks: ["~anthropic/claude-sonnet-latest", "~google/gemini-flash-latest", "~deepseek/deepseek-pro-latest", "~anthropic/claude-haiku-latest"] },
  { id: "anthropic", name: "Anthropic", blurb: "Claude models with an Anthropic API key.", auth: ["key"], keyPrefix: "sk-ant-", keyUrl: "https://console.anthropic.com/settings/keys", picks: ["claude-sonnet-5-5", "claude-haiku-5-5", "claude-opus-5-5"] },
  { id: "xai", name: "xAI", blurb: "Grok models.", auth: ["key"], keyPrefix: "xai-", keyUrl: "https://console.x.ai", picks: ["grok-4.7", "grok-4.3"] },
  { id: "groq", name: "Groq", blurb: "Open models, very fast.", auth: ["key"], keyPrefix: "gsk_", keyUrl: "https://console.groq.com/keys", picks: ["openai/gpt-oss-120b", "qwen/qwen3.8-27b"] },
  { id: "mistral", name: "Mistral", blurb: "Mistral's own models, hosted in the EU.", auth: ["key"], keyUrl: "https://console.mistral.ai/api-keys", picks: ["mistral-large-latest", "mistral-medium-latest", "mistral-small-latest"] },
  { id: "deepseek", name: "DeepSeek", blurb: "DeepSeek's models, low prices.", auth: ["key"], keyPrefix: "sk-", keyUrl: "https://platform.deepseek.com/api_keys", picks: ["deepseek-v4-pro", "deepseek-flash"] },
];
export const providerDef = (id: string) => PROVIDERS.find((p) => p.id === id);

/** Chat models a provider offers (classifiers and image models are left out). */
export function chatModels(id: ProviderId): Model<Api>[] {
  return (models.getModels(id) as Model<Api>[]).filter((m: any) => !m.type || m.type === "chat");
}
export function pickModels(id: ProviderId): Model<Api>[] {
  const all = chatModels(id);
  const picked = providerDef(id)!.picks.map((p) => all.find((m) => m.id === p)).filter(Boolean) as Model<Api>[];
  return picked.length ? picked : all.slice(0, 4);
}
export const defaultModel = (id: ProviderId) => pickModels(id)[0]?.id ?? chatModels(id)[0]?.id ?? "";
// OpenRouter serves its Claude models over Anthropic's Messages API, and its CORS preflight rejects the Anthropic
// headers (anthropic-version, anthropic-dangerous-direct-browser-access), so from a page those calls fail.
// OpenRouter speaks the OpenAI chat format for every model, so send Claude that way too.
const OPENROUTER_V1 = "https://openrouter.ai/api/v1";
function forBrowser(m: Model<Api> | undefined): Model<Api> | undefined {
  if (!m || m.provider !== "openrouter" || m.api !== "anthropic-messages") return m;
  return { ...m, api: "openai-completions", baseUrl: OPENROUTER_V1, compat: { thinkingFormat: "openrouter", supportsStrictMode: true } } as unknown as Model<Api>;
}
export const findModel = (provider: string, id: string) => forBrowser(models.getModel(provider, id) as Model<Api> | undefined);

/** "$2 / $10 per 1M tokens", or "" when unknown. */
export function priceLabel(m: Model<Api>): string {
  const c: any = (m as any).cost;
  if (!c || (c.input == null && c.output == null)) return "";
  const f = (n: number) => (n >= 1 ? "$" + +n.toFixed(2) : "$" + +n.toFixed(3));
  return `${f(c.input)} in · ${f(c.output)} out per 1M tokens`;
}

/** Models to offer, grouped by connected provider: the curated picks, or every chat model when `all`. The selected one is always listed. */
export function modelGroups(creds: Partial<Record<string, unknown>>, all: boolean, selected?: { provider: string; id: string } | null) {
  return PROVIDERS.filter((p) => creds[p.id]).map((p) => {
    let list = all ? chatModels(p.id) : pickModels(p.id);
    if (selected?.provider === p.id && !list.some((m) => m.id === selected.id)) { const m = findModel(p.id, selected.id); if (m) list = [m, ...list]; }
    return { provider: p, models: list };
  });
}
/** "Claude Sonnet 5.5" from OpenRouter's "Anthropic: Claude Sonnet 5.5". */
export const shortName = (m: { name?: string; id: string }) => (m.name ?? m.id).replace(/^[^:]{1,24}:\s*/, "");
