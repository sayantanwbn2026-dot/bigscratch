import type { Release } from "./releases";

/* Back of a release case: the cream J-card tracklist. Tracks are playable. */
export default function JCard({
  release,
  track,
  playing,
  onTrack,
  onClose,
}: {
  release: Release;
  track: number;
  playing: boolean;
  onTrack: (index: number) => void;
  onClose: () => void;
}) {
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
  return (
    <div className="jcard" data-cursor="">
      <div className="jcard-top">
        <span>J-Card</span>
        <span>{release.sub}</span>
      </div>
      <p className="jcard-title">{release.title}</p>
      <ol className="jcard-list">
        {release.tracks.map((tr, i) => (
          <li key={tr.name}>
            <button
              type="button"
              data-on={i === track}
              data-cursor="Play"
              onPointerDown={stop}
              onClick={(e) => {
                stop(e);
                onTrack(i);
              }}
              aria-label={`Play ${tr.name}`}
            >
              <span className="n">{String(i + 1).padStart(2, "0")}</span>
              <span className="name">{tr.name}</span>
              {playing && i === track ? (
                <span className="eq" aria-hidden>
                  <i />
                  <i />
                  <i />
                </span>
              ) : (
                <span className="len">{tr.length}</span>
              )}
            </button>
          </li>
        ))}
      </ol>
      <button
        type="button"
        className="jcard-close"
        onPointerDown={stop}
        onClick={(e) => {
          stop(e);
          onClose();
        }}
      >
        Close ✕
      </button>
    </div>
  );
}
