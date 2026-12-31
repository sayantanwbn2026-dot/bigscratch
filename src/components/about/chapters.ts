/* About timeline: one chapter per release year. Placeholder copy. */
export type Chapter = { year: string; title: string; copy: string };

export const CHAPTERS: Chapter[] = [
  { year: "2021", title: "Static Bloom", copy: "The first tape. A bedroom, a borrowed deck, and a song that refused to stay quiet." },
  { year: "2022", title: "Signal / Noise", copy: "Four tracks pulled out of interference. Learning to keep the hiss instead of cleaning it away." },
  { year: "2023", title: "Live Archive", copy: "Kolkata sessions, recorded straight to tape in front of a room that sang back." },
  { year: "2024", title: "Kolkata FM", copy: "A single cut at 2AM on Park Street, made for the radio that plays when the city goes quiet." },
  { year: "2025", title: "Night Tape", copy: "Streetlights, last trains and the long way home, pressed into four tracks." },
  { year: "2026", title: "Big Scratch", copy: "Everything so far, rewound and wound back onto one tape." },
];

const STORY_SVH = 520; /* scroll through the chapters */
const COVER_SVH = 100; /* then the gallery slides over */
export const ABOUT_SVH = STORY_SVH + COVER_SVH + 100;
export const ABOUT_SPAN = STORY_SVH / (STORY_SVH + COVER_SVH); /* share of the pinned scroll that is the story */
export const INTRO = 0.08; /* pinned progress spent finishing the ribbon before the chapters start */
const OUTRO = 0.95; /* pinned progress at which the last chapter has arrived */

/** pinned progress at which chapter i is centred */
export const chapterProgress = (i: number) => INTRO + ((OUTRO - INTRO) * i) / (CHAPTERS.length - 1);

/** chapter position (0 .. n-1, fractional) for pinned progress: holds on each year, glides between */
export function chapterAt(p: number) {
  const n = CHAPTERS.length;
  const raw = Math.min(1, Math.max(0, (p - INTRO) / (OUTRO - INTRO))) * (n - 1);
  const i = Math.min(Math.floor(raw), n - 2);
  const t = Math.min(1, Math.max(0, (raw - i - 0.2) / 0.6));
  return i + (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
}
