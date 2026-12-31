import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { useScroll } from "framer-motion";
import Character from "../shelf/Character";
import Still from "../Still";
import { deck } from "../../audio/deck";
import { pointer } from "../../system/pointer";
import { reducedMotion, scrollToY, velocity } from "../../system/smoothScroll";
import { chapterY } from "../../system/journey";
import { ABOUT_SPAN, ABOUT_SVH, CHAPTERS, INTRO, chapterAt } from "./chapters";
import { Ribbon } from "./ribbon";
import { numberWord } from "../../utils/words";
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

   The artist and the words stay put. Under the mouse: the reel can be scratched (sweep across it and it follows,
   with the playing tape bending along), the lamp swings round so the highlights
   travel over the grooves, the ribbon can be plucked like a string, and the
   years are buttons. */

const N = CHAPTERS.length;
/* where along the ribbon the current year sits; further left on narrow screens, clear of the artist */
const focusAt = (w: number) => (w < 900 ? 0.5 : 0.6);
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
  const discRef = useRef<HTMLCanvasElement>(null);
  const tapeRef = useRef<HTMLCanvasElement>(null);
  const lightRefs = useRef<(HTMLCanvasElement | null)[]>([]);
  const digitRef = useRef<HTMLSpanElement>(null);
  const markerRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const copyRef = useRef<HTMLDivElement>(null);
  const artistRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLElement>(null);
  const shadeRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const activeRef = useRef(0);
  const [lit, setLit] = useState(false); /* the truss light on the artist */
  const litRef = useRef(false);
  const lampRef = useRef<HTMLDivElement>(null);
  const playingRef = useRef(playing);
  playingRef.current = playing;

  const { scrollYProgress: entry } = useScroll({ target: sectionRef, offset: ["start end", "start start"] });
  const { scrollYProgress: pinned } = useScroll({ target: sectionRef, offset: ["start start", "end end"] });

  /* ribbon geometry follows the stage size */
  const geo = useRef({ w: 1, h: 1, R: 1, cx: 0, cy: 0, tapeW: 26, tall: false, top: 0, dpr: 1, body: "" as string | CanvasGradient, key: "" });
  const [ribbon] = useState(() => new Ribbon());
  useLayoutEffect(() => {
    const stage = stageRef.current!;
    const fit = () => {
      const w = stage.clientWidth;
      const h = stage.clientHeight;
      const tall = w < 1100 && h > w * 1.2; /* phones and tablets held upright */
      const low = h < 480 ? 34 : 0; /* a phone on its side: the tape hangs lower, clear of the words */
      const D = tall ? Math.min(w * 0.78, h * 0.44) : Math.min(h * 0.95, w * 0.42);
      const R = D / 2;
      const cx = tall ? R * 0.12 : R * 0.28;
      const cy = h * (tall ? 0.735 : 0.58);
      const reel = reelRef.current!;
      reel.style.width = `${D}px`;
      reel.style.left = `${cx - R}px`;
      reel.style.top = `${cy - R}px`;
      /* the ribbon leaves from under the reel's lower right and curves across to the artist */
      const X = (x: number) => (x / 1902) * w;
      const Y = (y: number) => (y / 862) * h + low;
      const d = tall
        ? `M ${cx + R * 0.3} ${cy + R * 0.2} C ${cx + R * 1.25} ${cy + R * 0.1}, ${w * 0.2} ${h * 0.5}, ${w * 0.46} ${h * 0.5} ` + `S ${w * 0.8} ${h * 0.62}, ${w + 60} ${h * 0.5}`
        : `M ${cx + R * 0.35} ${cy + R * 0.62} C ${cx + R * 0.8} ${cy + R * 0.66}, ${X(420)} ${Y(562)}, ${X(470)} ${Y(560)} ` +
        `C ${X(760)} ${Y(640)}, ${X(980)} ${Y(380)}, ${X(1300)} ${Y(470)} ` +
        `S ${X(1620)} ${Y(640)}, ${w + 60} ${Y(520)}`;
      ribbon.shape(d);
      const tapeW = Math.max(26, h * 0.067) * (tall ? 0.8 : 1);
      /* the canvas is only as tall as the tape hangs, with room for it to be plucked */
      const canvas = tapeRef.current!;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const [lo, hi] = ribbon.span;
      const top = Math.floor(lo - tapeW / 2 - 50);
      const tapeH = Math.ceil(hi + tapeW / 2 + 50) - top;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(tapeH * dpr);
      canvas.style.cssText = `top:${top}px;height:${tapeH}px`;
      const body = canvas.getContext("2d")!.createLinearGradient(0, lo - tapeW / 2, 0, hi + tapeW / 2);
      for (const [at, c] of [[0, "#3b2416"], [0.5, "#4d2f1c"], [1, "#2a190f"]] as const) body.addColorStop(at, c);
      geo.current = { w, h, R, cx, cy, tapeW, tall, top, dpr, body, key: "" };
      draw();
    };
    const ro = new ResizeObserver(fit);
    ro.observe(stage);
    fit();
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* the tape: a dark edge, the brown body, a soft sheen, and glints that run along it as it moves */
  const paintTape = (drawn: number, run: number, glint: number) => {
    const g = geo.current;
    const key = `${drawn.toFixed(4)} ${run.toFixed(1)} ${glint.toFixed(2)}`;
    if (key === g.key && !ribbon.awake) return;
    g.key = ribbon.awake ? "" : key;
    const canvas = tapeRef.current!;
    const ctx = canvas.getContext("2d")!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (drawn <= 0) return;
    ctx.setTransform(g.dpr, 0, 0, g.dpr, 0, -g.top * g.dpr);
    ctx.lineJoin = "round";
    ribbon.trace(ctx, drawn);
    const line = (color: string | CanvasGradient, width: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
    };
    ctx.lineCap = "butt";
    line("#120a06", g.tapeW + 4);
    line(g.body, g.tapeW);
    line("rgba(255,190,140,.1)", g.tapeW * 0.34);
    if (glint > 0.01) {
      ctx.lineCap = "round";
      ctx.setLineDash([140, 420]);
      ctx.lineDashOffset = run % 560;
      ctx.globalAlpha = glint;
      line("rgba(255,214,178,.09)", g.tapeW * 0.24);
      line("rgba(255,214,178,.12)", g.tapeW * 0.13);
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
  };

  /* one frame: reel spin, ribbon draw + running glints, years along the ribbon */
  const spin = useRef({ under: 0, idle: 0, last: 0, scratch: 0, rub: false, lamp: 0, sx: 0, sy: 0, mx: -1e4, my: -1e4 });
  const still = useRef(reducedMotion()).current;
  const draw = (now = performance.now()) => {
    const { R, cx, cy, tapeW, w, h, tall } = geo.current;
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

    /* the lamp follows the mouse on a slow ease; the grooves are concentric, so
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
      if (ribbon.awake) ribbon.advance(dt);
    }

    const drawn = clamp(smooth(0.45, 1, e) * 0.75 + smooth(0, INTRO, p) * 0.25);
    paintTape(drawn, -p * 4200 - sp.idle * 6, smooth(0.92, 1, drawn)); /* glints only once the ribbon is out */

    const cur = chapterAt(p);
    /* the last digit of the year is on a drum, geared to the scroll */
    if (digitRef.current) digitRef.current.style.transform = `translateY(${(-cur * 1.08).toFixed(4)}em)`;
    markerRefs.current.forEach((el, i) => {
      if (!el) return;
      const f = focusAt(w) + (i - cur) * SPACING;
      const pt = ribbon.at(clamp(f));
      const near = clamp(1 - Math.abs(i - cur));
      /* the next year waits out of sight behind the artist; on a phone only the current one has room */
      const edgeFade = tall ? smooth(0.32, 0.45, f) * (1 - smooth(0.55, 0.66, f)) : smooth(0.1, 0.2, f) * (1 - smooth(focusAt(w) + 0.1, focusAt(w) + 0.18, f));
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

    /* every year turns the light up: a glow in the first, everything it has in the last */
    if (lampRef.current) lampRef.current.style.opacity = (0.16 + 0.84 * Math.pow(clamp(cur / (N - 1)), 1.2)).toFixed(3);
    const lamp = e > 0.96;
    if (lamp !== litRef.current) {
      litRef.current = lamp;
      setLit(lamp);
    }

    const show = smooth(0.55, 1, e);
    if (copyRef.current) {
      copyRef.current.style.opacity = show.toFixed(3);
      copyRef.current.style.transform = `translate3d(0, ${((1 - show) * 30).toFixed(1)}px, 0)`;
    }
    if (artistRef.current) {
      const a = smooth(0.6, 1, e);
      artistRef.current.style.opacity = a.toFixed(3);
      artistRef.current.style.transform = `translate3d(${((1 - a) * 60).toFixed(1)}px, 0, 0)`;
    }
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
        <canvas ref={tapeRef} className="about-tape" aria-hidden />

        <div ref={reelRef} className="reel" data-cursor="Scratch" aria-hidden>
          <Still ref={discRef} src="/about/reel.webp" />
          {/* the light does not turn with the disc; it follows the mouse. The two layers turn
              separately: a shared wrapper would cut their blending off from the disc below */}
          {["reel-shade", "reel-spec"].map((c, i) => (
            <Still
              key={c}
              src={`/about/${c}.webp`}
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
          <p className="ab-top voice" key={`c${active}`}>
            Chapter {numberWord(active + 1)}
          </p>

          <h2 className="ab-head" aria-label={`Rewind to ${ch.year}.`}>
            <span aria-hidden>
              Rewind to{" "}
              <em>
                202
                <span className="ab-drum">
                  <span ref={digitRef}>
                    {CHAPTERS.map((c) => (
                      <b key={c.year}>
                        {c.year.slice(-1)}
                        <i>.</i>
                      </b>
                    ))}
                  </span>
                </span>
              </em>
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
          <Character className="h-full" beam={{ on: lit, ref: lampRef }} />
        </div>

        <div className="about-scroll">
          <span>{CHAPTERS[0].year}</span>
          <i>
            <b ref={barRef} />
          </i>
          <span>{CHAPTERS[N - 1].year}</span>
        </div>
        <div ref={shadeRef} className="absolute inset-0 bg-black opacity-0 pointer-events-none" aria-hidden />
      </div>
    </section>
  );
}
