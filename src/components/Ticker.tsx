import { useEffect, useRef } from "react";
import { reducedMotion, velocity } from "../system/smoothScroll";

/* Site-wide ticker: a fixed band along the bottom of every section, hazard
   stripes at both ends, the now-loaded tape running between them. It behaves
   like tape: scrolling down winds it on, scrolling up runs it backwards, and
   it slows under the mouse. Click to play / pause from anywhere.
   The pinned stages stop TICKER_H short of the viewport so nothing sits under it. */
export const TICKER_H = 34;
const CRUISE = 48; /* px per second */

type Props = { title: string; track: string; playing: boolean; onToggle: () => void };

export default function Ticker({ title, track, playing, onToggle }: Props) {
  const runRef = useRef<HTMLSpanElement>(null);
  const hover = useRef(false);

  useEffect(() => {
    if (reducedMotion()) return;
    const el = runRef.current!;
    let raf = 0;
    let last = performance.now();
    let x = 0;
    let v = CRUISE;
    let half = el.offsetWidth / 2;
    const ro = new ResizeObserver(() => (half = el.offsetWidth / 2));
    ro.observe(el);
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const wind = Math.max(-1500, Math.min(1500, velocity.get() * 26));
      const target = Math.abs(wind) > 30 ? wind + Math.sign(wind) * CRUISE : hover.current ? CRUISE * 0.25 : CRUISE;
      v += (target - v) * (1 - Math.exp(-dt * 6));
      if (half) x = (((x + v * dt) % half) + half) % half;
      const lean = Math.max(-16, Math.min(16, (v - CRUISE) * -0.014));
      el.style.transform = `translate3d(${(-x).toFixed(1)}px, 0, 0) skewX(${lean.toFixed(2)}deg)`;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  const line =
    `NOW LOADED ▸ ${title.toUpperCase()} — ${track.toUpperCase()}  ✦  ARCHIVE_001  ✦  巻き戻し OK  ✦  BIG SCRATCH  ✦  ` +
    `RONI MUKHERJEE  ✦  KOLKATA, IN  ✦  MUSIC / LIVE / UNRELEASED  ✦  `;
  return (
    <button
      type="button"
      className="ticker"
      style={{ height: TICKER_H }}
      data-playing={playing}
      data-cursor={playing ? "Pause" : "Play"}
      aria-label={`${playing ? "Pause" : "Play"}. Now loaded: ${title}, ${track}`}
      onClick={onToggle}
      onPointerEnter={() => (hover.current = true)}
      onPointerLeave={() => (hover.current = false)}
    >
      <span className="ticker-stripes" aria-hidden />
      <span className="ticker-run" aria-hidden>
        <span ref={runRef}>
          {line}
          {line}
        </span>
      </span>
      <span className="ticker-stripes" aria-hidden />
    </button>
  );
}
