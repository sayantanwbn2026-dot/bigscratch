import type { CSSProperties, Ref } from "react";
import Still from "../Still";

/* The artist, standing in front of the rail like the reference: a photo cutout
   (scripts/build_artist.py) grounded with a warm floor light, a long soft cast
   shadow and contact shadows under the shoes. Sized by its container's height;
   see .artist in shelf.css.

   beam: a truss light, off screen up to the right, falls on the artist's right side.
   Its shaft, its pool on the floor and the artist relit by it are baked
   (scripts/build_beam.py) and fade in together over the unlit figure; the opacity of
   beam.ref is how far the lamp is turned up. */
export default function Character({ className = "", style, beam }: { className?: string; style?: CSSProperties; beam?: { on: boolean; ref: Ref<HTMLDivElement> } }) {
  return (
    <div className={className} style={style} aria-hidden>
      <div className="artist">
        <div className="artist-pool" />
        <Still className="artist-shade" src={beam ? "/about/artist-shade.webp" : "/shelf/artist-shade.webp"} />
        <div className="artist-contact" />
        <Still className="artist-body" src={beam ? "/about/artist-dim.webp" : "/shelf/artist.webp"} />
        {beam && (
          <div ref={beam.ref} className="beam-power">
            <div className="beam" data-on={beam.on}>
              <Still className="beam-shaft" src="/about/beam.webp" />
              <Still className="artist-body" src="/about/artist-lit.webp" />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
