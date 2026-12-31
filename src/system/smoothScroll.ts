import Lenis from "lenis";
import "lenis/dist/lenis.css";
import { motionValue } from "framer-motion";
import { stations } from "./journey";

/* Scrolling for the whole page.
   - Lenis eases the real window scroll, so everything scroll-linked glides.
   - When the wheel goes quiet the page settles on a station (see journey.ts):
     a small push past the current shot carries on to the next one, a nudge
     returns. Any new input takes over straight away; nothing is locked.
   - ↑ ↓ PageUp PageDown Space step station by station; Home / End jump.
   Reduced motion keeps the browser's own scrolling. */

let lenis: Lenis | null = null;
let locked = false;
let goal: number | null = null; /* where a programmatic glide is heading */

/** scroll speed in px per frame, signed; eased back to 0 when the page rests */
export const velocity = motionValue(0);
export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const easeOut = (t: number) => 1 - Math.pow(1 - t, 2.4); /* starts at about the speed the wheel left it */
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const position = () => (lenis ? lenis.animatedScroll : window.scrollY);

function glide(y: number, opts: { duration: number; easing: (t: number) => number }, done?: () => void) {
  if (!lenis) {
    window.scrollTo({ top: y, behavior: "auto" });
    done?.();
    return;
  }
  goal = y;
  lenis.scrollTo(y, {
    ...opts,
    onComplete: () => {
      if (goal === y) goal = null;
      done?.();
    },
  });
}

/** travel to y; longer trips take longer, up to a few seconds, like winding the tape */
export function scrollToY(y: number, done?: () => void) {
  const screens = Math.abs(y - position()) / window.innerHeight;
  glide(y, { duration: Math.min(4.2, 1.1 + screens * 0.32), easing: screens > 1.4 ? easeInOut : easeOut }, done);
}

/** jump without animating (deep links) */
export function jumpToY(y: number) {
  if (lenis) lenis.scrollTo(y, { immediate: true, force: true });
  else window.scrollTo(0, y);
}

/** the next / previous station from wherever the page is, or is heading */
export function step(dir: 1 | -1) {
  const from = goal ?? position();
  const list = stations();
  const next = dir > 0 ? list.find((s) => s.y > from + 8) : [...list].reverse().find((s) => s.y < from - 8);
  if (next) scrollToY(next.y);
}

export function lockScroll(on: boolean) {
  locked = on;
  if (on) lenis?.stop();
  else lenis?.start();
}

/* come to rest on a finished shot, in the direction of travel */
function settle(dir: number) {
  if (!lenis || locked || goal !== null) return;
  const y = lenis.targetScroll;
  const list = stations();
  const i = list.findIndex((s) => s.y > y + 1);
  if (i <= 0) return;
  const a = list[i - 1].y;
  const b = list[i].y;
  const vh = window.innerHeight;
  /* one wheel notch moves one shot on; only the long flight through the hub wants a clearer push */
  const push = b - a > vh * 1.8 ? (b - a) * 0.1 : 50;
  const to = dir > 0 ? (y - a > push ? b : a) : b - y > push ? a : b;
  const screens = Math.abs(to - lenis.animatedScroll) / vh;
  glide(to, { duration: Math.min(3, 0.95 + screens * 0.95), easing: easeOut });
}

export function startSmoothScroll() {
  if (lenis || reducedMotion()) return () => {};
  const l = (lenis = new Lenis({ lerp: 0.085, wheelMultiplier: 0.85, smoothWheel: true, autoRaf: true }));
  if (locked) l.stop();

  let timer = 0;
  let dir = 1;
  let touching = false;
  let touched = false;
  const arm = (ms: number) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => settle(dir), ms);
  };
  const onWheel = (e: WheelEvent) => {
    if (e.ctrlKey || locked || !e.deltaY) return;
    goal = null;
    touched = false;
    dir = Math.sign(e.deltaY);
    arm(140);
  };
  const onTouch = (e: TouchEvent) => {
    touching = e.touches.length > 0;
    touched = true;
    goal = null;
    if (!touching) arm(180);
  };
  const off = l.on("scroll", () => {
    velocity.set(l.velocity);
    if (touched && goal === null) {
      if (l.velocity) dir = Math.sign(l.velocity);
      if (!touching) arm(180); /* wait for the native momentum to run out */
    }
  });
  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || locked) return;
    const t = e.target instanceof HTMLElement ? e.target : null;
    if (t?.closest("input, textarea, select, [contenteditable], [role=slider]")) return;
    if (e.key === " " && t?.closest("button, a, [role=button]")) return;
    const back = e.key === "ArrowUp" || e.key === "PageUp" || (e.key === " " && e.shiftKey);
    if (back || e.key === "ArrowDown" || e.key === "PageDown" || e.key === " ") step(back ? -1 : 1);
    else if (e.key === "Home") scrollToY(0);
    else if (e.key === "End") scrollToY(l.limit);
    else return;
    e.preventDefault();
  };
  window.addEventListener("wheel", onWheel, { passive: true });
  window.addEventListener("touchstart", onTouch, { passive: true });
  window.addEventListener("touchend", onTouch, { passive: true });
  window.addEventListener("keydown", onKey);
  return () => {
    window.clearTimeout(timer);
    window.removeEventListener("wheel", onWheel);
    window.removeEventListener("touchstart", onTouch);
    window.removeEventListener("touchend", onTouch);
    window.removeEventListener("keydown", onKey);
    off?.();
    l.destroy();
    lenis = null;
    goal = null;
  };
}
