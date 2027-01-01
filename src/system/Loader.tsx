import { useEffect, useRef, useState } from "react";
import { useProgress } from "@react-three/drei";
import { reducedMotion } from "./smoothScroll";

/* Opening: the cassette lies in the dark and a beam crosses it while the site loads, lighting it as
   it goes. The picture is the opening shot itself, in the same pose, size and place as the 3D cassette
   behind it, so when the loader fades the picture simply becomes the real one.
   Meanwhile App paints the shelf underneath, so the flight through the hub
   later finds it ready instead of decoding artwork mid-move. */
const IMAGES = ["/shelf/artist.webp", "/shelf/tape.webp", "/shelf/cover-face.webp", "/shelf/cover-back.webp", "/shelf/cover-portrait.webp", "/about/reel.webp", "/about/reel-spec.webp", "/about/reel-shade.webp"];
const MIN_SECONDS = 1.7;
const GIVE_UP = 12; /* never hold the site hostage to a slow file */

export default function Loader({ onDone }: { onDone: () => Promise<void> }) {
  const box = useRef<HTMLDivElement>(null);
  const still = useRef<HTMLImageElement>(null);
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

    /* the light waits for the picture it falls on, but not for long */
    let t0 = performance.now();
    let seen = false;
    let last = t0;
    let shown = 0;
    let raf = 0;
    let live = true;
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!seen) {
        seen = !!still.current?.complete || now - t0 > 2500;
        if (!seen) {
          raf = requestAnimationFrame(tick);
          return;
        }
        t0 = now;
      }
      const age = (now - t0) / 1000;
      const scene = useProgress.getState();
      const loaded = 70 * (scene.total ? scene.loaded / scene.total : age > 4 ? 1 : 0) + (20 * images) / IMAGES.length + 10 * fonts;
      const real = age > GIVE_UP ? 100 : loaded;
      shown = Math.min(real, shown + Math.max((real - shown) * 5, 8) * dt, (100 * age) / MIN_SECONDS);
      box.current?.style.setProperty("--p", (shown / 100).toFixed(4));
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
    <div ref={box} className="loader" data-phase={phase} role="status" aria-label="Loading">
      <div className="loader-stage" aria-hidden>
        <picture>
          <source media="(max-width: 1099px) and (max-aspect-ratio: 10/11)" srcSet="/loader/tape-tall.webp" />
          <img ref={still} className="loader-tape" src="/loader/tape-wide.webp" alt="" />
        </picture>
        <div className="loader-sweep">
          <i className="loader-dark" />
          <i className="loader-beam" />
        </div>
      </div>
    </div>
  );
}
