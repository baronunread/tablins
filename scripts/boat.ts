// Dev helper: talks to boat with your own key (BOAT_API_KEY in the environment or in .dev.vars). Never prints the key or tokens.
const devVars = await Bun.file(new URL("../.dev.vars", import.meta.url))
  .text()
  .catch(() => "");
const fromFile = /^BOAT_API_KEY=(\S+)/m.exec(devVars)?.[1];
export const KEY = (process.env.BOAT_API_KEY ?? fromFile ?? "").replace(/^["']|["']$/g, "");
if (!KEY)
  throw new Error("Set BOAT_API_KEY (or run bun scripts/make-dev-vars.ts with it set) first.");
export const BASE = "https://boat.dev/api/v1";
export const LABEL = "tablins-dev";
export const redact = (s: string) =>
  s
    .replace(/(boat|boatrt|sbk|sproutboat)_[A-Za-z0-9_-]{6,}/g, "$1_REDACTED")
    .replace(/(_token=|#token=)[^&"'\s]+/g, "$1REDACTED")
    .replace(/("(?:desktopUrl|url)"\s*:\s*")[^"]*(")/g, "$1REDACTED$2");
export const log = (...a: unknown[]) =>
  console.log(redact(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")));
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function boat(
  method: string,
  path: string,
  body?: unknown,
  extra: Record<string, string> = {},
) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      authorization: "Bearer " + KEY,
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...extra,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data: any = text;
  try {
    data = JSON.parse(text);
  } catch {}
  return { status: res.status, data };
}
