import { useEffect, useRef } from "react";
import { reducedMotion, velocity } from "../system/smoothScroll";

/* Site-wide ticker: a fixed band along the bottom of every section, hazard
   stripes at both ends, the now-loaded tape running between them. It behaves
   like tape: scrolling down winds it on, scrolling up runs it backwards, and
   it slows under the mouse. Click to play / pause from anywhere.
   The run itself is a compositor animation, so it costs the page nothing; only
   its speed is steered from here, and only while that is changing.
   The pinned stages stop TICKER_H short of the viewport so nothing sits under it. */
export const TICKER_H = 34;
const CRUISE = 48; /* px per second */

type Props = { title: string; track: string; playing: boolean; onToggle: () => void };

export default function Ticker({ title, track, playing, onToggle }: Props) {
  const runRef = useRef<HTMLSpanElement>(null);
  const leanRef = useRef<HTMLSpanElement>(null);
  const hover = useRef(false);
  const wake = useRef(() => {});

  useEffect(() => {
    if (reducedMotion()) return;
    const el = runRef.current!;
    let anim: Animation | null = null;
    let raf = 0;
    let last = 0;
    let v = CRUISE;
    const build = () => {
      const half = el.offsetWidth / 2;
      if (!half) return;
      const at = anim?.effect?.getComputedTiming().progress ?? 0;
      anim?.cancel();
      anim = el.animate([{ transform: "translate3d(0,0,0)" }, { transform: `translate3d(${-half}px,0,0)` }], { duration: (half / CRUISE) * 1000, iterations: Infinity });
      /* the text is six copies, so half of it is always wider than the screen; start far in, so winding backwards never reaches the beginning */
      anim.currentTime = (half / CRUISE) * 1000 * (5000 + at);
      anim.playbackRate = v / CRUISE;
    };
    const steer = (now: number) => {
      const dt = Math.min(0.05, (now - (last || now)) / 1000) || 0.016;
      last = now;
      const wind = Math.max(-1500, Math.min(1500, velocity.get() * 26));
      const target = Math.abs(wind) > 30 ? wind + Math.sign(wind) * CRUISE : hover.current ? CRUISE * 0.25 : CRUISE;
      v += (target - v) * (1 - Math.exp(-dt * 6));
      const there = Math.abs(target - v) < 0.6;
      if (there) v = target;
      anim?.updatePlaybackRate(v / CRUISE);
      leanRef.current!.style.transform = there && target === CRUISE ? "" : `skewX(${Math.max(-16, Math.min(16, (v - CRUISE) * -0.014)).toFixed(2)}deg)`;
      raf = there && !velocity.get() ? 0 : requestAnimationFrame(steer);
      if (!raf) last = 0;
    };
    wake.current = () => {
      if (!raf) raf = requestAnimationFrame(steer);
    };
    build();
    const ro = new ResizeObserver(build);
    ro.observe(el);
    const off = velocity.on("change", () => wake.current());
    return () => {
      off();
      ro.disconnect();
      cancelAnimationFrame(raf);
      anim?.cancel();
    };
  }, []);

  const line =
    `Now loaded  ▸  ${title}, ${track}  ✦  Roni Mukherjee  ✦  巻き戻し OK  ✦  Kolkata  ✦  Big Scratch  ✦  Music, live, unreleased  ✦  `;
  const touch = (on: boolean) => () => {
    hover.current = on;
    wake.current();
  };
  return (
    <button
      type="button"
      className="ticker"
      style={{ height: TICKER_H }}
      data-playing={playing}
      data-cursor={playing ? "Pause" : "Play"}
      aria-label={`${playing ? "Pause" : "Play"}. Now loaded: ${title}, ${track}`}
      onClick={onToggle}
      onPointerEnter={touch(true)}
      onPointerLeave={touch(false)}
    >
      <span className="ticker-stripes" aria-hidden />
      <span className="ticker-run" aria-hidden>
        <span ref={leanRef}>
          <span ref={runRef}>
            {line.repeat(6)}
          </span>
        </span>
      </span>
      <span className="ticker-stripes" aria-hidden />
    </button>
  );
}
