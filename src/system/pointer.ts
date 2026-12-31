import { motionValue } from "framer-motion";

/* The mouse, shared by every scene: x / y run -0.5..0.5 across the window (for
   parallax and lighting), px / py are window pixels. Written by Cursor.tsx. */
export const pointer = {
  x: motionValue(0),
  y: motionValue(0),
  px: -1e4,
  py: -1e4,
  inside: false,
};
