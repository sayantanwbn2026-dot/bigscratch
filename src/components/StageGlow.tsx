import { motion, type MotionValue } from "framer-motion";

/* Warm air behind the cassette and the pool of light on the floor in front of it,
   sized to the cassette. The first and the last scene are lit by the same one. */
export default function StageGlow({ opacity }: { opacity: MotionValue<number> }) {
  return (
    <motion.div style={{ opacity }} className="absolute inset-0 pointer-events-none z-[1]" aria-hidden>
      <div className="stage-halo" />
      <div className="stage-pool glow-pulse" />
    </motion.div>
  );
}
