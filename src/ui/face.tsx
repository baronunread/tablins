// A bot's face: a rounded square in the bot's own colour, with eyes that follow the pointer and blink now and then.
// Pointer tracking is one shared listener that writes CSS variables, so a face never re-renders for it.
import React, { useEffect, useRef } from "react";

export const FACE_COLORS = ["#8e7dff", "#e9c46a", "#2a9d8f", "#e76f51", "#4cc9f0", "#f4a261"];
const FIXED = new Map([
  ["Chief of Staff", FACE_COLORS[0]!],
  ["Builder", FACE_COLORS[1]!],
  ["Scout", FACE_COLORS[2]!],
]);
export const colorOf = (name: string) => {
  const fixed = FIXED.get(name);
  if (fixed) return fixed;
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  // Other bots never take the fixed three's colours, so a new bot never looks like Chief, Builder or Scout.
  const rest = FACE_COLORS.slice(3);
  return rest[h % rest.length]!;
};

const reduce = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const faces = new Set<{ el: HTMLElement; size: number }>();
let mx = 0,
  my = 0,
  raf = 0,
  bound = false;
function frame() {
  raf = 0;
  for (const f of faces) {
    const r = f.el.getBoundingClientRect();
    if (!r.width) continue;
    const dx = mx - (r.left + r.width / 2),
      dy = my - (r.top + r.height / 2);
    const d = Math.hypot(dx, dy) || 1;
    const k = Math.min(1, d / 120) * f.size * 0.1;
    f.el.style.setProperty("--ex", ((dx / d) * k).toFixed(2) + "px");
    f.el.style.setProperty("--ey", ((dy / d) * k).toFixed(2) + "px");
  }
}
function bind() {
  if (bound) return;
  bound = true;
  addEventListener(
    "pointermove",
    (e: PointerEvent) => {
      mx = e.clientX;
      my = e.clientY;
      if (!raf) raf = requestAnimationFrame(frame);
    },
    { passive: true },
  );
}

export function Face({ name, size = 32 }: { name: string; size?: number }) {
  const el = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const node = el.current!;
    if (reduce()) return;
    bind();
    const f = { el: node, size };
    faces.add(f);
    let t: ReturnType<typeof setTimeout>;
    const blink = () => {
      node.classList.add("blink");
      setTimeout(() => node.classList.remove("blink"), 130);
      t = setTimeout(blink, 2400 + Math.random() * 4200);
    };
    t = setTimeout(blink, 1200 + Math.random() * 3000);
    return () => {
      faces.delete(f);
      clearTimeout(t);
    };
  }, [size]);
  const w = Math.max(2, size * 0.13),
    h = Math.max(3, size * 0.23);
  return (
    <span
      ref={el}
      className="face"
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size / 4),
        background: colorOf(name),
      }}
    >
      <span className="eyes" style={{ gap: size * 0.2 }}>
        <span className="eye" style={{ width: w, height: h }} />
        <span className="eye" style={{ width: w, height: h }} />
      </span>
    </span>
  );
}
