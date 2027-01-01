import { memo, useRef, useState, useCallback, useEffect, useLayoutEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { motion, animate, useMotionValue, useMotionValueEvent, useSpring, useTransform, useScroll } from "framer-motion";
import { deck } from "./audio/deck";
import CassetteScene from "./components/CassetteScene";
import { FlatCassette, SceneGuard } from "./components/SceneFallback";
import Ticker, { TICKER_H } from "./components/Ticker";
import ShelfSection, { type ShelfHandle } from "./components/shelf/ShelfSection";
import AboutSection from "./components/about/AboutSection";
import GallerySection from "./components/gallery/GallerySection";
import Ending from "./components/end/Ending";
import RingButton from "./components/RingButton";
import StageGlow from "./components/StageGlow";
import { STOPS } from "./components/gallery/pictures";
import { RELEASES } from "./components/shelf/releases";
import { CHAPTERS } from "./components/about/chapters";
import { capital, numberWord } from "./utils/words";
import Cursor from "./system/Cursor";
import Header, { type NavTarget } from "./system/Header";
import ChapterRail from "./system/ChapterRail";
import Loader from "./system/Loader";
import { ACTS, SCENE_SVH, endingAt, halfWay, locate, rehearsal, sectionY, stopY, type SectionId } from "./system/journey";
import { pointer } from "./system/pointer";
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
    <RingButton label={playing ? "Playing" : "Press play"} aria={playing ? "Pause" : "Press play"} onClick={onToggle}>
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
    </RingButton>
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
  const onLoaded = useCallback(async () => {
    /* dress rehearsal: every scene is shown once behind the loader, so the browser has drawn
       all of them before the visitor scrolls and nothing catches the first time through */
    for (const y of rehearsal()) {
      jumpToY(y);
      for (let i = 0; i < 2; i++) await new Promise((r) => window.setTimeout(r, 24));
    }
    const to = location.hash.slice(1) as NavTarget;
    if (to === "live") shelfRef.current?.pick(LIVE);
    jumpToY(navY(to));
    await new Promise((r) => window.setTimeout(r, 60));
    setReady(true);
    if (reducedMotion()) power.set(1);
    else animate(power, [0, 0.55, 0.12, 0.8, 0.45, 1], { duration: 1.5, times: [0, 0.12, 0.2, 0.34, 0.44, 1], ease: "easeOut" });
  }, [power]);

  /* The ending is the opening played backwards, by the same cassette: one 3D scene, moved from the
     first stage to the last while the page is in the middle of About and neither can be seen. */
  const flight = useMotionValue(1); /* 1 inside the hub, 0 at rest, like heroP the other way round */
  const outX = useMotionValue(0);
  const outY = useMotionValue(0);
  const outR = useMotionValue(1e5);
  const wayOut = useMemo(() => ({ x: outX, y: outY, r: outR }), [outX, outY, outR]);
  const [atEnd, setAtEnd] = useState(false);
  const [outSeen, setOutSeen] = useState(false); /* the cassette has started to close around the gallery */
  const [endLive, setEndLive] = useState(false);
  const [flipped, setFlipped] = useState(false);
  const startSlot = useRef<HTMLElement>(null);
  const endSlot = useRef<HTMLDivElement>(null);
  const [host] = useState(() => Object.assign(document.createElement("div"), { className: "scene-host" }));
  useLayoutEffect(() => {
    (atEnd ? endSlot : startSlot).current?.appendChild(host);
  }, [atEnd, host]);
  const checkOut = () => setOutSeen(flight.get() < 0.999 || outR.get() < 1e5);
  useMotionValueEvent(outR, "change", checkOut);
  useMotionValueEvent(flight, "change", (v) => {
    checkOut();
    setEndLive(v < 0.12);
    if (v > 0.3) setFlipped(false);
  });
  const flip = useCallback(() => setFlipped((on) => !on), []);

  /* which section is on screen */
  const { scrollY } = useScroll();
  const place = useCallback(() => {
    const y = window.scrollY;
    setSection(locate(y).section);
    setAtEnd(y > halfWay());
    flight.set(1 - endingAt(y));
  }, [flight]);
  useMotionValueEvent(scrollY, "change", place);
  useEffect(() => {
    const later = () => requestAnimationFrame(place);
    window.addEventListener("resize", later);
    return () => window.removeEventListener("resize", later);
  }, [place]);
  /* on the closing shot the cassette leans towards the mouse, as it does on the first */
  useMotionValueEvent(pointer.x, "change", (v) => endLive && mx.set(v));
  useMotionValueEvent(pointer.y, "change", (v) => endLive && my.set(v));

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
  const endLabel = !endLive || !over ? undefined : over === "hub" ? "Go back in" : flipped ? "Turn back" : "Turn over";

  /* the one cassette: full-screen canvas, so the camera can fly through it */
  const scene = atEnd
    ? { tiltX, tiltY, scroll: flight, portal: wayOut, power, ready, end: true, flipped, onHover: setOver, onTape: flip, onHub: () => scrollToY(stopY(STOPS - 1)) }
    : { tiltX, tiltY, scroll: heroP, portal, power, ready, onHover: setOver, onTape: togglePlay, onHub: () => goSection("shelf") };
  const showing = atEnd ? outSeen : !heroDone;

  return (
    <div className="bg-[#050505]">
      <Loader onDone={onLoaded} />
      <Cursor />
      <Header ready={ready} section={section} live={section === "shelf" && nowPlaying.title === RELEASES[LIVE].title} onNav={onNav} />
      <ChapterRail ready={ready} section={section} onGo={goSection} />
      {createPortal(
        <SceneGuard onFail={() => setFlat(true)} fallback={<FlatCassette scroll={scene.scroll} portal={scene.portal} end={atEnd} />}>
          <CassetteScene playing={playing} active={showing} nextUp={!showing && section === (atEnd ? "gallery" : "shelf")} interactive={ready && (atEnd ? endLive : heroLive)} motion={scene} />
        </SceneGuard>,
        host,
      )}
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
          inert={!shelfLive || section === "about" || section === "gallery" || section === "end"}
        >
          <motion.div style={{ scale: shelfScale, willChange: "transform" }} className="absolute inset-0">
            <Shelf ref={shelfRef} flat={rowP} intro={intro} playing={playing} onTogglePlay={togglePlay} onNowPlaying={setNowPlaying} />
          </motion.div>
        </motion.section>

        <StageGlow opacity={fade} />

        {/* the cassette: full-screen canvas so the camera can fly through it */}
        <main ref={startSlot} className="absolute inset-0 z-20 pointer-events-none" data-cursor={tapeLabel} style={{ visibility: heroDone || atEnd ? "hidden" : "visible" }} />

        <div className="stage-vignette" aria-hidden />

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
      <About playing={playing} away={section === "gallery" || section === "end"} onHear={hear} />
      <Gallery ready={ready} here={section === "gallery"} flight={flight} hole={wayOut} flat={flat}>
        <Ending flight={flight} slot={endSlot} seen={atEnd && outSeen} live={endLive} flipped={flipped} cursor={endLabel} onFlip={flat ? undefined : flip} onRewind={rewind} />
      </Gallery>
    </div>
  );
}
