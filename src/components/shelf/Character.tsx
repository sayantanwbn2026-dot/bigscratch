import type { CSSProperties } from "react";

/* The artist, standing in front of the rail like the reference: a photo cutout
   (lit for this stage by scripts/build_artist.py) grounded with a warm floor
   light, a long soft cast shadow falling back to the right, and contact
   shadows under the shoes. Sized by its container's height; see .artist in
   shelf.css. `lit` puts them under the truss light of the About stage: the
   light itself is a second picture, baked by scripts/build_beam.py. */
const SRC = "/shelf/artist.webp";
const LIT = "/about/artist-beam.webp";

export default function Character({ className = "", style, lit = false }: { className?: string; style?: CSSProperties; lit?: boolean }) {
  return (
    <div className={className} style={style} aria-hidden>
      <div className={lit ? "artist artist-under" : "artist"}>
        <div className="artist-pool" />
        <img className="artist-cast" src={SRC} alt="" draggable={false} />
        <div className="artist-contact" />
        <img className="artist-body" src={SRC} alt="" draggable={false} decoding="async" />
        {lit && <img className="artist-lit" src={LIT} alt="" draggable={false} decoding="async" />}
      </div>
    </div>
  );
}
