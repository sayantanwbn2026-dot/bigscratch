import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { useScroll } from "framer-motion";
import Character from "../shelf/Character";
import { deck } from "../../audio/deck";
import { pointer } from "../../system/pointer";
import { reducedMotion, scrollToY, velocity } from "../../system/smoothScroll";
import { chapterY } from "../../system/journey";
import { ABOUT_SPAN, ABOUT_SVH, CHAPTERS, INTRO, chapterAt } from "./chapters";
import { Ribbon } from "./ribbon";
import "../shelf/shelf.css";
import "./about.css";

/* About — a tape-ribbon timeline. A real reel (public/about/reel.webp, lit live
   so its sheen stays put while it turns) sits half off the left edge; a ribbon
   of tape runs from under it across the screen to the artist. Scrolling turns
   the reel and slides the years along the ribbon; the year at the focus point
   lights up and its chapter takes the headline.

   entry (0..1)  the section sliding over the archive: the reel rolls in, the ribbon draws out
   p     (0..1)  the pinned part: ribbon finishes drawing, then the chapters step by
   after that the gallery slides over, and this stage sinks back behind it

   A truss light hangs out of frame, high on the right. It strikes when the section lands:
   a beam through haze, the artist's right side, a pool on the floor and a shadow thrown left.

   Under the mouse: the reel can be scratched (sweep across it and it follows,
   with the playing tape bending along), the lamp swings round so the highlights
   travel over the grooves, the ribbon can be plucked like a string, and the
   years are buttons. */

const pad = (n: number) => String(n).padStart(2, "0");
const N = CHAPTERS.length;
/* where along the ribbon the current year sits; further left on narrow screens, clear of the artist */
const focusAt = (w: number) => (w < 900 ? 0.44 : 0.6);
const SPACING = 0.2; /* ribbon length between neighbouring years */

const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

type Props = {
  playing: boolean;
  /** find this chapter's release on the shelf */
  onHear: (title: string) => void;
  /** the gallery has taken over */
  away: boolean;
};

export default function AboutSection({ playing, onHear, away }: Props) {
  const sectionRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const reelRef = useRef<HTMLDivElement>(null);
  const discRef = useRef<HTMLImageElement>(null);
  const pathRef = useRef<SVGPathElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const lightRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const digitRef = useRef<HTMLSpanElement>(null);
  const markerRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const copyRef = useRef<HTMLDivElement>(null);
  const artistRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLElement>(null);
  const beamRefs = useRef<(HTMLDivElement | null)[]>([]);
  const shadeRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const activeRef = useRef(0);
  const playingRef = useRef(playing);
  playingRef.current = playing;

  const { scrollYProgress: entry } = useScroll({ target: sectionRef, offset: ["start end", "start start"] });
  const { scrollYProgress: pinned } = useScroll({ target: sectionRef, offset: ["start start", "end end"] });

  /* ribbon geometry follows the stage size */
  const geo = useRef({ w: 1, h: 1, R: 1, cx: 0, cy: 0, tapeW: 26 });
  const [ribbon] = useState(() => new Ribbon());
  useLayoutEffect(() => {
    const stage = stageRef.current!;
    const fit = () => {
      const w = stage.clientWidth;
      const h = stage.clientHeight;
      const D = Math.min(h * 0.95, w * 0.42);
      const R = D / 2;
      const cx = R * 0.28;
      const cy = h * 0.58;
      const reel = reelRef.current!;
      reel.style.width = `${D}px`;
      reel.style.left = `${cx - R}px`;
      reel.style.top = `${cy - R}px`;
      /* the ribbon leaves from under the reel's lower right and curves across to the artist */
      const X = (x: number) => (x / 1902) * w;
      const Y = (y: number) => (y / 862) * h;
      const d =
        `M ${cx + R * 0.35} ${cy + R * 0.62} C ${cx + R * 0.8} ${cy + R * 0.66}, ${X(420)} ${Y(562)}, ${X(470)} ${Y(560)} ` +
        `C ${X(760)} ${Y(640)}, ${X(980)} ${Y(380)}, ${X(1300)} ${Y(470)} ` +
        `S ${X(1620)} ${Y(640)}, ${w + 60} ${Y(520)}`;
      svgRef.current!.setAttribute("viewBox", `0 0 ${w} ${h}`);
      pathRef.current!.setAttribute("d", d);
      ribbon.shape(pathRef.current!);
      trace();
      /* the truss light: aimed at the artist's right shoulder side, from above the frame */
      const el = artistRef.current!;
      const ah = el.offsetHeight;
      const aw = (ah * 495) / 1401;
      const aimX = el.offsetLeft + aw * 0.28;
      const aimY = el.offsetTop + ah * 0.45;
      const fromY = h * -0.05;
      const slope = 0.33;
      const fromX = aimX + slope * (aimY - fromY);
      const feet = el.offsetTop + ah;
      const reach = Math.hypot(fromX - aimX, feet - fromY);
      const set = (k: string, v: string) => stage.style.setProperty(k, v);
      set("--bx", `${fromX.toFixed(1)}px`);
      set("--by", `${fromY.toFixed(1)}px`);
      set("--bl", `${Math.max(0, fromX - reach * 0.7).toFixed(1)}px`); /* nothing to draw left of here */
      set("--ba", `${(180 + (Math.atan(slope) * 180) / Math.PI).toFixed(2)}deg`);
      set("--bs", `${((Math.atan((aw * 0.6) / reach) * 180) / Math.PI).toFixed(2)}deg`);
      set("--bd", `${reach.toFixed(1)}px`);
      set("--bfloor", `${feet.toFixed(1)}px`);
      set("--bpool", `${(aimX - slope * (feet - aimY)).toFixed(1)}px`);
      set("--baw", `${aw.toFixed(1)}px`);
      const tapeW = Math.max(26, h * 0.067);
      stage.style.setProperty("--tape-w", `${tapeW}px`);
      geo.current = { w, h, R, cx, cy, tapeW };
      draw();
    };
    const ro = new ResizeObserver(fit);
    ro.observe(stage);
    fit();
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const trace = () => {
    const d = ribbon.path();
    svgRef.current!.querySelectorAll("path").forEach((el) => el.setAttribute("d", d));
  };

  /* one frame: reel spin, ribbon draw + running glints, years along the ribbon */
  const spin = useRef({ under: 0, idle: 0, last: 0, scratch: 0, rub: false, lamp: 0, sx: 0, sy: 0, mx: -1e4, my: -1e4 });
  const still = useRef(reducedMotion()).current;
  const draw = (now = performance.now()) => {
    const { R, cx, cy, tapeW, w, h } = geo.current;
    const len = ribbon.length;
    const e = entry.get();
    const raw = pinned.get();
    const p = clamp(raw / ABOUT_SPAN);
    const under = clamp((raw - ABOUT_SPAN) / (1 - ABOUT_SPAN));
    const sp = spin.current;
    if (under >= 1 && sp.under >= 1) return; /* fully covered: nothing to draw */
    if (under !== sp.under) {
      sp.under = under;
      stageRef.current!.style.transform = under ? `scale(${(1 - under * 0.07).toFixed(4)})` : "";
      if (shadeRef.current) shadeRef.current.style.opacity = (under * 0.72).toFixed(3);
    }
    const dt = sp.last ? Math.min(0.05, (now - sp.last) / 1000) : 0;
    sp.last = now;
    if (playingRef.current) sp.idle += dt * 24; /* the reel keeps turning while music plays */

    const roll = 1 - easeInOut(clamp(e / 0.85));

    /* the mouse, in stage pixels, and how fast it is moving */
    const box = stageRef.current!.getBoundingClientRect();
    const mx = pointer.px - box.left;
    const my = pointer.py - box.top;
    const fresh = pointer.inside && sp.mx > -5e3 && dt > 0;
    const vx = fresh ? (mx - sp.mx) / dt : 0;
    const vy = fresh ? (my - sp.my) / dt : 0;
    sp.mx = pointer.inside ? mx : -1e4;
    sp.my = pointer.inside ? my : -1e4;
    const moving = Math.hypot(vx, vy) > 20;

    /* scratching: the disc is dragged round by the mouse while it sweeps across, then coasts */
    const rx = mx - (cx - roll * R * 1.3);
    const ry = my - cy;
    const rr = Math.hypot(rx, ry);
    const onDisc = pointer.inside && rr < R * 0.97 && rr > R * 0.12 && my < h;
    if (onDisc && moving) {
      const turn = ((rx * vy - ry * vx) / (rr * rr)) * (180 / Math.PI);
      sp.scratch += (Math.max(-900, Math.min(900, turn)) - sp.scratch) * (1 - Math.exp(-dt * 22));
    } else sp.scratch *= Math.exp(-dt * (onDisc ? 5 : 1.8));
    if (Math.abs(sp.scratch) < 0.5) sp.scratch = 0;
    sp.idle += sp.scratch * dt;
    const rub = Math.abs(sp.scratch) > 30;
    if (rub) deck.bend(Math.max(-1200, Math.min(1200, sp.scratch * 1.7)), onDisc && moving ? clamp(Math.abs(sp.scratch) / 500) : 0);
    else if (sp.rub) deck.bend(0);
    sp.rub = rub;

    const angle = -roll * 220 + p * 1500 + sp.idle;
    if (discRef.current) discRef.current.style.transform = `rotate(${angle.toFixed(2)}deg)`;
    if (reelRef.current) reelRef.current.style.transform = `translate3d(${(-roll * R * 1.3).toFixed(1)}px, 0, 0)`;

    /* parallax and the lamp follow the mouse on a slow ease; the grooves are concentric, so
       turning the light layer is the same as walking the lamp around the disc */
    const ease = still ? 0 : 1 - Math.exp(-dt * 4);
    sp.sx += (pointer.x.get() - sp.sx) * ease;
    sp.sy += (pointer.y.get() - sp.sy) * ease;
    sp.lamp += (sp.sx * 64 + sp.sy * 46 - sp.lamp) * ease;
    for (const el of lightRefs.current) if (el) el.style.transform = `rotate(${sp.lamp.toFixed(2)}deg)`;

    if (!still) {
      const v = velocity.get();
      if (Math.abs(v) > 6) ribbon.shiver(Math.sign(v) * Math.min(22, Math.abs(v) * 0.45), now / 1000);
      if (moving) ribbon.pluck(mx, my, vx, vy, tapeW * 0.75);
      if (ribbon.awake) {
        ribbon.advance(dt);
        trace();
      }
    }

    const drawn = clamp(smooth(0.45, 1, e) * 0.75 + smooth(0, INTRO, p) * 0.25);
    const svg = svgRef.current;
    if (svg) {
      svg.style.setProperty("--len", `${len + 80}`); /* slack for a stretched ribbon */
      svg.style.setProperty("--off", `${((len + 80) * (1 - drawn)).toFixed(1)}`);
      svg.style.setProperty("--run", `${(-p * 4200 - sp.idle * 6).toFixed(1)}`);
      svg.style.setProperty("--runop", smooth(0.92, 1, drawn).toFixed(3)); /* glints only once the ribbon is out */
    }

    const cur = chapterAt(p);
    /* the last digit of the year is on a drum, geared to the scroll */
    if (digitRef.current) digitRef.current.style.transform = `translateY(${(-cur).toFixed(4)}em)`;
    markerRefs.current.forEach((el, i) => {
      if (!el) return;
      const f = focusAt(w) + (i - cur) * SPACING;
      const pt = ribbon.at(clamp(f));
      const near = clamp(1 - Math.abs(i - cur));
      const edgeFade = smooth(0.1, 0.2, f) * (1 - smooth(0.9, 0.98, f));
      const shown = f < drawn ? 1 : 0; /* a year only appears once the ribbon has reached it */
      el.style.transform = `translate3d(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${(0.62 + 0.38 * near).toFixed(3)})`;
      el.style.opacity = (edgeFade * shown * (0.45 + 0.55 * near)).toFixed(3);
      el.style.visibility = edgeFade * shown > 0.02 ? "visible" : "hidden";
      el.dataset.on = String(near > 0.5);
    });
    const idx = Math.round(cur);
    if (idx !== activeRef.current) {
      activeRef.current = idx;
      setActive(idx);
    }

    const show = smooth(0.55, 1, e);
    if (copyRef.current) {
      copyRef.current.style.opacity = show.toFixed(3);
      copyRef.current.style.transform = `translate3d(${(sp.sx * -10).toFixed(1)}px, ${((1 - show) * 30 - sp.sy * 6).toFixed(1)}px, 0)`;
    }
    if (artistRef.current) {
      const a = smooth(0.6, 1, e);
      artistRef.current.style.opacity = a.toFixed(3);
      artistRef.current.style.transform = `translate3d(${((1 - a) * 60 - sp.sx * 44).toFixed(1)}px, ${(sp.sy * -8).toFixed(1)}px, 0)`;
    }
    /* the lamp strikes once the stage has landed, and hangs a little loose under the mouse */
    const struck = String(e > 0.9);
    if (stageRef.current!.dataset.struck !== struck) stageRef.current!.dataset.struck = struck;
    for (const el of beamRefs.current) if (el) el.style.transform = `rotate(${(sp.sx * 1.1).toFixed(3)}deg)`;
    if (barRef.current) barRef.current.style.transform = `scaleX(${clamp(p).toFixed(4)})`;
  };

  /* run frames only while the section is on screen */
  useEffect(() => {
    const el = sectionRef.current!;
    let raf = 0;
    let visible = false;
    const loop = (t: number) => {
      draw(t);
      raf = visible ? requestAnimationFrame(loop) : 0;
    };
    const io = new IntersectionObserver(([en]) => {
      visible = en.isIntersecting;
      if (visible && !raf) raf = requestAnimationFrame(loop);
    });
    io.observe(el);
    return () => {
      visible = false;
      io.disconnect();
      cancelAnimationFrame(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ch = CHAPTERS[active];

  return (
    <section ref={sectionRef} id="about" className="about" style={{ height: `${ABOUT_SVH}svh` }} aria-label="About">
      <div ref={stageRef} className="about-stage" inert={away}>
        {/* the ribbon runs behind the reel and the artist */}
        <svg ref={svgRef} className="about-tape" aria-hidden>
          <defs>
            <linearGradient id="tapeBody" x1="0" x2="0" y1="0" y2="1" gradientUnits="objectBoundingBox">
              <stop offset="0" stopColor="#3b2416" />
              <stop offset="0.5" stopColor="#4d2f1c" />
              <stop offset="1" stopColor="#2a190f" />
            </linearGradient>
          </defs>
          <path className="t-edge" />
          <path ref={pathRef} className="t-body" />
          <path className="t-sheen" />
          <path className="t-run" />
        </svg>

        <div
          ref={(el) => {
            beamRefs.current[0] = el;
          }}
          className="beam"
          aria-hidden
        >
          <i />
        </div>
        <div className="beam-pool" aria-hidden />

        <div ref={reelRef} className="reel" data-cursor="Scratch" aria-hidden>
          <img ref={discRef} src="/about/reel.webp" alt="" draggable={false} decoding="async" />
          {/* the light does not turn with the disc; it follows the mouse. The two layers turn
              separately: a shared wrapper would cut their blending off from the disc below */}
          {["reel-shade", "reel-spec"].map((c, i) => (
            <span
              key={c}
              ref={(el) => {
                lightRefs.current[i] = el;
              }}
              className={c}
            />
          ))}
          <span className="reel-rim" />
        </div>

        {CHAPTERS.map((c, i) => (
          <button
            key={c.year}
            ref={(el) => {
              markerRefs.current[i] = el;
            }}
            className="about-year"
            data-cursor={i === active ? "Find the tape" : i < active ? "◂◂ Rewind" : "Forward ▸▸"}
            aria-label={i === active ? `Find ${c.title} on the shelf` : `Go to ${c.year}, ${c.title}`}
            onClick={() => (i === active ? onHear(c.title) : scrollToY(chapterY(i)))}
          >
            <b>{c.year}</b>
            <span>{c.title}</span>
          </button>
        ))}

        {/* liner-notes card, centred between the reel and the artist */}
        <div ref={copyRef} className="about-copy">
          <div className="ab-top">
            About <i>—</i> <b key={`c${active}`}>{pad(active + 1)}</b> / {pad(N)}
          </div>

          <h2 className="ab-head" aria-label={`Rewind to ${ch.year}.`}>
            <span aria-hidden>
              Rewind to{" "}
              <em>
                202
                <span className="ab-drum">
                  <span ref={digitRef}>
                    {CHAPTERS.map((c) => (
                      <b key={c.year}>{c.year.slice(-1)}</b>
                    ))}
                  </span>
                </span>
              </em>
              .
            </span>
          </h2>

          {/* words arrive one after another */}
          <p className="ab-text" key={`p${active}`}>
            {ch.copy.split(" ").map((w, i) => (
              <span key={i} style={{ "--i": i } as CSSProperties}>
                {w}{" "}
              </span>
            ))}
          </p>
        </div>

        <div ref={artistRef} className="about-artist">
          <Character className="h-full" lit />
        </div>
        {/* the haze between the artist and us */}
        <div
          ref={(el) => {
            beamRefs.current[1] = el;
          }}
          className="beam beam-near"
          aria-hidden
        />

        <div className="about-scroll">
          <span className="about-mono">Scroll — the reel turns</span>
          <i>
            <b ref={barRef} />
          </i>
        </div>
        <div ref={shadeRef} className="absolute inset-0 bg-black opacity-0 pointer-events-none" aria-hidden />
      </div>
    </section>
  );
}
