import { useRef, useState, useCallback, useEffect, useMemo } from "react";
import { motion, animate, useMotionTemplate, useMotionValue, useMotionValueEvent, useSpring, useTransform, useScroll } from "framer-motion";
import { deck } from "./audio/deck";
import CassetteScene from "./components/CassetteScene";
import Ticker, { TICKER_H } from "./components/Ticker";
import ShelfSection, { type ShelfHandle } from "./components/shelf/ShelfSection";
import AboutSection from "./components/about/AboutSection";
import GallerySection from "./components/gallery/GallerySection";
import { RELEASES } from "./components/shelf/releases";
import Cursor from "./system/Cursor";
import Header, { type NavTarget } from "./system/Header";
import ChapterRail from "./system/ChapterRail";
import Loader from "./system/Loader";
import { ACTS, SCENE_SVH, locate, sectionY, type SectionId } from "./system/journey";
import { jumpToY, lockScroll, reducedMotion, scrollToY, startSmoothScroll, velocity } from "./system/smoothScroll";

const EASE = [0.22, 1, 0.36, 1] as const;
const LIVE = RELEASES.findIndex((r) => r.id === "live-archive");

/** where each header link leads */
const navY = (to: NavTarget) => (to === "work" ? sectionY("archive") : to === "music" || to === "live" ? sectionY("shelf") : to === "about" || to === "gallery" ? sectionY(to) : 0);

function ListenCTA({ playing, onToggle }: { playing: boolean; onToggle: () => void }) {
  return (
    <button onClick={onToggle} data-magnet className="group flex items-center gap-4 cursor-pointer" aria-label={playing ? "Pause" : "Listen now"}>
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
      <span className="whitespace-nowrap text-[12px] md:text-[13px] font-semibold tracking-[0.18em] text-[#F2E5CF] transition-colors duration-300 group-hover:text-[#FF6A16]">
        {playing ? "PLAYING — BS_001" : "LISTEN NOW"}
      </span>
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
  const shelfClip = useTransform([heroP, portalR, portalX, portalY], ([v, r, x, y]: number[]) => (v < 0.42 ? "none" : `circle(${r}px at ${x}px ${y}px)`));
  const shelfOpacity = useTransform(heroP, [0.42, 0.56], [0.001, 1]);
  const shelfScale = useTransform(heroP, [0.6, 1], [1.16, 1]);
  /* scale it as one picture during the flight; redraw it sharp once it lands */
  const shelfHint = useTransform(heroP, (v) => (v > 0.3 && v < 0.995 ? "transform" : "auto"));
  /* focus pull: as the camera closes in, the cassette softens (it's a photo, magnified far past
     its resolution) and the eye goes to the sharp world inside the hole */
  const ramp = (v: number, a: number, b: number) => Math.min(1, Math.max(0, (v - a) / (b - a)));
  const power = useMotionValue(0); /* stage lights: they catch, dip, then hold once the loader clears */
  const canvasFilter = useTransform([heroP, power], ([v, on]: number[]) => {
    const t = ramp(v, 0.72, 0.9);
    const b = 7 * t * t * (3 - 2 * t);
    return `${on < 0.999 ? `brightness(${on.toFixed(3)}) ` : ""}${b > 0.05 ? `blur(${b.toFixed(2)}px)` : ""}` || "none";
  });
  const shelfEvents = useTransform(heroP, (v) => (v > 0.97 ? "auto" : "none"));
  /* until the flight the rail waits in its finished pose (unseen), so its cards are already drawn at full size */
  const intro = useTransform(heroP, (v) => (v < 0.42 ? 1 : ramp(v, 0.8, 1)));
  /* warm light on the rim of the hole, speed streaks rushing out, a soft flash */
  const rimOpacity = useTransform(heroP, [0.5, 0.62, 0.9, 0.97], [0, 1, 1, 0]);
  const rimScale = useTransform(portalR, (r) => Math.min(r, 6000) / 100); /* rim element is 200px across */
  const rimTransform = useMotionTemplate`translate(${portalX}px, ${portalY}px) translate(-50%, -50%) scale(${rimScale})`;
  const streakOpacity = useTransform(heroP, [0.72, 0.86, 0.96, 1], [0, 0.75, 0.35, 0]);
  const streakImage = useMotionTemplate`repeating-conic-gradient(from 0deg at ${portalX}px ${portalY}px, rgba(255,150,80,0) 0deg 4.6deg, rgba(255,160,90,.55) 5deg 5.3deg, rgba(255,150,80,0) 5.7deg 9deg)`;
  const streakIn = useTransform(portalR, (r) => Math.min(r, 4000) * 1.08);
  const streakPeak = useTransform(portalR, (r) => Math.min(r, 4000) * 1.7);
  const streakOut = useTransform(portalR, (r) => Math.min(r, 4000) * 3.2);
  const streakMask = useMotionTemplate`radial-gradient(circle at ${portalX}px ${portalY}px, transparent ${streakIn}px, #000 ${streakPeak}px, transparent ${streakOut}px)`;
  const flashOpacity = useTransform(heroP, [0.86, 0.93, 1], [0, 0.42, 0]);
  const flashImage = useMotionTemplate`radial-gradient(circle at ${portalX}px ${portalY}px, rgba(255,226,196,.9), rgba(255,106,22,.45) 28%, transparent 62%)`;

  /* once the camera is through the hub the 3D canvas has nothing left to draw.
     The camera eases behind the scroll, so wait until it has really passed the
     hole (the portal reports fully open), not just until the scroll got there. */
  const [heroDone, setHeroDone] = useState(false);
  const checkHeroDone = () => setHeroDone(heroP.get() >= 0.999 && portalR.get() >= 1e5);
  useMotionValueEvent(heroP, "change", checkHeroDone);
  useMotionValueEvent(portalR, "change", checkHeroDone);

  const shelfRef = useRef<ShelfHandle>(null);
  const goSection = useCallback((id: SectionId) => scrollToY(sectionY(id)), []);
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
  const [nowPlaying, setNowPlaying] = useState({ title: RELEASES[0].title, track: `01 ${RELEASES[0].tracks[0].name}` });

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
        className="sticky top-0 min-h-[620px] overflow-hidden flex flex-col"
        style={{ scale: coverScale, height: `calc(100svh - ${TICKER_H}px)`, background: "var(--vhs), radial-gradient(ellipse 80% 65% at 50% 50%, #120c09 0%, #070505 55%, #040404 100%)" }}
      >
        {/* the tape shelf: behind the canvas, seen through the right hub's hole */}
        <motion.section
          style={ready ? { opacity: shelfOpacity, clipPath: shelfClip, pointerEvents: shelfEvents } : { opacity: 1, clipPath: "none", pointerEvents: "none" }}
          className="absolute inset-0 z-0"
          aria-label="Releases"
          inert={!shelfLive || section === "about" || section === "gallery"}
        >
          <motion.div style={{ scale: shelfScale, willChange: shelfHint }} className="absolute inset-0">
            <ShelfSection ref={shelfRef} flat={rowP} intro={intro} playing={playing} onTogglePlay={togglePlay} onNowPlaying={setNowPlaying} />
          </motion.div>
        </motion.section>

        {/* warm halo + orange floor reflection, sized to the cassette */}
        <motion.div style={{ opacity: fade }} className="absolute inset-0 pointer-events-none z-[1]" aria-hidden>
          <div
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[70vw] h-[56vh] rounded-full"
            style={{ background: "radial-gradient(ellipse at center, rgba(255,75,18,.16) 0%, rgba(168,50,103,.06) 40%, transparent 70%)", filter: "blur(30px)" }}
          />
          <div
            className="glow-pulse absolute left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full"
            style={{
              top: "calc(50% + min(1500px, 125svh, 150vw) * 0.3)",
              width: "calc(min(1500px, 125svh, 150vw) * 0.46)",
              height: "calc(min(1500px, 125svh, 150vw) * 0.06)",
              background: "radial-gradient(ellipse at center, rgba(255,106,22,.5) 0%, rgba(199,46,10,.3) 38%, rgba(168,50,103,.12) 60%, transparent 75%)",
              filter: "blur(18px)",
            }}
          />
        </motion.div>

        {/* the cassette: full-screen canvas so the camera can fly through it */}
        <motion.main
          className="absolute inset-0 z-20 pointer-events-none"
          data-cursor={tapeLabel}
          style={{ visibility: heroDone ? "hidden" : "visible", filter: ready ? canvasFilter : "brightness(0.01) blur(2px)" }}
        >
          <CassetteScene
            playing={playing}
            active={!heroDone}
            interactive={heroLive && ready}
            motion={{ tiltX, tiltY, scroll: heroP, portal, ready, onHover: setOver, onTape: togglePlay, onHub: () => goSection("shelf") }}
          />
        </motion.main>

        {/* pass-through light: rim glow on the hole, outward streaks, a soft flash */}
        <div className="absolute inset-0 z-[25] pointer-events-none overflow-hidden" aria-hidden>
          <motion.div
            className="absolute left-0 top-0 w-[200px] h-[200px] rounded-full"
            style={{
              opacity: rimOpacity,
              transform: rimTransform,
              boxShadow: "0 0 0 1.2px rgba(255,170,110,.85), 0 0 22px 4px rgba(255,106,22,.55), inset 0 0 26px 2px rgba(255,120,50,.5)",
            }}
          />
          <motion.div
            className="absolute inset-0 mix-blend-screen"
            style={{ opacity: ready ? streakOpacity : 0.02, backgroundImage: streakImage, maskImage: streakMask, WebkitMaskImage: streakMask }}
          />
          <motion.div className="absolute inset-0 mix-blend-screen" style={{ opacity: ready ? flashOpacity : 0.02, backgroundImage: flashImage }} />
        </div>

        <div className="absolute inset-0 pointer-events-none z-[40]" style={{ background: "radial-gradient(ellipse 110% 95% at 50% 50%, transparent 58%, rgba(0,0,0,.6) 100%)" }} />

        <div className="flex-1" />

        <motion.footer inert={!heroLive} style={{ opacity: fade, pointerEvents: footerEvents }} className="relative z-30 shrink-0">
          <motion.div {...fadeUp(1)} className="max-w-[1840px] mx-auto px-5 md:px-12 h-[96px] md:h-[110px] flex items-center justify-between gap-6">
            <p className="font-mono text-[10px] md:text-[11px] leading-[1.6] tracking-[0.08em] text-[#F2E5CF]/85 uppercase">
              Roni Mukherjee
              <br />
              <span className="text-[#D9C9AE]/60">Musician / Producer / Artist — Kolkata, IN</span>
            </p>
            <span className="scroll-cue hidden md:block" aria-hidden />
            <ListenCTA playing={playing} onToggle={togglePlay} />
          </motion.div>
        </motion.footer>

        <motion.div className="absolute inset-0 z-[50] bg-black pointer-events-none" style={{ opacity: coverShade }} aria-hidden />
      </motion.div>
      </section>
      <AboutSection
        playing={playing}
        away={section === "gallery"}
        onHear={(title) => {
          shelfRef.current?.pick(RELEASES.findIndex((r) => r.title === title));
          goSection("shelf");
        }}
      />
      <GallerySection ready={ready} here={section === "gallery"} onRewind={() => scrollToY(0)} />
    </div>
  );
}
