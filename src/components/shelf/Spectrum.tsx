import { useEffect, useRef } from "react";
import { deck } from "../../audio/deck";

/* Live spectrum of the deck output; flat, dim bars while stopped. */
export default function Spectrum({ playing, bars = 24, className = "" }: { playing: boolean; bars?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext("2d")!;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    let raf = 0;
    const draw = () => {
      const w = c.clientWidth;
      const h = c.clientHeight;
      if (c.width !== Math.round(w * dpr)) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const data = deck.spectrum();
      const slot = w / bars;
      for (let i = 0; i < bars; i++) {
        /* low-mid weighted: most energy of the groove lives in the first bins */
        const v = data[Math.floor((i / bars) ** 1.4 * data.length * 0.8)] / 255;
        const bh = Math.max(2, v * h);
        const grad = ctx.createLinearGradient(0, h, 0, 0);
        grad.addColorStop(0, "#C72E0A");
        grad.addColorStop(1, v > 0.05 ? "#FF8A3D" : "rgba(242,229,207,.35)");
        ctx.fillStyle = v > 0.02 ? grad : "rgba(242,229,207,.28)";
        ctx.fillRect(i * slot + slot * 0.2, (h - bh) / 2, slot * 0.55, bh);
      }
      if (playing) raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [playing, bars]);

  return <canvas ref={ref} className={className} aria-hidden />;
}
