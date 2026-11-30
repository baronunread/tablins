// The floating window a live computer's desktop opens in: above the app, draggable by its title bar, resizable from the
// corner, minimised to its title bar, maximised to fill the app. Geometry is remembered on this device. On a phone it is a
// sheet across the top instead (no dragging).
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

type Geo = { x: number; y: number; w: number };
const KEY = "tablins.desk";
const BAR = 52; // the card's title bar plus padding
const MIN_W = 320;
const phone = () => innerWidth < 760;
const heightOf = (w: number) => Math.round(((w - 8) * 10) / 16) + BAR;
function clamp(g: Geo): Geo {
  const w = Math.min(Math.max(g.w, MIN_W), innerWidth - 16);
  const h = heightOf(w);
  return { w, x: Math.min(Math.max(g.x, 8), innerWidth - w - 8), y: Math.min(Math.max(g.y, 8), Math.max(8, innerHeight - h - 8)) };
}
function initial(): Geo {
  try { const g = JSON.parse(localStorage.getItem(KEY) || "null"); if (g?.w) return clamp(g); } catch {}
  const w = Math.min(560, Math.round(innerWidth * 0.42));
  // Bottom right, above the message box.
  return clamp({ w, x: innerWidth - w - 24, y: innerHeight - heightOf(w) - 112 });
}
let host: HTMLDivElement | null = null;
const layer = () => { if (!host) { host = document.createElement("div"); host.className = "floatlayer"; (document.body as any).append(host); } return host; };

export function FloatWin({ mode, children }: { mode: "open" | "min" | "max"; children: React.ReactNode }) {
  const [g, setG] = useState<Geo>(initial);
  const drag = useRef<{ kind: "move" | "size"; sx: number; sy: number; g: Geo } | null>(null);
  const [small, setSmall] = useState(phone());
  useEffect(() => {
    const onResize = () => { setSmall(phone()); setG((x) => clamp(x)); };
    addEventListener("resize", onResize);
    return () => removeEventListener("resize", onResize);
  }, []);
  useLayoutEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(g)); } catch {} }, [g]);
  const onDown = (e: React.PointerEvent) => {
    if (small || mode === "max") return;
    const t = e.target as HTMLElement;
    const kind = t.closest(".fw-grip") ? "size" : t.closest(".cc-bar") && !t.closest("button,a") ? "move" : null;
    if (!kind) return;
    e.preventDefault();
    drag.current = { kind, sx: e.clientX, sy: e.clientY, g };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
    setG(clamp(d.kind === "move" ? { ...d.g, x: d.g.x + dx, y: d.g.y + dy } : { ...d.g, w: d.g.w + dx }));
  };
  const onUp = () => { drag.current = null; };
  const style: React.CSSProperties = small || mode === "max" ? {} : mode === "min" ? { left: g.x, top: g.y } : { left: g.x, top: g.y, width: g.w };
  return createPortal(
    <div className={"floatwin " + mode + (small ? " phone" : "") + (drag.current ? " dragging" : "")} style={style} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} role="dialog" aria-label="Computer desktop">
      {children}
      {!small && mode === "open" && <span className="fw-grip" aria-hidden="true" />}
    </div>,
    layer(),
  );
}
