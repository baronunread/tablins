// Emulates Cloudflare's Web Search API: POST /client/v4/accounts/:id/ai/websearch/
// Request (REST): { query (1..1024), provider: ceramic|exa|linkup (default ceramic), limit 1..10 (default 10), byokAlias?, options: { gateway: { id } } }
// Response: { items: [{ url, title, description }], metadata: { query, requestId, latencyMs } }
// The Workers binding env.AI.websearch({ gatewayId, query, provider, limit }) returns a Response with the same body.
// Errors use Cloudflare's API envelope { success: false, errors: [{ code, message }], messages: [], result: null }
// (the exact error codes are approximated; the docs page does not list them).
import { defineEmulator } from "emulate";
import { DOCS } from "./corpus.ts";

const PROVIDERS = ["ceramic", "exa", "linkup"];
const TOKEN = /^Bearer \S{8,}$/;
const tokens = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 1);

export default defineEmulator({
  name: "cf-websearch",
  state: () => ({ n: 0, calls: [] as { query: string; provider: string; limit: number }[] }),
  setup({ app, state }) {
    const err = (c: any, status: number, code: number, message: string) =>
      c.json({ success: false, errors: [{ code, message }], messages: [], result: null }, status);
    const handler = async (c: any) => {
      if (!TOKEN.test(c.req.header("authorization") ?? "")) return err(c, 401, 10000, "Authentication error");
      let b: any;
      try { b = await c.req.json(); } catch { return err(c, 400, 10001, "Invalid JSON body"); }
      const query = typeof b?.query === "string" ? b.query : "";
      if (query.length < 1 || query.length > 1024) return err(c, 400, 10001, "query: must be between 1 and 1024 characters");
      const provider = b.provider ?? "ceramic";
      if (!PROVIDERS.includes(provider)) return err(c, 400, 10001, `provider: must be one of ${PROVIDERS.join(", ")}`);
      const limit = b.limit ?? 10;
      if (!Number.isInteger(limit) || limit < 1 || limit > 10) return err(c, 400, 10001, "limit: must be an integer between 1 and 10");
      if (b.byokAlias !== undefined && !/^[A-Za-z0-9_-]{1,64}$/.test(String(b.byokAlias))) return err(c, 400, 10001, "byokAlias: invalid alias");
      if (b.byokAlias && b.byokAlias !== "default") return err(c, 400, 10002, `No provider key with alias "${b.byokAlias}" is configured on the gateway`);
      if (!b.options?.gateway?.id && c.req.param("id") === "") return err(c, 400, 10001, "options.gateway.id is required");
      state.n += 1;
      state.calls.push({ query, provider, limit });
      const q = new Set(tokens(query));
      const scored = DOCS.map((d, i) => ({ d, i, s: d.keywords.filter((k) => q.has(k)).length * 2 + tokens(d.title + " " + d.description).filter((t) => q.has(t)).length }))
        .sort((a, z) => z.s - a.s || a.i - z.i); // deterministic: score, then seed order
      const hits = scored.filter((x) => x.s > 0);
      const items = (hits.length ? hits : scored).slice(0, limit).map(({ d }) => ({ url: d.url, title: d.title, description: d.description }));
      return c.json({ items, metadata: { query, requestId: `req_${String(state.n).padStart(6, "0")}`, latencyMs: 120 + (query.length % 7) * 10 } });
    };
    app.post("/client/v4/accounts/:id/ai/websearch/", handler);
    app.post("/client/v4/accounts/:id/ai/websearch", handler);
  },
});
