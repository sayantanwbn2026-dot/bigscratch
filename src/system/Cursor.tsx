import { useEffect, useRef } from "react";
import { pointer } from "./pointer";
import { reducedMotion } from "./smoothScroll";

/* Site-wide cursor: a dot exactly under the pointer and a ring that trails it.
   - over anything clickable the ring tightens and turns orange
   - over an element with data-cursor="Label" the ring opens into a pill
     (an empty data-cursor cancels the label of whatever is around it)
   - elements with data-magnet lean towards the pointer
   Mouse only; touch and reduced-motion visitors keep the system behaviour. */
const RING = 34;
const PULL = 0.28;

export default function Cursor() {
  const dotRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!window.matchMedia("(pointer: fine)").matches || reducedMotion()) return;
    const dot = dotRef.current!;
    const ring = ringRef.current!;
    const text = labelRef.current!;
    const root = document.documentElement;
    const s = { x: 0, y: 0, rx: 0, ry: 0, raf: 0, last: 0, label: "", magnet: null as HTMLElement | null };

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - (s.last || now)) / 1000) || 0.016;
      s.last = now;
      const e = 1 - Math.exp(-dt * 16);
      s.rx += (s.x - s.rx) * e;
      s.ry += (s.y - s.ry) * e;
      dot.style.transform = `translate3d(${s.x}px, ${s.y}px, 0)`;
      ring.style.transform = `translate3d(${s.rx.toFixed(1)}px, ${s.ry.toFixed(1)}px, 0) translate(-50%, -50%)`;
      const moving = Math.abs(s.x - s.rx) + Math.abs(s.y - s.ry) > 0.2;
      s.raf = moving ? requestAnimationFrame(tick) : 0;
      if (!moving) s.last = 0;
    };

    /* what is under the pointer; also polled, because the page moves under a still mouse */
    const read = (el: Element | null) => {
      const label = el?.closest<HTMLElement>("[data-cursor]")?.dataset.cursor ?? "";
      const hot = !!label || !!el?.closest("a, button, [role=button], [role=slider]");
      root.dataset.cursorHot = String(hot);
      if (label === s.label) return;
      s.label = label;
      if (label) text.textContent = label;
      ring.dataset.label = String(!!label);
      ring.style.width = `${label ? text.offsetWidth + 30 : RING}px`;
    };
    const release = () => {
      if (s.magnet) s.magnet.style.translate = "";
      s.magnet = null;
    };
    const attract = (el: HTMLElement | null) => {
      if (el !== s.magnet) release();
      if (!el) return;
      const r = el.getBoundingClientRect();
      const [ox, oy] = (el.style.translate || "0 0").split(" ").map(parseFloat);
      const dx = s.x - (r.left + r.width / 2 - (ox || 0));
      const dy = s.y - (r.top + r.height / 2 - (oy || 0));
      el.style.translate = `${(dx * PULL).toFixed(1)}px ${(dy * PULL).toFixed(1)}px`;
      s.magnet = el;
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      s.x = pointer.px = e.clientX;
      s.y = pointer.py = e.clientY;
      pointer.x.set(e.clientX / window.innerWidth - 0.5);
      pointer.y.set(e.clientY / window.innerHeight - 0.5);
      if (!pointer.inside) {
        pointer.inside = true;
        s.rx = s.x;
        s.ry = s.y;
        root.classList.add("has-cursor");
      }
      const el = e.target instanceof Element ? e.target : null;
      read(el);
      attract(el?.closest<HTMLElement>("[data-magnet]") ?? null);
      if (!s.raf) s.raf = requestAnimationFrame(tick);
    };
    const onLeave = () => {
      pointer.inside = false;
      pointer.px = pointer.py = -1e4;
      pointer.x.set(0);
      pointer.y.set(0);
      root.classList.remove("has-cursor");
      release();
    };
    const press = (on: boolean) => () => (ring.dataset.down = String(on));
    const down = press(true);
    const up = press(false);
    const poll = window.setInterval(() => {
      if (pointer.inside) read(document.elementFromPoint(s.x, s.y));
    }, 160);

    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", down);
    window.addEventListener("pointerup", up);
    root.addEventListener("mouseleave", onLeave);
    return () => {
      window.clearInterval(poll);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
      root.removeEventListener("mouseleave", onLeave);
      cancelAnimationFrame(s.raf);
      onLeave();
    };
  }, []);

  return (
    <div className="cursor" aria-hidden>
      <div ref={ringRef} className="cursor-ring">
        <span ref={labelRef} />
      </div>
      <div ref={dotRef} className="cursor-dot" />
    </div>
  );
}
