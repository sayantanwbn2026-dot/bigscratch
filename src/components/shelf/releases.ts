export type CoverKind = "bigscratch" | "portrait" | "unreleased" | "live" | "night" | "signal" | "bloom";

export type Track = { name: string; length: string };

export type Release = {
  id: string;
  title: string;
  sub: string;
  cover: CoverKind;
  tracks: Track[];
};

const t = (name: string, length: string): Track => ({ name, length });

/* Placeholder catalogue, in rail order (index 0 is centred on arrival). */
export const RELEASES: Release[] = [
  {
    id: "big-scratch",
    title: "Big Scratch",
    sub: "Side_A — 2026",
    cover: "bigscratch",
    tracks: [t("Hiss (Intro)", "01:12"), t("Big Scratch", "03:48"), t("Archive Loop", "03:22"), t("Park St. 2AM", "04:10"), t("Rewind", "02:54"), t("Side A Ends", "03:05")],
  },
  {
    id: "kolkata-fm",
    title: "Kolkata FM",
    sub: "Single — 2024",
    cover: "portrait",
    tracks: [t("Kolkata FM", "04:02"), t("Kolkata FM (Night Edit)", "05:11"), t("Dial Tone", "02:20")],
  },
  {
    id: "untitled-04",
    title: "Untitled 04",
    sub: "Unreleased",
    cover: "unreleased",
    tracks: [t("Untitled 04", "04:44"), t("Untitled 04 (Demo)", "03:58")],
  },
  {
    id: "live-archive",
    title: "Live Archive",
    sub: "Kolkata Sessions — 2023",
    cover: "live",
    tracks: [t("Live at Park St.", "06:18"), t("Crowd Noise", "01:40"), t("Encore", "05:02"), t("Soundcheck", "03:15")],
  },
  {
    id: "night-tape",
    title: "Night Tape",
    sub: "Side_B — 2025",
    cover: "night",
    tracks: [t("Night Tape", "05:10"), t("Streetlight", "03:36"), t("Last Train", "04:21"), t("Hiss (Outro)", "01:30")],
  },
  {
    id: "signal-noise",
    title: "Signal / Noise",
    sub: "EP — 2022",
    cover: "signal",
    tracks: [t("Signal / Noise", "02:58"), t("Interference", "03:44"), t("Carrier", "04:05"), t("Static", "02:12")],
  },
  {
    id: "static-bloom",
    title: "Static Bloom",
    sub: "Single — 2021",
    cover: "bloom",
    tracks: [t("Static Bloom", "03:41"), t("Static Bloom (Reprise)", "02:49")],
  },
];
