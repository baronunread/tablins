// Dev helper: talks to boat with the owner key from ../secrets/boat-api.env. Never prints the key or tokens.
import { readFileSync } from "node:fs";
const ENV = readFileSync(new URL("../../secrets/boat-api.env", import.meta.url), "utf8");
export const KEY = /BOAT_API_KEY=(\S+)/.exec(ENV)![1]!.replace(/^["']|["']$/g, "");
export const BASE = "https://boat.dev/api/v1";
export const LABEL = "tablins-dev";
export const redact = (s: string) =>
  s.replace(/(boat|boatrt|sbk|sproutboat)_[A-Za-z0-9_-]{6,}/g, "$1_REDACTED").replace(/(_token=|#token=)[^&"'\s]+/g, "$1REDACTED").replace(/("(?:desktopUrl|url)"\s*:\s*")[^"]*(")/g, "$1REDACTED$2");
export const log = (...a: unknown[]) => console.log(redact(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")));
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function boat(method: string, path: string, body?: unknown, extra: Record<string, string> = {}) {
  const res = await fetch(BASE + path, { method, headers: { authorization: "Bearer " + KEY, ...(body !== undefined ? { "content-type": "application/json" } : {}), ...extra }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text(); let data: any = text; try { data = JSON.parse(text); } catch {}
  return { status: res.status, data };
}
