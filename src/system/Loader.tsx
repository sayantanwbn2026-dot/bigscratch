import { useEffect, useRef, useState, type ReactNode } from "react";
import { useProgress } from "@react-three/drei";
import { reducedMotion } from "./smoothScroll";

/* Opening: the cassette lies in the dark. A stage lamp strikes, pans across it while the site loads, and
   the opening line is typed below; at the end the stage lights come up.
   The cassette is a picture of the 3D one behind it, in the same pose, size and place, and the line is
   typed where it stands in the opening shot, so when the loader fades nothing moves: it has become the site.
   lamp-*.webp are that same 3D cassette lit by the lamp alone, at seven points along its pan; they are
   added on top, two at a time, which is why its edges and hubs catch the light as it goes by.
   (A new resting pose in CassetteScene needs new pictures.)
   Meanwhile App paints the shelf underneath, so the flight through the hub
   later finds it ready instead of decoding artwork mid-move. */
const IMAGES = ["/shelf/artist.webp", "/shelf/tape.webp", "/shelf/cover-face.webp", "/shelf/cover-back.webp", "/shelf/cover-portrait.webp", "/about/reel.webp", "/about/reel-spec.webp", "/about/reel-shade.webp"];
const PAN = 2400; /* ms: the lamp's pan when nothing holds it up */
const GIVE_UP = 12; /* never hold the site hostage to a slow file */

const TALL = "(max-width: 1099px) and (max-aspect-ratio: 10/11)"; /* as in index.css */
const LAMPS = [0, 1, 2, 3, 4, 5, 6];
const REACH = 0.42; /* how far either side of the middle the lamp swings, in cassette boxes */
const STEP = 0.13; /* from one lamp picture to the next, in the same measure */
const clamp = (v: number) => Math.min(1, Math.max(0, v));

export default function Loader({ onDone, line, aside }: { onDone: () => Promise<void>; line: string; aside: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const still = useRef<HTMLImageElement>(null);
  const [phase, setPhase] = useState<"load" | "full" | "leave" | "gone">("load");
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

    const all = <T extends HTMLElement>(q: string) => Array.from(box.current!.querySelectorAll<T>(q));
    const [pans, lamps, [spill], letters, [caret]] = [".loader-pan", ".loader-lamp", ".loader-spill", ".loader-line i", ".loader-caret"].map((q) => all(q));
    const calm = reducedMotion();
    let face = false; /* the typeface of the line, so no letter changes shape once it is down */
    void document.fonts.load('20px "Courier Prime"').finally(() => (face = true));

    /* The lamp's whole pan, and the line typed along with it, is handed to the browser as one animation, and
       loading only sets how fast it plays. So it keeps going while this thread is busy building the 3D scene. */
    let pan: Animation[] = [];
    const rig = () => {
      if (calm) return;
      const from = pan[0] ? { time: pan[0].currentTime, rate: pan[0].playbackRate } : { time: 0, rate: 1 };
      pan.forEach((a) => a.cancel());
      const stage = box.current!.firstElementChild as HTMLElement;
      const [w, h] = [stage.clientWidth, stage.clientHeight];
      const tall = matchMedia(TALL).matches;
      const size = tall ? 1.27 * w : Math.min(1500, 1.25 * h, 1.5 * w);
      const points = Array.from({ length: 41 }, (_, i) => {
        const p = i / 40;
        const x = REACH * (p + p * p * (3 - 2 * p) - 1); /* eases in and out a little, as a lamp has weight */
        return { x, on: clamp(p * 9), turn: -Math.atan2(x * size, (tall ? 0.548 : 0.605) * h) }; /* it hangs .12 of the stage above the top edge */
      });
      const play = (el: HTMLElement, frames: Keyframe[]) => el.animate(frames, { duration: PAN, fill: "both" });
      const lands = letters.map((_, i) => 0.05 + (0.89 * i) / letters.length);
      const spot = (x: number, y: number) => `translate(${x}px, ${y}px)`;
      pan = [
        ...pans.map((el) => play(el, points.map(({ turn }) => ({ transform: `rotate(${turn}rad)` })))),
        ...lamps.map((el, i) => play(el, points.map(({ x, on }) => ({ opacity: on * clamp(1 - Math.abs(x / STEP + 3 - i)) })))),
        play(spill, points.map(({ x, on }) => ({ transform: `translateX(${x * size}px)`, opacity: on }))),
        /* each letter pushes the caret along */
        ...letters.map((el, i) => play(el, [{ opacity: 0 }, { opacity: 0, offset: lands[i] }, { opacity: 1, offset: lands[i] }, { opacity: 1 }])),
        play(caret, [
          { transform: spot(letters[0].offsetLeft, letters[0].offsetTop), offset: 0 },
          ...letters.flatMap((el, i) => {
            const before = letters[i - 1];
            const was = before ? spot(before.offsetLeft + before.offsetWidth, before.offsetTop) : spot(el.offsetLeft, el.offsetTop);
            return [
              { transform: was, offset: lands[i] },
              { transform: spot(el.offsetLeft + el.offsetWidth, el.offsetTop), offset: lands[i] },
            ];
          }),
          { transform: spot(letters.at(-1)!.offsetLeft + letters.at(-1)!.offsetWidth, letters.at(-1)!.offsetTop), offset: 1 },
        ]),
      ];
      pan.forEach((a) => {
        a.currentTime = from.time;
        a.playbackRate = from.rate;
      });
    };
    window.addEventListener("resize", rig);

    /* all of it waits for the picture and the typeface, but not for long */
    let t0 = performance.now();
    let seen = false;
    let last = t0;
    let p = 0;
    let gear = 1;
    let raf = 0;
    let live = true;
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!seen) {
        seen = (face && !!still.current?.complete) || now - t0 > 2500;
        if (!seen) {
          raf = requestAnimationFrame(tick);
          return;
        }
        t0 = now;
        box.current!.dataset.lit = "";
        rig();
      }
      const age = (now - t0) / 1000;
      const scene = useProgress.getState();
      const loaded = 70 * (scene.total ? scene.loaded / scene.total : age > 4 ? 1 : 0) + (20 * images) / IMAGES.length + 10 * fonts;
      const goal = age > GIVE_UP || loaded > 99.9 ? 1 : loaded / 100;
      /* full speed while there is ground to cover, slower as it catches up with what has loaded, never quite
         still. A few gears, not a sliding scale: each change restarts the animation, and it must not stutter */
      const ahead = goal - p;
      const rate = goal >= 1 || ahead > 0.3 ? 1 : ahead > 0.1 ? 0.4 : 0.05;
      if (calm) {
        p = Math.min(1, p + (rate * dt * 1000) / PAN);
        box.current?.style.setProperty("--p", p.toFixed(3));
      } else {
        p = clamp(Number(pan[0].currentTime) / PAN);
        if (rate !== gear) pan.forEach((a) => a.updatePlaybackRate(rate));
        gear = rate;
      }
      if (p < 1 || goal < 1) {
        raf = requestAnimationFrame(tick);
        return;
      }
      setPhase("full");
      /* let the stage lights begin to come up before the scenes behind are run through */
      const lights = new Promise((r) => window.setTimeout(r, calm ? 0 : 750));
      void Promise.all([doneRef.current(), lights]).finally(() => live && setPhase("leave"));
    };
    raf = requestAnimationFrame(tick);
    return () => {
      live = false;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", rig);
      pan.forEach((a) => a.cancel());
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
        <div className="stage-halo" />
        <div className="stage-pool" />
        <i className="loader-spill" />
        <picture>
          <source media={TALL} srcSet="/loader/tape-tall.webp" />
          <img ref={still} className="loader-tape" src="/loader/tape-wide.webp" alt="" />
        </picture>
        <div className="loader-pan">
          <i className="loader-dark" />
        </div>
        {LAMPS.map((i) => (
          <picture key={i}>
            <source media={TALL} srcSet={`/loader/lamp-tall-${i + 1}.webp`} />
            <img className="loader-tape loader-lamp" src={`/loader/lamp-wide-${i + 1}.webp`} alt="" />
          </picture>
        ))}
        <picture>
          <source media={TALL} srcSet="/loader/tape-tall.webp" />
          <img className="loader-tape loader-flash" src="/loader/tape-wide.webp" alt="" />
        </picture>
        <div className="loader-pan">
          <img className="loader-shaft" src="/loader/shaft.webp" alt="" />
        </div>
        <div className="loader-foot">
          <div className="hero-foot">
            <div>
              <p className="hero-name">Roni Mukherjee, Kolkata</p>
              <p className="hero-line voice loader-line">
                {Array.from(line, (c, i) => (
                  <i key={i}>{c}</i>
                ))}
                <b className="loader-caret" />
              </p>
            </div>
            <div className="invisible" inert>
              {aside}
            </div>
          </div>
        </div>
        <div className="stage-vignette" />
      </div>
    </div>
  );
}
