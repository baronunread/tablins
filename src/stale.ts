// A tab opened before the latest deploy asks for code chunks that no longer exist. Spot that failure and offer a reload
// (chats are saved in this browser, so nothing is lost) instead of showing a cryptic error.
import { z } from "zod";

const Thrown = z.union([z.string(), z.object({ message: z.string() }).transform((e) => e.message)]);

export const isStaleChunk = (m: string | Error | null | undefined) =>
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk .* failed/i.test(
    Thrown.catch("").parse(m),
  );
let shown = false;
export function offerReload() {
  if (shown) return;
  shown = true;
  const bar = document.createElement("div");
  bar.className = "stale";
  bar.setAttribute("role", "alert");
  const t = document.createElement("span");
  t.textContent =
    "tablins was updated while this tab was open. Reload to continue; your chats stay.";
  const b = document.createElement("button");
  b.className = "btn sm pri";
  b.textContent = "Reload";
  b.onclick = () => location.reload();
  // SAFETY: Element.append takes nodes; bun-types shadows the DOM signature.
  (bar as any).append(t, b);
  // SAFETY: as above.
  (document.body as any).append(bar);
}
