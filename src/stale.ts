// A tab opened before the latest deploy asks for code chunks that no longer exist. Spot that failure and offer a reload
// (chats are saved in this browser, so nothing is lost) instead of showing a cryptic error.
export const isStaleChunk = (m: unknown) =>
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk .* failed/i.test(
    String((m as any)?.message ?? m ?? ""),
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
  (bar as any).append(t, b); // DOM append (bun-types shadows the signature)
  (document.body as any).append(bar);
}
