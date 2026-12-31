import { RELEASES } from "../components/shelf/releases";
import { ABOUT_SVH, CHAPTERS, chapterProgress } from "../components/about/chapters";

/* The page as a journey: four sections made of "stations", the scroll positions
   where a shot is finished and composed. Everything that moves the page (wheel
   settling, arrow keys, nav, chapter rail, deep links) works from this list, so
   the scroll always comes to rest on a finished frame, never mid-transition.

   The first pinned scene, in svh of scroll:
     0 ── hero ── 220 ── rail, card by card ── 640 ── cards land ── 760 ─ hold ─ 800 ── About slides over ── 900 */
const SCENE = 900;
export const SCENE_SVH = SCENE + 100; /* section height: the scroll plus the pinned stage itself */
export const ACTS = { hero: 220 / SCENE, shelf: 640 / SCENE, row: 760 / SCENE, cover: 800 / SCENE };
const ROW_REST = 780 / SCENE;

export type SectionId = "tape" | "shelf" | "archive" | "about";
export const SECTIONS: { id: SectionId; label: string }[] = [
  { id: "tape", label: "Tape" },
  { id: "shelf", label: "Shelf" },
  { id: "archive", label: "Archive" },
  { id: "about", label: "About" },
];

type Station = { y: number; section: SectionId };

const frame = (id: string) => {
  const el = document.getElementById(id);
  if (!el) return null;
  return { top: el.offsetTop, range: el.offsetHeight - window.innerHeight };
};

/** scroll position where release i is centred on the rail */
export function releaseY(i: number) {
  const s = frame("tape");
  return s ? s.top + s.range * (ACTS.hero + ((ACTS.shelf - ACTS.hero) * i) / (RELEASES.length - 1)) : 0;
}

/** scroll position where About chapter i is centred; the last one rests at the very end of the page */
export function chapterY(i: number) {
  const s = frame("about");
  return s ? s.top + s.range * (i >= CHAPTERS.length - 1 ? 1 : chapterProgress(i)) : 0;
}

export function sectionY(id: SectionId) {
  const s = frame("tape");
  if (id === "tape" || !s) return 0;
  if (id === "shelf") return releaseY(0);
  if (id === "archive") return s.top + s.range * ROW_REST;
  return chapterY(0);
}

export function stations(): Station[] {
  return [
    { y: 0, section: "tape" },
    ...RELEASES.map((_, i) => ({ y: releaseY(i), section: "shelf" as const })),
    { y: sectionY("archive"), section: "archive" },
    ...CHAPTERS.map((_, i) => ({ y: chapterY(i), section: "about" as const })),
  ];
}

/** which section the page is in at scroll y, and how far through it (0..1) */
export function locate(y: number): { section: SectionId; progress: number } {
  const shelf = sectionY("shelf");
  const shelfEnd = releaseY(RELEASES.length - 1);
  const archive = sectionY("archive");
  const about = chapterY(0);
  const end = chapterY(CHAPTERS.length - 1);
  const t = (a: number, b: number) => Math.min(1, Math.max(0, (y - a) / Math.max(1, b - a)));
  if (y < shelf * 0.8) return { section: "tape", progress: t(0, shelf) };
  if (y < (shelfEnd + archive) / 2) return { section: "shelf", progress: t(shelf, shelfEnd) };
  if (y < (archive + about) / 2) return { section: "archive", progress: t(shelfEnd, archive) };
  return { section: "about", progress: t(about, end) };
}

export { ABOUT_SVH };
