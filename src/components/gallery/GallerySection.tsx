import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { motion, useScroll, useTransform, type MotionValue } from "framer-motion";
import { deck } from "../../audio/deck";
import { pointer } from "../../system/pointer";
import { reducedMotion, velocity } from "../../system/smoothScroll";
import { Drum } from "./drum";
import { GALLERY_SVH, PICTURES, SPIN_SHARE, STOPS, stopPicture } from "./pictures";
import "./gallery.css";

/* Gallery — a zoetrope (drum.ts). It slides over About already spinning and slows
   onto the first picture; each scroll after that is one long spin to the next stop.
   Side pictures are a click away, ← → go one by one, and a click on the picture at
   the back moves the camera in on it (Esc, another click or a scroll steps back).
   The last scroll backs out of the cassette (end/Ending.tsx, passed in as children): the
   room is seen through the hub's hole, shrinking and drifting away with it. */

const N = PICTURES.length;
const ARRIVE = 5; /* pictures that rush past as the section slides in */
/* the story, one line per stop */
const LINES = ["This is what it looked like.", "Between the songs.", "The last frames on the reel."];
const mod = (x: number, n: number) => ((x % n) + n) % n;
const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

type Props = {
  ready: boolean;
  here: boolean;
  /** the flight back out: 1 in the room, 0 when the cassette is at rest */
  flight: MotionValue<number>;
  /** the hub's hole on screen, written by the cassette's scene */
  hole: { x: MotionValue<number>; y: MotionValue<number>; r: MotionValue<number> };
  /** no 3D: the hole is cut here instead of in the scene */
  flat: boolean;
  children: ReactNode;
};

export default function GallerySection({ ready, here, flight, hole, flat, children }: Props) {
  const sectionRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLButtonElement>(null);
  const capRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const [stop, setStop] = useState(0);
  const [side, setSide] = useState<number | null>(null); /* picture under the mouse, in places from the back */
  const [broken, setBroken] = useState(false); /* no WebGL: show the picture on its own */
  const { scrollYProgress: entry } = useScroll({ target: sectionRef, offset: ["start end", "start start"] });
  /* the room seen through the hole */
  const words = useTransform(flight, [0.86, 0.97], [0, 1]);
  const roomOpacity = useTransform(flight, [0.42, 0.56], [0, 1]);
  const roomScale = useTransform(hole.r, (r) => 0.34 + 0.66 * Math.min(1, r / (Math.hypot(window.innerWidth, window.innerHeight) * 0.5)));
  const roomX = useTransform([hole.x, hole.r], ([x, r]: number[]) => (r >= 1e5 ? 0 : x - window.innerWidth / 2));
  const roomY = useTransform([hole.y, hole.r], ([y, r]: number[]) => (r >= 1e5 ? 0 : y - window.innerHeight / 2));
  const roomClip = useTransform([hole.x, hole.y, hole.r], ([x, y, r]: number[]) => (r >= 1e5 ? "none" : `circle(${r}px at ${x}px ${y}px)`));
  const { scrollYProgress: pinned } = useScroll({ target: sectionRef, offset: ["start start", "end end"] });

  const st = useRef({ hand: 0, rot: 0, last: 0, speed: 0, from: 0, to: 0, mix: 1, open: 0, wantOpen: false, side: null as number | null, hover: 0, hoverAt: 0, active: 0, stop: 0, drawn: 0, key: "" });
  const drumRef = useRef<Drum | null>(null);

  const show = useCallback((on: boolean) => {
    st.current.wantOpen = on;
    setOpen(on);
  }, []);
  const turn = useCallback(
    (by: number) => {
      st.current.hand += by;
      show(false);
    },
    [show],
  );

  /* ---------------- one frame ---------------- */
  const frame = useCallback(
    (now: number) => {
      const s = st.current;
      const still = reducedMotion();
      const dt = clamp((now - s.last) / 1000, 0.001, 0.05);
      s.last = now;

      /* where the scroll and the visitor's own turns have put the drum */
      const p = clamp(pinned.get() / SPIN_SHARE) * (STOPS - 1);
      const k = Math.min(Math.floor(p), STOPS - 2);
      const f = easeInOut(clamp((p - k - 0.06) / 0.88));
      const scrolled = stopPicture(k) + (stopPicture(k + 1) - stopPicture(k)) * f;
      const e = clamp(entry.get());
      const goal = scrolled + s.hand - (still ? 0 : ARRIVE * Math.pow(1 - e, 1.6));
      const was = s.rot;
      if (still) s.rot = Math.round(goal);
      else if (Math.abs(goal - s.rot) > N) s.rot = goal;
      else s.rot += (goal - s.rot) * (1 - Math.exp(-dt * 7.5));
      if (Math.abs(goal - s.rot) < 0.0004) s.rot = goal;

      /* blur follows the speed: quick to come, slower to clear */
      const v = still ? 0 : clamp((Math.abs(s.rot - was) / dt - 0.35) / 3.6);
      s.speed += (v - s.speed) * (1 - Math.exp(-dt * (v > s.speed ? 14 : 7)));
      if (s.speed < 0.002) s.speed = 0;

      /* the frozen picture changes once per spin, half way: never a flicker */
      const held = Math.round(scrolled + s.hand - (f < 0.5 ? scrolled - stopPicture(k) : scrolled - stopPicture(k + 1)));
      if (held !== s.to && s.mix >= 1) {
        s.from = s.to;
        s.to = held;
        s.mix = 0;
      }
      s.mix = s.speed ? Math.min(1, s.mix + dt / 0.32) : 1;
      const idx = mod(s.to, N);
      if (idx !== s.active) {
        s.active = idx;
        setActive(idx);
      }
      const stop = Math.round(p);
      if (stop !== s.stop) {
        s.stop = stop;
        setStop(stop);
      }

      /* scrolling away closes an opened picture */
      if (s.wantOpen && (Math.abs(p - Math.round(p)) > 0.03 || e < 0.98 || flight.get() < 0.99)) show(false);
      s.open += ((s.wantOpen ? 1 : 0) - s.open) * (still ? 1 : 1 - Math.exp(-dt * 5));
      if (Math.abs((s.wantOpen ? 1 : 0) - s.open) < 0.0005) s.open = s.wantOpen ? 1 : 0;

      /* the picture under the mouse lights up, once the drum is slow enough to aim at */
      let over: number | null = null;
      const box = stageRef.current!.getBoundingClientRect();
      const drum = drumRef.current;
      if (drum && pointer.inside && s.speed < 0.3 && e > 0.98 && hostRef.current!.matches(":hover")) {
        const at = drum.at((pointer.px - box.left) / box.width, (pointer.py - box.top) / box.height);
        if (at !== null) over = Math.round(at + s.rot) - Math.round(s.rot);
      }
      if (over !== s.side) {
        s.side = over;
        setSide(over);
      }
      if (over !== null) s.hoverAt = over + Math.round(s.rot) - s.rot;
      s.hover += ((over !== null && (over !== 0 || !s.wantOpen) ? 1 : 0) - s.hover) * (1 - Math.exp(-dt * 10));
      if (s.hover < 0.003) s.hover = 0;

      if (capRef.current) capRef.current.style.opacity = smooth(0.6, 1, e).toFixed(3);

      /* draw only when something has changed */
      const beat = deck.level();
      const key = [s.rot, s.speed, s.mix, s.open, s.hover, beat].map((x) => x.toFixed(4)).join() + s.hoverAt.toFixed(3);
      /* just before the section arrives, an unseen frame now and then keeps the pictures in GPU
         memory; left idle they are paged out and the first frames on screen would stall */
      const due = e > 0 ? key !== s.key : now - s.drawn > 220;
      if (drum && due) {
        s.key = key;
        s.drawn = now;
        drum.render({ rot: s.rot + N * 1000, speed: s.speed, held: [mod(s.from, N), idx, smooth(0, 1, s.mix)], open: easeInOut(s.open), hover: s.hoverAt, hoverAmt: s.hover, beat });
      }
    },
    [entry, pinned, flight, show],
  );

  /* ---------------- set up once the opening has cleared; run only while on screen ---------------- */
  useEffect(() => {
    if (!ready) return;
    let drum: Drum;
    try {
      drum = new Drum(hostRef.current!, N);
    } catch {
      setBroken(true);
      return;
    }
    const s = st.current;
    const fit = () => {
      drum.resize(stageRef.current!.clientWidth, stageRef.current!.clientHeight);
      s.key = "";
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(stageRef.current!);
    /* let the entrance finish before the pictures start to load */
    let idle = 0;
    /* work goes in the gaps between glides, unless the gallery is about to be on screen */
    const calm = async () => {
      do await new Promise(requestAnimationFrame);
      while (velocity.get() && sectionRef.current && sectionRef.current.getBoundingClientRect().top > window.innerHeight * 1.6);
    };
    const begin = () => {
      window.clearTimeout(idle);
      io.disconnect();
      void drum.load(PICTURES.map((p) => p.src), calm).then(() => {
        drumRef.current = drum;
        hostRef.current?.setAttribute("data-lit", "true");
        s.key = "";
        frame(performance.now()); /* one unseen frame warms the GPU */
      });
    };
    const io = new IntersectionObserver(([en]) => en.isIntersecting && begin(), { rootMargin: "150% 0px" });
    io.observe(sectionRef.current!);
    idle = window.setTimeout(begin, 2600);

    let raf = 0;
    let on = false;
    const loop = (t: number) => {
      frame(t);
      raf = on ? requestAnimationFrame(loop) : 0;
    };
    const seen = new IntersectionObserver(([en]) => {
      on = en.isIntersecting;
      if (on && !raf) {
        s.last = performance.now();
        raf = requestAnimationFrame(loop);
      }
    }, { rootMargin: "0px 0px 130% 0px" });
    seen.observe(sectionRef.current!);
    return () => {
      window.clearTimeout(idle);
      io.disconnect();
      seen.disconnect();
      ro.disconnect();
      on = false;
      cancelAnimationFrame(raf);
      drumRef.current = null;
      drum.dispose();
    };
  }, [ready, frame]);

  /* ← → one picture at a time, Esc steps back out */
  useEffect(() => {
    if (!here) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Escape") return show(false);
      const dir = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (!dir) return;
      turn(dir);
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [here, show, turn]);

  const onClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    const s = st.current;
    if (s.wantOpen) return show(false);
    if (!e.detail) return show(true); /* keyboard */
    const box = e.currentTarget.getBoundingClientRect();
    const at = drumRef.current?.at((e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height);
    if (at == null || s.speed > 0.3) return;
    const by = Math.round(at + s.rot) - Math.round(s.rot);
    if (by) turn(by);
    else show(true);
  };

  const pic = PICTURES[active];
  return (
    <section ref={sectionRef} id="gallery" className="gallery" style={{ height: `${GALLERY_SVH}svh` }} aria-label="Gallery">
      <div ref={stageRef} className="gallery-stage">
      <div className="absolute inset-0" inert={!here}>
        <motion.div className="absolute inset-0" style={flat ? { clipPath: roomClip } : undefined}>
        <motion.div className="gallery-room" style={{ x: roomX, y: roomY, scale: roomScale, opacity: roomOpacity }}>
        <button
          ref={hostRef}
          className="gallery-drum"
          data-cursor={open ? "Close" : side === null ? "" : side ? "Spin to" : "Open"}
          data-aim={open || side !== null}
          aria-label={`${pic.title}, picture ${active + 1} of ${N}. ${open ? "Step back" : "Look closer"}`}
          aria-pressed={open}
          onClick={onClick}
        />
        {broken && <img className="gallery-plain" src={pic.src} alt={pic.title} />}
        </motion.div>
        </motion.div>

        <motion.div style={{ opacity: words }}>
        <div className="gallery-veil" />
        <div ref={capRef} className="gallery-cap">
          <p className="voice" key={`s${stop}`}>
            {LINES[stop]}
          </p>
          <h2 key={`t${active}`} aria-live="polite">
            <span>{pic.title}</span>
          </h2>
        </div>

        <div className="gallery-tools">
          <span className="small gallery-count">
            {active + 1} of {N}
          </span>
          {([-1, 1] as const).map((d) => (
            <button key={d} className="deck-btn" aria-label={d < 0 ? "Previous picture" : "Next picture"} onClick={() => turn(d)}>
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                <path d={d < 0 ? "M11 6v12L2.5 12zM21 6v12l-8.5-6z" : "M13 6v12l8.5-6zM3 6v12l8.5-6z"} />
              </svg>
            </button>
          ))}
        </div>
        </motion.div>
      </div>
      {children}
      </div>
    </section>
  );
}
