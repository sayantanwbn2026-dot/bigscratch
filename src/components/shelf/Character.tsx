import type { CSSProperties } from "react";

/* The artist, standing in front of the rail like the reference: a photo cutout
   (lit for this stage by scripts/build_artist.py) grounded with a warm floor
   light, a long soft cast shadow falling back to the right, and contact
   shadows under the shoes. Sized by its container's height; see .artist in
   shelf.css. */
const SRC = "/shelf/artist.webp";

export default function Character({ className = "", style }: { className?: string; style?: CSSProperties }) {
  return (
    <div className={className} style={style} aria-hidden>
      <div className="artist">
        <div className="artist-pool" />
        <img className="artist-cast" src={SRC} alt="" draggable={false} />
        <div className="artist-contact" />
        <img className="artist-body" src={SRC} alt="" draggable={false} decoding="async" />
      </div>
    </div>
  );
}
