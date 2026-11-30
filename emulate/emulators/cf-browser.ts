// Emulates Cloudflare Browser Run's /markdown quick action:
//   POST /client/v4/accounts/:id/browser-run/markdown   body { url } or { html }
//   200 { success: true, result: "<markdown>" } plus the header x-browser-ms-used.
// Errors follow the Cloudflare envelope { success: false, errors: [{ code, message }] }. Documented behaviour only:
//   429 "Unable to create new browser: code: 429: message: Browser time limit exceeded for today" (FAQ, Workers Free cap)
//   422 Unprocessable Entity when the page cannot be rendered (crash or a timeout). Error codes inside the envelope are approximated.
import { defineEmulator } from "emulate";
import { DOCS, QUOTA_URL, SLOW_URL } from "./corpus.ts";

const htmlToMd = (html: string) =>
  html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, "")
    .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, "# $1\n\n").replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, "## $1\n\n")
    .replace(/<a [^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, "[$2]($1)").replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, "- $1\n")
    .replace(/<\/(p|div)>/gi, "\n\n").replace(/<[^>]+>/g, "").replace(/\n{3,}/g, "\n\n").trim();

export default defineEmulator({
  name: "cf-browser",
  state: () => ({ reads: [] as string[], msUsed: 0 }),
  setup({ app, state }) {
    const err = (c: any, status: number, code: number, message: string) =>
      c.json({ success: false, errors: [{ code, message }], messages: [], result: null }, status);
    app.post("/client/v4/accounts/:id/browser-run/markdown", async (c) => {
      if (!/^Bearer \S{8,}$/.test(c.req.header("authorization") ?? "")) return err(c, 401, 10000, "Authentication error");
      let b: any;
      try { b = await c.req.json(); } catch { return err(c, 400, 1001, "Invalid JSON body"); }
      const hasUrl = typeof b?.url === "string" && b.url !== "";
      const hasHtml = typeof b?.html === "string";
      if (!hasUrl && !hasHtml) return err(c, 400, 1001, "You must provide either `url` or `html`");
      let md: string;
      if (hasHtml) md = htmlToMd(b.html);
      else {
        let u: URL;
        try { u = new URL(b.url); } catch { return err(c, 400, 1001, "url: Invalid URL"); }
        const norm = u.toString();
        if (norm === QUOTA_URL) return err(c, 429, 429, "Unable to create new browser: code: 429: message: Browser time limit exceeded for today");
        if (norm === SLOW_URL) return err(c, 422, 422, "Unprocessable Entity: navigation timeout of 30000 ms exceeded");
        const d = DOCS.find((x) => x.url === norm);
        if (!d) return err(c, 422, 422, `Unprocessable Entity: the page ${u.host} could not be loaded (net::ERR_NAME_NOT_RESOLVED)`);
        md = d.markdown;
        state.reads.push(norm);
      }
      const ms = 400 + md.length; // deterministic browser time
      state.msUsed += ms;
      c.header("x-browser-ms-used", String(ms));
      return c.json({ success: true, result: md });
    });
  },
});
