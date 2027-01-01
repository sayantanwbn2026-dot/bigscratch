import { ABOUT_SPAN, CHAPTERS, chapterProgress } from "../components/about/chapters";
import { SPIN_SHARE, STOPS } from "../components/gallery/pictures";

/* The page as a journey: six sections made of "stations", the scroll positions
   where a shot is finished and composed. Everything that moves the page (wheel
   settling, arrow keys, nav, chapter rail, deep links) works from this list, so
   the scroll always comes to rest on a finished frame, never mid-transition.

   The number of stations never depends on how many releases or pictures there are.

   The first pinned scene, in svh of scroll:
     0 ── hero ── 220 ─ shelf ─ 240 ── cards land ── 370 ─ hold ─ 410 ── About slides over ── 510
   The gallery's pinned stage ends with the opening in reverse: back out of the cassette. */
const SCENE = 510;
export const SCENE_SVH = SCENE + 100; /* section height: the scroll plus the pinned stage itself */
export const ACTS = { hero: 220 / SCENE, shelf: 240 / SCENE, row: 370 / SCENE, cover: 410 / SCENE };
const ROW_REST = 390 / SCENE;

export type SectionId = "tape" | "shelf" | "archive" | "about" | "gallery" | "end";
export const SECTIONS: { id: SectionId; label: string }[] = [
  { id: "tape", label: "Tape" },
  { id: "shelf", label: "Shelf" },
  { id: "archive", label: "Archive" },
  { id: "about", label: "About" },
  { id: "gallery", label: "Gallery" },
  { id: "end", label: "The end" },
];

type Station = { y: number; section: SectionId };

/* measured once and kept until the window changes size: reading layout on every scroll frame is slow */
const frames = new Map<string, { top: number; range: number }>();
window.addEventListener("resize", () => frames.clear());
const frame = (id: string) => {
  const known = frames.get(id);
  if (known) return known;
  const el = document.getElementById(id);
  if (!el) return null;
  const f = { top: el.offsetTop, range: el.offsetHeight - document.documentElement.clientHeight };
  frames.set(id, f);
  return f;
};

/** scroll position where gallery stop k rests */
export function stopY(k: number) {
  const s = frame("gallery");
  return s ? s.top + (s.range * SPIN_SHARE * k) / (STOPS - 1) : 0;
}

/** the very end of the page */
export const sectionEnd = () => {
  const s = frame("gallery");
  return s ? s.top + s.range : 0;
};

/** the flight back out of the cassette: 0 on the last picture, 1 at rest on the closing shot */
export const endingAt = (y: number) => {
  const from = stopY(STOPS - 1);
  return Math.min(1, Math.max(0, (y - from) / Math.max(1, sectionEnd() - from)));
};

/** half way through About neither the opening nor the ending can be seen: the cassette moves house here */
export const halfWay = () => (chapterY(0) + chapterY(CHAPTERS.length - 1)) / 2;

/** scroll position where About chapter i is centred; the last one rests just before the gallery slides in */
export function chapterY(i: number) {
  const s = frame("about");
  return s ? s.top + s.range * ABOUT_SPAN * (i >= CHAPTERS.length - 1 ? 1 : chapterProgress(i)) : 0;
}

export function sectionY(id: SectionId) {
  const s = frame("tape");
  if (id === "tape" || !s) return 0;
  if (id === "shelf") return s.top + s.range * ACTS.hero;
  if (id === "archive") return s.top + s.range * ROW_REST;
  return id === "about" ? chapterY(0) : id === "gallery" ? stopY(0) : sectionEnd();
}

export function stations(): Station[] {
  return [
    { y: 0, section: "tape" },
    { y: sectionY("shelf"), section: "shelf" },
    { y: sectionY("archive"), section: "archive" },
    ...CHAPTERS.map((_, i) => ({ y: chapterY(i), section: "about" as const })),
    ...Array.from({ length: STOPS }, (_, k) => ({ y: stopY(k), section: "gallery" as const })),
    { y: sectionEnd(), section: "end" },
  ];
}

/** every scene once, with both flights caught half way: what the page runs through behind the loader */
export function rehearsal() {
  const shelf = sectionY("shelf");
  const last = stopY(STOPS - 1);
  const end = sectionEnd();
  return [shelf * 0.5, shelf * 0.86, shelf, sectionY("archive"), (sectionY("archive") + chapterY(0)) / 2, chapterY(0), chapterY(CHAPTERS.length - 1), stopY(0), last + (end - last) * 0.2, last + (end - last) * 0.5, end];
}

/** which section the page is in at scroll y, and how far through it (0..1) */
export function locate(y: number): { section: SectionId; progress: number } {
  const shelf = sectionY("shelf");
  const archive = sectionY("archive");
  const about = chapterY(0);
  const aboutEnd = chapterY(CHAPTERS.length - 1);
  const gallery = stopY(0);
  const t = (a: number, b: number) => Math.min(1, Math.max(0, (y - a) / Math.max(1, b - a)));
  if (y < shelf * 0.8) return { section: "tape", progress: t(0, shelf) };
  if (y < (shelf + archive) / 2) return { section: "shelf", progress: t(shelf * 0.8, shelf) };
  if (y < (archive + about) / 2) return { section: "archive", progress: t(shelf, archive) };
  if (y < (aboutEnd + gallery) / 2) return { section: "about", progress: t(about, aboutEnd) };
  const last = stopY(STOPS - 1);
  const end = sectionEnd();
  if (y < last + (end - last) * 0.55) return { section: "gallery", progress: t(aboutEnd, last) };
  return { section: "end", progress: t(last, end) };
}
