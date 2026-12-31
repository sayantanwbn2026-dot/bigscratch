import type { CSSProperties, Ref } from "react";
import ReleaseCover from "./ReleaseCover";
import Scrub from "../Scrub";
import type { Release } from "./releases";

/* The archive's chrome around the row of tapes: heading, the NOW LOADED tag
   that rides on the raised tape, and the glass detail bar for the loaded
   release (tracklist + transport). Positions come from CSS variables the
   section writes from archiveLayout.ts: --h* heading, --b* bar, --l* tag. */

type Props = {
  /** the cards have left the rail */
  shown: boolean;
  deckRef: Ref<HTMLDivElement>;
  release: Release;
  index: number;
  count: number;
  track: number;
  elapsed: number;
  playing: boolean;
  onTogglePlay: () => void;
  onTrack: (i: number) => void;
  onStep: (dir: 1 | -1) => void;
  /** jump within the current track, in seconds */
  onScrub: (sec: number) => void;
  /** a tape being touched but not loaded; named in the heading's hint */
  hint: Release | null;
};

const pad = (n: number) => String(n).padStart(2, "0");
const toTime = (s: number) => `${pad(Math.floor(s / 60))}:${pad(Math.floor(s % 60))}`;
const secs = (t: string) => {
  const [m, s] = t.split(":").map(Number);
  return m * 60 + s;
};
const d = (n: number) => ({ "--d": n }) as CSSProperties;

export default function ArchiveDeck(p: Props) {
  const { release, index, count, track, elapsed, playing } = p;
  const [kind, year] = release.sub.split(" — ");
  const cur = release.tracks[track] ?? release.tracks[0];
  const len = secs(cur.length);
  const total = release.tracks.reduce((a, t) => a + secs(t.length), 0);

  return (
    <div ref={p.deckRef} className="adeck" inert={!p.shown} data-on="false" data-wide="true">
      {/* heading */}
      <div className="adeck-head">
        <div className="adeck-line rise" style={d(0)}>
          <span className="adeck-tag">ARC—001</span>
          <span className="adeck-mono">
            {pad(count)} releases / 2021 → 2026
          </span>
        </div>
        <h2 className="adeck-title rise" style={d(1)}>
          The <span>archive.</span>
        </h2>
        <div className="adeck-hint rise wide-only" style={d(2)}>
          <span className="adeck-haz" />
          <span className="adeck-mono adeck-hint-text" key={p.hint?.id ?? "idle"} data-on={!!p.hint}>
            {p.hint ? `Load ${p.hint.title} ▸` : "Click a tape to load it"}
          </span>
        </div>
      </div>

      {/* rides on the raised tape (position written per frame) */}
      <span className="adeck-loaded rise" style={d(3)}>
        ▲ Now loaded
      </span>

      {/* detail bar */}
      <div className="adeck-bar rise hit" style={d(4)}>
        <div className="adeck-bar-in" key={release.id}>
          <div className="adeck-thumb">
            <ReleaseCover kind={release.cover} />
          </div>
          <div className="adeck-id">
            <p className="adeck-mono">
              {pad(index + 1)} / {pad(count)} — {kind}
              {year ? ` — ${year}` : ""}
            </p>
            <h3 className="adeck-rel">{release.title}</h3>
            <p className="adeck-mono adeck-dim">
              {release.tracks.length} tracks — {toTime(total)}
            </p>
          </div>
          <ol className="adeck-tracks wide-only">
            {release.tracks.map((t, i) => (
              <li key={t.name}>
                <button data-on={i === track} data-cursor="Play" onClick={() => p.onTrack(i)} aria-label={`Play ${t.name}`}>
                  <span className="n">{pad(i + 1)}</span>
                  <span className="name">{t.name}</span>
                  {i === track && playing ? (
                    <span className="eq" aria-hidden>
                      <i />
                      <i />
                      <i />
                    </span>
                  ) : null}
                  <span className="len">{t.length}</span>
                </button>
              </li>
            ))}
          </ol>
          <div className="adeck-transport">
            <button className="deck-btn" data-magnet aria-label="Previous tape" onClick={() => p.onStep(-1)}>
              <svg viewBox="0 0 24 24" fill="currentColor"><path d="M11 6v12L2.5 12zM21 6v12l-8.5-6z" /></svg>
            </button>
            <button className="adeck-play" data-magnet aria-label={playing ? "Pause" : "Play"} onClick={p.onTogglePlay}>
              {playing ? (
                <svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h4v14H6zM14 5h4v14h-4z" /></svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l13-7.5z" /></svg>
              )}
            </button>
            <button className="deck-btn" data-magnet aria-label="Next tape" onClick={() => p.onStep(1)}>
              <svg viewBox="0 0 24 24" fill="currentColor"><path d="M13 6v12l8.5-6zM3 6v12l8.5-6z" /></svg>
            </button>
            <span className="adeck-time">
              {toTime(Math.min(elapsed, len))} / {cur.length}
            </span>
            <Scrub className="adeck-scrub" elapsed={elapsed} length={len} onSeek={p.onScrub} />
          </div>
        </div>
      </div>
    </div>
  );
}
