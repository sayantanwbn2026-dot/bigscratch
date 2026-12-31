import { motionValue } from "framer-motion";
import { stations } from "./journey";

/* Scrolling for the whole page: one push, one shot.
   Any input (wheel, trackpad, swipe, keys, nav) becomes a single glide to a
   station (see journey.ts). A glide is a minimum-jerk curve planned from the
   page's current speed, so it answers at once, can be redirected or reversed
   half way without a jolt, and stops exactly on the finished frame.
   - a long trackpad swipe or a wheel still spinning counts as one push; keep
     turning the wheel and the shots run into each other without stopping
   - on touch the page follows the finger, then carries on in that direction
   - pinch zoom, pull-to-refresh and the scrollbar stay the browser's own
   Reduced motion keeps the browser's own scrolling throughout. */

type Glide = { from: number; to: number; c: [number, number, number, number, number]; T: number; t: number; done?: () => void };

let running = false;
let locked = false;
let glide: Glide | null = null;
let pos = 0; /* sub-pixel scroll position while we drive it */
let speed = 0; /* px per second */
let accel = 0;
let raf = 0;
let last = 0;
let written = -1; /* the position we last set, to tell our own scroll events from the scrollbar's */

/** scroll speed in px per 60 Hz frame, signed; 0 when the page rests */
export const velocity = motionValue(0);
export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const screenH = () => document.documentElement.clientHeight;
const limit = () => document.documentElement.scrollHeight - screenH();
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const write = (y: number) => {
  written = y;
  window.scrollTo(0, y);
};

function frame(now: number) {
  const g = glide;
  if (!g) {
    raf = 0;
    return;
  }
  /* a dropped frame slows the glide for a moment instead of making it leap */
  const dt = clamp((now - last) / 1000, 0.001, 0.034);
  last = now;
  g.t = Math.min(g.T, g.t + dt);
  const u = g.t / g.T;
  const [a, b, c, d, e] = g.c;
  pos = g.from + u * (a + u * (b + u * (c + u * (d + u * e))));
  speed = (a + u * (2 * b + u * (3 * c + u * (4 * d + u * 5 * e)))) / g.T;
  accel = (2 * b + u * (6 * c + u * (12 * d + u * 20 * e))) / (g.T * g.T);
  if (g.t >= g.T) {
    pos = g.to;
    speed = accel = 0;
    glide = null;
  }
  write(pos);
  velocity.set(speed / 60);
  if (!glide) g.done?.();
  raf = glide ? requestAnimationFrame(frame) : 0;
}

function halt() {
  glide = null;
  cancelAnimationFrame(raf);
  raf = 0;
}

/* the shot on screen, by number, so it can be found again when the page changes size */
let shot = 0;
const note = () => {
  shot = stations().findIndex((s) => Math.abs(s.y - pos) < 4);
};

/** glide to y from wherever the page is, however fast it is already moving */
function go(y: number, seconds: number, done?: () => void) {
  if (!glide) pos = Math.abs(window.scrollY - pos) > 1.5 ? window.scrollY : pos;
  const to = clamp(y, 0, limit());
  const D = to - pos;
  if (Math.abs(D) < 0.5 && Math.abs(speed) < 5) {
    halt();
    velocity.set(0);
    note();
    done?.();
    return;
  }
  /* leave at a good pace straight away: an ease-in would read as lag */
  const kick = (D / seconds) * (Math.abs(D) > screenH() * 3 ? 0.3 : 0.95);
  const v = speed * D > 0 ? Math.sign(D) * Math.max(Math.abs(speed), Math.abs(kick)) : speed || kick;
  const T = speed * D > 0 ? Math.min(seconds, Math.max(0.45, (3.4 * Math.abs(D)) / Math.abs(v))) : seconds;
  const a = v * T;
  const b = (clamp(accel, -2e4, 2e4) * T * T) / 2 * (speed ? 0.5 : 0);
  glide = { from: pos, to, T, t: 0, done, c: [a, b, 10 * D - 6 * a - 3 * b, -15 * D + 8 * a + 3 * b, 6 * D - 3 * a - b] };
  if (!raf) {
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
}

/** travel to y; longer trips take longer, up to a few seconds, like winding the tape */
export function scrollToY(y: number, done?: () => void) {
  if (!running) {
    window.scrollTo({ top: y, behavior: "auto" });
    done?.();
    return;
  }
  const screens = Math.abs(y - pos) / screenH();
  go(y, screens > 3 ? Math.min(3.6, 1.7 + screens * 0.2) : 0.75 + screens * 0.55, done);
}

/** jump without animating (deep links) */
export function jumpToY(y: number) {
  halt();
  pos = clamp(y, 0, limit());
  speed = accel = 0;
  velocity.set(0);
  write(pos);
  note();
}

/** the next / previous station from y */
function beyond(from: number, dir: number) {
  const list = stations();
  return dir > 0 ? list.find((s) => s.y > from + 8) : list.reverse().find((s) => s.y < from - 8);
}
const nearest = (y: number) => stations().reduce((a, s) => (Math.abs(s.y - y) < Math.abs(a.y - y) ? s : a)).y;

/** one shot on or back from wherever the page is, or is heading */
export function step(dir: 1 | -1) {
  const next = beyond(glide?.to ?? window.scrollY, dir);
  if (next) scrollToY(next.y);
}

export function lockScroll(on: boolean) {
  locked = on;
}

export function startSmoothScroll() {
  if (running || reducedMotion()) return () => {};
  running = true;
  pos = window.scrollY;

  /* ---------------- wheel and trackpad ---------------- */
  const wheel = { at: 0, dir: 0, sum: 0, peak: 0, spent: false };
  const onWheel = (e: WheelEvent) => {
    if (e.ctrlKey) return; /* zoom */
    e.preventDefault();
    if (locked || !e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    const size = Math.abs(e.deltaY) * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? screenH() : 1);
    const dir = e.deltaY > 0 ? 1 : -1;
    const now = performance.now();
    const w = wheel;
    /* a pause, a change of direction or a clear new shove starts a new push; the rest is one long tail */
    if (now - w.at > 170 || dir !== w.dir || size > w.peak * 1.7 + 12) {
      w.sum = 0;
      w.spent = false;
      w.peak = 0;
    }
    w.at = now;
    w.dir = dir;
    w.sum += size;
    w.peak = Math.max(size, w.peak * 0.92);
    const along = glide ? glide.t / glide.T : 1;
    const same = glide && Math.sign(glide.to - pos) === dir;
    if (!w.spent && w.sum >= 20) {
      w.spent = true;
      if (!same || along > 0.3) step(dir);
    } else if (w.spent && size >= 80 && along > 0.55) step(dir); /* the wheel is still being turned */
  };

  /* ---------------- touch ---------------- */
  const t = { on: false, x: 0, y: 0, from: 0, base: 0, moved: 0, v: 0, at: 0, lastY: 0, mine: null as boolean | null };
  const onTouchStart = (e: TouchEvent) => {
    if (e.touches.length !== 1 || locked) {
      t.on = false;
      return;
    }
    const f = e.touches[0];
    const base = glide ? glide.to : nearest(window.scrollY);
    Object.assign(t, { on: true, x: f.clientX, y: f.clientY, lastY: f.clientY, base, from: glide ? pos : window.scrollY, moved: 0, v: 0, at: performance.now(), mine: null });
  };
  const onTouchMove = (e: TouchEvent) => {
    if (locked && e.cancelable) e.preventDefault();
    if (!t.on || e.touches.length !== 1) {
      t.on = false;
      return;
    }
    const f = e.touches[0];
    const dy = t.y - f.clientY;
    if (t.mine === null) {
      if (t.from < 1 && dy < 0) {
        t.on = false; /* pull to refresh */
        return;
      }
      if (e.cancelable) e.preventDefault(); /* keep the option until the direction is clear */
      if (Math.hypot(dy, f.clientX - t.x) < 6) return;
      t.mine = Math.abs(dy) > Math.abs(f.clientX - t.x) * 0.8;
      if (t.mine) {
        t.from = glide ? pos : window.scrollY; /* catch the page where it is */
        t.y = f.clientY;
        halt();
      }
      return;
    }
    if (e.cancelable) e.preventDefault();
    if (!t.mine) return;
    const now = performance.now();
    const dt = Math.max(1, now - t.at);
    t.v += ((t.lastY - f.clientY) / dt - t.v) * Math.min(1, dt / 40);
    t.at = now;
    t.lastY = f.clientY;
    t.moved = t.y - f.clientY;
    pos = clamp(t.from + t.moved * 1.2, 0, limit());
    write(pos);
    velocity.set(clamp(t.v * 1.2 * 16.7, -60, 60));
  };
  const onTouchEnd = (e: TouchEvent) => {
    if (!t.on || !t.mine) {
      t.on = false;
      return;
    }
    t.on = false;
    if (e.touches.length) return;
    const v = performance.now() - t.at > 90 ? 0 : t.v; /* px per ms; a finger that stopped has no throw */
    speed = clamp(v * 1200, -5200, 5200);
    accel = 0;
    const dir = Math.abs(v) > 0.25 ? Math.sign(v) : Math.sign(t.moved);
    const push = Math.abs(t.moved) > 44 || Math.abs(v) > 0.25;
    /* let go going the other way: settle back on the shot it started from */
    const next = push && dir === Math.sign(t.moved) ? beyond(t.base, dir)?.y : undefined;
    scrollToY(next ?? t.base);
  };

  /* ---------------- keys ---------------- */
  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const el = e.target instanceof HTMLElement ? e.target : null;
    if (el?.closest("input, textarea, select, [contenteditable], [role=slider]")) return;
    if (e.key === " " && el?.closest("button, a, [role=button]")) return;
    const back = e.key === "ArrowUp" || e.key === "PageUp" || (e.key === " " && e.shiftKey);
    const on = e.key === "ArrowDown" || e.key === "PageDown" || (e.key === " " && !e.shiftKey);
    if (!back && !on && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    if (locked) return;
    if (e.key === "Home") scrollToY(0);
    else if (e.key === "End") scrollToY(limit());
    else if (!e.repeat || !glide || glide.t / glide.T > 0.55) step(back ? -1 : 1);
  };

  /* ---------------- scrollbar, find-in-page, resizing ---------------- */
  let quiet = 0;
  const onScroll = () => {
    if (glide || t.on || Math.abs(window.scrollY - written) < 2) return;
    pos = window.scrollY;
    speed = 0;
    window.clearTimeout(quiet);
    quiet = window.setTimeout(() => !glide && !t.on && !locked && scrollToY(nearest(window.scrollY)), 650);
  };
  /* turning the phone or resizing the window keeps the shot that was on screen */
  let width = window.innerWidth;
  let height = screenH();
  const mark = velocity.on("change", (v) => {
    if (!v) note();
  });
  const onResize = () => {
    if (width === window.innerWidth && height === screenH()) return;
    width = window.innerWidth;
    height = screenH();
    const y = stations()[shot]?.y;
    if (y !== undefined) jumpToY(y);
  };

  window.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("touchstart", onTouchStart, { passive: true });
  window.addEventListener("touchmove", onTouchMove, { passive: false });
  window.addEventListener("touchend", onTouchEnd, { passive: true });
  window.addEventListener("touchcancel", onTouchEnd, { passive: true });
  window.addEventListener("keydown", onKey);
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onResize);
  return () => {
    running = false;
    halt();
    mark();
    window.clearTimeout(quiet);
    window.removeEventListener("wheel", onWheel);
    window.removeEventListener("touchstart", onTouchStart);
    window.removeEventListener("touchmove", onTouchMove);
    window.removeEventListener("touchend", onTouchEnd);
    window.removeEventListener("touchcancel", onTouchEnd);
    window.removeEventListener("keydown", onKey);
    window.removeEventListener("scroll", onScroll);
    window.removeEventListener("resize", onResize);
  };
}
