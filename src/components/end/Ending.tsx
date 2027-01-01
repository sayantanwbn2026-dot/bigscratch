import { motion, useTransform, type MotionValue } from "framer-motion";
import type { Ref } from "react";
import RingButton from "../RingButton";
import StageGlow from "../StageGlow";

/* The last scene: the first one played backwards. The camera comes back out through the
   cassette's other hub and the tape settles in the mirror image of its opening pose, now wound
   all the way over. Its words stand mirrored too: the button on the left, the line on the right.
   The cassette itself is the one from the opening; App moves it into `slot`. */
type Props = {
  /** the flight, as in the opening: 1 inside the hub, 0 at rest */
  flight: MotionValue<number>;
  slot: Ref<HTMLDivElement>;
  /** the cassette is out of the hub and on screen */
  seen: boolean;
  live: boolean;
  flipped: boolean;
  cursor?: string;
  /** left out where there is no 3D: a picture has no other side */
  onFlip?: () => void;
  onRewind: () => void;
};

export default function Ending({ flight, slot, seen, live, flipped, cursor, onFlip, onRewind }: Props) {
  const lit = useTransform(flight, [0, 0.2], [1, 0]);
  const rise = useTransform(flight, [0, 0.2], [0, 14]);
  return (
    <div className="end" role="region" aria-label="The end of side A">
      <StageGlow opacity={lit} />
      <div ref={slot} className="end-tape" data-cursor={cursor} style={{ visibility: seen ? "visible" : "hidden" }} />
      <motion.div className="stage-vignette" style={{ opacity: lit }} aria-hidden />
      <motion.footer className="end-foot hero-foot" inert={!live} style={{ opacity: lit, y: rise, pointerEvents: live ? "auto" : "none" }}>
        <RingButton label="Rewind to the start" onClick={onRewind}>
          <svg viewBox="0 0 24 24" className="ring-rewind" fill="currentColor" aria-hidden>
            <path d="M11 6v12L2.5 12zM21 6v12l-8.5-6z" />
          </svg>
        </RingButton>
        <div className="end-said">
          <p className="hero-line voice" key={String(flipped)} aria-live="polite">
            {flipped ? "Side B is still blank." : "That was side A."}
          </p>
          {onFlip && (
            <button className="end-flip" onClick={onFlip}>
              {flipped ? "Turn it back" : "Turn it over"}
            </button>
          )}
        </div>
      </motion.footer>
    </div>
  );
}
