// The saved ChatGPT sign-in: hands out a fresh access token, refreshing (once, shared) when it is within 3 minutes of expiry.
import { loadCred, saveCred } from "./keys";
import { refreshCred, type ChatgptCred } from "./chatgpt";

let inflight: Promise<string> | null = null;
export function freshChatgptToken(): Promise<string> {
  // Three bots can ask at once; a refresh token may rotate, so they must share one refresh.
  return (inflight ??= (async () => {
    try {
      const rec = await loadCred("openai");
      if (!rec || rec.kind !== "chatgpt") throw new Error("ChatGPT is not connected.");
      let c: ChatgptCred = JSON.parse(rec.secret);
      if (Date.now() >= c.expires) { c = await refreshCred(c); await saveCred("openai", "chatgpt", JSON.stringify(c)); }
      return c.access;
    } finally { inflight = null; }
  })());
}
