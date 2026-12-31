import { useRef } from "react";

/* Track position bar: click to seek, ← → to nudge; hovering previews the time. */
const toTime = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export default function Scrub({ elapsed, length, onSeek, className = "" }: { elapsed: number; length: number; onSeek: (sec: number) => void; className?: string }) {
  const tipRef = useRef<HTMLSpanElement>(null);
  const at = (e: React.MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
  };
  const progress = Math.min(1, elapsed / length);
  return (
    <div
      className={`scrub ${className}`}
      role="slider"
      tabIndex={0}
      aria-label="Track position"
      aria-valuemin={0}
      aria-valuemax={length}
      aria-valuenow={Math.min(elapsed, length)}
      aria-valuetext={toTime(Math.min(elapsed, length))}
      data-cursor=""
      onPointerMove={(e) => {
        const f = at(e);
        e.currentTarget.style.setProperty("--at", f.toFixed(4));
        if (tipRef.current) tipRef.current.textContent = toTime(f * length);
      }}
      onClick={(e) => onSeek(Math.floor(at(e) * length))}
      onKeyDown={(e) => {
        const d = e.key === "ArrowRight" ? 5 : e.key === "ArrowLeft" ? -5 : 0;
        if (!d) return;
        e.preventDefault();
        e.stopPropagation();
        onSeek(Math.min(length - 1, Math.max(0, elapsed + d)));
      }}
    >
      <em />
      <i style={{ transform: `scaleX(${progress})` }} />
      <b style={{ left: `${progress * 100}%` }} />
      <span ref={tipRef} />
    </div>
  );
}
