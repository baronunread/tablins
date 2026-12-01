// Dev/test hook (window.tb.probe): one tiny request per provider with a deliberately bogus key, through the same pi-ai registry
// the bots use. A readable HTTP 401/403 means the browser can reach the provider (CORS is fine); a network error means blocked.
import { defaultModel, findModel, models, type ProviderId } from "./providers";

export type ProbeResult = {
  provider: string;
  outcome: "http-error" | "network-error" | "ok";
  status?: number;
  message: string;
};
export async function probe(provider: ProviderId): Promise<ProbeResult> {
  const model = findModel(provider, defaultModel(provider));
  if (!model) return { provider, outcome: "network-error", message: "no such provider" };
  try {
    const r: any = await models
      .streamSimple(
        model,
        { messages: [{ role: "user", content: "hi", timestamp: Date.now() }] } as any,
        { apiKey: "sk-probe-not-a-real-key", maxTokens: 1 } as any,
      )
      .result();
    if (r.stopReason !== "error") return { provider, outcome: "ok", message: "answered" };
    const message = String(r.errorMessage ?? "").slice(0, 300);
    const status = /(?:^|\D)([45]\d\d)(?:\D|$)/.exec(message)?.[1];
    if (status) return { provider, outcome: "http-error", status: +status, message };
    return { provider, outcome: "network-error", message };
  } catch (e: any) {
    return { provider, outcome: "network-error", message: String(e?.message ?? e).slice(0, 300) };
  }
}
