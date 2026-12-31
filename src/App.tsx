import { memo, useRef, useState, useCallback, useEffect, useMemo } from "react";
import { motion, animate, useMotionValue, useMotionValueEvent, useSpring, useTransform, useScroll } from "framer-motion";
import { deck } from "./audio/deck";
import CassetteScene from "./components/CassetteScene";
import { FlatCassette, SceneGuard } from "./components/SceneFallback";
import Ticker, { TICKER_H } from "./components/Ticker";
import ShelfSection, { type ShelfHandle } from "./components/shelf/ShelfSection";
import AboutSection from "./components/about/AboutSection";
import GallerySection from "./components/gallery/GallerySection";
import { RELEASES } from "./components/shelf/releases";
import { CHAPTERS } from "./components/about/chapters";
import { capital, numberWord } from "./utils/words";
import Cursor from "./system/Cursor";
import Header, { type NavTarget } from "./system/Header";
import ChapterRail from "./system/ChapterRail";
import Loader from "./system/Loader";
import { ACTS, SCENE_SVH, locate, sectionY, type SectionId } from "./system/journey";
import { jumpToY, lockScroll, reducedMotion, scrollToY, startSmoothScroll, velocity } from "./system/smoothScroll";

/* the story opens on how long it took to make */
const YEARS = capital(numberWord(Number(CHAPTERS[CHAPTERS.length - 1].year) - Number(CHAPTERS[0].year)));
const EASE = [0.22, 1, 0.36, 1] as const;
const ramp = (v: number, a: number, b: number) => Math.min(1, Math.max(0, (v - a) / (b - a)));
const Shelf = memo(ShelfSection);
const About = memo(AboutSection);
const Gallery = memo(GallerySection);
const LIVE = RELEASES.findIndex((r) => r.id === "live-archive");

/** where each header link leads */
const navY = (to: NavTarget) => (to === "work" ? sectionY("archive") : to === "music" || to === "live" ? sectionY("shelf") : to === "about" || to === "gallery" ? sectionY(to) : 0);

function ListenCTA({ playing, onToggle }: { playing: boolean; onToggle: () => void }) {
  return (
    <button onClick={onToggle} className="group flex items-center gap-4 cursor-pointer" aria-label={playing ? "Pause" : "Press play"}>
      <span className="listen-ring grid place-items-center w-[52px] h-[52px] rounded-full border-[1.5px] border-[#FF4B12] transition-all duration-300 group-hover:scale-110 group-hover:shadow-[0_0_28px_rgba(255,75,18,.55)] group-hover:bg-[#FF4B12]/10">
        {playing ? (
          <span className="flex gap-[3px]">
            {[0, 0.18, 0.36].map((d) => (
              <span key={d} className="w-[3px] h-[14px] bg-[#FF6A16] eq-bar" style={{ animationDelay: `${d}s` }} />
            ))}
          </span>
        ) : (
          <svg viewBox="0 0 24 24" className="w-[18px] h-[18px] ml-[2px]" fill="#FF4B12" aria-hidden>
            <path d="M7 4.5v15l13-7.5z" />
          </svg>
        )}
      </span>
      <span className="listen-label">{playing ? "Playing" : "Press play"}</span>
    </button>
  );
}

export default function App() {
  const heroRef = useRef<HTMLElement>(null);
  const [playing, setPlaying] = useState(false);
  const [ready, setReady] = useState(false); /* loader finished */
  const [section, setSection] = useState<SectionId>("tape");

  /* pointer → cassette tilt (smoothed again inside the 3D scene) */
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const tiltX = useSpring(mx, { stiffness: 80, damping: 20 });
  const tiltY = useSpring(my, { stiffness: 80, damping: 20 });
  const onMove = (e: React.MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    mx.set((e.clientX - r.left) / r.width - 0.5);
    my.set((e.clientY - r.top) / r.height - 0.5);
  };
  const onLeave = () => {
    mx.set(0);
    my.set(0);
  };

  /* One pinned scene, three acts over the scroll:
     hero  — hubs turn, cassette faces the camera, camera flies through the right hub
     shelf — the release rail (revealed through the hub); browsed by click and arrow keys
     row   — the cards leave the rail and line up side by side */
  const { scrollYProgress } = useScroll({ target: heroRef, offset: ["start start", "end end"] });
  const sceneP = scrollYProgress;
  const heroP = useTransform(sceneP, [0, ACTS.hero], [0, 1]);
  const rowP = useTransform(sceneP, [ACTS.shelf, ACTS.row], [0, 1]);
  /* About slides over this scene, which sinks back behind it */
  const coverScale = useTransform(sceneP, [ACTS.cover, 1], [1, 0.93]);
  const coverShade = useTransform(sceneP, [ACTS.cover, 1], [0, 0.72]);
  const fade = useTransform(heroP, [0, 0.2], [1, 0]);
  const footerEvents = useTransform(heroP, (v) => (v > 0.15 ? "none" : "auto"));

  /* Portal: the 3D scene reports the right hub's spindle hole as an on-screen
     circle every frame; the shelf is masked to it, so you see the lit shelf
     world inside the hole and it opens up as the camera passes through. */
  const portalX = useMotionValue(0);
  const portalY = useMotionValue(0);
  const portalR = useMotionValue(0);
  const portal = useMemo(() => ({ x: portalX, y: portalY, r: portalR }), [portalX, portalY, portalR]);
  /* before the flight it is painted but far too faint to see: that keeps it ready in memory, so it
     opens without a hitch the moment the camera reaches the hub */
  const [flat, setFlat] = useState(false); /* no 3D: the hole is cut out of the shelf here instead of in the scene */
  const shelfClip = useTransform([heroP, portalR, portalX, portalY], ([v, r, x, y]: number[]) => (v < 0.42 || r >= 1e5 ? "none" : `circle(${r}px at ${x}px ${y}px)`));
  const shelfOpacity = useTransform(heroP, [0.42, 0.56], [0.001, 1]);
  /* at full size while it waits unseen, so it is drawn once, sharp, and only ever moved after that */
  const shelfScale = useTransform(heroP, (v) => (v < 0.42 ? 1 : 1.16 - 0.16 * ramp(v, 0.6, 1)));
  const power = useMotionValue(0); /* stage lights: they catch, dip, then hold once the loader clears */
  const shelfEvents = useTransform(heroP, (v) => (v > 0.97 ? "auto" : "none"));
  /* until the flight the rail waits in its finished pose (unseen), so its cards are already drawn at full size */
  const intro = useTransform(heroP, (v) => (v < 0.42 ? 1 : ramp(v, 0.8, 1)));
  /* once the camera is through the hub the 3D canvas has nothing left to draw.
     The camera eases behind the scroll, so wait until it has really passed the
     hole (the portal reports fully open), not just until the scroll got there. */
  const [heroDone, setHeroDone] = useState(false);
  const checkHeroDone = () => setHeroDone(heroP.get() >= 0.999 && portalR.get() >= 1e5);
  useMotionValueEvent(heroP, "change", checkHeroDone);
  useMotionValueEvent(portalR, "change", checkHeroDone);

  const shelfRef = useRef<ShelfHandle>(null);
  const goSection = useCallback((id: SectionId) => scrollToY(sectionY(id)), []);
  const rewind = useCallback(() => scrollToY(0), []);
  const hear = useCallback((title: string) => {
    shelfRef.current?.pick(RELEASES.findIndex((r) => r.title === title));
    goSection("shelf");
  }, [goSection]);
  const onNav = useCallback((to: NavTarget) => {
    if (to === "live") shelfRef.current?.pick(LIVE);
    scrollToY(navY(to));
    history.replaceState(null, "", to === "top" ? location.pathname : `#${to}`);
  }, []);

  /* the page holds still until the loader clears; a #work / #music / #live / #about / #gallery link then opens there */
  useEffect(() => startSmoothScroll(), []);
  useEffect(() => lockScroll(!ready), [ready]);
  const onLoaded = useCallback(() => {
    const to = location.hash.slice(1) as NavTarget;
    if (to === "live") shelfRef.current?.pick(LIVE);
    const y = navY(to);
    if (y) jumpToY(y);
    setReady(true);
    if (reducedMotion()) power.set(1);
    else animate(power, [0, 0.55, 0.12, 0.8, 0.45, 1], { duration: 1.5, times: [0, 0.12, 0.2, 0.34, 0.44, 1], ease: "easeOut" });
  }, [power]);

  /* which section is on screen */
  const { scrollY } = useScroll();
  useMotionValueEvent(scrollY, "change", (y) => setSection(locate(y).section));

  /* playing tape wavers when the page is wound fast */
  useMotionValueEvent(velocity, "change", (v) => deck.bend(Math.max(-260, Math.min(260, v * 3))));

  /* the stand-in groove; its key follows the release / track on the shelf */
  const togglePlay = useCallback(() => {
    if (deck.playing) deck.stop();
    else deck.play();
    setPlaying(deck.playing);
  }, []);
  useEffect(() => () => deck.stop(), []);

  /* what the site-wide ticker announces; the shelf reports its loaded tape and track */
  const [nowPlaying, setNowPlaying] = useState({ title: RELEASES[0].title, track: RELEASES[0].tracks[0].name });

  const fadeUp = (delay: number) => ({
    initial: { opacity: 0, y: 12 },
    animate: ready ? { opacity: 1, y: 0 } : undefined,
    transition: { duration: 0.9, delay, ease: EASE },
  });

  /* what a click on the cassette would do, for the site cursor */
  const [over, setOver] = useState<"tape" | "hub" | null>(null);
  const [heroLive, setHeroLive] = useState(true); /* cassette takes the mouse only while it is at rest */
  const [shelfLive, setShelfLive] = useState(false); /* unseen controls stay out of the tab order */
  useMotionValueEvent(heroP, "change", (v) => {
    setHeroLive(v < 0.12);
    setShelfLive(v > 0.97);
  });
  const tapeLabel = !heroLive || !over ? undefined : over === "hub" ? "Enter" : playing ? "Pause" : "Play";

  return (
    <div className="bg-[#050505]">
      <Loader onDone={onLoaded} />
      <Cursor />
      <Header ready={ready} section={section} live={section === "shelf" && nowPlaying.title === RELEASES[LIVE].title} onNav={onNav} />
      <ChapterRail ready={ready} section={section} onGo={goSection} />
      <Ticker title={nowPlaying.title} track={nowPlaying.track} playing={playing} onToggle={togglePlay} />
      <section ref={heroRef} id="tape" className="relative" style={{ height: `${SCENE_SVH}svh` }}>
      <motion.div
        onMouseMove={onMove}
        onMouseLeave={onLeave}
        className="sticky top-0 overflow-hidden flex flex-col"
        style={{ scale: coverScale, willChange: "transform", height: `calc(100svh - ${TICKER_H}px)`, background: "var(--vhs), radial-gradient(ellipse 80% 65% at 50% 50%, #120c09 0%, #070505 55%, #040404 100%) #040404" }}
      >
        {/* the tape shelf: behind the canvas, seen through the right hub's hole */}
        <motion.section
          style={ready ? { opacity: shelfOpacity, clipPath: flat ? shelfClip : "none", pointerEvents: shelfEvents, willChange: "opacity" } : { opacity: 1, clipPath: "none", pointerEvents: "none", willChange: "opacity" }}
          className="absolute inset-0 z-0"
          aria-label="Releases"
          inert={!shelfLive || section === "about" || section === "gallery"}
        >
          <motion.div style={{ scale: shelfScale, willChange: "transform" }} className="absolute inset-0">
            <Shelf ref={shelfRef} flat={rowP} intro={intro} playing={playing} onTogglePlay={togglePlay} onNowPlaying={setNowPlaying} />
          </motion.div>
        </motion.section>

        {/* warm halo + orange floor reflection, sized to the cassette */}
        <motion.div style={{ opacity: fade }} className="absolute inset-0 pointer-events-none z-[1]" aria-hidden>
          <div
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[78vw] h-[64vh]"
            style={{ background: "radial-gradient(closest-side, rgba(255,75,18,.155) 0%, rgba(235,69,38,.12) 22%, rgba(190,56,80,.066) 46%, rgba(168,50,103,.024) 70%, transparent 100%)" }}
          />
          <div
            className="glow-pulse absolute left-1/2 -translate-x-1/2 -translate-y-1/2"
            style={{
              top: "calc(50% + min(1500px, 125svh, 150vw) * 0.3)",
              width: "calc(min(1500px, 125svh, 150vw) * 0.54)",
              height: "calc(min(1500px, 125svh, 150vw) * 0.1)",
              background: "radial-gradient(closest-side, rgba(255,106,22,.44) 0%, rgba(228,76,16,.32) 26%, rgba(199,46,30,.17) 52%, rgba(168,50,103,.05) 78%, transparent 100%)",
            }}
          />
        </motion.div>

        {/* the cassette: full-screen canvas so the camera can fly through it */}
        <motion.main
          className="absolute inset-0 z-20 pointer-events-none"
          data-cursor={tapeLabel}
          style={{ visibility: heroDone ? "hidden" : "visible" }}
        >
          <SceneGuard onFail={() => setFlat(true)} fallback={<FlatCassette scroll={heroP} portal={portal} />}>
            <CassetteScene
              playing={playing}
              active={!heroDone}
              interactive={heroLive && ready}
              motion={{ tiltX, tiltY, scroll: heroP, portal, power, ready, onHover: setOver, onTape: togglePlay, onHub: () => goSection("shelf") }}
            />
          </SceneGuard>
        </motion.main>

        <div className="absolute inset-0 pointer-events-none z-[40]" style={{ background: "radial-gradient(ellipse 110% 95% at 50% 50%, transparent 58%, rgba(0,0,0,.6) 100%)" }} />

        <div className="flex-1" />

        <motion.footer inert={!heroLive} style={{ opacity: fade, pointerEvents: footerEvents }} className="relative z-30 shrink-0">
          <motion.div {...fadeUp(1)} className="hero-foot">
            <div>
              <p className="hero-name">Roni Mukherjee, Kolkata</p>
              <h1 className="hero-line voice">{YEARS} years of songs, wound onto one tape.</h1>
            </div>
            <span className="scroll-cue" aria-hidden />
            <ListenCTA playing={playing} onToggle={togglePlay} />
          </motion.div>
        </motion.footer>

        <motion.div className="absolute inset-0 z-[50] bg-black pointer-events-none" style={{ opacity: coverShade }} aria-hidden />
      </motion.div>
      </section>
      <About playing={playing} away={section === "gallery"} onHear={hear} />
      <Gallery ready={ready} here={section === "gallery"} onRewind={rewind} />
    </div>
  );
}
