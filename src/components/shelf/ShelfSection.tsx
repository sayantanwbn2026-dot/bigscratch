import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, Ref } from "react";
import { useMotionValueEvent, type MotionValue } from "framer-motion";
import ReleaseCover from "./ReleaseCover";
import Character from "./Character";
import JCard from "./JCard";
import Spectrum from "./Spectrum";
import { RELEASES } from "./releases";
import { archiveGeo, type ArchiveGeo } from "./archiveLayout";
import ArchiveDeck from "./ArchiveDeck";
import Scrub from "../Scrub";
import { deck } from "../../audio/deck";
import { pointer } from "../../system/pointer";
import { numberWord } from "../../utils/words";
import { reducedMotion } from "../../system/smoothScroll";
import "./shelf.css";
import "./archive.css";

/* Tape Shelf. Releases sit evenly spaced on a curved rail that wraps around
   the viewer.
   - it is browsed in place: click a card, ← →, or the player's skip buttons. The page scroll
     never steps through it, so any number of releases is one scroll to pass
   - `intro` (0..1) spins the rail up out of the hub fly-through
   - `flat` (0..1) lifts the cards off the rail into the archive row, left to
     right one after another, above a detail bar for the loaded tape
     (see archiveLayout.ts)
   - the mouse moves the viewpoint: rail and halo sit at different depths and
     shift behind the artist, who is fixed in place
   Interactive: holographic tilt under the cursor, and the touched card comes
   forward while its neighbours make room; on the rail, click the centre card to
   flip it open to its J-card; in the row the tape rises out of a touched case,
   and a click loads it. */

const N = RELEASES.length;
const STEP = 18; /* degrees between neighbouring cards on the rail */
/* the rail's centre line, as a fraction of the stage height; it sits high, well behind the artist */
const RAIL_Y = 0.34;
/* phones and tablets held upright: the rail goes to the top, the artist stands below it, the player sits under the thumb */
const isTall = (vw: number, vh: number) => vw < 1100 && vh > vw * 1.2;
/* rail cards are kept small so the rail reads as far back from the artist */
const railCardW = (vw: number, vh: number) => (isTall(vw, vh) ? Math.min(vw * 0.44, vh * 0.225) : clamp(Math.min(vw * 0.12, vh * 0.3), 110, 232));
/* stiffness / damping; damping ratio c / (2·√k) ≈ 0.5–0.7 overshoots a little and settles */
const SPRING = { rot: { k: 150, c: 12 }, flat: { k: 90, c: 12 }, flip: { k: 110, c: 15 }, hover: { k: 210, c: 17 } };
/* a long spin winds at this many cards per second at most */
const WIND = 13;
/* share of the landing over which the cards set off, first to last */
const STAGGER = 0.34;

const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const mod = (x: number, n: number) => ((x % n) + n) % n;
/* signed distance (in cards) from the centre of the rail, wrapping around */
const wrap = (k: number) => mod(k + N / 2, N) - N / 2;

const toTime = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const toSeconds = (t: string) => {
  const [m, s] = t.split(":").map(Number);
  return m * 60 + s;
};

type Tilt = { rx: number; ry: number; gx: number; gy: number; g: number };
const flatTilt = (): Tilt => ({ rx: 0, ry: 0, gx: 0.5, gy: 0.5, g: 0 });
/* slot springs in the row: a touch under-damped so a newly loaded tape lifts with a small settle */
const SLOT_SPRING = { k: 150, c: 19 };
type SlotState = { x: number; y: number; w: number; vx: number; vy: number; vw: number };

export type ShelfHandle = {
  /** bring release i to the middle, wherever the page is */
  pick: (i: number) => void;
};

type Props = {
  ref?: Ref<ShelfHandle>;
  flat: MotionValue<number>;
  intro: MotionValue<number>;
  playing: boolean;
  onTogglePlay: () => void;
  /** tells the site-wide ticker which tape and track are loaded */
  onNowPlaying?: (now: { title: string; track: string }) => void;
};

export default function ShelfSection({ ref, flat, intro, playing, onTogglePlay, onNowPlaying }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]); /* moved in 3D */
  const caseRefs = useRef<(HTMLDivElement | null)[]>([]); /* the case itself */
  const railRef = useRef<HTMLDivElement>(null);
  const glowRefs = useRef<(HTMLElement | null)[]>([]); /* light that swells with the music, one per case */
  const chromeRefs = useRef<(HTMLElement | null)[]>([]);
  const charRef = useRef<HTMLDivElement>(null);
  const deckRef = useRef<HTMLDivElement>(null);
  const haloRef = useRef<HTMLDivElement>(null);

  const [active, setActive] = useState(0);
  const [openIdx, setOpenIdx] = useState<number | null>(null);
  const [backIdx, setBackIdx] = useState(0); /* card whose J-card is mounted (kept while closing) */
  const [track, setTrack] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [row, setRow] = useState(false); /* cards have left the rail */
  const [hovered, setHovered] = useState<number | null>(null);
  const [muted, setMuted] = useState(deck.muted);
  const still = useMemo(reducedMotion, []);

  const activeRef = useRef(0);
  const openRef = useRef<number | null>(null);
  openRef.current = openIdx;
  const rowRef = useRef(false);
  const hoverRef = useRef<number | null>(null);

  const st = useRef({
    /* the rail, in cards: sel = the chosen position (unwrapped, so it always turns the short way),
       goal = where it has wound to, rot = the elastic position drawn, away = arrival offset */
    sel: 0, goal: 0, away: 0,
    rot: 0, rotV: 0, flat: 0, flatV: 0, flip: 0, flipV: 0, flipCard: 0,
    raf: 0, last: 0, cardW: 240, dt: 0,
    /* row: the loaded tape (raised) and an animated slot per card */
    loaded: null as number | null,
    slotOf: [] as number[],
    slotC: [] as SlotState[],
    seenC: RELEASES.map(() => 1), /* cards past the ends of a long row fade out */
    slotMoving: false,
    geo: null as ArchiveGeo | null,
    geoKey: "",
    caseW: 0,
    tiltT: RELEASES.map(flatTilt),
    tiltC: RELEASES.map(flatTilt),
    flatC: RELEASES.map(() => ({ x: 0, v: 0 })), /* each card's own landing */
    hoverC: RELEASES.map(() => ({ x: 0, v: 0 })),
    par: { x: 0, y: 0 }, /* eased mouse, -0.5..0.5 */
  });

  /* ---------------- layout: write every card's transform from the state ---------------- */
  const layout = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const s = st.current;
    const vw = stage.clientWidth;
    const vh = stage.clientHeight;
    const cardW = railCardW(vw, vh);
    const tall = isTall(vw, vh);
    const railY = tall ? 0.262 : RAIL_Y;
    s.cardW = cardW;
    const geo = archiveGeo(vw, vh, N);
    s.geo = geo;
    /* cases are laid out at their largest size and only ever scaled down, so text and art stay crisp */
    const caseW = Math.ceil(Math.max(cardW * (vw < 700 ? 1.55 : 1.22) * 1.15 /* open, and nearer */, ...geo.slots.map((sl) => sl.w)));
    const key = `${vw}x${vh}`;
    if (key !== s.geoKey) {
      s.geoKey = key;
      s.caseW = caseW;
      stage.style.setProperty("--card-w", `${cardW}px`);
      stage.style.setProperty("--rail-y", `${railY * 100}%`);
      stage.dataset.tall = String(tall);
      stage.dataset.short = String(vh < 480); /* a phone on its side */
      stage.style.setProperty("--case-w", `${caseW}px`);
      const el = deckRef.current;
      if (el) {
        const px = (v: number) => `${v.toFixed(1)}px`;
        const box = (p: string, b: { x: number; y: number; w: number; h: number }) => {
          el.style.setProperty(`--${p}x`, px(b.x));
          el.style.setProperty(`--${p}y`, px(b.y));
          el.style.setProperty(`--${p}w`, px(b.w));
          el.style.setProperty(`--${p}h`, px(b.h));
        };
        box("h", geo.head);
        box("b", geo.bar);
        el.style.setProperty("--tsize", px(geo.title));
        el.dataset.wide = String(geo.wide);
      }
    }

    const introE = easeOut(clamp(intro.get()));
    const step = STEP * lerp(0.35, 1, introE); /* cards fan out as they arrive */
    const rot = s.rot;
    const f = clamp(s.flat);
    const open = clamp(s.flip / 180);
    const openScale = vw < 700 ? 1.55 : 1.22;

    const railScale = cardW / caseW;
    const oy = railY * vh;
    /* an opened card rises clear of the deck bar, but never into the header */
    const rise = Math.max(0, Math.min(vh * 0.075, oy - (84 + cardW * 0.571 * openScale * 1.15))) - (tall ? Math.max(0, 74 + cardW * 0.571 * openScale - oy) : 0);

    const R = cardW * 3.5;
    const ks = RELEASES.map((_, i) => wrap(i - rot));

    /* while the cards are on the rail, the row takes their left-to-right order (so none crosses
       another on the way down) and the centred tape is the one loaded; both freeze once they leave */
    if (s.loaded === null || s.flat < 0.02) {
      s.loaded = mod(s.sel, N);
      const kSel = (i: number) => wrap(i - s.sel);
      [...RELEASES.keys()].sort((a, b) => kSel(a) - kSel(b)).forEach((rel, slot) => (s.slotOf[rel] = slot));
    }
    const loaded = s.loaded;
    /* a long catalogue shows a window of the row that keeps the loaded tape in view */
    const shown = geo.slots.length;
    const first = clamp(s.slotOf[loaded] - Math.floor(shown / 2), 0, N - shown);
    const springing = s.flat > 0.97 && s.dt > 0;
    s.slotMoving = false;
    const row = f > 0.5;
    if (row !== rowRef.current) {
      rowRef.current = row;
      setRow(row);
    }
    /* cards bank into the turn while the rail spins */
    const bank = clamp(s.rotV * -1.5, -7, 7) * (1 - f);
    const hk = s.hoverC.map((h) => clamp(h.x, 0, 1.2));

    ks.forEach((k, i) => {
      const el = cardRefs.current[i];
      const box = caseRefs.current[i];
      if (!el || !box) return;
      const t = s.flatC[i].x; /* may overshoot past 1 a touch: each card lands elastically */
      const ak = Math.abs(k);
      const a = (k * step * Math.PI) / 180;
      const railX = R * Math.sin(a);
      const railZ = -R * (1 - Math.cos(a)) + 70 * Math.max(0, 1 - ak) - (1 - introE) * 520;
      const isFlip = i === s.flipCard;
      const lift = isFlip ? open : 0;
      let railOpacity = (1 - smoothstep(2.6, 3.45, ak)) * (1 - Math.min(ak, 3) * 0.12);
      if (!isFlip) railOpacity *= 1 - 0.72 * open;

      /* the card's slot in the row (the loaded tape lifted out of it), sprung so loads glide */
      const slot = s.slotOf[i] - first;
      const inRow = slot >= 0 && slot < shown;
      const end = geo.slots[clamp(slot, 0, shown - 1)];
      const base = inRow ? end : { ...end, x: end.x + Math.sign(slot) * end.w * 0.8 };
      const seen = inRow ? 1 : 0;
      s.seenC[i] = springing ? s.seenC[i] + (seen - s.seenC[i]) * (1 - Math.exp(-s.dt * 9)) : seen;
      if (Math.abs(seen - s.seenC[i]) > 0.004) s.slotMoving = true;
      const target = { x: base.x, y: base.y - (i === loaded ? geo.raise : 0), w: base.w };
      let sl = s.slotC[i];
      if (!sl || !springing) {
        sl = s.slotC[i] = { x: target.x, y: target.y, w: target.w, vx: 0, vy: 0, vw: 0 };
      } else {
        const { k: K, c: C } = SLOT_SPRING;
        sl.vx += (K * (target.x - sl.x) - C * sl.vx) * s.dt;
        sl.vy += (K * (target.y - sl.y) - C * sl.vy) * s.dt;
        sl.vw += (K * (target.w - sl.w) - C * sl.vw) * s.dt;
        sl.x += sl.vx * s.dt;
        sl.y += sl.vy * s.dt;
        sl.w += sl.vw * s.dt;
        if (Math.abs(target.x - sl.x) + Math.abs(target.y - sl.y) + Math.abs(target.w - sl.w) > 0.2 || Math.hypot(sl.vx, sl.vy) > 0.5) s.slotMoving = true;
      }
      const speed = Math.hypot(sl.vx, sl.vy);
      const featured = row && loaded === i;

      const tilt = s.tiltC[i];
      const h = hk[i];
      /* neighbours of a touched card step aside, less the further away they are */
      const pos = lerp(k, s.slotOf[i], Math.round(f));
      let aside = 0;
      hk.forEach((o, j) => {
        if (j === i || o < 0.01) return;
        const gap = pos - lerp(ks[j], s.slotOf[j], Math.round(f));
        aside += (Math.sign(gap) * o * cardW * lerp(0.11, 0.05, f)) / Math.max(1, Math.abs(gap));
      });
      const fly = Math.sin(Math.PI * clamp(t)); /* 0 at both ends of the flight down */
      const x = lerp(railX, sl.x - vw / 2, t) + aside;
      const y = lerp(0, sl.y - oy, t) - lift * rise - h * lerp(cardW * 0.05, 7, f);
      const z = lerp(railZ, 0, t) + lift * 150 + Math.min(60, speed * 0.05) + h * 46 * (1 - lift) + fly * 130;
      const ry = lerp(k * step, 0, t) + (isFlip ? s.flip : 0);
      const sc = lerp(railScale, sl.w / caseW, t) * (1 + lift * (openScale - 1));
      el.style.transform =
        `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, ${z.toFixed(1)}px) rotateY(${ry.toFixed(2)}deg) rotateZ(${(bank + fly * clamp(slot - (shown - 1) / 2, -4, 4) * -2.4).toFixed(2)}deg) ` +
        `rotateX(${(tilt.rx - fly * 24).toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg) scale(${sc.toFixed(4)})`;
      const opacity = clamp(lerp(railOpacity, s.seenC[i], t));
      el.style.opacity = opacity.toFixed(3);
      /* out of sight: not drawn, not clickable. Those next in line on the rail stay drawn, ready to fade in */
      el.style.visibility = opacity < 0.01 && (t > 0.5 || ak > 5) ? "hidden" : "";
      el.style.pointerEvents = opacity < 0.2 ? "none" : "";
      el.style.zIndex = isFlip && open > 0.01 ? "50" : "";
      el.style.willChange = isFlip && s.flip > 179.5 && Math.abs(s.flipV) < 2 ? "auto" : ""; /* open and still: redrawn at its larger size, so the list is sharp */
      const sheen = `${(tilt.gx * 100).toFixed(1)}% ${(tilt.gy * 100).toFixed(1)}% ${tilt.g.toFixed(3)}`;
      if (el.dataset.sheen !== sheen) {
        el.dataset.sheen = sheen;
        const [gx, gy, g] = sheen.split(" ");
        el.style.setProperty("--gx", gx);
        el.style.setProperty("--gy", gy);
        el.style.setProperty("--glare", g);
      }
      const flipDeg = mod(isFlip ? s.flip : 0, 360);
      box.dataset.side = flipDeg > 90 && flipDeg < 270 ? "back" : "front";
      box.dataset.active = String(f <= 0.5 && (f > 0.02 ? i === loaded : intro.get() < 1 ? i === mod(s.sel, N) : ak < 0.5)); /* the glow stays put while the rail spins up */
      el.dataset.featured = box.dataset.featured = String(featured);
      el.dataset.active = box.dataset.active;
      if (i === loaded && deckRef.current) {
        deckRef.current.style.setProperty("--lx", `${(sl.x - sl.w / 2).toFixed(1)}px`);
        deckRef.current.style.setProperty("--ly", `${(sl.y - (sl.w * 1.142) / 2 - 30).toFixed(1)}px`);
      }
      box.tabIndex = (row ? inRow : railOpacity > 0.2) ? 0 : -1;
    });

    /* character, deck bar and labels leave; the archive heading arrives */
    const chrome = 1 - smoothstep(0, 0.45, f);
    for (const [i, el] of chromeRefs.current.entries()) {
      if (!el) continue;
      el.style.opacity = (i === 2 && tall ? chrome * (1 - open) : chrome).toFixed(3); /* upright, the open tape needs the story's place */
      /* transform, not translate: Tailwind's centring classes own `translate` */
      el.style.transform = `translateY(${((1 - chrome) * 40).toFixed(1)}px)`;
      el.style.pointerEvents = chrome > 0.5 ? "" : "none";
    }
    if (charRef.current) {
      /* the artist never moves: only fades, back behind an open J-card and out before the row */
      charRef.current.style.opacity = (chrome * (1 - open)).toFixed(3);
    }
    /* the viewpoint follows the mouse: the rail turns a little behind the artist, who stays put */
    if (railRef.current) {
      railRef.current.style.perspectiveOrigin = `${(50 + s.par.x * 16 * (1 - f)).toFixed(2)}% calc(var(--rail-y) + ${(s.par.y * 90 * (1 - f)).toFixed(1)}px)`;
      railRef.current.style.transform = `translate3d(${(s.par.x * -12).toFixed(1)}px, ${(s.par.y * -6).toFixed(1)}px, 0)`;
    }
    if (haloRef.current) {
      haloRef.current.style.opacity = (1 - f * 0.6).toFixed(3);
      haloRef.current.style.translate = `${(s.par.x * 70).toFixed(1)}px ${(s.par.y * 36).toFixed(1)}px`;
    }
    const mode = row ? "row" : "rail";
    if (stage.dataset.mode !== mode) stage.dataset.mode = mode;
    if (deckRef.current) {
      deckRef.current.style.opacity = smoothstep(0.6, 1, f).toFixed(3);
      const on = String(f > 0.92);
      if (deckRef.current.dataset.on !== on) deckRef.current.dataset.on = on;
    }

    /* the chosen tape is loaded straight away; the rail winds round to it */
    const idx = row ? loaded : mod(s.sel, N);
    if (idx !== activeRef.current) {
      activeRef.current = idx;
      setActive(idx);
      if (openRef.current !== null && openRef.current !== idx) setOpenIdx(null);
    }
    if (f > 0.02 && openRef.current !== null) setOpenIdx(null);
  }, [intro]);

  /* ---------------- springs: rail, row, flip, tilt and cursor ---------------- */
  const tick = useCallback(
    (now: number) => {
      const s = st.current;
      const dt = Math.min(0.033, (now - (s.last || now)) / 1000) || 0.016;
      s.last = now;

      const introE = easeOut(clamp(intro.get()));
      s.goal += clamp(s.sel - s.goal, -WIND * dt, WIND * dt);
      const away = (1 - introE) * 2.6;
      if (Math.abs(away - s.away) > 2.2) s.rot += s.away - away; /* the flight is about to start: be there already */
      s.away = away;
      const rotTarget = s.goal - away;
      const flatTarget = easeInOut(clamp(flat.get()));
      if (openRef.current !== null) s.flipCard = openRef.current;
      const flipTarget = openRef.current !== null ? 180 : 0;

      s.rotV += (SPRING.rot.k * (rotTarget - s.rot) - SPRING.rot.c * s.rotV) * dt;
      s.rot += s.rotV * dt;
      s.flatV += (SPRING.flat.k * (flatTarget - s.flat) - SPRING.flat.c * s.flatV) * dt;
      s.flat += s.flatV * dt;
      s.flipV += (SPRING.flip.k * (flipTarget - s.flip) - SPRING.flip.c * s.flipV) * dt;
      s.flip += s.flipV * dt;

      /* each card sets off a beat after the one to its left, and follows its own spring */
      let cardsMoving = false;
      const p = clamp(flat.get());
      s.flatC.forEach((c, i) => {
        const to = easeInOut(clamp((p - (STAGGER * (s.slotOf[i] ?? 0)) / (N - 1)) / (1 - STAGGER)));
        c.v += (SPRING.flat.k * (to - c.x) - SPRING.flat.c * c.v) * dt;
        c.x += c.v * dt;
        if (Math.abs(to - c.x) > 1e-4 || Math.abs(c.v) > 1e-4) cardsMoving = true;
        const h = s.hoverC[i];
        const ht = hoverRef.current === i && openRef.current === null ? 1 : 0;
        h.v += (SPRING.hover.k * (ht - h.x) - SPRING.hover.c * h.v) * dt;
        h.x += h.v * dt;
        if (Math.abs(ht - h.x) > 1e-3 || Math.abs(h.v) > 1e-3) cardsMoving = true;
      });
      const pe = still ? 0 : 1 - Math.exp(-dt * 4.5);
      const pdx = pointer.x.get() - s.par.x;
      const pdy = pointer.y.get() - s.par.y;
      s.par.x += pdx * pe;
      s.par.y += pdy * pe;
      if (!still && Math.abs(pdx) + Math.abs(pdy) > 5e-4) cardsMoving = true;

      const ease = 1 - Math.exp(-dt * 10);
      let tiltMoving = false;
      s.tiltC.forEach((c, i) => {
        const tt = s.tiltT[i];
        (Object.keys(c) as (keyof Tilt)[]).forEach((key) => {
          const d = tt[key] - c[key];
          if (Math.abs(d) > 0.002) tiltMoving = true;
          c[key] += d * ease;
        });
      });

      s.dt = dt;
      layout();
      s.dt = 0;
      const moving =
        s.goal !== s.sel ||
        Math.abs(rotTarget - s.rot) > 1e-4 || Math.abs(s.rotV) > 1e-4 ||
        Math.abs(flatTarget - s.flat) > 1e-4 || Math.abs(s.flatV) > 1e-4 ||
        Math.abs(flipTarget - s.flip) > 0.01 || Math.abs(s.flipV) > 0.01 ||
        tiltMoving || s.slotMoving || cardsMoving;
      s.raf = moving ? requestAnimationFrame(tick) : 0;
      if (!moving) s.last = 0;
    },
    [flat, intro, layout, still],
  );
  const wake = useCallback(() => {
    if (!st.current.raf) st.current.raf = requestAnimationFrame(tick);
  }, [tick]);

  /* the cards are moving under the mouse: let go of the touched one until the mouse moves again */
  const drift = () => {
    if (hoverRef.current !== null) {
      hoverRef.current = null;
      setHovered(null);
      for (const tt of st.current.tiltT) Object.assign(tt, flatTilt());
    }
    wake();
  };
  useMotionValueEvent(flat, "change", drift);
  useMotionValueEvent(intro, "change", wake);
  useEffect(wake, [openIdx, wake]);
  useLayoutEffect(() => {
    /* start settled wherever the scroll already is (e.g. after a reload) */
    const s = st.current;
    s.away = (1 - easeOut(clamp(intro.get()))) * 2.6;
    s.goal = s.sel;
    s.rot = s.goal - s.away;
    s.flat = easeInOut(clamp(flat.get()));
    s.flatC.forEach((c) => (c.x = s.flat));
    layout();
    const ro = new ResizeObserver(layout);
    if (stageRef.current) ro.observe(stageRef.current);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(s.raf);
      s.raf = 0;
    };
  }, [flat, intro, layout]);

  /* ---------------- pointer: holographic tilt, and which card is touched ---------------- */
  const touch = (i: number | null) => {
    if (hoverRef.current === i) return;
    hoverRef.current = i;
    setHovered(i);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const s = st.current;
    const card = (e.target as HTMLElement).closest<HTMLElement>(".case");
    for (const tt of s.tiltT) Object.assign(tt, flatTilt());
    if (card && e.pointerType === "mouse") {
      const i = Number(card.dataset.index);
      const r = card.getBoundingClientRect();
      const u = clamp((e.clientX - r.left) / r.width);
      const v = clamp((e.clientY - r.top) / r.height);
      const strength = openRef.current === i ? 0.35 : 1; /* keep an open J-card readable */
      Object.assign(s.tiltT[i], { rx: (0.5 - v) * 14 * strength, ry: (u - 0.5) * 18 * strength, gx: u, gy: v, g: 1 });
      touch(i);
    } else touch(null);
    wake();
  };
  const onPointerLeave = () => {
    for (const tt of st.current.tiltT) Object.assign(tt, flatTilt());
    touch(null);
    wake();
  };
  /* what a click on card i does, for the site cursor */
  const cardLabel = (i: number) =>
    i !== active ? (row ? "Load" : "Spin to") : row ? (playing ? "Pause" : "Play") : openIdx === i ? "Close" : "Open";

  /* ---------------- choosing a tape, on the rail or in the row ---------------- */
  const pick = useCallback(
    (i: number) => {
      const s = st.current;
      s.sel += wrap(i - mod(s.sel, N)); /* the short way round */
      if (s.flat > 0.02) s.loaded = i;
      drift();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [wake],
  );
  const stepTape = useCallback((dir: 1 | -1) => pick(mod(st.current.sel + dir, N)), [pick]);
  useImperativeHandle(ref, () => ({ pick }), [pick]);
  /* ← / → turn the rail, or step through the tapes once the row is up; Esc closes a J-card */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const box = stageRef.current?.getBoundingClientRect();
      if (e.key === "Escape") return setOpenIdx(null);
      if (intro.get() < 1 || !box || stageRef.current?.closest("[inert]") || box.bottom < window.innerHeight * 0.5) return;
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, [contenteditable], [role=slider]")) return;
      const dir = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (!dir) return;
      if (flat.get() > 0.1 && flat.get() < 0.9) return;
      stepTape(dir);
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [flat, intro, stepTape]);

  const onCardClick = (i: number) => {
    if (flat.get() > 0.5) {
      if (st.current.loaded === i) onTogglePlay();
      else pick(i);
      return;
    }
    if (i === activeRef.current) {
      if (openIdx === i) setOpenIdx(null);
      else {
        setBackIdx(i);
        setOpenIdx(i);
      }
    } else {
      setOpenIdx(null);
      pick(i);
    }
  };

  /* ---------------- playback: tone, counter, beat-reactive glow ---------------- */
  const release = RELEASES[active];
  const current = release.tracks[track] ?? release.tracks[0];
  const duration = toSeconds(current.length);

  useEffect(() => {
    setTrack(0);
    setElapsed(0);
  }, [active]);
  useEffect(() => deck.setTone(active, track), [active, track]);
  useEffect(
    () => onNowPlaying?.({ title: release.title, track: current.name }),
    [onNowPlaying, release.title, track, current.name],
  );
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => window.clearInterval(id);
  }, [playing]);
  /* end of a track: play the next one; at the end of the tape, the row loads the next release
     (on the rail it starts the tape over) */
  useEffect(() => {
    if (elapsed < duration) return;
    if (track + 1 < release.tracks.length) {
      setTrack(track + 1);
      setElapsed(0);
    } else if (flat.get() > 0.5) {
      stepTape(1);
    } else {
      setTrack(0);
      setElapsed(0);
    }
  }, [elapsed, duration, track, release.tracks.length, flat, stepTape]);
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    if (!playing) {
      for (const el of glowRefs.current) if (el) el.style.opacity = "0";
      if (haloRef.current) haloRef.current.style.transform = "translate(-50%, -50%)";
      return;
    }
    let raf = 0;
    let smooth = 0;
    const loop = () => {
      smooth = lerp(smooth, deck.level(), 0.35);
      const glow = String(smooth.toFixed(3));
      for (const el of glowRefs.current) if (el) el.style.opacity = glow;
      if (haloRef.current) haloRef.current.style.transform = `translate(-50%, -50%) scale(${(1 + smooth * 0.12).toFixed(3)})`;
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  const playTrack = (i: number) => {
    setTrack(i);
    setElapsed(0);
    if (!playing) onTogglePlay();
  };

  const chrome = (i: number) => (el: HTMLElement | null) => {
    chromeRefs.current[i] = el;
  };

  return (
    <div
      ref={stageRef}
      className="shelf-stage absolute inset-0 overflow-hidden"
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
      style={{ background: "var(--vhs), radial-gradient(ellipse 70% 70% at 50% 46%, #170d08 0%, #080605 55%, #040404 100%)" }}
    >
      {/* warm halo behind the centre card; breathes with the music */}
      <div
        ref={haloRef}
        className="shelf-halo absolute left-1/2 top-[var(--rail-y)] w-[max(56vw,460px)] h-[62vh] pointer-events-none"
        style={{ translate: "none", transform: "translate(-50%, -50%)" }}
      />


      {/* the rail */}
      <div ref={railRef} className="absolute inset-0" style={{ perspective: "1700px", perspectiveOrigin: "50% var(--rail-y)" }}>
        <div className="absolute left-1/2 top-[var(--rail-y)]" style={{ transformStyle: "preserve-3d" }}>
          {RELEASES.map((r, i) => (
            <div
              key={r.id}
              ref={(el) => {
                cardRefs.current[i] = el;
              }}
              className="case-wrap"
            >
            <span
              ref={(el) => {
                glowRefs.current[i] = el;
              }}
              className="case-beat"
              aria-hidden
            />
            <img className="case-tape" src="/shelf/tape.webp" alt="" draggable={false} aria-hidden />
            <div
              ref={(el) => {
                caseRefs.current[i] = el;
              }}
              className="case"
              role="button"
              tabIndex={0}
              data-index={i}
              data-cursor={cardLabel(i)}
              aria-label={`${r.title}, ${r.sub}`}
              aria-expanded={openIdx === i}
              onClick={() => onCardClick(i)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onCardClick(i);
                }
              }}
            >
              <div className="case-front">
                <span className="case-art">
                  <ReleaseCover kind={r.cover} />
                </span>
                <span className="case-cap">
                  <b>{r.title}</b>
                </span>
              </div>
              <div className="case-back">
                {backIdx === i && (
                  <JCard release={r} track={active === i ? track : 0} playing={playing && active === i} onTrack={playTrack} onClose={() => setOpenIdx(null)} />
                )}
              </div>
              <span className="case-shade" aria-hidden />
              <span className="case-glare" aria-hidden />
            </div>
            </div>
          ))}
        </div>
      </div>

      <ArchiveDeck
        deckRef={deckRef}
        shown={row}
        release={release}
        track={track}
        elapsed={elapsed}
        playing={playing}
        onTogglePlay={onTogglePlay}
        onTrack={playTrack}
        onStep={stepTape}
        onScrub={setElapsed}
        hint={row && hovered !== null && hovered !== active ? RELEASES[hovered] : null}
      />

      {/* floor glow under the rail */}
      <div
        ref={chrome(0)}
        className="absolute left-1/2 -translate-x-1/2 w-[44vw] h-[11vh] pointer-events-none"
        style={{ top: "calc(var(--rail-y) + var(--card-w) * 0.64 - 2vh)", background: "radial-gradient(closest-side, rgba(255,106,22,.36), rgba(222,70,16,.21) 34%, rgba(199,46,10,.08) 66%, transparent)" }}
      />

      {/* glass deck bar */}
      <div
        ref={chrome(1)}
        inert={row}
        className="deck-bar"
      >
        <div className="deck-keys">
          <button className="deck-btn" aria-label="Previous release" onClick={() => stepTape(-1)}>
            <svg viewBox="0 0 24 24" className="w-[18px] h-[18px]" fill="currentColor"><path d="M11 6v12L2.5 12zM21 6v12l-8.5-6z" /></svg>
          </button>
          <button className="deck-btn" aria-label={playing ? "Pause" : "Play"} onClick={onTogglePlay}>
            {playing ? (
              <svg viewBox="0 0 24 24" className="w-[18px] h-[18px]" fill="currentColor"><path d="M6 5h4v14H6zM14 5h4v14h-4z" /></svg>
            ) : (
              <svg viewBox="0 0 24 24" className="w-[18px] h-[18px]" fill="currentColor"><path d="M7 4.5v15l13-7.5z" /></svg>
            )}
          </button>
          <button className="deck-btn" aria-label="Next release" onClick={() => stepTape(1)}>
            <svg viewBox="0 0 24 24" className="w-[18px] h-[18px]" fill="currentColor"><path d="M13 6v12l8.5-6zM3 6v12l8.5-6z" /></svg>
          </button>
        </div>
        <span className="hidden md:block w-px h-[34px] bg-[#F2E5CF]/20" />
        <div className="deck-now">
          <div className="deck-cover">
            <ReleaseCover kind={release.cover} />
          </div>
          <div className="min-w-0">
            <p className="deck-title">{release.title}</p>
            <p className="small truncate">{current.name}</p>
          </div>
        </div>
        {/* counter sits by the title so the standing figure never covers it */}
        <span className="small deck-time">
          {toTime(elapsed)} / {current.length}
        </span>
        <Spectrum playing={playing} className="hidden md:block w-[84px] h-[22px] shrink-0" />
        <Scrub className="hidden sm:block" elapsed={elapsed} length={duration} onSeek={setElapsed} />
        <span className="hidden lg:block w-px h-[34px] bg-[#F2E5CF]/20" />
        <div className="hidden lg:flex items-center gap-6 text-[#F2E5CF]/85">
          <button
            className="deck-btn"
            data-on={openIdx !== null}
            aria-label={openIdx === null ? "Show tracklist" : "Hide tracklist"}
            aria-pressed={openIdx !== null}
            onClick={() => {
              setBackIdx(active);
              setOpenIdx(openIdx === null ? active : null);
            }}
          >
            <svg viewBox="0 0 24 24" className="w-[18px] h-[18px]" fill="currentColor" aria-hidden><path d="M4 6h12v2H4zM4 11h12v2H4zM4 16h7v2H4zM15 14.5l6 3.5-6 3.5z" /></svg>
          </button>
          <button
            className="deck-btn"
            data-on={muted}
            aria-label={muted ? "Unmute" : "Mute"}
            aria-pressed={muted}
            onClick={() => {
              deck.setMuted(!muted);
              setMuted(!muted);
            }}
          >
            <svg viewBox="0 0 24 24" className="w-[18px] h-[18px]" fill="currentColor" aria-hidden>
              <path d={muted ? "M4 9h4l5-4v14l-5-4H4zM16 9.4L17.4 8l2.1 2.1L21.6 8 23 9.4l-2.1 2.1 2.1 2.1-1.4 1.4-2.1-2.1-2.1 2.1-1.4-1.4 2.1-2.1z" : "M4 9h4l5-4v14l-5-4H4zM16 8.5a5 5 0 010 7l-1.4-1.4a3 3 0 000-4.2zM18.5 6a8.5 8.5 0 010 12l-1.4-1.4a6.5 6.5 0 000-9.2z"} />
            </svg>
          </button>
        </div>
      </div>

      {/* the singer, standing in front of the shelf */}
      {/* the artist stands just right of centre, in front of the centre card's edge and the player,
          head bowed at card height, feet on the floor below the player */}
      <div
        ref={charRef}
        className="shelf-artist"
      >
        <Character className="h-full" />
      </div>

      {/* the story so far */}
      <div ref={chrome(2)} className="shelf-story">
        <p className="voice">
          Before this tape, there {N - 1 === 1 ? "was" : "were"} {numberWord(N - 1)} more.
        </p>
      </div>
      <p ref={chrome(3)} className="shelf-hint small">
        {openIdx === null ? "Pick one up" : "Choose a song"}
        <b>
          {active + 1} of {N}
        </b>
      </p>
    </div>
  );
}
