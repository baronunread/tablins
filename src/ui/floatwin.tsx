// The floating preview of a live computer, modelled on T3 Code's preview mini player: just the picture with rounded corners, a
// small toolbar on hover, 320 px wide by default at the bottom right and clear of the message box. Drag it by the toolbar,
// resize it from its corner; "big" fills the app. Position and size are remembered on this device.
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

type Geo = { x: number; y: number; w: number };
const KEY = "tablins.preview";
const GAP = 12,
  MIN_W = 240,
  DEFAULT_W = 320;
const heightOf = (w: number) => Math.round((w * 9) / 16); // the desktop streams at 16:9
/** The message box, which the preview never covers when it can avoid it. */
const composerTop = () =>
  document.querySelector<HTMLElement>(".comp")?.getBoundingClientRect().top ?? innerHeight;
function clamp(g: Geo): Geo {
  const w = Math.min(Math.max(g.w, MIN_W), innerWidth - GAP * 2);
  return {
    w,
    x: Math.min(Math.max(g.x, GAP), innerWidth - w - GAP),
    y: Math.min(Math.max(g.y, GAP), Math.max(GAP, innerHeight - heightOf(w) - GAP)),
  };
}
const saved = (): Geo | null => {
  try {
    const g = JSON.parse(localStorage.getItem(KEY) || "null");
    return g?.w ? clamp(g) : null;
  } catch {
    return null;
  }
};
/** Bottom right, just above the message box. */
function placed(): Geo {
  const w = Math.min(DEFAULT_W, innerWidth - GAP * 2);
  return clamp({ w, x: innerWidth - w - GAP, y: composerTop() - heightOf(w) - GAP });
}
let host: HTMLDivElement | null = null;
const layer = () => {
  if (!host) {
    host = document.createElement("div");
    host.className = "floatlayer";
    // SAFETY: Element.append takes nodes; bun-types shadows the DOM signature.
    (document.body as any).append(host);
  }
  return host;
};

export function FloatWin({
  mode,
  label,
  children,
}: {
  mode: "open" | "max";
  label: string;
  children: React.ReactNode;
}) {
  const [g, setG] = useState<Geo>(() => saved() ?? placed());
  // The message box may not be laid out yet on the first render: place the preview again once it is (unless the user moved it).
  const moved = useRef(!!saved());
  useEffect(() => {
    if (moved.current) return;
    const r = requestAnimationFrame(() => setG(placed()));
    return () => cancelAnimationFrame(r);
  }, []);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ kind: "move" | "size"; sx: number; sy: number; g: Geo } | null>(null);
  useEffect(() => {
    const onResize = () => setG((x) => clamp(x));
    addEventListener("resize", onResize);
    return () => removeEventListener("resize", onResize);
  }, []);
  useLayoutEffect(() => {
    if (moved.current)
      try {
        localStorage.setItem(KEY, JSON.stringify(g));
      } catch {}
  }, [g]);
  const onDown = (e: React.PointerEvent) => {
    if (mode === "max") return;
    const t = e.target;
    if (!(t instanceof Element)) return;
    const kind = t.closest(".fw-grip")
      ? "size"
      : t.closest(".fw-pill") && !t.closest("button")
        ? "move"
        : null;
    if (!kind) return;
    e.preventDefault();
    drag.current = { kind, sx: e.clientX, sy: e.clientY, g };
    moved.current = true;
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.sx,
      dy = e.clientY - d.sy;
    // The size grip is the bottom-left corner: dragging it left makes the preview wider and keeps the right edge put.
    setG(
      clamp(
        d.kind === "move"
          ? { ...d.g, x: d.g.x + dx, y: d.g.y + dy }
          : { ...d.g, x: d.g.x + dx, w: d.g.w - dx },
      ),
    );
  };
  const onUp = () => {
    drag.current = null;
    setDragging(false);
  };
  const style: React.CSSProperties =
    mode === "max" ? {} : { left: g.x, top: g.y, width: g.w, height: heightOf(g.w) };
  return createPortal(
    <div
      className={"floatwin " + mode + (dragging ? " dragging" : "")}
      style={style}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      role="region"
      aria-label={label}
    >
      {children}
      {mode === "open" && <span className="fw-grip" aria-hidden="true" />}
    </div>,
    layer(),
  );
}
