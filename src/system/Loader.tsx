import { useEffect, useRef, useState } from "react";
import { useProgress } from "@react-three/drei";
import { reducedMotion } from "./smoothScroll";

/* Opening: a tape counter winds to 100 while the cassette's textures, the
   artist, the reel and the fonts load, then the stage lights come up.
   Meanwhile App paints the shelf underneath, so the flight through the hub
   later finds it ready instead of decoding artwork mid-move. */
const IMAGES = ["/shelf/artist.webp", "/shelf/tape.webp", "/shelf/cover-face.webp", "/shelf/cover-back.webp", "/shelf/cover-portrait.webp", "/about/reel.webp", "/about/reel-spec.webp", "/about/reel-shade.webp"];
const MIN_SECONDS = 1.3;
const GIVE_UP = 12; /* never hold the site hostage to a slow file */

/* drum position for one digit: the last one turns steadily, the others carry over from 9 to 0 */
const drum = (v: number, place: number) => {
  if (!place) return v % 10;
  const below = (v / 10 ** (place - 1)) % 10;
  return (Math.floor(v / 10 ** place) % 10) + Math.max(0, below - 9);
};

export default function Loader({ onDone }: { onDone: () => Promise<void> }) {
  const drums = useRef<(HTMLElement | null)[]>([]);
  const [phase, setPhase] = useState<"load" | "leave" | "gone">("load");
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    let images = 0;
    let fonts = 0;
    IMAGES.forEach((src) => {
      const img = new Image();
      img.onload = img.onerror = () => (images += 1);
      img.src = src;
    });
    void document.fonts.ready.then(() => (fonts = 1));

    const t0 = performance.now();
    let last = t0;
    let shown = 0;
    let raf = 0;
    let live = true;
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const age = (now - t0) / 1000;
      const scene = useProgress.getState();
      const loaded = 70 * (scene.total ? scene.loaded / scene.total : age > 4 ? 1 : 0) + (20 * images) / IMAGES.length + 10 * fonts;
      const real = age > GIVE_UP ? 100 : loaded;
      shown = Math.min(real, shown + Math.max((real - shown) * 5, 8) * dt, (100 * age) / MIN_SECONDS);
      drums.current.forEach((el, i) => {
        if (el) el.style.transform = `translateY(${(-drum(shown, 2 - i)).toFixed(3)}em)`;
      });
      if (shown < 99.95) {
        raf = requestAnimationFrame(tick);
        return;
      }
      void doneRef.current().finally(() => live && setPhase("leave"));
    };
    raf = requestAnimationFrame(tick);
    return () => {
      live = false;
      cancelAnimationFrame(raf);
    };
  }, []);

  useEffect(() => {
    if (phase !== "leave") return;
    const t = window.setTimeout(() => setPhase("gone"), reducedMotion() ? 0 : 1100);
    return () => window.clearTimeout(t);
  }, [phase]);

  if (phase === "gone") return null;
  return (
    <div className="loader" data-phase={phase} role="status" aria-label="Loading">
      <div className="counter" aria-hidden>
        {[0, 1, 2].map((i) => (
          <span key={i} className="counter-cell">
            <span
              ref={(el) => {
                drums.current[i] = el;
              }}
            >
              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((d, k) => (
                <b key={k}>{d}</b>
              ))}
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}
