/* The gallery, in drum order. Stand-in pictures and titles.
   To change them: put photos in assets-src/gallery, run scripts/build_gallery.py, list them here.
   Any number works from 12 up; the section stays the same length. */
export type Picture = { src: string; title: string };

const p = (file: string, title: string): Picture => ({ src: `/gallery/${file}.webp`, title });

export const PICTURES: Picture[] = [
  p("cream", "Daylight"),
  p("red", "Red room"),
  p("bust", "Side profile"),
  p("spool", "Reel one"),
  p("portrait", "The sleeve"),
  p("chain", "Cargo and chain"),
  p("print", "Test print"),
  p("pendant", "The pendant"),
  p("reel", "Under the lamp"),
  p("portrait-hot", "Night print"),
  p("hub", "Left hub"),
  p("soles", "White soles"),
];

/* The scroll spins the drum between a fixed number of stops, however many pictures there are;
   the ones in between are a click or an arrow key away. */
export const STOPS = 3;
const SPIN_SVH = 130; /* scroll per spin */
const SPINS_SVH = SPIN_SVH * (STOPS - 1);
const END_SVH = 220; /* after the last stop: the flight back out, as long as the one in (journey.ts) */
export const GALLERY_SVH = 100 + SPINS_SVH + END_SVH;
/** share of the section's scroll that spins the drum; the rest is the ending */
export const SPIN_SHARE = SPINS_SVH / (SPINS_SVH + END_SVH);
/** picture the drum rests on at stop k */
export const stopPicture = (k: number) => Math.round((k * PICTURES.length) / STOPS);
