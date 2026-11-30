// Pi tools that call our Worker's /api/search and /api/read (same-origin in dev; the real Worker in production).
// The Worker owns the provider keys, the SSRF guard and the daily caps; the page only sees { results } or { markdown }.
const post = async (path: string, body: unknown, signal?: AbortSignal) => {
  const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal });
  let data: any = null;
  try { data = await res.json(); } catch {}
  return { ok: res.ok, status: res.status, data };
};
const text = (t: string, details: any = {}) => ({ content: [{ type: "text" as const, text: t }], details });
const fail = (t: string, details: any = {}) => ({ content: [{ type: "text" as const, text: t }], details, isError: true });

// What the model gets for a failure: the Worker's own message, never the raw upstream body.
const why = (r: { status: number; data: any }) => {
  const d = r.data ?? {};
  if (d.error === "daily_cap") return d.message as string;
  if (d.error === "blocked_url") return "That address is not allowed (private or local).";
  if (d.error === "bad_url" || d.error === "bad_query") return "Bad input: " + d.error;
  if (d.error === "read_failed" || d.error === "search_failed") return `The ${d.error === "read_failed" ? "page could not be read" : "search failed"} (upstream ${d.upstream ?? "error"}). Try another source.`;
  return `Request failed (${r.status}).`;
};

export const webTools = () => ({
  web_search: {
    name: "web_search", label: "Search the web", description: "Search the web. Returns titles, URLs and snippets.",
    parameters: { type: "object", properties: { query: { type: "string" }, count: { type: "number", description: "1 to 10, default 5" } }, required: ["query"] },
    executionMode: "sequential",
    async execute(_id: string, a: { query: string; count?: number }, signal?: AbortSignal) {
      const r = await post("/api/search", { query: a.query, count: a.count }, signal);
      if (!r.ok) return fail(why(r), { status: r.status });
      const lines = (r.data.results as any[]).map((x, i) => `${i + 1}. ${x.title}\n   ${x.url}\n   ${x.snippet}`);
      return text(lines.join("\n") || "No results.", { count: r.data.results.length, ms: r.data.ms, used: r.data.used, cap: r.data.cap });
    },
  },
  read_page: {
    name: "read_page", label: "Read a page", description: "Fetch a web page in a real browser and return it as Markdown (first 6,000 characters).",
    parameters: { type: "object", properties: { url: { type: "string" } }, required: ["url"] },
    executionMode: "sequential",
    async execute(_id: string, a: { url: string }, signal?: AbortSignal) {
      const r = await post("/api/read", { url: a.url }, signal);
      if (!r.ok) return fail(why(r), { status: r.status });
      const md = String(r.data.markdown);
      return text(md.slice(0, 6000) + (md.length > 6000 || r.data.truncated ? "\n\n[truncated]" : ""), { chars: r.data.chars, browserMsUsed: r.data.browserMsUsed, ms: r.data.ms, used: r.data.used, cap: r.data.cap });
    },
  },
});
