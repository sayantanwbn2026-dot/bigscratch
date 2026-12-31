import { ABOUT_SPAN, CHAPTERS, chapterProgress } from "../components/about/chapters";
import { STOPS } from "../components/gallery/pictures";

/* The page as a journey: five sections made of "stations", the scroll positions
   where a shot is finished and composed. Everything that moves the page (wheel
   settling, arrow keys, nav, chapter rail, deep links) works from this list, so
   the scroll always comes to rest on a finished frame, never mid-transition.

   The number of stations never depends on how many releases or pictures there are.

   The first pinned scene, in svh of scroll:
     0 ── hero ── 220 ─ shelf ─ 240 ── cards land ── 370 ─ hold ─ 410 ── About slides over ── 510 */
const SCENE = 510;
export const SCENE_SVH = SCENE + 100; /* section height: the scroll plus the pinned stage itself */
export const ACTS = { hero: 220 / SCENE, shelf: 240 / SCENE, row: 370 / SCENE, cover: 410 / SCENE };
const ROW_REST = 390 / SCENE;

export type SectionId = "tape" | "shelf" | "archive" | "about" | "gallery";
export const SECTIONS: { id: SectionId; label: string }[] = [
  { id: "tape", label: "Tape" },
  { id: "shelf", label: "Shelf" },
  { id: "archive", label: "Archive" },
  { id: "about", label: "About" },
  { id: "gallery", label: "Gallery" },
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

/** scroll position where gallery stop k rests; the last one is the very end of the page */
export function stopY(k: number) {
  const s = frame("gallery");
  return s ? s.top + (s.range * k) / (STOPS - 1) : 0;
}

/** the very end of the page */
export const sectionEnd = () => stopY(STOPS - 1);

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
  return id === "about" ? chapterY(0) : stopY(0);
}

export function stations(): Station[] {
  return [
    { y: 0, section: "tape" },
    { y: sectionY("shelf"), section: "shelf" },
    { y: sectionY("archive"), section: "archive" },
    ...CHAPTERS.map((_, i) => ({ y: chapterY(i), section: "about" as const })),
    ...Array.from({ length: STOPS }, (_, k) => ({ y: stopY(k), section: "gallery" as const })),
  ];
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
  return { section: "gallery", progress: t(aboutEnd, stopY(STOPS - 1)) };
}
